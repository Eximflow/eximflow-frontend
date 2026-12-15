/**
 * The shipments mock adapter: the in-memory demo behind every method of `ShipmentsApi`, with the backend's rules
 * (track guards and history, cut-off risk, one currency per shipment, packed lines can't go, ETA revisions,
 * waivers need a reason, versions → 412, closed shipments → 409, approvals for anything that sends or books).
 *
 * Records other modules own (tasks, messages, invoices, customs, realisation, documents, view preferences): when
 * their module has registered a mock for the operation, it answers; otherwise these fixtures do, so the demo
 * stays clickable whichever modules have landed.
 */
import { apiErrorFrom } from "@/lib/api/core/errors";
import { DAY, HOUR, mockError, mockNotFound, mockPage, mockResponse } from "@/lib/api/core/mock";
import { callOpLoose, hasMockOp, type OperationId } from "@/lib/api/core/ops";
import { versionOf } from "@/lib/api/core/etag";
import { mockAiFeatures } from "@/lib/api/me/mock";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import type { Schema } from "@/lib/api/core/typed";
import type { PageOpts, RelatedPage, ShipmentsApi } from "../api";
import {
  MILESTONE_LABELS,
  PHASE_LABELS,
  TransitionError,
  baselineEta,
  canMoveTrip,
  cargoTotals,
  compareQuotes,
  decide,
  dec,
  duplicateBody,
  etaDelayHours,
  landedCost,
  nextDeadlines,
  outstandingForCustoms,
  percentComplete,
  requirementCounts,
  reviseMilestone,
  splitLine,
  toFreightLines,
  validateLine,
  SPLITTABLE_OPS,
  validateMerge,
  validateMilestone,
  validateShareLink,
  validateSplit,
  validateTrip,
  validateWaiveReason,
  type Issue,
} from "../logic";
import type {
  CalendarItem,
  CheckRun,
  CustomsJob,
  ExceptionKind,
  FreightQuote,
  FreightQuoteInput,
  GanttBar,
  InlandTrip,
  Invoice,
  MapLane,
  Milestone,
  RecoveryOption,
  ShareLink,
  Shipment,
  ShipmentException,
  ShipmentGroup,
  ShipmentLine,
  ShipmentListQuery,
  ShipmentRequirements,
  ShipmentRow,
  ShipmentSummary,
  Task,
  ViewPreference,
} from "../types";
import { openDestinationRequirements } from "../requirements-reference";
import { DOCUMENT_TYPES, PORTS, defaultEquipment, partyName, requirementsForRecord, SHIPMENT_PARTY_CHOICES } from "./fixtures";
import { shipmentSpec } from "@/lib/api/documents/mock/world";
import { newId, partyId } from "./ids";
import {
  actorCan,
  allRecords,
  applyTrackMoves,
  checkVersion,
  customerName,
  cutoffsOf,
  factsOf,
  detailOf,
  mockActor,
  mutateShipment,
  phaseLabel,
  portName,
  recompute,
  recordByRef,
  recordOf,
  requirePermission,
  shipmentsDb,
  type PendingApproval,
  type ShipmentRecord,
} from "./state";

const ok = <T>(v: T) => mockResponse(v);
const nowIso = () => new Date().toISOString();

/* ---------------- errors ---------------- */

function invalid(issues: readonly Pick<Issue, "field" | "message">[], detail = "Some fields need attention."): never {
  throw apiErrorFrom({ title: "Validation failed", status: 422, detail, errors: issues.map((i) => ({ loc: ["body", ...i.field.split(".")], msg: i.message, type: "value_error" })) });
}

/** 422 `trip_container_foreign`: a trip may only carry containers of its own shipment. */
function foreignContainers(r: ShipmentRecord, ids: readonly string[] | null | undefined): void {
  if (ids?.some((c) => !r.containers.some((x) => x.id === c))) {
    throw mockError(422, "A container on this trip doesn't belong to this shipment.", { code: "trip_container_foreign" }, "Unprocessable");
  }
}

function conflict(detail: string, details: Record<string, unknown> = {}): never {
  throw mockError(409, detail, { code: "conflict", ...details }, "Conflict");
}

/** 409 `shipment_not_splittable` {reason, shipment_id}: closed, or the cargo has moved past cargo ready (a split or merge target). */
function refuseGuard(s: Shipment): void {
  const reason = s.status === "closed" || s.status === "cancelled" ? "closed" : SPLITTABLE_OPS.has(s.tracks.ops.state) ? null : "sailed";
  if (!reason) return;
  const why = reason === "closed" ? `${s.ref} is closed or cancelled` : `${s.ref} is past cargo ready`;
  throw mockError(409, `${why}, so it can't be split or merged any more.`, { code: "shipment_not_splittable", reason, shipment_id: s.id }, "Conflict");
}

function aiFeatureOn(key: Schema<"AIFeature">): boolean {
  return mockAiFeatures().features.find((f) => f.key === key)?.enabled ?? false;
}

function requireAi(key: Schema<"AIFeature">): void {
  if (!aiFeatureOn(key)) throw mockError(409, "This AI feature is switched off for your workspace.", { code: "ai_feature_disabled", feature: key }, "AI is off");
}

/* ---------------- foreign operations ---------------- */

/** Ask the owning module's mock when it has registered one; otherwise answer from these fixtures. */
async function owned<T>(id: OperationId, init: unknown, fallback: () => T | Promise<T>): Promise<T> {
  if (hasMockOp(id)) return (await callOpLoose(id, init)) as T;
  return mockResponse(await fallback());
}

/* ---------------- rows, summary ---------------- */

function rowOf(r: ShipmentRecord): ShipmentRow {
  const b = r.bookings.find((x) => x.is_current && x.status !== "cancelled");
  const s = r.row;
  return {
    id: s.id,
    ref: s.ref,
    customer_id: s.customer_id,
    customer_name: customerName(s.customer_id),
    destination_country: s.destination_country,
    trade_direction: s.trade_direction,
    pol: s.pol,
    pod: s.pod,
    etd: s.etd,
    eta: s.eta,
    phase: s.phase,
    stage: s.stage,
    status: s.status,
    tracks: s.tracks,
    risk_level: s.risk_level,
    risk_reasons: s.risk_reasons,
    owner_user_id: s.owner_user_id,
    value_amount: s.value_amount,
    value_currency: s.value_currency,
    booking_number: b?.booking_number ?? null,
    vessel_name: b?.vessel_name ?? null,
    voyage_no: b?.voyage_no ?? null,
    updated_at: s.updated_at,
    version: s.version,
  };
}

const related = () => shipmentsDb().related;

function summaryOf(r: ShipmentRecord): ShipmentSummary {
  const rel = related();
  const id = r.row.id;
  const reqs = r.requirements;
  const counts = requirementCounts(reqs);
  const invoices = rel.invoices.filter((i) => i.shipment_id === id && i.status !== "cancelled" && i.status !== "draft");
  const visible = actorCan("finance:read");
  const totals = (pick: (i: Invoice) => string | null) => dec.totalsByCurrency(invoices, (i) => ({ amount: pick(i), currency: i.currency }));
  const realisations = rel.realisations.filter((x) => x.shipment_id === id && x.status !== "cancelled");
  const tasks = rel.tasks.filter((t) => t.subject_id === id && !t.archived_at && t.status !== "done" && t.status !== "cancelled");
  const now = Date.now();
  const b = r.bookings.find((x) => x.is_current && x.status !== "cancelled");
  const decl = rel.declarations.filter((d) => d.shipment_id === id && d.status !== "cancelled");
  return {
    shipment_id: id,
    ref: r.row.ref,
    version: r.row.version,
    status: r.row.status,
    phase: r.row.phase,
    phase_label: phaseLabel(r.row.phase),
    tracks: r.row.tracks,
    risk_level: r.row.risk_level,
    risk_reasons: r.row.risk_reasons,
    customer_id: r.row.customer_id,
    customer_name: customerName(r.row.customer_id),
    pol: r.row.pol,
    pod: r.row.pod,
    pol_name: portName(r.row.pol),
    pod_name: portName(r.row.pod),
    etd: r.row.etd,
    eta: r.row.eta,
    booking_number: b?.booking_number ?? null,
    vessel_name: b?.vessel_name ?? null,
    voyage_no: b?.voyage_no ?? null,
    rollovers: r.bookings.reduce((n, x) => n + (x.rollovers?.length ?? 0), 0),
    open_tasks: tasks.length,
    overdue_tasks: tasks.filter((t) => t.due_at && Date.parse(t.due_at) < now).length,
    documents: {
      required: counts.required,
      missing: counts.missing,
      received: counts.received,
      in_review: counts.in_review,
      approved: counts.approved,
      waived: counts.waived,
      overdue: counts.overdue,
      percent_complete: percentComplete(reqs),
      outstanding_mandatory: reqs.filter((d) => d.level === "mandatory" && d.status !== "approved" && d.status !== "waived").map((d) => d.document_type_code),
      containers: r.containers.length,
      containers_with_vgm: r.containers.filter((c) => c.vgm_weight).length,
      packing_list_status: r.flags.packing_list_status,
      transport_document_id: r.flags.transport_document?.id ?? null,
      transport_document_number: r.flags.transport_document?.number ?? null,
      transport_document_status: r.flags.transport_document?.status ?? null,
    },
    money: {
      visible,
      cargo_value: visible && r.row.value_amount && r.row.value_currency ? [{ amount: r.row.value_amount, currency: r.row.value_currency }] : [],
      invoiced: visible ? totals((i) => i.total_amount) : [],
      settled: visible ? totals((i) => i.settled_amount) : [],
      outstanding: visible ? totals((i) => i.outstanding_amount) : [],
      invoices: invoices.length,
      overdue_invoices: invoices.filter((i) => i.days_overdue > 0 && i.status !== "paid").length,
      payment_overdue: r.row.payment_overdue,
    },
    regulatory: {
      clearance_recorded: decl.some((d) => d.status === "cleared" || d.status === "completed"),
      outstanding_for_customs: outstandingForCustoms(reqs),
      realisation_required: r.row.trade_direction === "export",
      realisations: realisations.length,
      realisations_complete: realisations.filter((x) => x.status === "complete").length,
      incentive_claims_open: rel.incentives.filter((x) => x.shipment_id === id && ["eligible", "blocked", "claimed", "sanctioned"].includes(x.status)).length,
    },
    next_deadlines: nextDeadlines({ cutoffs: cutoffsOf(r), milestones: r.milestones, requirements: reqs, invoices, realisations, tasks }, now),
  };
}

/* ---------------- list ---------------- */

const GROUP_KEYS: Record<string, readonly string[]> = {
  phase: ["planning", "pre_shipment", "in_transit", "post_shipment", "ready_to_close", "on_hold", "closed", "cancelled"],
  ops: ["planning", "booked", "cargo_ready", "gated_in", "sailed", "arrived", "delivered"],
  documents: ["not_started", "in_progress", "approved", "released"],
  money: ["not_invoiced", "invoiced", "partly_paid", "paid", "realised"],
  regulatory: ["not_started", "filed", "cleared", "post_shipment", "complete", "not_applicable"],
  risk: ["blocking", "watch", "on_track"],
};
const RISK_LABELS: Record<string, string> = { blocking: "Blocking", watch: "Watch", on_track: "On track" };

function groupLabel(by: string, key: string): string {
  if (by === "phase") return PHASE_LABELS[key as Shipment["phase"]];
  if (by === "risk") return RISK_LABELS[key];
  const labels: Record<string, Record<string, string>> = {
    ops: { planning: "Planning", booked: "Booked", cargo_ready: "Cargo ready", gated_in: "Gated in", sailed: "Sailed", arrived: "Arrived", delivered: "Delivered" },
    documents: { not_started: "Not started", in_progress: "In progress", approved: "Approved", released: "Released" },
    money: { not_invoiced: "Not invoiced", invoiced: "Invoiced", partly_paid: "Partly paid", paid: "Paid", realised: "Realised" },
    regulatory: { not_started: "Not started", filed: "Declaration filed", cleared: "Cleared", post_shipment: "Post-shipment pending", complete: "Complete", not_applicable: "Not applicable" },
  };
  return labels[by]?.[key] ?? key;
}

/** Filter shipments the way GET /shipments does (active only unless a phase filter asks for closed ones). */
export function filterRecords(q: ShipmentListQuery): ShipmentRecord[] {
  const text = q.q?.trim().toLowerCase();
  const inSet = <T>(list: readonly T[] | null | undefined, v: T) => !list?.length || list.includes(v);
  return allRecords()
    .filter((r) => {
      const s = r.row;
      if (!q.phase?.length && (s.status === "closed" || s.status === "cancelled")) return false;
      if (!inSet(q.phase, s.phase)) return false;
      if (!inSet(q.ops, s.tracks.ops.state) || !inSet(q.documents, s.tracks.documents.state) || !inSet(q.money, s.tracks.money.state) || !inSet(q.regulatory, s.tracks.regulatory.state)) return false;
      if (!inSet(q.risk, s.risk_level)) return false;
      if (!inSet(q.destination_country, s.destination_country)) return false;
      if (q.etd_from || q.etd_to) {
        if (!s.etd) return false;
        const day = new Date(s.etd).toISOString().slice(0, 10);
        if ((q.etd_from && day < q.etd_from) || (q.etd_to && day > q.etd_to)) return false;
      }
      if (q.customer && s.customer_id !== q.customer) return false;
      if (q.cargo && r.flags.cargo_category !== q.cargo) return false;
      if (q.trade_direction && s.trade_direction !== q.trade_direction) return false;
      if (text) {
        const b = r.bookings.find((x) => x.is_current);
        const hay = [s.ref, customerName(s.customer_id), s.pol, s.pod, portName(s.pol), portName(s.pod), b?.booking_number, b?.vessel_name, ...r.lines.map((l) => l.description)].filter(Boolean).join(" ").toLowerCase();
        if (!hay.includes(text)) return false;
      }
      return true;
    })
    .sort((a, b) => (Date.parse(a.row.etd ?? "9999-12-31") || 0) - (Date.parse(b.row.etd ?? "9999-12-31") || 0) || a.row.ref.localeCompare(b.row.ref));
}

function groupsOf(rows: ShipmentRow[], by: string, showEmpty: boolean): ShipmentGroup[] {
  const keyOf = (r: ShipmentRow): string => (by === "phase" ? r.phase : by === "risk" ? r.risk_level : by === "customer" ? r.customer_id : r.tracks[by as "ops"].state);
  const keys = by === "customer" ? [...new Set(rows.map(keyOf))].sort((a, b) => (customerName(a) ?? "").localeCompare(customerName(b) ?? "")) : [...GROUP_KEYS[by]];
  return keys
    .map((key) => {
      const items = rows.filter((r) => keyOf(r) === key);
      return { key, label: by === "customer" ? (customerName(key) ?? "Unknown customer") : groupLabel(by, key), count: items.length, items: items.slice(0, 50), totals: dec.totalsByCurrency(items, (i) => ({ amount: i.value_amount, currency: i.value_currency })) };
    })
    .filter((g) => showEmpty || g.count > 0);
}

/* ---------------- calendar helpers ---------------- */

const TENANT_TZ = "Asia/Kolkata";

function dayKeyIn(iso: string, tz = TENANT_TZ): string {
  return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: tz }).format(new Date(iso));
}

/** ISO week "2026-W49" → its Monday (YYYY-MM-DD), or null if malformed. */
export function mondayOfIsoWeek(week: string): string | null {
  const m = /^(\d{4})-W(\d{2})$/.exec(week);
  if (!m) return null;
  const year = Number(m[1]);
  const w = Number(m[2]);
  if (w < 1 || w > 53) return null;
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const dow = (jan4.getUTCDay() + 6) % 7;
  const monday = new Date(jan4.getTime() - dow * DAY + (w - 1) * 7 * DAY);
  return monday.toISOString().slice(0, 10);
}

/** The ISO week of a date (YYYY-MM-DD) as "2026-W49". */
export function isoWeekOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  const thursday = new Date(d.getTime() + (3 - dow) * DAY);
  const year = thursday.getUTCFullYear();
  const jan1 = Date.UTC(year, 0, 1);
  const week = Math.floor((thursday.getTime() - jan1) / (7 * DAY)) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/* ---------------- requirements ---------------- */

/** Sum of the clocks' costs so far when they share one currency; null when none has a cost or currencies differ. */
function freeTimeCostTotal(clocks: readonly Schema<"FreeTimeRead">[]): Schema<"MoneyOut"> | null {
  const costs = clocks.flatMap((f) => (f.cost_so_far ? [f.cost_so_far] : []));
  if (!costs.length || costs.some((c) => c.currency !== costs[0].currency)) return null;
  return { amount: dec.sum(costs.map((c) => c.amount)), currency: costs[0].currency };
}

function requirementsOf(r: ShipmentRecord): ShipmentRequirements {
  return {
    shipment_id: r.row.id,
    computed_at: r.requirements_computed_at,
    rules_source: r.rules_source,
    counts: requirementCounts(r.requirements),
    documents: r.requirements,
    outstanding_for_customs: outstandingForCustoms(r.requirements),
  };
}

/* ---------------- quotes ---------------- */

function quoteOf(id: string): FreightQuote {
  return shipmentsDb().quotes.find((q) => q.id === id) ?? mockNotFound("Freight quote");
}

function checkQuoteVersion(q: FreightQuote, ifMatch?: string | null) {
  if (ifMatch && versionOf(ifMatch) !== q.version) throw mockError(412, "Someone changed this quote after you loaded it. Reload and try again.", { current_version: q.version }, "The record changed since you loaded it");
}

function priceQuote(body: FreightQuoteInput): Pick<FreightQuote, "lines" | "totals" | "by_side" | "landed" | "pricing_issues"> {
  const issues: Issue[] = [];
  body.charges.forEach((c, i) => {
    if (!dec.isDecimal(String(c.unit_amount))) issues.push({ field: `charges.${i}.unit_amount`, code: "nan", message: "Enter a number." });
    else if (dec.isNegative(String(c.unit_amount))) issues.push({ field: `charges.${i}.unit_amount`, code: "negative", message: "Charges can't be negative." });
    if (!/^[A-Z]{3}$/.test(c.currency)) issues.push({ field: `charges.${i}.currency`, code: "currency", message: "Use a three-letter currency code." });
  });
  if ((body.container_count ?? 1) < 1) issues.push({ field: "container_count", code: "min", message: "At least one container." });
  if (issues.length) invalid(issues);
  if (!body.charges.length) return { lines: [], totals: [], by_side: { freight: [], origin: [], destination: [] }, landed: null, pricing_issues: ["no_total"] };
  const cost = landedCost(body.charges.map((c) => ({ ...c, unit_amount: String(c.unit_amount) })), body.container_count ?? 1);
  return { lines: toFreightLines(cost.lines), totals: cost.totals, by_side: cost.by_side, landed: cost.landed, pricing_issues: cost.issues };
}

function addApproval(a: Omit<PendingApproval, "id" | "created_at">): PendingApproval {
  const approval: PendingApproval = { ...a, id: newId("apr"), created_at: nowIso() };
  shipmentsDb().approvals.unshift(approval);
  emitMockStreamEvent({ type: "approval.created", subject_type: a.shipment_id ? "shipment" : null, subject_id: a.shipment_id, payload: { approval_id: approval.id, kind: a.kind, summary: a.summary } });
  return approval;
}

/**
 * Demo/test helper: a person approved `approvalId` in Approvals. Applies what the approval was for (a chosen
 * quote becomes `selected`, a booking request is marked sent, RFQs go out).
 */
export function approveShipmentsMockApproval(approvalId: string): void {
  const d = shipmentsDb();
  const a = d.approvals.find((x) => x.id === approvalId) ?? mockNotFound("Approval");
  d.approvals = d.approvals.filter((x) => x.id !== approvalId);
  if (a.kind === "select_quote") {
    const q = quoteOf(a.subject_id);
    for (const other of d.quotes) if (other.shipment_id === q.shipment_id && other.status === "selected" && other.id !== q.id) Object.assign(other, { status: "received", version: other.version + 1 });
    Object.assign(q, { status: "selected", version: q.version + 1 });
  } else if (a.kind === "request_booking") {
    const q = quoteOf(a.subject_id);
    Object.assign(q, { status: "booking_requested", version: q.version + 1 });
  }
  emitMockStreamEvent({ type: "approval.approved", subject_type: a.shipment_id ? "shipment" : null, subject_id: a.shipment_id, payload: { approval_id: a.id } });
  if (a.shipment_id) emitMockStreamEvent({ type: "freight_quote.updated", subject_type: "shipment", subject_id: a.shipment_id });
}

export function pendingShipmentApprovals(): readonly PendingApproval[] {
  return shipmentsDb().approvals;
}

/* ---------------- exceptions ---------------- */

const EXCEPTION_COPY: Record<ExceptionKind, { wording: string; summary: string }> = {
  rolled_container: { wording: "Container rolled to the next sailing", summary: "The carrier rolled our container off the booked vessel." },
  missed_cutoff: { wording: "Cut-off missed", summary: "A cut-off passed before the step was done; the container may miss the vessel." },
  transshipment_delay: { wording: "Transhipment delay", summary: "The connection at the transhipment port is late." },
  eta_slip: { wording: "Arrival later than planned", summary: "The carrier moved the arrival date." },
};

function recoveryOptions(r: ShipmentRecord, kind: ExceptionKind): RecoveryOption[] {
  const cur = r.row.value_currency ?? "USD";
  const eta = r.row.eta ? new Date(Date.parse(r.row.eta) + 4 * DAY).toISOString() : null;
  const msg = (subject: string, body: string) => ({ recipient: "customer" as const, party_id: r.row.customer_id, topic: "Schedule change", subject: `${r.row.ref}: ${subject}`, body, action_type: "send_buyer_update" as const });
  const base: RecoveryOption[] = [
    { key: "next_sailing", title: "Take the next sailing", detail: "Keep the carrier and move to the next vessel on the same service.", buyer_impact: "minor", buyer_impact_label: "Arrives about 4 days later", delay_days: 4, new_eta: eta, cost: null, cost_note: "No extra cost", follow_up_hours: [24], quote_id: null, messages: [msg("revised sailing", "The container moves to the next sailing on the same service. We'll confirm the new vessel and arrival as soon as the carrier does.")], tasks: [{ title: "Confirm the new vessel and cut-offs", due_in_hours: 24 }] },
    { key: "rebook_other_carrier", title: "Book another carrier", detail: "Use a quote from another line that keeps the arrival date.", buyer_impact: "none", buyer_impact_label: "Arrives on the promised date", delay_days: 0, new_eta: r.row.eta, cost: { amount: dec.roundMoney("850", cur), currency: cur }, cost_note: "Higher freight than the current booking", follow_up_hours: [6, 24], quote_id: shipmentsDb().quotes.find((q) => q.shipment_id === r.row.id && q.status === "received")?.id ?? null, messages: [], tasks: [{ title: "Cancel the current booking once the new one is confirmed", due_in_hours: 12 }] },
    { key: "inform_buyer", title: "Tell the buyer the new date", detail: "Accept the delay and keep the buyer informed.", buyer_impact: "minor", buyer_impact_label: "Buyer told in advance", delay_days: 4, new_eta: eta, cost: null, cost_note: "No extra cost", follow_up_hours: [48], quote_id: null, messages: [msg("revised arrival date", "There is a change in the schedule; the new arrival date is in the tracking link. We will keep you updated.")], tasks: [] },
  ];
  if (kind === "missed_cutoff") base.unshift({ key: "late_acceptance", title: "Ask for late acceptance", detail: "Ask the carrier to accept the container after the cut-off.", buyer_impact: "none", buyer_impact_label: "No change if accepted", delay_days: 0, new_eta: r.row.eta, cost: { amount: dec.roundMoney("150", cur), currency: cur }, cost_note: "Late gate-in fee", follow_up_hours: [4], quote_id: null, messages: [{ recipient: "booked_carrier", party_id: partyId("oceanic-line"), topic: "Late acceptance", subject: `${r.row.ref}: late acceptance request`, body: "Please accept our container after the cut-off; the cargo is at the gate.", action_type: "send_message" }], tasks: [{ title: "Call the terminal about late acceptance", due_in_hours: 2 }] });
  return base;
}

/* ---------------- tasks ---------------- */

function taskOf(id: string): Task {
  return related().tasks.find((t) => t.id === id) ?? mockNotFound("Task");
}

function afterTaskChange(t: Task) {
  const r = shipmentsDb().shipments.get(t.subject_id);
  if (r) recompute(r);
  emitMockStreamEvent({ type: "task.updated", subject_type: "task", subject_id: t.id, payload: { shipment_id: t.subject_id } });
  emitMockStreamEvent({ type: "shipment.task_updated", subject_type: "shipment", subject_id: t.subject_id });
}

/* ---------------- shipments: create / copy ---------------- */

const UNLOCODE = /^[A-Z]{2}[A-Z2-9]{3}$/;

function checkPorts(body: { pol?: string | null; pod?: string | null }) {
  const issues: Issue[] = [];
  for (const f of ["pol", "pod"] as const) {
    const v = body[f];
    if (v && !UNLOCODE.test(v)) issues.push({ field: f, code: "port_unknown", message: `We don't know the port ${v}. Check the UN/LOCODE (for example INNSA).` });
  }
  if (issues.length) invalid(issues);
}

/** Shipments created in this session (not seeded): the shipment-ops mocks serve these from here. */
const sessionCreated = new Set<string>();

export function sessionShipments(): ShipmentRecord[] {
  return [...sessionCreated].map((id) => shipmentsDb().shipments.get(id)).filter((r): r is ShipmentRecord => !!r);
}

function newRecord(body: Partial<Shipment> & Pick<Shipment, "customer_id" | "destination_country" | "incoterm" | "payment_method">, given?: { id: string; ref: string }): ShipmentRecord {
  const d = shipmentsDb();
  const direction = body.trade_direction ?? "export";
  const prefix = direction === "import" ? "IMP" : "EXP";
  if (!given) d.counters[prefix] += 1;
  const at = nowIso();
  const id = given?.id ?? newId("shipment");
  const row: Shipment = {
    id,
    ref: given?.ref ?? `${prefix}-${String(d.counters[prefix]).padStart(4, "0")}`,
    customer_id: body.customer_id,
    trade_direction: direction,
    trade_flow: body.trade_flow ?? "direct",
    mode: body.mode ?? "sea",
    is_fcl: body.is_fcl ?? true,
    origin_country: body.origin_country ?? (direction === "export" ? "IN" : null),
    destination_country: body.destination_country,
    pol: body.pol ?? null,
    pod: body.pod ?? null,
    place_of_receipt: body.place_of_receipt ?? null,
    place_of_delivery: body.place_of_delivery ?? null,
    incoterm: body.incoterm,
    incoterm_place: body.incoterm_place ?? null,
    payment_method: body.payment_method,
    payment_terms_days: body.payment_terms_days ?? null,
    freight_terms: body.freight_terms ?? defaultFreightTerms(body.incoterm),
    insurance_responsibility: body.insurance_responsibility ?? defaultInsurance(body.incoterm),
    packing_material: body.packing_material ?? null,
    shipper_id: body.shipper_id ?? null,
    consignee_id: body.consignee_id ?? (direction === "export" ? body.customer_id : null),
    consignee_text: body.consignee_text ?? null,
    notify_party_id: body.notify_party_id ?? null,
    notify_text: body.notify_text ?? null,
    forwarder_id: body.forwarder_id ?? null,
    cha_id: body.cha_id ?? null,
    lc_id: body.lc_id ?? null,
    sales_order_id: body.sales_order_id ?? null,
    owner_user_id: body.owner_user_id ?? mockActor().userId,
    etd: body.etd ?? null,
    eta: body.eta ?? null,
    notes: body.notes ?? null,
    status: "open",
    status_since: at,
    hold_reason: null,
    cancel_reason: null,
    tracks: {
      ops: { state: "planning", label: "Planning", complete: false, since: at },
      documents: { state: "not_started", label: "Not started", complete: false, since: at },
      money: { state: "not_invoiced", label: "Not invoiced", complete: false, since: at },
      regulatory: { state: "not_started", label: "Not started", complete: false, since: at },
    },
    phase: "planning",
    stage: "planning",
    risk_level: "on_track",
    risk_reasons: [],
    risk_computed_at: null,
    open_blocking_discrepancies: 0,
    payment_overdue: false,
    value_amount: null,
    value_currency: null,
    created_at: at,
    updated_at: at,
    version: 1,
  };
  const r: ShipmentRecord = {
    row,
    lines: [],
    bookings: [],
    containers: [],
    milestones: [],
    requirements: [],
    requirements_computed_at: null,
    rules_source: null,
    track_changes: [],
    activity: [{ at, kind: "event", type: "shipment.created", label: "Shipment created", actor_type: "human", payload: {} }],
    exceptions: [],
    subscriptions: [],
    tracking_events: [],
    positions: [],
    free_time: [],
    trips: [],
    costs: [],
    flags: { transport_document: null, documents_lodged: false, packing_list_status: null, dg: null, cargo_category: null },
  };
  sessionCreated.add(id);
  r.requirements = requirementsForRecord(r);
  r.requirements_computed_at = at;
  r.rules_source = direction === "export" ? "Export starter pack v3 · India pack" : "Import starter pack v2 · India pack";
  d.shipments.set(id, r);
  recompute(r, { at });
  emitMockStreamEvent({ type: "shipment.created", subject_type: "shipment", subject_id: id, payload: { ref: row.ref } });
  return r;
}

export { defaultFreightTerms, defaultInsurance } from "../logic/terms";
import { defaultFreightTerms, defaultInsurance } from "../logic/terms";

/** A cargo line the sales module puts on a shipment it creates from a sales order. */
export interface AdoptedLine {
  sales_order_line_id: string;
  description: string;
  quantity: string;
  unit: string;
  product_id?: string | null;
  value_amount?: string | null;
  value_currency?: string | null;
  tax_rate_pct?: string | null;
}

/** The next shipment number (EXP-/IMP-), shared with the sales module's mock so numbers never collide. */
export function nextShipmentRef(direction: "export" | "import" | null | undefined): string {
  const d = shipmentsDb();
  const prefix = direction === "import" ? "IMP" : "EXP";
  d.counters[prefix] += 1;
  return `${prefix}-${String(d.counters[prefix]).padStart(4, "0")}`;
}

/**
 * The sales module's mock creates shipments from sales orders (SO-06) under its own number. Taking the same
 * id and reference here means the toast's Open link, search and the shipment file all find it, with the
 * order's lines as cargo. Idempotent: a shipment already known is left alone.
 */
export function adoptShipmentFromOrder(shipment: Partial<Shipment> & Pick<Shipment, "id" | "ref" | "customer_id" | "incoterm" | "payment_method">, lines: readonly AdoptedLine[]): void {
  const d = shipmentsDb();
  if (d.shipments.has(shipment.id)) return;
  const { id, ref, ...body } = shipment;
  const r = newRecord({ ...body, destination_country: body.destination_country ?? "ZZ" }, { id, ref });
  r.lines = lines.map((l, i) =>
    normalizeLine({ id: newId("line"), shipment_id: id, line_no: i + 1, description: l.description, quantity: l.quantity, quantity_unit: l.unit, product_id: l.product_id ?? null, sales_order_line_id: l.sales_order_line_id, value_amount: l.value_amount ?? null, value_currency: l.value_currency ?? null, tax_rate_pct: l.tax_rate_pct ?? null }),
  );
  recompute(r);
}

function copyLine(l: ShipmentLine, shipmentId: string, lineNo: number): ShipmentLine {
  return { ...structuredClone(l), id: newId("line"), shipment_id: shipmentId, line_no: lineNo };
}

/* ---------------- the adapter ---------------- */

export const mockShipmentsApi: ShipmentsApi = {
  /* shipments */
  list: (query, opts = {}) => {
    const recs = filterRecords(query);
    const rows = recs.map(rowOf);
    const by = query.group_by ?? "none";
    const page = mockPage(rows, { cursor: opts.cursor ?? query.cursor, limit: opts.limit ?? query.limit ?? 50 });
    return ok({ items: page.items, next_cursor: page.next_cursor, group_by: by, groups: by === "none" ? null : groupsOf(rows, by, !!query.show_empty) });
  },
  get: (id) => ok(detailOf(recordOf(id))),
  // The documents demo has shipments the shipments demo lacks (EXP-0430, IMP-0107): resolve those to their documents id.
  resolveRef: (ref) => ok(recordByRef(ref)?.row.id ?? shipmentSpec(ref.toUpperCase())?.id ?? null),
  summary: (id) => ok(summaryOf(recordOf(id))),
  create: (body) => {
    requirePermission("trade:write");
    checkPorts(body);
    if (!partyName(body.customer_id) && !/^[0-9a-f-]{36}$/i.test(body.customer_id)) invalid([{ field: "customer_id", message: "We couldn't find that party in your workspace." }]);
    const r = newRecord(body as Parameters<typeof newRecord>[0]);
    return ok(structuredClone(r.row));
  },
  createFromOrder: (salesOrderId, body, opts = {}) =>
    owned("create_shipment_from_order", { path: { sales_order_id: salesOrderId }, body, idempotencyKey: opts.idempotencyKey }, () => {
      requirePermission("trade:write");
      checkPorts(body);
      // Without the sales module's mock: a shipment for a demo buyer, cargo added afterwards.
      const r = newRecord({ customer_id: SHIPMENT_PARTY_CHOICES.customers[0].id, destination_country: body.destination_country ?? "DE", incoterm: "CIF", payment_method: "lc_sight", sales_order_id: salesOrderId, pol: body.pol ?? null, pod: body.pod ?? null, etd: body.etd ?? null, eta: body.eta ?? null, mode: body.mode ?? "sea", owner_user_id: body.owner_user_id ?? null, origin_country: body.origin_country ?? "IN", packing_material: body.packing_material ?? null });
      return structuredClone(r.row);
    }) as Promise<Shipment>,
  update: (id, body, opts) => {
    checkPorts(body);
    return ok(
      mutateShipment(id, { ifMatch: opts.ifMatch, event: "shipment.updated", payload: { fields: Object.keys(body) } }, (r) => {
        const patch = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) as Partial<Shipment>;
        if (patch.incoterm && patch.incoterm !== r.row.incoterm) {
          if (!("freight_terms" in body)) patch.freight_terms = defaultFreightTerms(patch.incoterm);
          if (!("insurance_responsibility" in body)) patch.insurance_responsibility = defaultInsurance(patch.incoterm);
        }
        for (const k of ["customer_id", "destination_country", "incoterm", "payment_method", "mode", "is_fcl"] as const) if (k in patch && patch[k] === null) delete patch[k];
        Object.assign(r.row, patch);
        // Terms and route decide the required documents (rule packs, ADR 0041).
        if (["incoterm", "payment_method", "mode", "destination_country", "pod"].some((k) => k in patch)) {
          r.requirements = requirementsForRecord(r);
          r.requirements_computed_at = nowIso();
        }
        return () => structuredClone(r.row);
      }),
    );
  },
  transition: (id, body, opts) => {
    const r = recordOf(id);
    requirePermission("trade:write");
    checkVersion(r, opts.ifMatch);
    let move;
    try {
      move = decide(factsOf(r), body.track, body.to, body.reason);
    } catch (e) {
      if (e instanceof TransitionError) {
        const current = body.track === "shipment" ? r.row.status : r.row.tracks[body.track].state;
        throw mockError(409, e.message, { code: e.code, track: body.track, from: current, to: body.to, missing: e.missing }, e.code === "illegal_transition" ? "Invalid transition" : "Transition blocked");
      }
      throw e;
    }
    const open = openDestinationRequirements(r.requirements, move);
    if (open.length) throw mockError(409, `Record ${open.map((d) => d.reference_label ?? d.name).join(", ")} before moving on.`, { code: "destination_requirement_open", requirements: open.map((d) => d.document_type_code) }, "Transition blocked");
    return ok(
      mutateShipment(id, { event: body.track === "shipment" ? "shipment.status_changed" : "shipment.track_changed", label: `${body.track === "shipment" ? "Shipment" : body.track} → ${body.to}`, payload: { track: body.track, to: body.to }, allowClosed: true }, (rec) => {
        applyTrackMoves(rec, [move]);
        return () => structuredClone(rec.row);
      }),
    );
  },
  trackChanges: (id, query = {}, opts = {}) => {
    const r = recordOf(id);
    const items = r.track_changes.filter((c) => !query.track?.length || query.track.includes(c.track));
    return ok(mockPage(items, { cursor: opts.cursor, limit: opts.limit }));
  },
  timeline: (id) => {
    const r = recordOf(id);
    const ms = r.milestones.filter((m) => m.actual_at).map((m) => ({ at: m.actual_at!, kind: "milestone" as const, type: `milestone.${m.code}`, label: m.label || MILESTONE_LABELS[m.code], actor_type: m.source === "manual" ? ("human" as const) : m.source === "ai" ? ("ai" as const) : ("system" as const), payload: { code: m.code, location: m.location } }));
    const items = [...r.activity, ...ms].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    return ok({ shipment_id: id, items });
  },

  /* views */
  gantt: (from, to) => {
    const a = Date.parse(from);
    const b = Date.parse(to);
    if (!(b > a)) invalid([{ field: "to", message: "The end of the window must be after its start." }]);
    if (b - a > 180 * DAY) invalid([{ field: "to", message: "Pick a window of at most 180 days." }]);
    const bars: GanttBar[] = [];
    for (const r of filterRecords({})) {
      const start = r.row.etd ? Date.parse(r.row.etd) - 14 * DAY : Date.parse(r.row.created_at);
      const end = r.row.eta ? Date.parse(r.row.eta) + 7 * DAY : start + 30 * DAY;
      if (end < a || start > b) continue;
      bars.push({ shipment_id: r.row.id, ref: r.row.ref, customer_name: customerName(r.row.customer_id), phase: r.row.phase, stage: r.row.stage, risk_level: r.row.risk_level, tracks: r.row.tracks, etd: r.row.etd, eta: r.row.eta, start: new Date(start).toISOString(), end: new Date(end).toISOString(), cutoffs: cutoffsOf(r) });
    }
    return ok({ window_start: new Date(a).toISOString(), window_end: new Date(b).toISOString(), bars });
  },
  calendar: (week) => {
    const w = week ?? isoWeekOf(dayKeyIn(nowIso()));
    const monday = mondayOfIsoWeek(w);
    if (!monday) invalid([{ field: "week", message: "Give the week as YYYY-Www, like 2026-W49." }]);
    const days = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(`${monday}T00:00:00Z`) + i * DAY).toISOString().slice(0, 10));
    const items: CalendarItem[] = [];
    for (const r of filterRecords({})) {
      for (const c of cutoffsOf(r)) if (!c.done) items.push({ at: c.at, kind: "cutoff", cutoff_kind: c.kind, label: c.label, ref: r.row.ref, shipment_id: r.row.id, task_id: null });
      const sailed = r.milestones.find((m) => m.code === "SAILED");
      const sailAt = sailed?.actual_at ?? sailed?.planned_at ?? r.row.etd;
      if (sailAt) items.push({ at: sailAt, kind: "sailing", label: "Sails", ref: r.row.ref, shipment_id: r.row.id, task_id: null });
      const arrived = r.milestones.find((m) => m.code === "ARRIVED");
      const arriveAt = arrived?.actual_at ?? arrived?.planned_at ?? r.row.eta;
      if (arriveAt) items.push({ at: arriveAt, kind: "arrival", label: "Arrives", ref: r.row.ref, shipment_id: r.row.id, task_id: null });
      for (const t of related().tasks) if (t.subject_id === r.row.id && t.due_at && t.status !== "done" && t.status !== "cancelled" && !t.archived_at) items.push({ at: t.due_at, kind: "task_due", label: t.title, ref: r.row.ref, shipment_id: r.row.id, task_id: t.id });
    }
    const byDay = days.map((date) => ({ date, items: items.filter((i) => dayKeyIn(i.at) === date).sort((x, y) => Date.parse(x.at) - Date.parse(y.at)) }));
    const start = new Date(Date.parse(`${monday}T00:00:00+05:30`)).toISOString();
    const end = new Date(Date.parse(`${monday}T00:00:00+05:30`) + 7 * DAY).toISOString();
    return ok({ week: w, timezone: TENANT_TZ, start, end, days: byDay });
  },
  map: () => {
    const lanes = new Map<string, MapLane>();
    let unplaced = 0;
    for (const r of filterRecords({})) {
      const a = r.row.pol ? PORTS[r.row.pol] : undefined;
      const b = r.row.pod ? PORTS[r.row.pod] : undefined;
      if (!a || !b) {
        unplaced += 1;
        continue;
      }
      const key = `${a.unlocode}-${b.unlocode}`;
      const lane = lanes.get(key) ?? { pol: { unlocode: a.unlocode, name: a.name, latitude: a.latitude, longitude: a.longitude }, pod: { unlocode: b.unlocode, name: b.name, latitude: b.latitude, longitude: b.longitude }, shipment_count: 0, shipments: [] };
      const last = r.tracking_events.filter((e) => e.classifier === "ACT").sort((x, y) => Date.parse(y.event_at) - Date.parse(x.event_at))[0];
      const pos = r.positions[r.positions.length - 1];
      lane.shipments.push({
        id: r.row.id,
        ref: r.row.ref,
        phase: r.row.phase,
        stage: r.row.stage,
        risk_level: r.row.risk_level,
        tracks: r.row.tracks,
        etd: r.row.etd,
        eta: r.row.eta,
        latest_event: last ? { event_at: last.event_at, event_code: last.event_code, label: last.label, location_unlocode: last.location_unlocode, vessel_name: last.vessel_name } : null,
        vessel_position: pos ? { latitude: pos.latitude, longitude: pos.longitude, position_at: pos.position_at, vessel_name: pos.vessel_name } : null,
      });
      lane.shipment_count += 1;
      lanes.set(key, lane);
    }
    return ok({ lanes: [...lanes.values()], unplaced_count: unplaced });
  },
  viewPreference: () =>
    owned<ViewPreference>("get_view_preference", { path: { page: "shipments" } }, () => shipmentsDb().viewPreference ?? { page: "shipments", layout: "list", group_by: "phase", show_empty: false, filters: {}, source: "default", updated_at: null }),
  saveViewPreference: (body) =>
    owned<ViewPreference>("put_view_preference", { path: { page: "shipments" }, body }, () => {
      const pref: ViewPreference = { page: "shipments", layout: body.layout ?? "list", group_by: body.group_by ?? null, show_empty: body.show_empty ?? false, filters: body.filters ?? {}, source: "user", updated_at: nowIso() };
      shipmentsDb().viewPreference = pref;
      return pref;
    }),
  resetViewPreference: () =>
    owned<void>("reset_view_preference", { path: { page: "shipments" } }, () => {
      shipmentsDb().viewPreference = null;
    }),

  /* lines */
  listLines: (id) => ok(recordOf(id).lines),
  getLine: (id, lineId) => ok(recordOf(id).lines.find((l) => l.id === lineId) ?? mockNotFound("Cargo line")),
  addLine: (id, body, opts) => {
    const r = recordOf(id);
    const issues = validateLine(body, r.lines);
    const clash = issues.find((i) => i.code === "currency_mismatch");
    if (clash) conflict("All cargo lines on a shipment must use the same currency.", { code: "currency_mismatch", currency: clash.currency });
    if (issues.length) invalid(issues);
    return ok(
      mutateShipment(id, { ifMatch: opts.ifMatch, event: "shipment.line_added" }, (rec) => {
        const line = normalizeLine({ ...body, id: newId("line"), shipment_id: id, line_no: rec.lines.reduce((m, l) => Math.max(m, l.line_no), 0) + 1 });
        rec.lines.push(line);
        return structuredClone(line);
      }),
    );
  },
  updateLine: (id, lineId, body, opts) => {
    const r = recordOf(id);
    const existing = r.lines.find((l) => l.id === lineId) ?? mockNotFound("Cargo line");
    const issues = validateLine(body, r.lines, existing);
    const clash = issues.find((i) => i.code === "currency_mismatch");
    if (clash) conflict("All cargo lines on a shipment must use the same currency.", { code: "currency_mismatch", currency: clash.currency });
    if (issues.length) invalid(issues);
    return ok(
      mutateShipment(id, { ifMatch: opts.ifMatch, event: "shipment.line_updated", payload: { line_id: lineId, fields: Object.keys(body) } }, (rec) => {
        const i = rec.lines.findIndex((l) => l.id === lineId);
        rec.lines[i] = normalizeLine({ ...rec.lines[i], ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) });
        return structuredClone(rec.lines[i]);
      }),
    );
  },
  removeLine: (id, lineId, opts) => {
    const r = recordOf(id);
    if (!r.lines.some((l) => l.id === lineId)) mockNotFound("Cargo line");
    if (r.containers.some((c) => c.contents?.some((x) => x.shipment_line_id === lineId))) conflict("This cargo line is packed in a container. Remove it from the container first.", { code: "line_has_contents" });
    mutateShipment(id, { ifMatch: opts.ifMatch, event: "shipment.line_removed", payload: { line_id: lineId } }, (rec) => {
      rec.lines = rec.lines.filter((l) => l.id !== lineId);
    });
    return ok(undefined);
  },

  /* milestones and tracking */
  listMilestones: (id) => ok(recordOf(id).milestones),
  recordMilestone: (id, body, opts) => {
    const issues = validateMilestone(body);
    if (issues.length) invalid(issues);
    return ok(
      mutateShipment(id, { ifMatch: opts.ifMatch, event: "shipment.milestone_recorded", payload: { code: body.code, actual_at: body.actual_at ?? null, planned_at: body.planned_at ?? null } }, (r) => {
        const existing = r.milestones.find((m) => m.code === body.code);
        if (existing) {
          const next = reviseMilestone(existing, { planned_at: body.planned_at, actual_at: body.actual_at, location: body.location, note: body.note, source: body.source ?? "manual" }, { now: nowIso(), revisionId: newId("rev"), actorId: mockActor().userId });
          if (!next) return structuredClone(existing);
          r.milestones = r.milestones.map((m) => (m.id === existing.id ? next : m));
          return structuredClone(next);
        }
        const m: Milestone = { id: newId("ms"), shipment_id: id, code: body.code, label: MILESTONE_LABELS[body.code], planned_at: body.planned_at ?? null, actual_at: body.actual_at ?? null, location: body.location ?? null, note: body.note ?? null, source: body.source ?? "manual", revisions: [] };
        r.milestones.push(m);
        return structuredClone(m);
      }),
    );
  },
  updateMilestone: (id, milestoneId, body, opts) => {
    const issues = validateMilestone(body);
    if (issues.length) invalid(issues);
    return ok(
      mutateShipment(id, { ifMatch: opts.ifMatch, event: "shipment.milestone_updated", payload: { milestone_id: milestoneId } }, (r) => {
        const existing = r.milestones.find((m) => m.id === milestoneId) ?? mockNotFound("Milestone");
        const next = reviseMilestone(existing, { planned_at: body.planned_at, actual_at: body.actual_at, location: body.location, note: body.note, remark: body.remark, source: body.source ?? "manual" }, { now: nowIso(), revisionId: newId("rev"), actorId: mockActor().userId }) ?? existing;
        r.milestones = r.milestones.map((m) => (m.id === milestoneId ? next : m));
        return structuredClone(next);
      }),
    );
  },
  removeMilestone: (id, milestoneId, opts) => {
    mutateShipment(id, { ifMatch: opts.ifMatch, event: "shipment.milestone_removed", payload: { milestone_id: milestoneId } }, (r) => {
      if (!r.milestones.some((m) => m.id === milestoneId)) mockNotFound("Milestone");
      r.milestones = r.milestones.filter((m) => m.id !== milestoneId);
    });
    return ok(undefined);
  },
  tracking: (id) => {
    const r = recordOf(id);
    const arrived = r.milestones.find((m) => m.code === "ARRIVED");
    const running = r.free_time.filter((f) => f.running).sort((a, b) => Date.parse(a.expires_at) - Date.parse(b.expires_at));
    return ok({
      shipment_id: id,
      ref: r.row.ref,
      etd: r.row.etd,
      eta: r.row.eta,
      baseline_eta: baselineEta(arrived),
      delay_hours: etaDelayHours(arrived),
      events: [...r.tracking_events].sort((a, b) => Date.parse(a.event_at) - Date.parse(b.event_at)),
      positions: r.positions,
      latest_position: r.positions[r.positions.length - 1] ?? null,
      free_time: r.free_time,
      free_time_ends: running[0] ?? null,
      free_time_cost_total: freeTimeCostTotal(r.free_time),
      open_exceptions: r.exceptions.filter((e) => e.status === "open").length,
      subscriptions: r.subscriptions,
    });
  },
  listSubscriptions: (id) => ok(recordOf(id).subscriptions),
  subscribe: (id, body) => {
    requirePermission("trade:write");
    if (!aiFeatureOn("live_tracking")) throw mockError(409, "Live tracking is switched off for your workspace.", { code: "ai_feature_disabled", feature: "live_tracking" }, "Live tracking is off");
    const ref = body.ref_value?.trim() ?? "";
    if (ref.length < 3 || ref.length > 64) invalid([{ field: "ref_value", message: "Enter the booking, container or BL number." }]);
    const r = recordOf(id);
    if (r.subscriptions.some((s) => s.ref_value === ref && s.status !== "stopped")) conflict("This shipment is already tracked with that reference.", { code: "already_subscribed" });
    const sub = { id: newId("sub"), shipment_id: id, provider: body.provider ?? "dcsa", ref_type: body.ref_type, ref_value: ref, carrier_scac: body.carrier_scac ?? null, container_id: body.container_id ?? null, status: "awaiting", status_label: "Waiting for the first update from the carrier", failure_reason: null, created_at: nowIso(), last_event_at: null, last_polled_at: null, last_webhook_at: null } as unknown as (typeof r.subscriptions)[number];
    r.subscriptions.push(sub);
    r.activity.unshift({ at: nowIso(), kind: "event", type: "shipment.tracking_subscribed", label: "Tracking started", actor_type: "human", payload: { ref_value: ref } });
    emitMockStreamEvent({ type: "shipment.tracking_subscribed", subject_type: "shipment", subject_id: id });
    return ok(sub);
  },
  unsubscribe: (id, subscriptionId) => {
    requirePermission("trade:write");
    const r = recordOf(id);
    const sub = r.subscriptions.find((s) => s.id === subscriptionId) ?? mockNotFound("Tracking subscription");
    Object.assign(sub, { status: "stopped", status_label: "Stopped" });
    emitMockStreamEvent({ type: "shipment.tracking_unsubscribed", subject_type: "shipment", subject_id: id });
    return ok(sub);
  },

  /* exceptions */
  listExceptions: (id) => ok(recordOf(id).exceptions),
  getException: (id, exceptionId) => ok(recordOf(id).exceptions.find((e) => e.id === exceptionId) ?? mockNotFound("Exception")),
  planException: (id, body) => {
    requirePermission("trade:write");
    requireAi("live_tracking");
    const r = recordOf(id);
    if (r.row.status === "closed" || r.row.status === "cancelled") conflict("This shipment is closed or cancelled and can't be changed.");
    const copy = EXCEPTION_COPY[body.kind];
    const ex = { id: newId("exc"), shipment_id: id, kind: body.kind, status: "open", summary: copy.summary, wording: copy.wording, facts: { eta: r.row.eta, etd: r.row.etd }, note: body.note ?? null, outcome: {}, chosen_option: null, chosen_at: null, chosen_by: null, created_at: nowIso(), version: 1, options: recoveryOptions(r, body.kind) } as ShipmentException;
    r.exceptions.unshift(ex);
    r.activity.unshift({ at: nowIso(), kind: "event", type: "shipment.exception_planned", label: "Recovery options prepared", actor_type: "ai", payload: { kind: body.kind } });
    emitMockStreamEvent({ type: "shipment.exception_planned", subject_type: "shipment", subject_id: id, payload: { exception_id: ex.id } });
    return ok(ex);
  },
  chooseOption: (id, exceptionId, option, opts) => {
    requirePermission("trade:write");
    const r = recordOf(id);
    const ex = r.exceptions.find((e) => e.id === exceptionId) ?? mockNotFound("Exception");
    if (opts.ifMatch && versionOf(opts.ifMatch) !== ex.version) throw mockError(412, "Someone changed this plan after you loaded it.", { current_version: ex.version }, "The record changed since you loaded it");
    if (ex.chosen_option) conflict("An option was already chosen for this exception.", { code: "already_chosen" });
    const opt = ex.options.find((o) => o.key === option) ?? invalid([{ field: "option", message: "That option isn't part of this plan." }]);
    const approvals = opt.messages.map((m) => addApproval({ kind: "recovery_messages", shipment_id: id, subject_id: ex.id, summary: m.subject }).id);
    const taskIds = opt.tasks.map((t) => {
      const task = makeTask(id, { title: t.title, due_at: new Date(Date.now() + t.due_in_hours * HOUR).toISOString(), priority: "high" }, "ai");
      related().tasks.unshift(task);
      return task.id;
    });
    Object.assign(ex, { chosen_option: option, chosen_at: nowIso(), chosen_by: mockActor().userId, status: "resolved", version: ex.version + 1, outcome: { approval_ids: approvals, task_ids: taskIds } });
    r.activity.unshift({ at: nowIso(), kind: "event", type: "shipment.exception_chosen", label: `Recovery: ${opt.title ?? option}`, actor_type: "human", payload: { option } });
    recompute(r);
    emitMockStreamEvent({ type: "shipment.exception_chosen", subject_type: "shipment", subject_id: id, payload: { exception_id: ex.id, option } });
    return ok(ex);
  },

  /* requirements */
  requirements: (id) => ok(requirementsOf(recordOf(id))),
  runCheck: (id) =>
    owned<CheckRun>("create_shipment_check_run", { path: { shipment_id: id } }, () => {
      const req = requirementsOf(recordOf(id));
      const now = new Date().toISOString();
      const missing = req.documents.filter((d) => d.level === "mandatory" && (d.status === "missing" || d.status === "received"));
      return {
        id: newId("chk"),
        shipment_id: id,
        lc_id: recordOf(id).row.lc_id ?? null,
        trigger: "manual",
        as_of: now,
        started_at: now,
        finished_at: now,
        rules_evaluated: req.documents.length * 3,
        rules_source: "starter",
        blocking_count: missing.filter((d) => d.blocks_customs).length,
        warning_count: missing.filter((d) => !d.blocks_customs).length,
        info_count: 0,
        discrepancies: [],
      } as unknown as CheckRun;
    }),
  refreshRequirements: (id, opts) =>
    ok(
      mutateShipment(id, { ifMatch: opts.ifMatch, event: "shipment.requirements_changed" }, (r) => {
        r.requirements = requirementsForRecord(r);
        r.requirements_computed_at = nowIso();
        return requirementsOf(r);
      }),
    ),
  waiveRequirement: (id, code, reason, opts) => {
    const err = validateWaiveReason(reason);
    if (err) invalid([{ field: "reason", message: err }]);
    const r = recordOf(id);
    const doc = r.requirements.find((d) => d.document_type_code === code) ?? mockNotFound("Required document");
    if (doc.status === "approved") conflict("This document is already approved.", { code: "already_approved" });
    if (doc.status === "waived") conflict("This document is already waived.", { code: "already_waived" });
    return ok(
      mutateShipment(id, { ifMatch: opts.ifMatch, event: "shipment.requirement_waived", payload: { document_type_code: code } }, (rec) => {
        const d = rec.requirements.find((x) => x.document_type_code === code)!;
        Object.assign(d, { status: "waived", status_label: "Waived", waived_at: nowIso(), waived_by: mockActor().userId, waived_reason: reason.trim(), overdue: false });
        return requirementsOf(rec);
      }),
    );
  },
  unwaiveRequirement: (id, code, opts) => {
    const r = recordOf(id);
    const doc = r.requirements.find((d) => d.document_type_code === code) ?? mockNotFound("Required document");
    if (doc.status !== "waived") conflict("This document isn't waived.", { code: "not_waived" });
    return ok(
      mutateShipment(id, { ifMatch: opts.ifMatch, event: "shipment.requirement_unwaived", payload: { document_type_code: code } }, (rec) => {
        const d = rec.requirements.find((x) => x.document_type_code === code)!;
        const status = d.current_document_id ? "received" : "missing";
        Object.assign(d, { status, status_label: status === "received" ? "Received" : "Missing", waived_at: null, waived_by: null, waived_reason: null, overdue: status === "missing" && !!d.due_at && Date.parse(d.due_at) < Date.now() });
        return requirementsOf(rec);
      }),
    );
  },

  /* tasks */
  listTasks: (id, query = {}, opts = {}) =>
    owned("list_tasks", { query: { subject_type: "shipment", subject_id: id, open: query.open, include_archived: query.include_archived, cursor: opts.cursor ?? undefined, limit: opts.limit } }, () => {
      recordOf(id);
      const items = related()
        .tasks.filter((t) => t.subject_id === id && (query.include_archived || !t.archived_at) && (!query.open || (t.status !== "done" && t.status !== "cancelled")))
        .map((t) => ({ ...t, overdue: !!t.due_at && Date.parse(t.due_at) < Date.now() && t.status !== "done" && t.status !== "cancelled" }))
        .sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || (Date.parse(a.due_at ?? "9999-12-31") || 0) - (Date.parse(b.due_at ?? "9999-12-31") || 0));
      return mockPage(items, { cursor: opts.cursor, limit: opts.limit });
    }),
  createTask: (id, body, opts = {}) =>
    owned("create_task", { body: { ...body, subject_type: "shipment", subject_id: id }, idempotencyKey: opts.idempotencyKey }, () => {
      requirePermission("trade:write");
      recordOf(id);
      const title = body.title?.trim() ?? "";
      if (!title) invalid([{ field: "title", message: "Name the task." }]);
      if (title.length > 300) invalid([{ field: "title", message: "Keep the title under 300 characters." }]);
      const t = makeTask(id, body, "manual");
      related().tasks.unshift(t);
      afterTaskChange(t);
      return structuredClone(t);
    }),
  updateTask: (taskId, body, opts) =>
    owned("update_task", { path: { task_id: taskId }, body, ifMatch: opts.ifMatch }, () => {
      requirePermission("trade:write");
      const t = taskOf(taskId);
      if (opts.ifMatch && versionOf(opts.ifMatch) !== t.version) throw mockError(412, "Someone changed this task after you loaded it.", { current_version: t.version }, "The record changed since you loaded it");
      if (t.archived_at) throw mockError(409, "This record is archived. Restore it to change it.", { code: "subject_archived" });
      if (body.title !== undefined && !body.title?.trim()) invalid([{ field: "title", message: "Name the task." }]);
      const patch = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) as Partial<Task>;
      if (patch.status) {
        patch.status_label = TASK_STATUS_LABEL[patch.status];
        patch.completed_at = patch.status === "done" ? nowIso() : null;
      }
      Object.assign(t, patch, { version: t.version + 1 });
      t.overdue = !!t.due_at && Date.parse(t.due_at) < Date.now() && t.status !== "done" && t.status !== "cancelled";
      afterTaskChange(t);
      return structuredClone(t);
    }),

  /* messages */
  messages: async (id, opts = {}) => {
    const ours = () => {
      recordOf(id);
      const items = related()
        .messages.filter((m) => m.shipment_id === id)
        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
        .map((m) => {
          const { shipment_id, ...entry } = m;
          void shipment_id;
          return entry;
        });
      return mockPage(items, { cursor: opts.cursor, limit: opts.limit });
    };
    const page = await owned("list_communication_log", { query: { subject_type: "shipment", subject_id: id, cursor: opts.cursor ?? undefined, limit: opts.limit } }, ours);
    // Another module's stand-in (e.g. the parties log) may hold this op without any shipment entries: keep ours then.
    if (!opts.cursor && page.items.length === 0) {
      const mine = ours();
      if (mine.items.length) return mockResponse(mine);
    }
    return page;
  },

  /* freight quotes */
  listQuotes: (id, query = {}, opts = {}) => {
    const items = shipmentsDb()
      .quotes.filter((q) => q.shipment_id === id && (!query.status || q.status === query.status))
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    return ok(mockPage(items, { cursor: opts.cursor, limit: opts.limit }));
  },
  getQuote: (quoteId) => ok(quoteOf(quoteId)),
  createQuote: (body) => {
    requirePermission("trade:write");
    if (!body.origin?.trim() || !body.destination?.trim()) invalid([{ field: body.origin?.trim() ? "destination" : "origin", message: "Give the lane." }]);
    if (!body.equipment?.trim()) invalid([{ field: "equipment", message: "Choose the equipment." }]);
    const priced = priceQuote(body);
    const at = nowIso();
    const q: FreightQuote = {
      id: newId("fq"),
      shipment_id: body.shipment_id ?? null,
      provider_party_id: body.provider_party_id,
      provider_name: partyName(body.provider_party_id),
      carrier_name: body.carrier_name ?? null,
      origin: body.origin,
      destination: body.destination,
      equipment: body.equipment,
      container_count: body.container_count ?? 1,
      transit_days: body.transit_days ?? null,
      free_days_origin: body.free_days_origin ?? null,
      free_days_destination: body.free_days_destination ?? null,
      per_diem: body.per_diem ? { amount: String(body.per_diem.amount), currency: body.per_diem.currency } : null,
      valid_until: body.valid_until ?? null,
      notes: body.notes ?? null,
      ...priced,
      status: priced.lines.length ? "received" : "requested",
      source: "manual",
      source_message_id: null,
      needs_review: false,
      confidence: null,
      evidence: [],
      received_at: priced.lines.length ? at : null,
      request_approval_id: null,
      booking_approval_id: null,
      created_at: at,
      version: 1,
    };
    shipmentsDb().quotes.unshift(q);
    emitMockStreamEvent({ type: "freight_quote.created", subject_type: q.shipment_id ? "shipment" : null, subject_id: q.shipment_id, payload: { quote_id: q.id } });
    return ok(q);
  },
  replaceQuote: (quoteId, body, opts) => {
    requirePermission("trade:write");
    const q = quoteOf(quoteId);
    checkQuoteVersion(q, opts.ifMatch);
    if (q.status !== "requested" && q.status !== "received") conflict("A chosen or booked quote can't be changed.", { code: "quote_locked" });
    const priced = priceQuote(body);
    Object.assign(q, {
      ...priced,
      carrier_name: body.carrier_name ?? null,
      origin: body.origin,
      destination: body.destination,
      equipment: body.equipment,
      container_count: body.container_count ?? 1,
      transit_days: body.transit_days ?? null,
      free_days_origin: body.free_days_origin ?? null,
      free_days_destination: body.free_days_destination ?? null,
      per_diem: body.per_diem ? { amount: String(body.per_diem.amount), currency: body.per_diem.currency } : null,
      valid_until: body.valid_until ?? null,
      notes: body.notes ?? null,
      status: priced.lines.length ? "received" : "requested",
      received_at: q.received_at ?? (priced.lines.length ? nowIso() : null),
      // Entered or corrected by a person: nothing left to check.
      needs_review: false,
      version: q.version + 1,
    });
    emitMockStreamEvent({ type: "freight_quote.updated", subject_type: q.shipment_id ? "shipment" : null, subject_id: q.shipment_id, payload: { quote_id: q.id } });
    return ok(q);
  },
  confirmQuote: (quoteId, opts) => {
    requirePermission("trade:write");
    const q = quoteOf(quoteId);
    checkQuoteVersion(q, opts.ifMatch);
    if (q.status !== "received") conflict("Only a received quote can be confirmed.", { code: "quote_not_received" });
    Object.assign(q, { needs_review: false, version: q.version + 1 });
    return ok(q);
  },
  selectQuote: (quoteId, opts) => {
    requirePermission("trade:write");
    const q = quoteOf(quoteId);
    checkQuoteVersion(q, opts.ifMatch);
    if (q.status !== "received") conflict("Only a received quote can be chosen.", { code: "quote_not_received" });
    if (q.needs_review) conflict("Check the AI-read figures before choosing this quote.", { code: "needs_review" });
    if (q.valid_until && q.valid_until < new Date().toISOString().slice(0, 10)) conflict("This quote has expired. Ask the forwarder to extend it.", { code: "expired" });
    if (q.request_approval_id && shipmentsDb().approvals.some((a) => a.id === q.request_approval_id)) conflict("This quote is already waiting in Approvals.", { code: "pending_approval" });
    const landed = q.landed ? `${q.landed.amount} ${q.landed.currency}` : "no single total";
    const approval = addApproval({ kind: "select_quote", shipment_id: q.shipment_id, subject_id: q.id, summary: `Choose ${q.provider_name ?? "the forwarder"}'s quote (landed ${landed})` });
    Object.assign(q, { request_approval_id: approval.id, version: q.version + 1 });
    return ok({ approval_id: approval.id, quote: structuredClone(q), route: "require_approval" as const });
  },
  requestBooking: (quoteId, opts) => {
    requirePermission("trade:write");
    const q = quoteOf(quoteId);
    checkQuoteVersion(q, opts.ifMatch);
    if (q.status !== "selected") conflict("Choose this quote before asking for a booking.", { code: "quote_not_selected" });
    if (q.booking_approval_id) conflict("The booking request is already drafted.", { code: "pending_approval" });
    const approval = addApproval({ kind: "request_booking", shipment_id: q.shipment_id, subject_id: q.id, summary: `Booking request to ${q.provider_name ?? "the forwarder"}` });
    Object.assign(q, { booking_approval_id: approval.id, version: q.version + 1 });
    return ok({ approval_id: approval.id, quote: structuredClone(q), route: "require_approval" as const });
  },
  requestQuotes: (body) => {
    requirePermission("trade:write");
    if (!body.lane?.origin || !body.lane?.destination) invalid([{ field: "lane", message: "Give the lane." }]);
    if (!body.equipment?.trim()) invalid([{ field: "equipment", message: "Choose the equipment." }]);
    const providers = body.provider_party_ids?.length ? body.provider_party_ids : SHIPMENT_PARTY_CHOICES.forwarders.map((f) => f.id);
    const quotes: FreightQuote[] = [];
    const skipped: { party_id: string; name: string | null; reason: string }[] = [];
    for (const pid of providers) {
      const name = partyName(pid);
      if (!name) {
        skipped.push({ party_id: pid, name: null, reason: "Not a forwarder in your workspace." });
        continue;
      }
      if (shipmentsDb().quotes.some((q) => q.shipment_id === (body.shipment_id ?? null) && q.provider_party_id === pid && q.status === "requested")) {
        skipped.push({ party_id: pid, name, reason: "A request to this forwarder is already open." });
        continue;
      }
      const approval = addApproval({ kind: "request_quotes", shipment_id: body.shipment_id ?? null, subject_id: pid, summary: `Freight quote request to ${name}` });
      const at = nowIso();
      const q: FreightQuote = { id: newId("fq"), shipment_id: body.shipment_id ?? null, provider_party_id: pid, provider_name: name, carrier_name: null, origin: body.lane.origin, destination: body.lane.destination, equipment: body.equipment, container_count: body.container_count ?? 1, transit_days: null, free_days_origin: null, free_days_destination: null, per_diem: null, valid_until: null, notes: body.cargo_ready_date ? `Cargo ready ${body.cargo_ready_date}` : null, lines: [], totals: [], by_side: { freight: [], origin: [], destination: [] }, landed: null, pricing_issues: ["no_total"], status: "requested", source: "manual", source_message_id: null, needs_review: false, confidence: null, evidence: [], received_at: null, request_approval_id: approval.id, booking_approval_id: null, created_at: at, version: 1 };
      shipmentsDb().quotes.unshift(q);
      quotes.push(q);
    }
    return ok({ quotes, skipped });
  },
  compareQuotes: (body) => {
    const quotes = shipmentsDb().quotes.filter((q) => (body.shipment_id ? q.shipment_id === body.shipment_id : true) && q.origin === body.lane.origin && q.destination === body.lane.destination && q.equipment === body.equipment && q.status !== "requested" && q.status !== "rejected");
    const assumed = body.assumed_per_diem ? { amount: String(body.assumed_per_diem.amount), currency: body.assumed_per_diem.currency } : null;
    const c = compareQuotes(quotes, { today: new Date().toISOString().slice(0, 10), assumedPerDiem: assumed });
    return ok({ ...c, origin: body.lane.origin, destination: body.lane.destination, equipment: body.equipment });
  },
  parseReply: (quoteId, messageId) => {
    requirePermission("trade:write");
    requireAi("freight_quotes");
    const q = quoteOf(quoteId);
    if (q.status !== "requested" && q.status !== "received") conflict("A chosen or booked quote can't be changed.", { code: "quote_locked" });
    const cur = q.destination.startsWith("US") ? "USD" : q.destination.startsWith("IN") ? "USD" : "EUR";
    const basis = q.equipment === "LCL" ? ("per_bl" as const) : ("per_container" as const);
    const charges = [
      { code: "OCEAN" as const, side: "freight" as const, unit_amount: q.equipment === "LCL" ? "64.00" : "410.00", currency: cur, basis, description: null },
      { code: "BAF" as const, side: "freight" as const, unit_amount: q.equipment === "LCL" ? "19.00" : "90.00", currency: cur, basis, description: null },
      { code: "THC" as const, side: "origin" as const, unit_amount: q.equipment === "LCL" ? "42.00" : "155.00", currency: cur, basis, description: null },
    ];
    const priced = priceQuote({ origin: q.origin, destination: q.destination, equipment: q.equipment, charges, container_count: q.container_count, provider_party_id: q.provider_party_id });
    Object.assign(q, { ...priced, status: "received", source: "ai", source_message_id: messageId, needs_review: true, confidence: "0.88", transit_days: q.transit_days ?? 24, free_days_destination: q.free_days_destination ?? 7, valid_until: q.valid_until ?? new Date(Date.now() + 14 * DAY).toISOString().slice(0, 10), received_at: nowIso(), evidence: charges.map((c) => ({ field: c.code, quote: `${c.code} ${c.currency} ${c.unit_amount}`, message_id: messageId })), version: q.version + 1 });
    emitMockStreamEvent({ type: "freight_quote.updated", subject_type: q.shipment_id ? "shipment" : null, subject_id: q.shipment_id, payload: { quote_id: q.id } });
    return ok(q);
  },

  /* P1 */
  split: (id, body, opts) => {
    const src = recordOf(id);
    const packed = new Set(src.containers.flatMap((c) => (c.contents ?? []).map((x) => x.shipment_line_id)));
    const issues = validateSplit(src.row, src.lines, body, packed);
    refuseGuard(src.row);
    const lineAt = (field: string) => {
      const lineId = body.lines[Number(field.split(".")[1])]?.line_id;
      return { line_id: lineId, line_no: src.lines.find((l) => l.id === lineId)?.line_no };
    };
    for (const [code, problem] of [["unknown_line", "unknown_line"], ["quantity_positive", "not_positive"], ["over_quantity", "above_line"], ["over_packages", "packages"]] as const) {
      const bad = issues.find((i) => i.code === code);
      if (bad) throw mockError(422, bad.message, { code: "split_quantity_invalid", problem, ...lineAt(bad.field) }, "Unprocessable");
    }
    const packedIssue = issues.find((i) => i.code === "line_has_contents");
    if (packedIssue) {
      const at = lineAt(packedIssue.field);
      throw mockError(409, packedIssue.message, { code: "line_packed", ...at, container_ids: src.containers.filter((c) => (c.contents ?? []).some((x) => x.shipment_line_id === at.line_id)).map((c) => c.id) }, "Conflict");
    }
    if (issues.some((i) => i.code === "everything")) throw mockError(422, issues.find((i) => i.code === "everything")!.message, { code: "split_takes_everything" }, "Unprocessable");
    if (issues.length) invalid(issues);
    const created = newRecord({ ...duplicateBody(src.row), etd: src.row.etd, eta: src.row.eta, sales_order_id: src.row.sales_order_id, lc_id: src.row.lc_id, notes: `Split from ${src.row.ref}${body.reason ? `: ${body.reason}` : ""}` } as Parameters<typeof newRecord>[0]);
    mutateShipment(id, { ifMatch: opts.ifMatch, event: "shipment.split", label: `Split into ${created.row.ref}`, payload: { into: created.row.id } }, (rec) => {
      for (const part of body.lines) {
        const i = rec.lines.findIndex((l) => l.id === part.line_id);
        const { moved, kept } = splitLine(rec.lines[i], part.quantity, part.packages_count ?? undefined);
        created.lines.push({ ...moved, id: newId("line"), shipment_id: created.row.id, line_no: created.lines.length + 1 });
        if (dec.isZero(kept.quantity)) rec.lines.splice(i, 1);
        else rec.lines[i] = kept;
      }
    });
    created.flags.cargo_category = src.flags.cargo_category;
    created.requirements = requirementsForRecord(created);
    recompute(created);
    return ok({ source: { ...structuredClone(recordOf(id).row), lines: structuredClone(recordOf(id).lines) }, created: { ...structuredClone(created.row), lines: structuredClone(created.lines) } });
  },
  merge: (body) => {
    const into = recordOf(body.into_shipment_id);
    const from = body.from_shipment_ids.map(recordOf);
    const issues = validateMerge(into.row, from.map((f) => f.row), body);
    if (issues.some((i) => i.code === "same")) invalid(issues.filter((i) => i.code === "same"));
    refuseGuard(into.row);
    for (const f of from) {
      if (f.row.status === "closed" || f.row.status === "cancelled" || f.row.tracks.ops.state !== "planning") {
        throw mockError(409, `${f.row.ref} is past planning or no longer open, so it can't be merged into another.`, { code: "merge_source_not_planning", shipment_id: f.row.id, status: f.row.status, ops_state: f.row.tracks.ops.state }, "Conflict");
      }
    }
    const fields = ([
      ["customer", (r: Shipment) => r.customer_id],
      ["consignee", (r: Shipment) => r.consignee_id ?? r.consignee_text],
      ["trade_direction", (r: Shipment) => r.trade_direction],
      ["incoterm", (r: Shipment) => r.incoterm],
    ] as const).filter(([, key]) => from.some((f) => key(f.row) !== key(into.row))).map(([name]) => name) as string[];
    const currencies = new Set([into.row, ...from.map((f) => f.row)].map((r) => r.value_currency).filter(Boolean));
    if (currencies.size > 1) fields.splice(3, 0, "currency");
    if (fields.length) throw mockError(409, `These shipments can't be merged: their ${fields.join(", ")} differ.`, { code: "merge_incompatible", fields }, "Conflict");
    if (issues.length) invalid(issues);
    checkVersion(into, body.into_version);
    mutateShipment(into.row.id, { event: "shipment.merged", label: `Merged ${from.map((f) => f.row.ref).join(", ")}`, payload: { from: body.from_shipment_ids } }, (rec) => {
      for (const f of from) for (const l of f.lines) rec.lines.push(copyLine(l, rec.row.id, rec.lines.length + 1));
    });
    for (const f of from) {
      mutateShipment(f.row.id, { event: "shipment.status_changed", label: `Merged into ${into.row.ref}`, allowClosed: true }, (rec) => {
        rec.lines = [];
        applyTrackMoves(rec, [{ track: "shipment", from_state: rec.row.status, to_state: "cancelled", source: "manual", reason: `Merged into ${into.row.ref}: ${body.reason.trim()}`, evidence: [] }]);
      });
    }
    return ok({ shipment: { ...structuredClone(recordOf(into.row.id).row), lines: structuredClone(recordOf(into.row.id).lines) }, merged: from.map((f) => ({ id: f.row.id, ref: f.row.ref })) });
  },
  duplicate: (id, body) => {
    requirePermission("trade:write");
    const src = recordOf(id);
    const created = newRecord(duplicateBody(src.row, { copy_parties: body.copy_parties, copy_route: body.copy_route, etd: body.etd ?? null }) as Parameters<typeof newRecord>[0]);
    if (body.copy_lines ?? false) {
      created.lines = src.lines.map((l, i) => ({ ...copyLine(l, created.row.id, i + 1), sales_order_line_id: null }));
      created.flags.cargo_category = src.flags.cargo_category;
      created.requirements = requirementsForRecord(created);
      recompute(created);
    }
    created.activity.unshift({ at: nowIso(), kind: "event", type: "shipment.duplicated", label: `Copied from ${src.row.ref}`, actor_type: "human", payload: { from: id } });
    return ok({ shipment: structuredClone(created.row), skipped: [] });
  },
  listTrips: (id) => ok(recordOf(id).trips),
  createTrip: (id, body) => {
    const issues = validateTrip(body, { permitRequired: recordOf(id).row.origin_country === "IN", permitLabel: "The e-way bill" });
    if (issues.length) invalid(issues);
    foreignContainers(recordOf(id), body.container_ids);
    return ok(
      mutateShipment(id, { event: "shipment.trip_added" }, (r) => {
        const at = nowIso();
        const trip: InlandTrip = {
          id: newId("trip"),
          shipment_id: id,
          leg: body.leg,
          distance_km: body.distance_km ?? null,
          to_postal_code: body.to_postal_code ?? null,
          to_region: body.to_region ?? null,
          transporter_party_id: body.transporter_party_id ?? null,
          transporter_name: body.transporter_name ?? null,
          vehicle_number: body.vehicle_number ?? null,
          driver_name: body.driver_name ?? null,
          driver_phone: body.driver_phone ?? null,
          consignment_note_no: body.consignment_note_no ?? null,
          transport_permit_no: body.transport_permit_no ?? null,
          transport_permit_valid_until: body.transport_permit_valid_until ?? null,
          container_ids: body.container_ids ?? [],
          from_place: body.from_place,
          to_place: body.to_place,
          planned_departure_at: body.planned_departure_at ?? null,
          departed_at: null,
          arrived_at: null,
          status: "planned",
          notes: body.notes ?? null,
          version: 1,
          created_at: at,
          updated_at: at,
        };
        r.trips.push(trip);
        return structuredClone(trip);
      }),
    );
  },
  updateTrip: (id, tripId, body, opts) => {
    const r = recordOf(id);
    const trip = r.trips.find((t) => t.id === tripId) ?? mockNotFound("Inland trip");
    // Status before version, as the backend does; only a status in the request is a move, and the same status on a
    // trip that can still move is a no-op (a final trip refuses any status).
    const final = trip.status === "delivered" || trip.status === "cancelled";
    if (body.status && (body.status !== trip.status || final) && !(body.status !== trip.status && canMoveTrip(trip.status, body.status))) {
      conflict(`A ${trip.status.replace("_", " ")} trip can't move to ${body.status.replace("_", " ")}.`, { code: "trip_transition_invalid" });
    }
    if (opts.ifMatch && versionOf(opts.ifMatch) !== trip.version) throw mockError(412, "Someone changed this trip after you loaded it.", { current_version: trip.version }, "The record changed since you loaded it");
    const next = { ...trip, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) } as InlandTrip;
    if (body.status === "cancelled" && trip.status !== "cancelled" && !next.notes?.trim()) {
      throw mockError(422, "Say why this trip is cancelled.", { code: "trip_cancel_reason_missing" }, "Unprocessable");
    }
    if (body.status === "dispatched" && !next.departed_at) next.departed_at = nowIso();
    if (body.status === "delivered" && !next.arrived_at) next.arrived_at = nowIso();
    const issues = validateTrip(next, { permitRequired: r.row.origin_country === "IN", permitLabel: "The e-way bill" });
    if (issues.length) invalid(issues);
    foreignContainers(r, body.container_ids);
    return ok(
      mutateShipment(id, { event: "shipment.trip_updated", payload: { trip_id: tripId } }, (rec) => {
        const saved = { ...next, version: trip.version + 1, updated_at: nowIso() };
        rec.trips = rec.trips.map((t) => (t.id === tripId ? saved : t));
        return structuredClone(saved);
      }),
    );
  },
  listShareLinks: (id) => ok(shipmentsDb().share_links.filter((l) => l.subject_id === recordOf(id).row.id)),
  createShareLink: (body) => {
    requirePermission("trade:write");
    const r = recordOf(body.subject_id);
    const issues = validateShareLink(body);
    if (issues.length) invalid(issues);
    if (body.show_amounts && !actorCan("finance:read")) throw mockError(403, "Your role can't share amounts.", { code: "costs_hidden" }, "Forbidden");
    const token = newId("share").replace(/-/g, "").slice(0, 20);
    const link: ShareLink = { id: newId("share"), subject_type: "shipment", subject_id: r.row.id, scope: body.scope, document_ids: body.document_ids ?? [], show_amounts: !!body.show_amounts, url: `https://share.eximflow.example/s/${token}`, token_hint: `${token.slice(0, 4)}…${token.slice(-4)}`, label: body.label ?? null, expires_at: body.expires_at, revoked_at: null, created_at: nowIso(), created_by: mockActor().userId, view_count: 0 };
    shipmentsDb().share_links.unshift(link);
    r.activity.unshift({ at: link.created_at, kind: "event", type: "shipment.share_link_created", label: "Share link created", actor_type: "human", payload: { expires_at: link.expires_at } });
    emitMockStreamEvent({ type: "shipment.share_link_created", subject_type: "shipment", subject_id: r.row.id });
    return ok(link);
  },
  revokeShareLink: (linkId) => {
    requirePermission("trade:write");
    const link = shipmentsDb().share_links.find((l) => l.id === linkId) ?? mockNotFound("Share link");
    if (link.revoked_at) conflict("This link is already revoked.", { code: "already_revoked" });
    link.revoked_at = nowIso();
    emitMockStreamEvent({ type: "shipment.share_link_revoked", subject_type: "shipment", subject_id: link.subject_id });
    return ok(undefined);
  },
  costs: (id) => {
    const r = recordOf(id);
    const visible = actorCan("finance:read");
    const RATES: Record<string, string> = { INR: "1", USD: "83.33", EUR: "90.12", GBP: "105.40", JPY: "0.5600" };
    const vc = r.row.value_currency;
    const base = "INR";
    // Totals in the base currency; an amount in another currency without a rate is left out and flagged.
    let unconverted = false;
    const inBase = (m: { amount: string; currency: string } | null, rate: string | null): string | null => {
      if (!m) return null;
      if (m.currency === base) return m.amount;
      if (!rate) {
        unconverted = true;
        return null;
      }
      return dec.mul(m.amount, rate);
    };
    const sum = (pick: "costed" | "actual") => dec.roundMoney(dec.sum(r.costs.map((c) => inBase(c[pick], c.fx_rate)).filter((v): v is string => v !== null)), base);
    const totals = visible ? { costed_base: sum("costed"), actual_base: sum("actual") } : { costed_base: null, actual_base: null };
    return ok({
      shipment_id: id,
      visible,
      base_currency: base,
      value_fx_rate: visible && vc ? (RATES[vc] ?? null) : null,
      totals,
      unconverted: visible && unconverted,
      items: r.costs.map((c) => (visible ? c : { ...c, costed: null, actual: null, fx_rate: null })),
    });
  },

  /* related reads */
  customsDeclarations: (id) => owned("list_customs_declarations", { query: { shipment_id: id } }, () => ({ items: related().declarations.filter((d) => d.shipment_id === recordOf(id).row.id), next_cursor: null })),
  customsJob: (id) =>
    owned<CustomsJob>("get_customs_job", { path: { shipment_id: id } }, () => {
      const r = recordOf(id);
      return related().customs_jobs.find((j) => j.shipment_id === id) ?? { id: null, shipment_id: id, exists: false, costs_visible: true, broker_id: r.row.cha_id ?? null, broker_name: partyName(r.row.cha_id), broker_job_ref: null, charges: [], charge_totals: [], checklist_status: null, checklists: [], declarations: [], documents_sent: [], notes: null, created_at: null, updated_at: null, version: 0 };
    }),
  invoices: (id) =>
    owned<RelatedPage<Invoice>>("list_invoices", { query: { shipment_id: id } }, () => {
      recordOf(id);
      const visible = actorCan("finance:read");
      const items = related()
        .invoices.filter((i) => i.shipment_id === id)
        .map((i) => (visible ? i : { ...i, amounts_visible: false, total_amount: null, settled_amount: null, outstanding_amount: null }));
      return { items, next_cursor: null };
    }),
  realisations: (id) =>
    owned("list_realisations", { query: { shipment_id: id } }, () => {
      recordOf(id);
      const visible = actorCan("finance:read");
      return { items: related().realisations.filter((x) => x.shipment_id === id).map((x) => (visible ? x : { ...x, amounts_visible: false, amount: null })), next_cursor: null };
    }),
  incentives: (id) =>
    owned("list_incentives", { query: { shipment_id: id } }, () => {
      recordOf(id);
      const visible = actorCan("finance:read");
      return { items: related().incentives.filter((x) => x.shipment_id === id).map((x) => (visible ? x : { ...x, amounts_visible: false, expected_amount: null, claimed_amount: null, received_amount: null })), next_cursor: null };
    }),
  documents: (id) => owned("list_documents", { query: { shipment_id: id } }, () => ({ items: related().documents.filter((d) => d.shipment_id === recordOf(id).row.id && !d.archived_at), next_cursor: null })),
};

/* ---------------- helpers ---------------- */

const TASK_STATUS_LABEL: Record<Task["status"], string> = { open: "Open", in_progress: "In progress", waiting_external: "Waiting on someone outside", blocked: "Blocked", done: "Done", cancelled: "Cancelled" };

function makeTask(shipmentId: string, body: { title: string; detail?: string | null; due_at?: string | null; priority?: Task["priority"] | null; assignee_user_id?: string | null; checklist?: string[]; remind_at?: string | null; about_type?: string | null; about_id?: string | null }, source: Task["source"]): Task {
  const r = recordOf(shipmentId);
  const at = nowIso();
  const id = newId("task");
  return {
    id,
    subject_type: "shipment",
    subject_id: shipmentId,
    subject: { id: shipmentId, type: "shipment", label: r.row.ref, type_label: "Shipment" },
    about_type: body.about_type ?? null,
    about_id: body.about_id ?? null,
    title: body.title.trim(),
    detail: body.detail ?? null,
    status: "open",
    status_label: "Open",
    priority: body.priority ?? "normal",
    source,
    assignee_type: "human",
    assignee_user_id: body.assignee_user_id ?? r.row.owner_user_id,
    due_at: body.due_at ?? null,
    remind_at: body.remind_at ?? null,
    overdue: !!body.due_at && Date.parse(body.due_at) < Date.now(),
    completed_at: null,
    checklist: (body.checklist ?? []).map((label, i) => ({ id: newId("chk"), label, position: i, done: false, done_at: null, done_by: null })),
    checklist_done: 0,
    checklist_total: body.checklist?.length ?? 0,
    created_at: at,
    created_by: mockActor().userId,
    archived_at: null,
    version: 1,
  };
}

/** Coerce number inputs to the API's decimal strings. */
function normalizeLine(l: Record<string, unknown>): ShipmentLine {
  const out = { ...l } as Record<string, unknown>;
  for (const k of ["quantity", "net_weight", "gross_weight", "volume", "value_amount"]) if (typeof out[k] === "number") out[k] = String(out[k]);
  if (out.tax_rate_pct !== undefined && out.tax_rate_pct !== null) out.tax_rate_pct = dec.round(out.tax_rate_pct as string | number, 4);
  for (const k of ["tax_rate_pct", "hs_code", "marks_and_numbers", "origin_country", "package_type", "packages_count", "product_id", "sales_order_line_id", "value_amount", "value_currency", "volume", "volume_unit", "weight_unit", "net_weight", "gross_weight"]) if (out[k] === undefined) out[k] = null;
  return out as unknown as ShipmentLine;
}

export { cargoTotals, rowOf, summaryOf, defaultEquipment, DOCUMENT_TYPES };
export type { PageOpts };
