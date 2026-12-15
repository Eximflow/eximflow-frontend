/**
 * Quotations in mock mode, with the backend's rules (quotation_service.py, cost_sheet_service.py,
 * ADRs 0023/0024/0086–0089): only drafts change; sending needs complete pricing, a named place, a
 * future validity date and a cleared margin; revising supersedes; accepting creates the sales order
 * (and optionally the PI); archiving a draft revision brings back the one it superseded.
 */
import { outOfDateDocumentIds, type StaleSource } from "@/lib/api/documents/mock-out-of-date";
import { rememberSalesOutboxItem } from "@/lib/api/sales/outbox";
import { defineMockOp, hasMockOp } from "@/lib/api/core/ops";
import { ROLE_PERMISSIONS } from "@/lib/permissions-map";
import { dec, sum, type Dec } from "@/lib/api/sales/decimal";
import { mocked, switchable } from "@/lib/api/sales/adapter";
import { registerSalesStream, withEvents } from "@/lib/api/sales/stream";
import { applyLadder, calculateCosting, type CostingResultRead } from "@/lib/api/sales/costing";
import { chargeRules } from "@/lib/api/sales/incoterms";
import { roundMoney } from "@/lib/api/sales/pricing";
import { customerById, productById, USD_PER } from "@/lib/api/sales/fixtures/directory";
import {
  addDaysIso,
  board,
  customerName,
  marginGate,
  matchesText,
  newId,
  nowIso,
  page,
  QUOTATION_LIVE_STATUSES,
  quotationDetail,
  quotationRow,
  salesDb,
  salesOrderDetail,
  todayIso,
} from "@/lib/api/sales/mock/db";
import { badRequest, checkVersion, conflict, ensureLive, ensureNoDependents, forbidden, guarded, notFound, requireIfMatch, unprocessable } from "@/lib/api/sales/mock/errors";
import { decText } from "@/lib/api/sales/mock/priced";
import {
  advanceRequirement,
  applyAdvance,
  buildQuotationLines,
  checkLineCurrency,
  DEFAULT_VALIDITY_DAYS,
  ensureCustomer,
  ensureNamedPlace,
  ensureNotTerminal,
  ensureProducts,
  ensureSuppliers,
  insertQuotation,
  issueProforma,
  repriceQuotation,
  requireQuotation,
  requireRequirement,
  salesOrderFromQuotation,
} from "@/lib/api/sales/mock/records";
import { missingText } from "@/lib/api/sales/pricing";
import {
  MARGIN_STATUSES,
  QUOTATION_EDITABLE,
  QUOTATION_TRANSITIONS,
  REVISABLE,
  statusLabel,
  transitionRefusal,
  type QuotationStatus,
} from "@/lib/api/sales/states";
import type {
  AcceptResult,
  CostSheet,
  CostSheetPut,
  MarginApprovalRequest,
  PriceLookup,
  Quotation,
  QuotationAccept,
  QuotationCreate,
  QuotationResponse,
  QuotationResponseCreate,
  QuotationUpdate,
  QuotationVersions,
} from "@/lib/api/sales/types";
import type { IncentiveLineRate, IncentiveRatesPreview, OutboundMessage, PriceLookupQuery, QuotationsApi, SendMessageInput } from "./api";
import { quotationsHttp } from "./http";

const W = (v: number | undefined) => (v === undefined ? undefined : `W/"${v}"`);

function filtered(q: { status?: readonly QuotationStatus[] | null; customer_id?: string | null; requirement_id?: string | null; q?: string | null }): Quotation[] {
  // Superseded revisions stay out of lists and sums unless asked for.
  const statuses = q.status?.length ? q.status : QUOTATION_LIVE_STATUSES;
  return salesDb()
    .quotations.list({
      filter: (x) =>
        statuses.includes(x.status) &&
        (!q.customer_id || x.customer_id === q.customer_id) &&
        (!q.requirement_id || x.requirement_id === q.requirement_id) &&
        matchesText(q.q, x.ref, customerName(x.customer_id), x.notes, ...x.lines.map((l) => l.description)),
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/* ------------------------------------------------------------------ writes */

function headerFrom(body: QuotationUpdate | QuotationCreate): Partial<Quotation> {
  const out: Partial<Quotation> = {};
  const money = ["freight_amount", "insurance_amount", "insurance_rate_pct", "insurance_cover_pct", "discount_pct", "discount_amount"] as const;
  for (const [k, v] of Object.entries(body)) {
    if (v === undefined || k === "lines") continue;
    (out as Record<string, unknown>)[k] = (money as readonly string[]).includes(k) ? (k === "insurance_cover_pct" ? (decText(v as string) ?? "110") : decText(v as string)) : v;
  }
  return out;
}

function create(body: QuotationCreate): Quotation {
  ensureCustomer(body.customer_id);
  if (body.requirement_id) ensureLive(requireRequirement(body.requirement_id));
  ensureProducts(body.lines.map((l) => l.product_id));
  ensureSuppliers(body.lines.map((l) => l.supplier_id));
  checkLineCurrency(body.currency, body.lines);
  const header = headerFrom(body);
  if (!header.payment_terms && !header.payment_term_id) header.payment_terms = customerById(body.customer_id)?.payment_terms ?? null;
  return insertQuotation({ ...header, customer_id: body.customer_id, currency: body.currency, valid_until: body.valid_until ?? addDaysIso(DEFAULT_VALIDITY_DAYS) }, buildQuotationLines(body.lines));
}

function update(id: string, body: QuotationUpdate, ifMatch: string | undefined): Quotation {
  const d = salesDb();
  const q = requireQuotation(id);
  ensureLive(q);
  requireIfMatch(ifMatch);
  checkVersion(q.version, ifMatch);
  ensureNotTerminal("quotation", q.status, QUOTATION_EDITABLE);
  if (body.customer_id) ensureCustomer(body.customer_id);
  const next: Quotation = { ...q, ...headerFrom(body) };
  if (body.lines) {
    ensureProducts(body.lines.map((l) => l.product_id));
    ensureSuppliers(body.lines.map((l) => l.supplier_id));
    checkLineCurrency(next.currency, body.lines);
    next.lines = buildQuotationLines(body.lines);
  }
  const priced = repriceQuotation(next);
  return d.quotations.update(id, priced);
}

function ensureMarginCleared(q: Quotation): void {
  const floor = salesDb().settings.marginFloorPct;
  const gate = marginGate(q, floor);
  if (!gate.required) return;
  throw conflict(`The margin of ${dec(q.margin_pct as string).toString()}% is below the workspace floor of ${dec(floor as string).toString()}%. Ask an approver to approve it first.`, {
    code: "below_margin_floor",
    margin_pct: q.margin_pct,
    floor_pct: floor,
    approval_status: q.margin_approval?.status ?? null,
  });
}

/** The checks before a price leaves the company. */
function sendChecks(q: Quotation): void {
  if (q.pricing_status !== "complete") {
    throw conflict(`Finish the pricing before sending. Still missing: ${missingText(q.pricing_missing)}.`, { missing: q.pricing_missing });
  }
  ensureNamedPlace(q.incoterm, q.incoterm_place);
  if (!q.valid_until) throw conflict("Set how long the quotation is valid before sending it.");
  if (q.valid_until < todayIso()) throw conflict("The validity date has already passed. Choose a later date.");
  ensureMarginCleared(q);
}

function transition(id: string, to: QuotationStatus, reason: string | null | undefined, ifMatch?: string): Quotation {
  if (to === "rejected") {
    if (!reason) throw conflict("Give a reason.", { to: "rejected" });
    return reject(id, reason, ifMatch);
  }
  if (to === "accepted") throw conflict("Use Accept to do that.");
  if (to === "superseded") throw conflict("Use Revise to do that.");
  const d = salesDb();
  const q = requireQuotation(id);
  ensureLive(q);
  checkVersion(q.version, ifMatch);
  const refusal = transitionRefusal("quotation", QUOTATION_TRANSITIONS, q.status, to, reason);
  if (refusal) throw conflict(refusal.message, { from: q.status, to });
  if (to === "sent") {
    sendChecks(q);
    const now = nowIso();
    const saved = d.quotations.update(id, {
      status: "sent",
      sent_at: now,
      document: q.document ?? {
        generated_document_id: newId(),
        document_id: newId(),
        document_type_code: "QUOTATION",
        doc_number: `${q.ref} r${q.revision}`,
        document_version: 1,
        status: "issued",
        created_at: now,
      },
    });
    advanceRequirement(q.requirement_id, "quoted");
    return saved;
  }
  return d.quotations.update(id, { status: to });
}

function reject(id: string, reason: string, ifMatch?: string): Quotation {
  const q = requireQuotation(id);
  ensureLive(q);
  checkVersion(q.version, ifMatch);
  const refusal = transitionRefusal("quotation", QUOTATION_TRANSITIONS, q.status, "rejected", reason);
  if (refusal) throw conflict(refusal.message, { from: q.status, to: "rejected" });
  return salesDb().quotations.update(id, { status: "rejected", decided_at: nowIso(), decision_reason: reason });
}

/**
 * Contacts the workspace has written to, per mock database (a reset starts a fresh one). As the messages mock
 * (`written_before`), a contact is known once a message to them was queued; the backend counts only items that were
 * SENT (`contacts_already_sent_to`), which the mock approximates by forgetting contacts when the message is undone.
 */
const writtenTo = new WeakMap<object, Map<string, string[]>>();
const writtenMap = (): Map<string, string[]> => {
  const d = salesDb();
  let m = writtenTo.get(d);
  if (!m) writtenTo.set(d, (m = new Map()));
  return m;
};
const isKnown = (cid: string): boolean => [...writtenMap().values()].some((ids) => ids.includes(cid));

/** Undo of a quotation message: its contacts are first contacts again (an undone message was never sent). */
export function forgetQueuedContacts(outboxItemId: string): void {
  writtenMap().delete(outboxItemId);
}

function send(id: string, version: number, message: SendMessageInput | null, documentsStaleSource: StaleSource): { quotation: Quotation; message: OutboundMessage | null } {
  const d = salesDb();
  const current = requireQuotation(id);
  if (message && !message.contact_ids.length) throw unprocessable("Choose who receives it.", "no_recipients");
  if (message && !message.confirm_first_contact) {
    // As the backend (`record_person_send`): a first message to a contact needs confirming, and a refusal leaves the quotation as it was.
    const buyer = customerById(current.customer_id);
    const name = (cid: string) => (buyer?.contact.id === cid ? buyer.contact.name : null);
    const newcomers = message.contact_ids.filter((cid) => !isKnown(cid));
    if (newcomers.length) {
      throw conflict(`This is the first message to ${newcomers.map((cid) => name(cid) ?? "this contact").join(", ")}. Confirm that you want to write to them.`, {
        code: "first_contact_unconfirmed",
        contacts: newcomers.map((cid) => ({ id: cid, name: name(cid) })),
      });
    }
  }
  const q = transition(id, "sent", null, W(version));
  if (!message) return { quotation: q, message: null };
  const customer = customerById(q.customer_id);
  const now = new Date();
  const outboxId = rememberSalesOutboxItem(newId());
  writtenMap().set(outboxId, [...message.contact_ids]);
  // #551: what the backend flags at send time (issued, current and out of date; merged set files expand to their items).
  const attached = message.document_ids ?? (q.document ? [q.document.document_id] : []);
  const staleIds = outOfDateDocumentIds(attached, documentsStaleSource);
  const out: OutboundMessage = {
    id: newId(),
    approval_id: newId(),
    outbox_item_id: outboxId,
    status: "scheduled",
    status_label: "Sending",
    channel: message.channel,
    party_id: q.customer_id,
    party_name: customer?.name ?? null,
    contacts: message.contact_ids.map((cid) => ({ id: cid, name: customer?.contact.id === cid ? customer.contact.name : null })),
    subject_type: "quotation",
    subject_id: q.id,
    subject: message.subject ?? `Quotation ${q.ref}`,
    body: message.body ?? "",
    attachments: attached.map((docId) => ({ document_id: docId, document_type_code: "QUOTATION", filename: `${q.ref}-r${q.revision}.pdf`, out_of_date: staleIds.includes(docId) })),
    template_id: message.template_id ?? null,
    whatsapp_template_name: null,
    thread_id: null,
    send_at: message.send_at ?? null,
    sent_at: null,
    sent_by: d.settings.me,
    undo_until: new Date(now.getTime() + 60_000).toISOString(),
    error: null,
    created_at: now.toISOString(),
  };
  d.interactions.unshift({
    id: newId(),
    subject_type: "quotation",
    subject_id: q.id,
    kind: message.channel,
    kind_label: message.channel === "email" ? "Email" : "WhatsApp",
    direction: "outbound",
    summary: `Sent ${q.ref} r${q.revision} to ${customer?.contact.name ?? "the buyer"}`,
    outcome: null,
    next_step: "Follow up on the quotation",
    next_step_at: new Date(now.getTime() + 3 * 86_400_000).toISOString(),
    occurred_at: now.toISOString(),
    duration_minutes: null,
    contact_id: message.contact_ids[0] ?? null,
    created_at: now.toISOString(),
    created_by: d.settings.me,
    version: 1,
  });
  return { quotation: q, message: out };
}

function revise(id: string, body: { reason?: string | null; response_id?: string | null } | null | undefined, ifMatch?: string): Quotation {
  const d = salesDb();
  const old = requireQuotation(id);
  ensureLive(old);
  checkVersion(old.version, ifMatch);
  if (!REVISABLE.has(old.status)) throw conflict("Only a sent, rejected or expired quotation can be revised.", { status: old.status });
  const revision = Math.max(...d.quotations.list({ includeArchived: true, filter: (x) => x.ref === old.ref }).map((x) => x.revision)) + 1;
  let lines = old.lines.map((l) => ({ ...l, id: newId() }));
  if (body?.response_id) {
    const response = (d.responses.get(old.id) ?? []).find((r) => r.id === body.response_id);
    if (!response) throw notFound("That buyer response isn't on this quotation.");
    lines = lines.map((l) => {
      const a = response.lines.find((x) => x.line_no === l.line_no && x.decision === "counter");
      if (!a) return l;
      return { ...l, unit_price: a.counter_unit_price ?? l.unit_price, quantity: a.counter_quantity ?? l.quantity, price_source: "manual" as const, price_source_ref: `Buyer's counter-offer on ${old.ref}` };
    });
  }
  const created = insertQuotation(
    {
      ref: old.ref,
      revision,
      status: "draft",
      supersedes_id: old.id,
      requirement_id: old.requirement_id,
      customer_id: old.customer_id,
      trade_direction: old.trade_direction,
      currency: old.currency,
      incoterm: old.incoterm,
      incoterm_place: old.incoterm_place,
      payment_terms: old.payment_terms,
      payment_term_id: old.payment_term_id,
      payment_term_snapshot: old.payment_term_snapshot,
      notes: old.notes,
      freight_amount: old.freight_amount,
      insurance_amount: old.insurance_amount,
      insurance_rate_pct: old.insurance_rate_pct,
      insurance_cover_pct: old.insurance_cover_pct,
      discount_pct: old.discount_pct,
      discount_amount: old.discount_amount,
      valid_until: addDaysIso(DEFAULT_VALIDITY_DAYS),
      revision_reason: body?.reason ?? null,
    },
    lines,
  );
  d.quotations.update(old.id, { status: "superseded" });
  return created;
}

function accept(id: string, body: QuotationAccept | null | undefined, ifMatch?: string): AcceptResult {
  const d = salesDb();
  const q = requireQuotation(id);
  ensureLive(q);
  checkVersion(q.version, ifMatch);
  const refusal = transitionRefusal("quotation", QUOTATION_TRANSITIONS, q.status, "accepted");
  if (refusal) throw conflict(refusal.message, { from: q.status, to: "accepted" });
  if (q.valid_until && q.valid_until < todayIso()) throw conflict(`This quotation expired on ${q.valid_until}. Revise it before accepting.`);
  ensureMarginCleared(q);
  const unmatched = q.lines.filter((l) => !l.product_id).map((l) => l.line_no);
  if (unmatched.length) throw conflict("Match every line to a product before accepting.", { lines: unmatched });
  if (body?.advance_pct !== undefined && body?.advance_pct !== null && body?.advance_amount !== undefined && body?.advance_amount !== null) {
    throw unprocessable("Give the advance as a percentage or an amount, not both.", "advance_both");
  }
  let so = salesOrderFromQuotation(q);
  const withTerms = applyAdvance(
    {
      ...so,
      customer_po_number: body?.customer_po_number ?? null,
      customer_po_date: body?.customer_po_date ?? null,
      payment_method: body?.payment_method ?? null,
      latest_ship_date: body?.latest_ship_date ?? null,
    },
    decText(body?.advance_pct),
    decText(body?.advance_amount),
  );
  so = d.salesOrders.update(so.id, withTerms);
  if (body?.issue_pi) so = issueProforma(so, null);
  const accepted = d.quotations.update(id, { status: "accepted", decided_at: nowIso(), sales_order_id: so.id });
  advanceRequirement(q.requirement_id, "won");
  return { quotation: quotationRow(accepted), sales_order: salesOrderDetail(so) };
}

function archive(id: string, ifMatch: string | undefined): void {
  const d = salesDb();
  const q = requireQuotation(id);
  ensureLive(q);
  if (q.status !== "draft") throw conflict("Only a draft quotation can be archived. Cancel it instead, with a reason.", { code: "not_a_draft", status: q.status });
  ensureNoDependents([{ subject_type: "sales_order", label: "Sales orders", refs: d.salesOrders.list({ filter: (s) => s.quotation_id === id }).map((s) => s.ref) }]);
  requireIfMatch(ifMatch);
  checkVersion(q.version, ifMatch);
  d.quotations.archive(id);
  if (q.supersedes_id && d.quotations.has(q.supersedes_id)) {
    // Undo the revision: the superseded quotation comes back as rejected, expired or sent.
    const prev = d.quotations.get(q.supersedes_id);
    if (prev.status === "superseded" && !prev.archived_at) {
      const to: QuotationStatus = prev.decided_at && prev.decision_reason ? "rejected" : prev.valid_until && prev.valid_until < todayIso() ? "expired" : "sent";
      d.quotations.update(prev.id, { status: to });
    }
  }
}

function restore(id: string): Quotation {
  const d = salesDb();
  const q = requireQuotation(id);
  if (!q.archived_at) throw badRequest("This record isn't archived.");
  let prevId: string | null = null;
  if (q.supersedes_id && d.quotations.has(q.supersedes_id)) {
    const prev = d.quotations.get(q.supersedes_id);
    const newest = Math.max(0, ...d.quotations.list({ filter: (x) => x.ref === q.ref }).map((x) => x.revision));
    if (!REVISABLE.has(prev.status) || newest !== prev.revision) {
      throw conflict("The quotation moved on since this revision was archived. Revise the latest one instead.", { code: "revision_moved_on", status: prev.status });
    }
    prevId = prev.id;
  }
  const restored = d.quotations.restore(id);
  if (prevId) d.quotations.update(prevId, { status: "superseded" });
  return restored;
}

function versions(id: string): QuotationVersions {
  const d = salesDb();
  const q = requireQuotation(id);
  const visible = d.settings.costsVisible;
  const rows = d.quotations.list({ includeArchived: true, filter: (x) => x.ref === q.ref }).sort((a, b) => a.revision - b.revision);
  return {
    ref: q.ref,
    versions: rows.map((r) => ({
      id: r.id,
      revision: r.revision,
      status: r.status,
      status_label: statusLabel(r.status),
      revision_reason: r.revision_reason ?? null,
      supersedes_id: r.supersedes_id,
      valid_until: r.valid_until,
      sent_at: r.sent_at,
      decided_at: r.decided_at,
      decision_reason: r.decision_reason,
      currency: r.currency,
      total_amount: r.total_amount,
      costs_visible: visible,
      margin_pct: visible ? (r.margin_pct ?? null) : null,
      line_count: r.lines.length,
      archived_at: r.archived_at ?? null,
      created_at: r.created_at,
      created_by: d.createdBy.get(r.id) ?? null,
      requested: r.id === q.id,
    })),
  };
}

/* ------------------------------------------------------------------ margin approval (QUO-07) */

function decideMargin(id: string, body: MarginApprovalRequest, ifMatch?: string): Quotation {
  const d = salesDb();
  const perms = ROLE_PERMISSIONS[d.settings.role];
  const q = requireQuotation(id);
  ensureLive(q);
  checkVersion(q.version, ifMatch);
  if (!MARGIN_STATUSES.has(q.status)) throw conflict("Margin approval applies to draft and sent quotations only.", { code: "margin_status", status: q.status });
  const gate = marginGate(q, d.settings.marginFloorPct);
  const ensureBelow = () => {
    if (q.margin_pct === null || q.margin_pct === undefined) throw conflict("Add a cost to every line so the margin can be checked.", { code: "margin_unknown" });
    if (!gate.belowFloor) throw conflict("This quotation's margin isn't below the floor; no approval is needed.", { code: "margin_not_below_floor" });
  };
  let approvedPct: string | null = null;
  if (body.decision === "requested") {
    if (!perms.includes("trade:write")) throw forbidden("Your role can't approve margins.");
    ensureBelow();
    if (!gate.required) throw conflict("This margin is already approved.", { code: "margin_already" });
  } else {
    if (!perms.includes("approvals:decide")) throw forbidden("Your role can't approve margins.");
    if (body.decision === "rejected") {
      if (q.margin_approval?.status !== "requested") throw conflict("Request the approval before deciding on it.", { code: "margin_not_requested" });
    } else {
      ensureBelow();
      if (!gate.required) throw conflict("This margin is already approved.", { code: "margin_already" });
    }
    if (d.settings.role !== "owner") {
      const requester = q.margin_approval?.status === "requested" ? q.margin_approval.by : null;
      if (d.settings.me === d.createdBy.get(q.id) || d.settings.me === requester) {
        throw forbidden("Someone other than the person who prepared or requested it must approve.", "margin_self");
      }
      const limit = d.settings.approvalLimit;
      if (!limit) throw forbidden("Your role has no approval limit. Ask an owner or set limits in Settings.", "margin_no_limit");
      const total = q.currency === limit.currency ? dec(q.total_amount as string) : roundMoney(dec(q.total_amount as string).mul(USD_PER[q.currency] ?? "1").div(USD_PER[limit.currency] ?? "1"), limit.currency);
      if (total.gt(limit.amount)) throw forbidden(`This quotation (${q.currency} ${q.total_amount}) is above your approval limit (${limit.currency} ${limit.amount}).`, "above_approval_limit");
    }
    if (body.decision === "approved") approvedPct = q.margin_pct ?? null;
  }
  const labels = { requested: "Approval requested", approved: "Approved", rejected: "Rejected" } as const;
  return d.quotations.update(id, {
    margin_approval: {
      status: body.decision,
      label: labels[body.decision],
      approved_margin_pct: approvedPct,
      note: body.note ?? null,
      by: d.settings.me,
      at: nowIso(),
      floor_pct: d.settings.marginFloorPct,
      below_floor: gate.belowFloor,
      required: gate.required,
    },
    margin_approval_status: body.decision,
  });
}

/* ------------------------------------------------------------------ buyer responses (QUO-08) */

const DECISION_LABELS = { accepted: "Accepted", rejected: "Rejected", counter: "Counter-offer" } as const;
const OUTCOME_LABELS = { accepted: "Accepted", rejected: "Rejected", countered: "Counter-offer", mixed: "Mixed" } as const;

export function responseOutcome(decisions: readonly ("accepted" | "rejected" | "counter")[]): "accepted" | "rejected" | "countered" | "mixed" {
  const kinds = new Set(decisions);
  if (kinds.size === 1 && kinds.has("accepted")) return "accepted";
  if (kinds.size === 1 && kinds.has("rejected")) return "rejected";
  if (kinds.has("counter") && !kinds.has("accepted")) return "countered";
  return "mixed";
}

function recordResponse(id: string, body: QuotationResponseCreate): QuotationResponse {
  const d = salesDb();
  const q = requireQuotation(id);
  ensureLive(q);
  if (q.status !== "sent") throw conflict("Record a buyer's response on a sent quotation.", { code: "response_needs_sent", status: q.status });
  const seen = new Set<string>();
  for (const a of body.lines) {
    if (seen.has(a.line_id)) throw unprocessable("Answer each quotation line at most once.", "response_lines");
    seen.add(a.line_id);
    if (!q.lines.some((l) => l.id === a.line_id)) throw unprocessable(`Line ${a.line_id} isn't on this quotation.`, "response_line_unknown");
    const hasCounter = (a.counter_unit_price ?? null) !== null || (a.counter_quantity ?? null) !== null;
    if (a.decision === "counter" && !hasCounter) throw unprocessable("A counter-offer needs a price or a quantity.", "response_counter_needs");
    if (a.decision !== "counter" && hasCounter) throw unprocessable("Only a counter-offer carries a price or quantity.", "response_counter_only");
  }
  const outcome = responseOutcome(body.lines.map((l) => l.decision));
  const now = nowIso();
  const lineNo = (lid: string) => q.lines.find((l) => l.id === lid)!.line_no;
  const response: QuotationResponse = {
    id: newId(),
    quotation_id: id,
    outcome,
    outcome_label: OUTCOME_LABELS[outcome],
    channel: body.channel ?? null,
    received_at: body.received_at ?? now,
    created_at: now,
    created_by: d.settings.me,
    note: body.note ?? null,
    lines: [...body.lines]
      .sort((a, b) => lineNo(a.line_id) - lineNo(b.line_id))
      .map((a) => ({
        line_id: a.line_id,
        line_no: lineNo(a.line_id),
        decision: a.decision,
        decision_label: DECISION_LABELS[a.decision],
        counter_unit_price: decText(a.counter_unit_price),
        counter_quantity: decText(a.counter_quantity),
        note: a.note ?? null,
      })),
  };
  d.responses.set(id, [...(d.responses.get(id) ?? []), response]);
  return response;
}

/* ------------------------------------------------------------------ cost sheet (QUO-03) */

const INCENTIVES = [
  { code: "RODTEP", name: "RoDTEP" },
  { code: "DBK", name: "Duty drawback" },
];

/** The programmes the mock pack has dated rate data for (DBK has none: `incentive_pack_no_data`). */
const PACK_RATE_PROGRAMMES = [{ code: "RODTEP", name: "RoDTEP" }];

const RATE_STATUS_LABELS: Record<string, string> = {
  applied: "Applied",
  unverified: "Not applied: the rate still has to be confirmed against its source",
  no_code: "Not applied: the product has no export code for your country",
  no_rate: "Not applied: no rate in force for this code, date and destination",
};

/**
 * The pack's rate per quotation line, by line number (ADR 0138): 1 is an unchecked rate, 2 an applied rate with a
 * cap, 3 and on have no export code. `confirm` marks the unchecked row as confirmed, as a saved result does.
 */
function mockLineRates(q: Quotation, confirmed: ReadonlySet<string>): IncentiveLineRate[] {
  const source = "https://www.dgft.gov.in/";
  return PACK_RATE_PROGRAMMES.flatMap((p) =>
    q.lines.map((l): IncentiveLineRate => {
      const base = { programme: p.code, ref: l.id, line_no: l.line_no, confirmed: false, notes: [], sources: [source] };
      if (l.line_no === 1) {
        return { ...base, tariff_code: "29054400", code_source: "classification", status: confirmed.has(p.code) ? "applied" : "unverified", status_label: RATE_STATUS_LABELS[confirmed.has(p.code) ? "applied" : "unverified"], applied: confirmed.has(p.code), confirmed: confirmed.has(p.code), rate_pct: "0.9000", notified_rate_pct: "0.9000", cap_amount: null, matched_prefix: "290544", valid_from: "2026-04-01", valid_to: null, verified: false };
      }
      if (l.line_no === 2) {
        return { ...base, tariff_code: "17049090", code_source: "hs_code", status: "applied", status_label: RATE_STATUS_LABELS.applied, applied: true, rate_pct: "1.2000", notified_rate_pct: "1.2000", cap_amount: "4.2000", cap_currency: q.currency, cap_unit: "KGM", matched_prefix: "170490", valid_from: "2026-04-01", valid_to: "2027-03-31", verified: true };
      }
      return { ...base, tariff_code: null, code_source: "none", status: "no_code", status_label: RATE_STATUS_LABELS.no_code, applied: false, rate_pct: null, notified_rate_pct: null, cap_amount: null, valid_from: null, valid_to: null, verified: null, sources: [] };
    }),
  );
}

function incentiveRates(id: string): IncentiveRatesPreview {
  const q = requireQuotation(id);
  if (q.trade_direction !== "export") throw unprocessable("Incentives apply to export quotations only.", "incentive_needs_export");
  return {
    quotation_id: id,
    country: "IN",
    rates_on: todayIso(),
    destination_country: customerById(q.customer_id ?? "")?.country ?? null,
    programmes: PACK_RATE_PROGRAMMES,
    rates: mockLineRates(q, new Set()),
  };
}

type IncentiveIn = { code: string; source?: "manual" | "pack"; rate_pct?: string | number | null; confirm_unverified?: boolean };

/**
 * A typed rate needs its number (backend `incentive_manual_needs_rate`); a pack entry takes none
 * (`incentive_pack_no_rate`) and needs pack data for the programme (`incentive_pack_no_data`).
 */
function checkIncentives(rows: readonly IncentiveIn[]) {
  for (const i of rows) {
    if (i.source === "pack") {
      if (i.rate_pct !== null && i.rate_pct !== undefined) throw unprocessable(`Take ${i.code} from your country pack, or type a rate, not both.`, "incentive_pack_no_rate");
      if (!PACK_RATE_PROGRAMMES.some((p) => p.code === i.code)) throw unprocessable(`Your country pack has no ${i.code} rates to take.`, "incentive_pack_no_data");
    } else if (i.rate_pct === null || i.rate_pct === undefined) throw unprocessable(`Enter the rate of ${i.code}, or take it from your country pack.`, "incentive_manual_needs_rate");
  }
}

const incentiveName = (code: string) => INCENTIVES.find((x) => x.code === code)?.name ?? code;

/** The typed (manual) programmes, as the costing port takes them. */
function typedIncentives(rows: readonly IncentiveIn[]) {
  checkIncentives(rows);
  return rows.filter((i) => i.source !== "pack").map((i) => ({ code: i.code, rate_pct: i.rate_pct as string | number, name: incentiveName(i.code) }));
}

const pctShare = (part: Dec, whole: Dec): string | null => (whole.isZero() ? null : part.mul(100).div(whole).round(2).toFixed(2));

/**
 * Adds the pack programmes to a calculated result: on every term but EXW, round(FOB line total × rate / 100) per
 * counted line (an unchecked rate only once confirmed, when it reads as applied), as in ADR 0138. Caps are shown but not enforced here (the
 * backend converts units and currencies; the mock has no unit conversion), so `capped` is always false.
 */
function withPackIncentives(read: CostingResultRead, packs: readonly { code: string; confirm: boolean }[], rates: readonly IncentiveLineRate[]): CostingResultRead {
  if (!packs.length) return read;
  const d = read.minor_units;
  const fob = read.ladder.find((t) => t.incoterm === "FOB");
  const ladder = read.ladder.map((t) => {
    if (t.incoterm === "EXW" || !fob) return t;
    const found = packs.map((p) => {
      const lines = rates
        .filter((r) => r.programme === p.code && r.applied && r.rate_pct)
        .flatMap((r) => {
          const i = fob.lines.findIndex((l) => l.ref === r.ref);
          if (i < 0) return [];
          return [{ ref: r.ref, rate_pct: r.rate_pct as string, amount: dec(fob.lines[i].line_total).mul(r.rate_pct as string).div(100).round(d), capped: false }];
        });
      return { code: p.code, name: incentiveName(p.code), rate_pct: null, amount: sum(lines.map((l) => l.amount)), lines: lines.map((l) => ({ ...l, amount: l.amount.toFixed(d) })) };
    });
    const total = sum([...t.incentives.map((i) => i.amount), ...found.map((f) => f.amount)]);
    const withInc = dec(t.margin_amount).add(total);
    return {
      ...t,
      incentives: [...t.incentives, ...found.map((f) => ({ ...f, amount: f.amount.toFixed(d) }))],
      incentives_total: total.toFixed(d),
      margin_with_incentives: withInc.toFixed(d),
      margin_with_incentives_pct: pctShare(withInc, dec(t.price_total)),
    };
  });
  return { ...read, ladder };
}

function costSheet(id: string): CostSheet {
  const d = salesDb();
  const q = requireQuotation(id);
  const saved = d.costSheets.get(id);
  if (saved) return saved;
  return {
    quotation_id: id,
    exists: false,
    version: 0,
    currency: q.currency,
    incoterm: q.incoterm,
    target_incoterm: null,
    margin_pct: null,
    elements: [],
    fx_rates: [],
    incentives: [],
    available_incentives: q.trade_direction === "export" ? INCENTIVES : [],
    lines: q.lines.map((l) => ({ quotation_line_id: l.id, line_no: l.line_no, description: l.description, quantity: l.quantity, unit: l.unit, unit_cost: l.unit_cost ?? "0", packing_cost: "0", cost_currency: null, target_unit_price: null })),
    result: null,
    computed_at: null,
    applied_at: null,
  };
}

function saveCostSheet(id: string, body: CostSheetPut, ifMatch: string | undefined): CostSheet {
  const d = salesDb();
  const q = requireQuotation(id);
  ensureLive(q);
  const current = costSheet(id);
  requireIfMatch(ifMatch);
  checkVersion(current.version, ifMatch);
  if (body.apply_to_quotation && !QUOTATION_EDITABLE.has(q.status)) throw conflict("Only a draft quotation takes prices from its cost sheet.", { code: "apply_needs_draft", status: q.status });
  const seen = new Set<string>();
  for (const l of body.lines) {
    if (seen.has(l.quotation_line_id)) throw unprocessable("Cost each line of the quotation at most once, by its line id.", "sheet_lines");
    seen.add(l.quotation_line_id);
    if (!q.lines.some((x) => x.id === l.quotation_line_id)) throw unprocessable(`Line ${l.quotation_line_id} isn't on this quotation.`, "sheet_line_unknown");
  }
  for (const inc of body.incentives ?? []) {
    if (!INCENTIVES.some((i) => i.code === inc.code)) throw unprocessable(`${inc.code} isn't an export incentive of your country pack.`, "incentive_unknown");
  }
  const costed = body.lines.map((l) => q.lines.find((x) => x.id === l.quotation_line_id)!);
  const incentiveRows = (body.incentives ?? []) as IncentiveIn[];
  const incentives = typedIncentives(incentiveRows);
  const packs = incentiveRows.filter((i) => i.source === "pack").map((i) => ({ code: i.code, confirm: i.confirm_unverified === true }));
  const outcome = guarded(() =>
    calculateCosting({
      currency: q.currency,
      incoterm: q.incoterm,
      target_incoterm: body.target_incoterm ?? null,
      margin_pct: body.margin_pct ?? null,
      fx_rates: body.fx_rates ?? [],
      incentives,
      elements: (body.elements ?? []).map((e) => ({ ...e })),
      lines: body.lines.map((l, i) => ({ quantity: costed[i].quantity, unit: costed[i].unit, unit_cost: l.unit_cost ?? "0", packing_cost: l.packing_cost ?? "0", cost_currency: l.cost_currency ?? null, target_unit_price: l.target_unit_price ?? null, ref: l.quotation_line_id })),
    }),
  );
  const rates = mockLineRates(q, new Set(packs.filter((p) => p.confirm).map((p) => p.code))).filter((r) => costed.some((c) => c.id === r.ref));
  const result = packs.length ? { ...withPackIncentives(outcome.read, packs, rates), incentive_rates: rates, rates_on: todayIso(), destination_country: customerById(q.customer_id ?? "")?.country ?? null } : outcome.read;
  const stored = incentiveRows.map((i) => (i.source === "pack" ? { code: i.code, name: incentiveName(i.code), source: "pack", confirm_unverified: i.confirm_unverified === true, rates_on: todayIso(), destination_country: customerById(q.customer_id ?? "")?.country ?? null } : { code: i.code, name: incentiveName(i.code), source: "manual", rate_pct: i.rate_pct }));
  const now = nowIso();
  const sheet: CostSheet = {
    ...current,
    exists: true,
    version: current.version + 1,
    margin_pct: decText(body.margin_pct),
    target_incoterm: body.target_incoterm ?? null,
    elements: (body.elements ?? []) as CostSheet["elements"],
    fx_rates: (body.fx_rates ?? []) as CostSheet["fx_rates"],
    incentives: stored as CostSheet["incentives"],
    lines: body.lines.map((l, i) => ({ quotation_line_id: l.quotation_line_id, line_no: costed[i].line_no, description: costed[i].description, quantity: costed[i].quantity, unit: costed[i].unit, unit_cost: decText(l.unit_cost) ?? "0", packing_cost: decText(l.packing_cost) ?? "0", cost_currency: l.cost_currency ?? null, target_unit_price: decText(l.target_unit_price) })),
    result,
    computed_at: now,
    applied_at: body.apply_to_quotation ? now : current.applied_at,
  };
  d.costSheets.set(id, sheet);
  if (body.apply_to_quotation) {
    const rules = chargeRules(q.incoterm ?? "FOB");
    const applied = applyLadder(outcome, q.incoterm, costed.map((l) => l.quantity), q.currency, { separateFreight: rules.freight === "required", separateInsurance: rules.insurance !== "forbidden" });
    const lines = q.lines.map((l) => {
      const i = costed.findIndex((c) => c.id === l.id);
      if (i < 0) return l;
      return { ...l, unit_price: applied.lines[i].unit_price, unit_cost: applied.lines[i].unit_cost, cost_source: "manual" as const, cost_source_ref: "Cost sheet" };
    });
    const next = repriceQuotation({
      ...q,
      lines,
      freight_amount: applied.freight_amount ?? q.freight_amount,
      insurance_amount: applied.insurance_amount ?? q.insurance_amount,
      insurance_rate_pct: applied.insurance_amount ? null : q.insurance_rate_pct,
    });
    d.quotations.update(id, next);
  }
  return sheet;
}

/* ------------------------------------------------------------------ price lookup (from the price lists) */

function lookupPrice(query: PriceLookupQuery): PriceLookup {
  const p = productById(query.product);
  if (!p) throw notFound("Product not found.");
  const currency = query.currency ?? "USD";
  const unitPrice = dec(p.price_usd).div(USD_PER[currency] ?? "1").round(4).toString();
  const listId = "f0000000-0000-4000-8000-000000000001";
  return {
    product_id: p.id,
    buyer_id: query.buyer ?? null,
    currency,
    date: query.date ?? todayIso(),
    unit: query.unit ?? p.unit,
    quantity: decText(query.qty),
    incoterm: query.incoterm ?? "FOB",
    packing_id: null,
    found: true,
    explanation: `General ${currency} price list, ${query.incoterm ?? "FOB"}.`,
    match: {
      line_id: "f1000000-0000-4000-8000-000000000001",
      price_list_id: listId,
      price_list_name: `Export list ${currency} 2026`,
      price_list_ref: "PL-26-003",
      scope: "general",
      currency,
      unit: p.unit,
      unit_price: unitPrice,
      unit_price_per_asked_unit: unitPrice,
      quantity_in_line_unit: decText(query.qty),
      incoterm: query.incoterm ?? "FOB",
      incoterm_place: null,
      break_min_quantity: null,
      moq: null,
      packing_id: null,
      source_ref: `PL-26-003/${p.sku}`,
      valid_from: addDaysIso(-60),
      valid_to: addDaysIso(120),
    },
    candidates: [],
  };
}

/* ------------------------------------------------------------------ the adapter */

const quotationsBase: QuotationsApi = {
  list: (q) =>
    mocked(() => {
      const p = page(filtered(q), q);
      return { items: p.items.map(quotationRow), next_cursor: p.next_cursor };
    }),
  board: (q) => mocked(() => board(filtered(q).map(quotationRow), q.group_by, q.status?.length ? q.status : QUOTATION_LIVE_STATUSES, { showEmpty: q.show_empty, totalsVisible: true })),
  get: (id) => mocked(() => quotationDetail(requireQuotation(id))),
  create: (body) => mocked(() => quotationDetail(create(body))),
  update: (id, body, version) => mocked(() => quotationDetail(update(id, body, W(version)))),
  archive: (id, version) => mocked(() => archive(id, W(version))),
  restore: (id) => mocked(() => quotationDetail(restore(id))),
  transition: (id, body, version) => mocked(() => quotationDetail(transition(id, body.to, body.reason, W(version)))),
  send: async (id, version, message) => {
    // The list needs no document or shipment fixtures. Load them before any send-time state change.
    const { documentsStaleSource } = await import("@/lib/api/documents/mock/state");
    return mocked(() => {
      const r = send(id, version, message, documentsStaleSource);
      return { quotation: quotationDetail(r.quotation), message: r.message };
    });
  },
  reject: (id, body, version) => mocked(() => quotationDetail(reject(id, body.reason, W(version)))),
  revise: (id, body, version) => mocked(() => quotationDetail(revise(id, body, W(version)))),
  accept: (id, body, version) => mocked(() => accept(id, body, W(version))),
  versions: (id) => mocked(() => versions(id)),
  decideMargin: (id, body, version) => mocked(() => quotationDetail(decideMargin(id, body, W(version)))),
  recordResponse: (id, body) => mocked(() => recordResponse(id, body)),
  costSheet: (id) => mocked(() => costSheet(id)),
  saveCostSheet: (id, body, sheetVersion) => mocked(() => saveCostSheet(id, body, W(sheetVersion))),
  incentiveRates: (id) => mocked(() => incentiveRates(id)),
  calculate: (body) =>
    mocked(() =>
      guarded(
        () =>
          calculateCosting({
            ...body,
            lines: body.lines.map((l) => ({ ...l, unit_cost: l.unit_cost ?? "0" })),
            incentives: typedIncentives(body.incentives ?? []),
          }).read,
      ),
    ),
  lookupPrice: (query) => mocked(() => lookupPrice(query)),
};

const quo = (type: string) => ([id]: [string]): [string, "quotation", string][] => [[`quotation.${type}`, "quotation", id]];

/** The mock adapter; each write is announced on the mock stream like the backend's event bus does. */
export const quotationsMock: QuotationsApi = withEvents(quotationsBase, {
  create: (_a: unknown, q: Quotation) => [["quotation.created", "quotation", q.id]],
  update: quo("updated"),
  archive: quo("archived"),
  restore: quo("restored"),
  transition: quo("status_changed"),
  send: quo("status_changed"),
  reject: quo("status_changed"),
  revise: ([id]: [string], q: Quotation) => [["quotation.status_changed", "quotation", id], ["quotation.revised", "quotation", q.id]],
  accept: ([id]: [string], r: AcceptResult) => [["quotation.status_changed", "quotation", id], ["sales_order.created", "sales_order", r.sales_order.id]],
  decideMargin: ([id, body]: [string, MarginApprovalRequest]) => [[`quotation.margin_approval_${body.decision}`, "quotation", id]],
  recordResponse: quo("response_recorded"),
  saveCostSheet: quo("costed"),
});

registerSalesStream();

export const quotationsApi: QuotationsApi = switchable({ mock: quotationsMock, http: quotationsHttp });

/* ------------------------------------------------------------------ generic `callOp` in mock mode */

let registered = false;

export function registerQuotationMockOps(): void {
  if (registered) return;
  registered = true;
  const id = (init: { path?: unknown }) => (init.path as { quotation_id: string }).quotation_id;
  defineMockOp("list_quotations", (init) => {
    const q = init.query ?? {};
    return q.group_by ? quotationsMock.board({ ...q, group_by: q.group_by }) : quotationsMock.list(q);
  });
  defineMockOp("get_quotation", (init) => quotationsMock.get(id(init)));
  defineMockOp("create_quotation", (init) => quotationsMock.create(init.body!));
  defineMockOp("update_quotation", (init) => mocked(() => quotationDetail(update(id(init), init.body!, init.ifMatch))));
  defineMockOp("delete_quotation", (init) =>
    mocked(() => {
      archive(id(init), init.ifMatch);
      return undefined;
    }),
  );
  defineMockOp("restore_quotation", (init) => quotationsMock.restore(id(init)));
  defineMockOp("transition_quotation", (init) => mocked(() => quotationDetail(transition(id(init), init.body!.to, init.body!.reason, init.ifMatch))));
  defineMockOp("reject_quotation", (init) => mocked(() => quotationDetail(reject(id(init), init.body!.reason, init.ifMatch))));
  defineMockOp("revise_quotation", (init) => mocked(() => quotationDetail(revise(id(init), init.body, init.ifMatch))));
  defineMockOp("accept_quotation", (init) => mocked(() => accept(id(init), init.body, init.ifMatch)));
  defineMockOp("list_quotation_versions", (init) => quotationsMock.versions(id(init)));
  defineMockOp("decide_margin_approval", (init) => mocked(() => quotationDetail(decideMargin(id(init), init.body!, init.ifMatch))));
  defineMockOp("record_quotation_response", (init) => quotationsMock.recordResponse(id(init), init.body!));
  defineMockOp("get_cost_sheet", (init) => quotationsMock.costSheet(id(init)));
  defineMockOp("put_cost_sheet", (init) => mocked(() => saveCostSheet(id(init), init.body!, init.ifMatch)));
  defineMockOp("list_quotation_incentive_rates", (init) => quotationsMock.incentiveRates(id(init)));
  defineMockOp("calculate_costing", (init) => quotationsMock.calculate(init.body!));
  // Owned by the price-lists domain; serve it only until that mock registers its own.
  if (!hasMockOp("lookup_price")) defineMockOp("lookup_price", (init) => quotationsMock.lookupPrice(init.query!));
}

registerQuotationMockOps();
