/**
 * Mock adapter for the exception planner (contract: list-all/list/get/plan/choose). Rules from backend exception_planner_service:
 * - every route needs trade:read and cost access (options carry costs); plan/choose need trade:write;
 * - planning a closed shipment → 409 `shipment_closed`; planning again for an open exception of the same kind
 *   refreshes it (version + 1) instead of opening a second one;
 * - choosing needs the current version (If-Match → 412), an open exception (409 `exception_closed`) and a listed
 *   option (400); it drafts one approval per message (never sends), adds tasks and follow-up timers, and resolves.
 */
import { DAY, HOUR, fromNow, mockError, mockNotFound, mockPage, mockResponse } from "@/lib/api/core/mock";
import { versionOf } from "@/lib/api/core/etag";
import { defineMockOp } from "@/lib/api/core/ops";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import { badRequest, conflict, requireCostAccess, requirePermission, mockActor } from "@/lib/api/ai-admin/mock-gates";
import { fixtureUuid, newUuid } from "@/lib/api/ai-admin/ids";
import { PARTIES, SHIPMENTS, partyById, shipmentById, type WorldShipment } from "@/lib/api/ai-admin/world";
import { mockAiFeatures } from "@/lib/api/me/mock";
import { EXCEPTION_SUMMARY, planOptions, type PlanInput } from "./logic";
import type { ExceptionKind, ExceptionListItem, ShipmentException } from "./types";

function inputFor(s: WorldShipment, kind: ExceptionKind): PlanInput {
  const plannedEtd = fromNow(s.etdDays * DAY);
  const plannedEta = fromNow((s.etdDays + s.transitDays) * DAY);
  const slipDays = kind === "rolled_container" ? 7 : kind === "missed_cutoff" ? 4 : kind === "transshipment_delay" ? 5 : 3;
  const moved = kind === "eta_slip" || kind === "transshipment_delay";
  const forwarder = PARTIES.find((p) => p.role === "forwarder")!;
  return {
    kind,
    ref: s.ref,
    buyerName: partyById(s.buyerId)?.name ?? "the buyer",
    carrier: s.carrier,
    plannedEtd,
    plannedEta,
    etd: plannedEtd,
    eta: moved ? fromNow((s.etdDays + s.transitDays + slipDays) * DAY) : plannedEta,
    nextSailingEtd: kind === "rolled_container" || kind === "missed_cutoff" ? fromNow((s.etdDays + slipDays) * DAY) : null,
    alternative: kind === "rolled_container" || kind === "missed_cutoff" ? { quoteId: fixtureUuid("9f", s.ref.length + s.etdDays + 50), provider: forwarder.name, extraCost: s.pod.startsWith("AE") ? "180.00" : "420.00", currency: "USD", delayDays: 2 } : null,
  };
}

function build(id: string, s: WorldShipment, kind: ExceptionKind, o: { status?: ShipmentException["status"]; ageHours: number; note?: string | null; chosen?: ShipmentException["chosen_option"]; wording?: string }): ShipmentException {
  const p = inputFor(s, kind);
  const options = planOptions(p);
  const created = fromNow(-o.ageHours * HOUR);
  const resolved = o.status === "resolved";
  return {
    id,
    shipment_id: s.id,
    kind,
    status: o.status ?? "open",
    summary: EXCEPTION_SUMMARY[kind]({ ref: s.ref, vessel: s.vessel, hours: 72 }),
    facts: {
      kind,
      ref: s.ref,
      etd: p.etd,
      eta: p.eta,
      planned_etd: p.plannedEtd,
      planned_eta: p.plannedEta,
      next_sailing_etd: p.nextSailingEtd,
      booking_number: `OCL${s.ref.slice(-4)}77`,
      current_transit_days: s.transitDays,
      alternative_quote_id: p.alternative?.quoteId ?? null,
      ...(kind === "rolled_container" ? { alert: { booked_vessel: s.vessel, new_vessel: `${s.vessel.split(" ")[0]} Horizon` } } : {}),
    },
    options,
    wording: o.wording ?? "template",
    chosen_option: resolved ? (o.chosen ?? options[0].key) : null,
    chosen_by: resolved ? fixtureUuid("e0", 1) : null,
    chosen_at: resolved ? fromNow(-(o.ageHours - 2) * HOUR) : null,
    outcome: resolved ? { approval_ids: [fixtureUuid("a8", 1)], task_ids: [fixtureUuid("7a", 1)], timer_ids: [fixtureUuid("71", 1)], skipped_messages: [] } : {},
    note: o.note ?? null,
    created_at: created,
    version: resolved ? 2 : 1,
  };
}

const ship = (ref: string) => SHIPMENTS.find((s) => s.ref === ref)!;

export function exceptionsFixture(): ShipmentException[] {
  return [
    build(fixtureUuid("ec", 1), ship("EXP-0421"), "rolled_container", { ageHours: 3, wording: "ai", note: "Carrier email at 09:10: container 2 of 3 rolled." }),
    build(fixtureUuid("ec", 2), ship("EXP-0418"), "missed_cutoff", { ageHours: 6, wording: "ai" }),
    build(fixtureUuid("ec", 3), ship("EXP-0409"), "eta_slip", { ageHours: 20 }),
    build(fixtureUuid("ec", 4), ship("EXP-0397"), "transshipment_delay", { ageHours: 60, status: "resolved", chosen: "inform_buyer" }),
    build(fixtureUuid("ec", 5), ship("EXP-0430"), "eta_slip", { ageHours: 100, status: "dismissed" }),
  ];
}

let rows: ShipmentException[] = exceptionsFixture();

export function resetExceptionPlannerMock(): void {
  rows = exceptionsFixture();
}

function shipmentOr404(id: string): WorldShipment {
  return shipmentById(id) ?? mockNotFound("Shipment");
}

function find(shipmentId: string, exceptionId: string): ShipmentException {
  return rows.find((r) => r.id === exceptionId && r.shipment_id === shipmentId) ?? mockNotFound("Exception");
}

function guardRead(): void {
  requirePermission("trade:read");
  requireCostAccess();
}

function emit(e: ShipmentException, type: string): void {
  emitMockStreamEvent({ type, subject_type: "shipment", subject_id: e.shipment_id, payload: { exception_id: e.id, status: e.status } });
}

let registered = false;

export function registerExceptionPlannerMocks(): void {
  if (registered) return;
  registered = true;

  defineMockOp("list_all_exceptions", ({ query }) => {
    guardRead();
    const items: ExceptionListItem[] = rows
      .filter((r) => (!query?.status || r.status === query.status) && (!query?.shipment_id || r.shipment_id === query.shipment_id))
      // Backend page_all: created_at, id descending (no open-first), live shipments only.
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
      .map((r) => ({ ...r, shipment_ref: shipmentById(r.shipment_id)!.ref }));
    return mockResponse(mockPage(items, { cursor: query?.cursor, limit: query?.limit ?? undefined }));
  });

  defineMockOp("list_exceptions", ({ path }) => {
    guardRead();
    shipmentOr404(path!.shipment_id);
    const list = rows.filter((r) => r.shipment_id === path!.shipment_id).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    return mockResponse(list);
  });

  defineMockOp("get_exception", ({ path }) => {
    guardRead();
    return mockResponse(find(path!.shipment_id, path!.exception_id));
  });

  defineMockOp("plan_exception", ({ path, body }) => {
    requirePermission("trade:read", "trade:write");
    requireCostAccess();
    const s = shipmentOr404(path!.shipment_id);
    if (s.status === "closed") throw conflict("shipment_closed", "This shipment is closed.");
    const kind = body!.kind;
    if (body?.note && body.note.length > 1000) throw badRequest("note_too_long", "Keep the note under 1,000 characters.", { field: "note" });
    const wording = mockAiFeatures().enabled ? "ai" : "template";
    const fresh = build(newUuid(), s, kind, { ageHours: 0, note: body?.note ?? null, wording });
    const existing = rows.find((r) => r.shipment_id === s.id && r.kind === kind && r.status === "open");
    let row: ShipmentException;
    if (existing) {
      row = { ...existing, facts: fresh.facts, options: fresh.options, summary: fresh.summary, wording, note: body?.note ?? existing.note, version: existing.version + 1 };
      rows = rows.map((r) => (r.id === row.id ? row : r));
    } else {
      row = fresh;
      rows = [row, ...rows];
    }
    emit(row, "shipment.exception_planned");
    return mockResponse(row);
  });

  defineMockOp("choose_option", ({ path, body, ifMatch }) => {
    requirePermission("trade:read", "trade:write");
    requireCostAccess();
    shipmentOr404(path!.shipment_id);
    const row = find(path!.shipment_id, path!.exception_id);
    if (ifMatch !== undefined && ifMatch !== null && versionOf(ifMatch) !== row.version) {
      throw mockError(412, "Someone changed this record after you loaded it. Reload and try again.", { current_version: row.version }, "The record changed since you loaded it");
    }
    if (row.status !== "open") throw conflict("exception_closed", "This exception is already resolved.");
    const option = row.options.find((o) => o.key === body!.option);
    if (!option) throw badRequest("option_unknown", "That option isn't one of this plan's options.", { field: "option" });
    const now = new Date().toISOString();
    const next: ShipmentException = {
      ...row,
      status: "resolved",
      chosen_option: option.key,
      chosen_by: mockActor().userId,
      chosen_at: now,
      outcome: {
        approval_ids: option.messages.map(() => newUuid()),
        task_ids: option.tasks.map(() => newUuid()),
        timer_ids: option.follow_up_hours.map(() => newUuid()),
        skipped_messages: [],
      },
      version: row.version + 1,
    };
    rows = rows.map((r) => (r.id === next.id ? next : r));
    emit(next, "shipment.exception_resolved");
    for (const id of (next.outcome as { approval_ids: string[] }).approval_ids) {
      emitMockStreamEvent({ type: "approval.created", subject_type: "shipment", subject_id: next.shipment_id, payload: { approval_id: id, summary: option.title } });
    }
    return mockResponse(next);
  });
}
