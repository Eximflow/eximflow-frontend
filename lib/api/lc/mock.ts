/**
 * Letters of credit in mock mode, with the backend's rules (letter_of_credit_service.py, ADRs 0034/0099):
 * MT700 parsing on create, unique LC numbers, dates within expiry, ended LCs read-only, the status machine with
 * its drawing guards (cancel → 409 has_dependents listing the live bills), scrutiny decisions that go stale when
 * a clause changes, MT707 amendments applied on accept, links that can't be removed while a bill covers the
 * shipment, and utilisation within the UCP 600 art. 30 tolerance. Every write checks If-Match (412) and the
 * demo person's permissions (403) and tells other screens through the mock stream.
 */
import { mockPage } from "@/lib/api/core/mock";
import { defineMockOp } from "@/lib/api/core/ops";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import { mockPurchasingApi } from "@/lib/api/purchasing/mock";
import { SALES_ORDERS, newId, salesOrderRef, shipmentFacts, shipmentRef } from "@/lib/api/customs/directory";
import { actorId, conflict, ensureVersion, hasDependents, notFound, nowIso, requireIfMatch, requirePermission, run, todayIso, unprocessable } from "@/lib/api/customs/mock-support";
import type { LettersOfCreditApi } from "./api";
import { allowedTargets, amendmentChanges, amendmentTouchesClauses, applyAmendment, daysUntil, drawingCounts, drawnTotals, isEnded, scrutinyClauses, scrutinyIssues, scrutinySummary, transitionRefusal, utilisation as utilisationOf } from "./logic";
import { buildLc, db, findLc, liveLinks, scrutinyStale, submissionsUnder, writeClauses, type LcRecord } from "./mock-db";
import { MT700ParseError, parseMt707 } from "./mt700";
import { TERM_FIELDS } from "./logic";
import type { Drawing, LCAmendment, LCApplicationSubmitted, LCCreateInput, LCFromPurchaseOrder, LCLink, LetterOfCredit, PresentationReceived, PresentationReceivedCreate, PresentationUnderReview, Scrutiny, ScrutinyItem, Utilisation } from "./types";

const STATUS_LABELS: Record<string, string> = {
  draft_received: "Draft received",
  received: "Received",
  under_review: "Under review",
  amendment_requested: "Amendment requested",
  accepted: "Accepted",
  utilized: "Utilised",
  expired: "Expired",
  closed: "Closed",
  cancelled: "Cancelled",
  application_draft: "Application draft",
  applied: "Applied to the bank",
  issued: "Issued",
};

const FLAG_LABELS: Record<string, string> = {
  soft_clause: "Controlled by the applicant (a soft clause): consider an amendment",
  presentation_period_short: "Presentation period shorter than 21 days (UCP 600 art. 14(c))",
  presentation_window_short: "Less time between the latest shipment date and expiry than the presentation period",
  expiry_passed: "The expiry date has passed",
  latest_shipment_passed: "The latest shipment date has passed",
  transhipment_prohibited: "Transhipment not allowed: check the routing with the carrier",
};

const CLAUSE_FIELDS = new Set(["documents_required_text", "additional_conditions_text"]);

function emit(type: string, lcId: string, payload: Record<string, unknown> = {}) {
  emitMockStreamEvent({ type, subject_type: "letter_of_credit", subject_id: lcId, payload });
}

function requireLc(id: string): LcRecord {
  const rec = findLc(id);
  if (!rec) notFound("Letter of credit not found.");
  return rec;
}

function ensureOpen(rec: LcRecord) {
  if (isEnded(rec.lc.status)) {
    conflict(`LC ${rec.lc.lc_number} is ${STATUS_LABELS[rec.lc.status]}; it can't be changed.`, "lc_closed", { status: rec.lc.status });
  }
}

function checkDates(fields: Record<string, unknown>) {
  const expiry = fields.expiry_date as string | null | undefined;
  for (const field of ["latest_shipment_date", "issue_date"]) {
    const v = fields[field] as string | null | undefined;
    if (expiry && v && v > expiry) unprocessable("The latest shipment and issue dates can't be after the expiry date.", "lc_dates", { field });
  }
}

function numberTaken(number: string, exclude?: string) {
  const other = db.lcs.find((r) => r.lc.lc_number === number && r.lc.id !== exclude);
  if (other) conflict(`A letter of credit with number ${number} already exists.`, undefined, { lc_number: number });
}

/* ------------------------------------------------------------------ */
/* reads                                                               */
/* ------------------------------------------------------------------ */

function drawingsOf(lcId: string): Drawing[] {
  return submissionsUnder(lcId)
    .map(({ sub }) => ({
      id: sub.id,
      ref: sub.ref,
      route: sub.route,
      status: sub.status,
      currency: sub.currency,
      amount: sub.amount,
      counts_as_drawn: ["submitted", "forwarded", "accepted", "settled"].includes(sub.status),
      submitted_on: sub.submitted_on,
      acceptance_date: sub.acceptance_date,
      maturity_date: sub.maturity_date,
      settled_on: sub.settled_on,
      settled_amount: sub.settled_amount ?? (sub.status === "settled" ? sub.amount : null),
    }))
    .sort((a, b) => (a.ref < b.ref ? -1 : 1));
}

function figures(lc: LetterOfCredit) {
  const totals = drawnTotals(drawingsOf(lc.id));
  return utilisationOf({ amount: lc.amount, currency: lc.currency, tolerancePlusPct: lc.tolerance_plus_pct, toleranceMinusPct: lc.tolerance_minus_pct, partialShipments: lc.partial_shipments, drawn: totals.drawn, settled: totals.settled });
}

function linksOf(lcId: string): LCLink[] {
  return liveLinks(lcId).map((l) => ({
    id: l.id,
    subject_type: l.subject_type,
    subject_id: l.subject_id,
    ref: l.subject_type === "sales_order" ? salesOrderRef(l.subject_id) : shipmentRef(l.subject_id),
    created_at: l.created_at,
  }));
}

/** The LC as the API returns it: utilisation, countdowns and links filled; `transitions` on detail reads. */
export function readLc(rec: LcRecord, detail = false): LetterOfCredit {
  const today = todayIso();
  const { lc } = rec;
  const u = figures(lc);
  return {
    ...lc,
    days_to_expiry: daysUntil(lc.expiry_date, today),
    days_to_latest_shipment: daysUntil(lc.latest_shipment_date, today),
    utilised_amount: u.drawn,
    balance: u.balance,
    links: linksOf(lc.id),
    transitions: detail ? allowedTargets(lc.status, { expiryDate: lc.expiry_date, today, drawings: drawingCounts(drawingsOf(lc.id)), role: lc.role }) : [],
  };
}

function scrutinyRead(rec: LcRecord): Scrutiny {
  const clauses = scrutinyClauses(rec.lc, rec.lc.documents ?? [], rec.lc.conditions ?? [], todayIso());
  const items: ScrutinyItem[] = clauses.map((c) => {
    const row = rec.scrutiny[c.key];
    return {
      clause_key: c.key,
      tag: c.tag,
      label: c.label,
      text: c.text,
      flags: c.flags,
      flag_labels: c.flags.map((f) => FLAG_LABELS[f] ?? f),
      decision: row?.decision ?? null,
      comment: row?.comment ?? null,
      proposed_text: row?.proposed_text ?? null,
      decided_by: row?.decided_by ?? null,
      decided_at: row?.decided_at ?? null,
      stale: scrutinyStale(row, c.text),
    };
  });
  // The mock runs no terms-sheet check, so its clauses carry no deviations.
  const summary = { ...scrutinySummary(items), deviations: 0 };
  return { lc_id: rec.lc.id, version: rec.scrutiny_version, complete: items.length > 0 && summary.pending === 0, summary, items };
}

function utilisationRead(rec: LcRecord): Utilisation {
  const { lc } = rec;
  const today = todayIso();
  const u = figures(lc);
  return {
    lc_id: lc.id,
    lc_number: lc.lc_number,
    status: lc.status,
    currency: lc.currency,
    amount: lc.amount,
    tolerance_plus_pct: lc.tolerance_plus_pct,
    tolerance_minus_pct: lc.tolerance_minus_pct,
    maximum_amount: u.maximum,
    minimum_full_drawing: u.minimumFull,
    drawn_amount: u.drawn,
    settled_amount: u.settled,
    opening_drawn_amount: lc.opening_drawn_amount,
    opening_settled_amount: lc.opening_settled_amount,
    balance: u.balance,
    utilised_pct: u.utilisedPct,
    partial_shipments: lc.partial_shipments,
    expiry_date: lc.expiry_date,
    latest_shipment_date: lc.latest_shipment_date,
    presentation_days: lc.presentation_days,
    days_to_expiry: daysUntil(lc.expiry_date, today) ?? 0,
    days_to_latest_shipment: daysUntil(lc.latest_shipment_date, today),
    drawings: drawingsOf(lc.id),
    links: linksOf(lc.id),
  };
}

/* ------------------------------------------------------------------ */
/* writes                                                              */
/* ------------------------------------------------------------------ */

function linkTarget(type: "sales_order" | "shipment", id: string) {
  const ok = type === "sales_order" ? SALES_ORDERS.some((o) => o.id === id) : shipmentFacts(id) !== null;
  if (!ok) unprocessable("Choose a sales order or shipment from this workspace.", "link_target_not_found", { subject_type: type });
}

function addLink(rec: LcRecord, type: "sales_order" | "shipment", subjectId: string): LCLink {
  linkTarget(type, subjectId);
  if (liveLinks(rec.lc.id).some((l) => l.subject_type === type && l.subject_id === subjectId)) conflict("This LC is already linked to that record.", "link_exists");
  const link = { id: newId("lcl"), lc_id: rec.lc.id, subject_type: type, subject_id: subjectId, created_at: nowIso(), archived_at: null };
  db.links.push(link);
  return linksOf(rec.lc.id).find((l) => l.id === link.id)!;
}

function create(body: LCCreateInput): LetterOfCredit {
  requirePermission("trade:write");
  const { mt700, status = "received", sales_order_id, shipment_id, ...terms } = body;
  // `role` (import or export) is not a term: the mock only creates export LCs.
  const given = Object.entries(terms).filter(([k, v]) => k !== "role" && v !== null && v !== undefined && v !== "");
  if (mt700 && given.length) unprocessable("Paste the MT700 or enter the terms by hand, not both.", "mt700_and_terms");
  let built: ReturnType<typeof buildLc>;
  const id = newId("lc");
  const createdAt = nowIso();
  if (mt700) {
    try {
      built = buildLc({ id, status, mt700, createdAt, salesOrderId: sales_order_id, shipmentId: shipment_id });
    } catch (err) {
      if (err instanceof MT700ParseError) unprocessable(`We couldn't read this MT700: ${err.message}`, "mt700_unreadable");
      throw err;
    }
  } else {
    const manual = Object.fromEntries(given.map(([k, v]) => [k, typeof v === "number" && k !== "presentation_days" ? String(v) : v]));
    for (const f of ["lc_number", "expiry_date", "currency", "amount"]) {
      if (!(f in manual)) unprocessable(`${f.replace("_", " ")} is required when entering the terms by hand.`, "field_required", { field: f });
    }
    checkDates(manual);
    built = buildLc({ id, status, mt700: null, manual, createdAt, salesOrderId: sales_order_id, shipmentId: shipment_id });
  }
  if (built.lc.lc_number) numberTaken(built.lc.lc_number);
  if (sales_order_id) linkTarget("sales_order", sales_order_id);
  if (shipment_id) linkTarget("shipment", shipment_id);
  const rec: LcRecord = { lc: built.lc, raw_text: built.raw_text, scrutiny_version: 0, scrutiny: {} };
  db.lcs.unshift(rec);
  if (sales_order_id) addLink(rec, "sales_order", sales_order_id);
  if (shipment_id) addLink(rec, "shipment", shipment_id);
  const risky = (rec.lc.documents ?? []).filter((d) => d.is_risky).length + (rec.lc.conditions ?? []).filter((c) => c.is_risky).length;
  emit("letter_of_credit.received", id, { lc_number: rec.lc.lc_number, source: mt700 ? "mt700" : "manual", risky_clauses: risky });
  return readLc(rec, true);
}

/** Import LCs (we apply) are a finance matter; export LCs we receive are trade work. */
function requireWrite(rec: LcRecord) {
  if (rec.lc.role === "applicant") requirePermission("finance:write");
  else requirePermission("trade:write");
}

function update(id: string, body: Record<string, unknown>, version: number): LetterOfCredit {
  const rec = requireLc(id);
  requireWrite(rec);
  ensureOpen(rec);
  ensureVersion(version, rec.lc.version);
  const changes: Record<string, unknown> = {};
  for (const f of TERM_FIELDS) if (f in body) changes[f] = body[f];
  for (const f of ["lc_number", "expiry_date", "currency", "amount"]) {
    if (f in changes && (changes[f] === null || changes[f] === "")) unprocessable(`${f} can be changed but not removed.`, "field_required", { field: f });
  }
  if (typeof changes.amount === "number") changes.amount = String(changes.amount);
  for (const f of ["tolerance_plus_pct", "tolerance_minus_pct"]) if (typeof changes[f] === "number") changes[f] = String(changes[f]);
  if (typeof changes.lc_number === "string" && changes.lc_number !== rec.lc.lc_number) numberTaken(changes.lc_number, rec.lc.id);
  checkDates({ ...rec.lc, ...changes });
  const diff = Object.keys(changes).filter((f) => String((rec.lc as Record<string, unknown>)[f] ?? "") !== String(changes[f] ?? ""));
  if (!diff.length) return readLc(rec, true);
  let next = { ...rec.lc, ...changes, updated_at: nowIso(), version: rec.lc.version + 1 } as LetterOfCredit;
  if (diff.some((f) => CLAUSE_FIELDS.has(f))) next = writeClauses(next);
  rec.lc = next;
  emit("letter_of_credit.updated", id, { lc_number: next.lc_number, fields: diff.sort() });
  return readLc(rec, true);
}

function transition(id: string, body: { to: LetterOfCredit["status"]; reason?: string | null }, version: number): LetterOfCredit | LCApplicationSubmitted {
  const rec = requireLc(id);
  requireWrite(rec);
  ensureVersion(version, rec.lc.version);
  const drawings = drawingsOf(id);
  const current = rec.lc.status;
  const code = transitionRefusal(current, body.to, { reason: body.reason, expiryDate: rec.lc.expiry_date, today: todayIso(), drawings: drawingCounts(drawings), role: rec.lc.role });
  if (code === "has_drawings") {
    const refs = drawings.filter((d) => d.status !== "cancelled" && d.status !== "refused").map((d) => d.ref);
    hasDependents("Bank submissions are drawn under this LC; cancel or refuse them first.", [{ subject_type: "bank_submission", label: "Bank submissions", count: refs.length, refs: refs.slice(0, 5) }]);
  }
  if (code) {
    const copy: Record<string, string> = {
      illegal_transition: `An LC that is ${STATUS_LABELS[current]} can't move to ${STATUS_LABELS[body.to]}.`,
      reason_required: "Give a reason to cancel the LC.",
      open_drawings: "Bank submissions under this LC are still open; settle or refuse them before closing.",
      not_expired: "This LC hasn't reached its expiry date yet.",
    };
    conflict(copy[code], code, { from: current, to: body.to });
  }
  if (body.to === "issued" && (!rec.lc.lc_number || !rec.lc.issue_date)) {
    unprocessable("Enter the bank's LC number and the issue date first.", "issue_details_required", { missing: [!rec.lc.lc_number && "lc_number", !rec.lc.issue_date && "issue_date"].filter(Boolean) });
  }
  if (body.to === "applied") {
    // submit_lc_application is never automatic: the backend sends the application to Approvals (202) and the LC
    // stays application_draft until a person approves it (`approveLcApplication` plays that in tests).
    const approvalId = newId("apr");
    emit("letter_of_credit.application_submitted", id, { lc_number: rec.lc.lc_number, approval_id: approvalId });
    return { approval_id: approvalId, status: rec.lc.status };
  }
  rec.lc = { ...rec.lc, status: body.to, status_reason: body.reason ?? null, status_changed_at: nowIso(), updated_at: nowIso(), version: rec.lc.version + 1 };
  emit("letter_of_credit.status_changed", id, { lc_number: rec.lc.lc_number, from: current, to: body.to, ...(body.reason ? { reason: body.reason } : {}) });
  return readLc(rec, true);
}

function saveScrutiny(id: string, items: { clause_key: string; decision: ScrutinyItem["decision"] & string; comment?: string | null; proposed_text?: string | null }[], version: number): Scrutiny {
  requirePermission("trade:write");
  const rec = requireLc(id);
  ensureOpen(rec);
  ensureVersion(version, rec.scrutiny_version);
  const clauses = scrutinyClauses(rec.lc, rec.lc.documents ?? [], rec.lc.conditions ?? [], todayIso());
  const issues = scrutinyIssues(items, clauses.map((c) => c.key));
  const unknown = issues.filter((i) => i.code === "clause_unknown").map((i) => i.clause_key.toUpperCase());
  if (unknown.length) unprocessable(`These clauses aren't on this LC: ${unknown.join(", ")}.`, "clause_unknown", { clause_keys: unknown });
  const first = issues[0];
  if (first) {
    const copy = {
      clause_twice: "Each clause can be decided once.",
      amend_needs_wording: "Say what the clause should say (or why) when asking for an amendment.",
      risk_needs_comment: "Say why the risk is acceptable.",
      clause_unknown: "",
    };
    unprocessable(copy[first.code], first.code, first.code === "clause_twice" ? {} : { clause_key: first.clause_key });
  }
  const next: LcRecord["scrutiny"] = {};
  for (const item of items) {
    const key = item.clause_key.toUpperCase();
    const text = clauses.find((c) => c.key === key)!.text;
    const old = rec.scrutiny[key];
    const same = old && old.decision === item.decision && old.comment === (item.comment ?? null) && old.proposed_text === (item.proposed_text ?? null) && old.clause_text === text;
    next[key] = same ? old : { decision: item.decision, comment: item.comment ?? null, proposed_text: item.proposed_text ?? null, clause_text: text, decided_by: actorId(), decided_at: nowIso() };
  }
  rec.scrutiny = next;
  rec.scrutiny_version += 1;
  const counts = { ok: 0, amend: 0, accept_risk: 0 };
  for (const r of Object.values(next)) counts[r.decision] += 1;
  emit("letter_of_credit.scrutiny_saved", id, { lc_number: rec.lc.lc_number, ...counts });
  return scrutinyRead(rec);
}

function addAmendment(id: string, mt707: string): LCAmendment {
  requirePermission("trade:write");
  const rec = requireLc(id);
  ensureOpen(rec);
  let parsed: ReturnType<typeof parseMt707>;
  try {
    parsed = parseMt707(mt707);
  } catch (err) {
    if (err instanceof MT700ParseError) unprocessable(`We couldn't read this MT700: ${err.message}`, "mt707_unreadable");
    throw err;
  }
  const changes = amendmentChanges(rec.lc as unknown as Record<string, unknown> & LetterOfCredit, parsed);
  if (!Object.keys(changes).length && !parsed.unsupported.length) unprocessable("This amendment changes nothing we can apply.", "amendment_empty");
  const existing = new Set(db.amendments.filter((a) => a.amendment.lc_id === id).map((a) => a.amendment.amendment_no));
  const number = parsed.number ?? Math.max(0, ...existing) + 1;
  if (existing.has(number)) conflict(`Amendment ${number} for this LC is already recorded.`, "amendment_exists", { amendment_no: number });
  const amendment: LCAmendment = {
    id: newId("lca"),
    lc_id: id,
    amendment_no: number,
    date_of_amendment: parsed.date_of_amendment,
    changes,
    unsupported_tags: parsed.unsupported,
    status: "pending",
    created_at: nowIso(),
    decided_at: null,
    decided_by: null,
    decision_note: null,
  };
  db.amendments.push({ amendment, raw_text: mt707 });
  rec.lc = { ...rec.lc, amendment_count: rec.lc.amendment_count + 1 };
  emit("letter_of_credit.amendment_received", id, { amendment_no: number, fields: Object.keys(changes).sort() });
  return amendment;
}

function decideAmendment(id: string, amendmentId: string, accept: boolean, note: string | null | undefined): LCAmendment {
  requirePermission("trade:write");
  const rec = requireLc(id);
  ensureOpen(rec);
  const row = db.amendments.find((a) => a.amendment.id === amendmentId && a.amendment.lc_id === id);
  if (!row) notFound("LC amendment not found.");
  if (row.amendment.status !== "pending") conflict("This amendment has already been decided.", "amendment_decided", { status: row.amendment.status });
  if (accept) {
    let next = applyAmendment(rec.lc as unknown as Record<string, unknown>, row.amendment.changes) as unknown as LetterOfCredit;
    if (amendmentTouchesClauses(row.amendment.changes)) next = writeClauses(next);
    rec.lc = { ...next, version: rec.lc.version + 1, updated_at: nowIso() };
  }
  row.amendment = { ...row.amendment, status: accept ? "accepted" : "rejected", decided_by: actorId(), decided_at: nowIso(), decision_note: note ?? null };
  emit(`letter_of_credit.amendment_${accept ? "accepted" : "rejected"}`, id, { amendment_no: row.amendment.amendment_no });
  return row.amendment;
}

function unlink(id: string, linkId: string): void {
  requirePermission("trade:write");
  const rec = requireLc(id);
  ensureOpen(rec);
  const link = db.links.find((l) => l.id === linkId && l.lc_id === id && !l.archived_at);
  if (!link) notFound("Link not found.");
  if (link.subject_type === "shipment") {
    const covering = submissionsUnder(id).filter((s) => s.shipment_ids.includes(link.subject_id) && s.sub.status !== "cancelled" && s.sub.status !== "refused");
    if (covering.length) {
      hasDependents("Bank submissions under this LC cover that shipment; cancel or refuse them first.", [{ subject_type: "bank_submission", label: "Bank submissions", count: covering.length, refs: covering.map((s) => s.sub.ref).slice(0, 5) }]);
    }
  }
  link.archived_at = nowIso();
  emit("letter_of_credit.unlinked", id, { lc_number: rec.lc.lc_number, kind: link.subject_type });
}

/* ------------------------------------------------------------------ */
/* import LCs: the application and the presentations received           */
/* ------------------------------------------------------------------ */

type PoForLc = Awaited<ReturnType<typeof mockPurchasingApi.get>>;

function applyFromPo(po: PoForLc, body: LCFromPurchaseOrder): LetterOfCredit {
  if (po.trade_direction !== "import") unprocessable("An LC application is for an import purchase order.", "purchase_order_not_import");
  if (po.pricing_status !== "complete" || !po.supplier_id) unprocessable("Price every line of the purchase order first.", "purchase_order_not_priced");
  const id = newId("lc");
  const today = todayIso();
  if (body.expiry_date < today) unprocessable("The expiry date can't be in the past.", "expiry_in_past");
  if (body.latest_shipment_date && body.latest_shipment_date > body.expiry_date) unprocessable("The latest shipment date must be on or before the expiry date.", "dates_inconsistent");
  const { lc, raw_text } = buildLc({
    id,
    status: "application_draft",
    mt700: null,
    createdAt: nowIso(),
    importFields: { role: "applicant", purchase_order_id: po.id, purchase_order_ref: po.ref, beneficiary_party_id: po.supplier_id, beneficiary_party_name: po.supplier_name },
    manual: {
      lc_number: null,
      expiry_date: body.expiry_date,
      expiry_place: body.expiry_place ?? null,
      latest_shipment_date: body.latest_shipment_date ?? null,
      currency: po.currency,
      amount: po.total_amount,
      presentation_days: 21,
      applicant: "MERIDIAN EXPORTS PRIVATE LIMITED",
      beneficiary: po.supplier_name,
      port_of_loading: po.port_of_loading ?? null,
      port_of_discharge: po.port_of_discharge ?? null,
      goods_description: po.lines.map((l) => l.description).join("\n") || null,
    },
  });
  const rec: LcRecord = { lc, raw_text, scrutiny_version: 0, scrutiny: {} };
  db.lcs.unshift(rec);
  emit("letter_of_credit.application_drafted", id, { purchase_order_id: po.id });
  return readLc(rec, true);
}

function requirePresentation(id: string): PresentationReceived {
  const p = db.presentationsReceived.find((x) => x.id === id);
  if (!p) notFound("Presentation not found.");
  return p;
}

function recordPresentation(lcId: string, body: PresentationReceivedCreate): PresentationReceived {
  requirePermission("finance:write");
  const rec = requireLc(lcId);
  if (rec.lc.role !== "applicant") conflict("Presentations received are for import LCs.", "lc_not_applicant");
  if (rec.lc.status !== "issued") conflict("The LC isn't issued yet.", "lc_not_issued", { status: rec.lc.status });
  if (Number(body.amount) <= 0) unprocessable("The amount must be above zero.", "amount_invalid");
  const now = nowIso();
  const discrepancies = body.discrepancies ?? [];
  const p: PresentationReceived = {
    id: newId("lcpr"),
    letter_of_credit_id: lcId,
    lc_number: rec.lc.lc_number,
    reference: body.reference,
    amount: String(body.amount),
    currency: body.currency,
    notified_on: body.notified_on,
    decision_due_on: body.decision_due_on ?? null,
    documents: body.documents ?? [],
    discrepancies,
    discrepant: discrepancies.length > 0,
    status: "received",
    approval_id: null,
    available_balance: null,
    exceeds_available: false,
    decided_at: null,
    decision_reason: null,
    due_date: null,
    outgoing_payment_id: null,
    outgoing_payment_ref: null,
    created_at: now,
    updated_at: now,
    version: 1,
  };
  db.presentationsReceived.unshift(p);
  emit("letter_of_credit.presentation_received", lcId, { reference: p.reference });
  return p;
}

function decidePresentation(id: string, body: { decision: "accept" | "refuse"; reason?: string | null }, version: number): PresentationReceived | PresentationUnderReview {
  requirePermission("finance:write");
  const p = requirePresentation(id);
  ensureVersion(version, p.version);
  if (p.status !== "received") conflict("This presentation has already been decided.", "presentation_not_decidable", { status: p.status });
  const reason = (body.reason ?? "").trim();
  if (body.decision === "refuse" && !reason) unprocessable("Give a reason for refusing the documents.", "reason_required");
  const now = nowIso();
  if (body.decision === "accept" && p.discrepant) {
    // Never automatic: accepting discrepant documents commits payment, so a person approves it in Approvals.
    const approvalId = newId("apr");
    Object.assign(p, { status: "under_review", approval_id: approvalId, updated_at: now, version: p.version + 1 });
    return { approval_id: approvalId, status: "under_review" };
  }
  Object.assign(p, { status: body.decision === "accept" ? "accepted" : "refused", decision_reason: reason || null, decided_at: now, updated_at: now, version: p.version + 1 });
  return p;
}

function makePayable(id: string, dueDate: string | null, version: number): PresentationReceived {
  requirePermission("finance:write");
  const p = requirePresentation(id);
  ensureVersion(version, p.version);
  if (p.status !== "accepted") conflict("Only accepted documents can be made payable.", "presentation_not_payable", { status: p.status });
  if (!dueDate) unprocessable("Choose the date the payment is due.", "due_date_required");
  const paymentId = newId("op");
  Object.assign(p, { status: "payable", due_date: dueDate, outgoing_payment_id: paymentId, outgoing_payment_ref: `OP-${paymentId.slice(-6).toUpperCase()}`, updated_at: nowIso(), version: p.version + 1 });
  return p;
}

/* ------------------------------------------------------------------ */
/* the adapter                                                         */
/* ------------------------------------------------------------------ */

export const lcMock: LettersOfCreditApi = {
  list: (query = {}) =>
    run(() => {
      requirePermission("trade:read");
      // The mock's register always sends `role`; a caller that doesn't gets the export LCs, as before import LCs.
      const rows = db.lcs
        .filter((r) => r.lc.role === (query.role ?? "beneficiary"))
        .filter((r) => !query.status || r.lc.status === query.status)
        .filter((r) => !query.shipment_id || r.lc.shipment_id === query.shipment_id || liveLinks(r.lc.id).some((l) => l.subject_type === "shipment" && l.subject_id === query.shipment_id))
        .sort((a, b) => (a.lc.created_at < b.lc.created_at ? 1 : -1))
        .map((r) => readLc(r));
      return mockPage(rows, { cursor: query.cursor, limit: query.limit ?? undefined });
    }),
  get: (id) =>
    run(() => {
      requirePermission("trade:read");
      return readLc(requireLc(id), true);
    }),
  create: (body) => run(() => create(body)),
  update: (id, body, version) => run(() => update(id, body as Record<string, unknown>, version)),
  transition: (id, body, version) => run(() => transition(id, body, version) as LetterOfCredit),
  amendments: (id) =>
    run(() => {
      requirePermission("trade:read");
      requireLc(id);
      return db.amendments.filter((a) => a.amendment.lc_id === id).map((a) => a.amendment).sort((a, b) => a.amendment_no - b.amendment_no);
    }),
  addAmendment: (id, body) => run(() => addAmendment(id, body.mt707)),
  acceptAmendment: (id, amendmentId, note) => run(() => decideAmendment(id, amendmentId, true, note)),
  rejectAmendment: (id, amendmentId, note) => run(() => decideAmendment(id, amendmentId, false, note)),
  scrutiny: (id) =>
    run(() => {
      requirePermission("trade:read");
      return scrutinyRead(requireLc(id));
    }),
  saveScrutiny: (id, body, version) => run(() => saveScrutiny(id, body.items, version)),
  link: (id, body) =>
    run(() => {
      requirePermission("trade:write");
      const rec = requireLc(id);
      ensureOpen(rec);
      const link = addLink(rec, body.subject_type, body.subject_id);
      emit("letter_of_credit.linked", id, { lc_number: rec.lc.lc_number, kind: body.subject_type });
      return link;
    }),
  unlink: (id, linkId) => run(() => unlink(id, linkId)),
  utilisation: (id) =>
    run(() => {
      requirePermission("trade:read");
      return utilisationRead(requireLc(id));
    }),
  applyFromPurchaseOrder: async (poIdValue, body) => {
    requirePermission("finance:write");
    const po = await mockPurchasingApi.get(poIdValue);
    return run(() => applyFromPo(po, body));
  },
  submitApplication: (id, version) =>
    run(() => {
      const rec = requireLc(id);
      if (rec.lc.role !== "applicant") conflict("Only an import LC has an application.", "illegal_transition", { from: rec.lc.status, to: "applied" });
      return transition(id, { to: "applied" }, version) as LCApplicationSubmitted;
    }),
  presentationsReceived: (id) =>
    run(() => {
      requirePermission("finance:read");
      requireLc(id);
      return db.presentationsReceived.filter((p) => p.letter_of_credit_id === id).sort((a, b) => (a.notified_on < b.notified_on ? 1 : -1));
    }),
  recordPresentationReceived: (id, body) => run(() => recordPresentation(id, body)),
  decidePresentationReceived: (presentationId, body, version) => run(() => decidePresentation(presentationId, body, version)),
  makePresentationPayable: (presentationId, dueDate, version) => run(() => makePayable(presentationId, dueDate, version)),
};

/** What a person's approval of the application does (tests and the demo): the LC moves to `applied`. */
export function approveLcApplication(id: string): void {
  const rec = requireLc(id);
  if (rec.lc.status !== "application_draft") conflict("The application isn't waiting for approval.", "illegal_transition", { status: rec.lc.status });
  rec.lc = { ...rec.lc, status: "applied", status_changed_at: nowIso(), updated_at: nowIso(), version: rec.lc.version + 1 };
}

let registered = false;

/** Answer the LC operations in mock mode (so `callOp` and generic hooks work too). Idempotent. */
export function registerLcMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_letters_of_credit", ({ query }) => lcMock.list(query ?? {}));
  defineMockOp("get_letter_of_credit", ({ path }) => lcMock.get(path!.letter_of_credit_id));
  defineMockOp("create_letter_of_credit", ({ body }) => lcMock.create(body!));
  defineMockOp("update_letter_of_credit", ({ path, body, ifMatch }) => lcMock.update(path!.letter_of_credit_id, body!, requireIfMatch(ifMatch)));
  defineMockOp("transition_letter_of_credit", ({ path, body, ifMatch }) =>
    body!.to === "applied" ? (lcMock.submitApplication(path!.letter_of_credit_id, requireIfMatch(ifMatch)) as never) : lcMock.transition(path!.letter_of_credit_id, body!, requireIfMatch(ifMatch)),
  );
  defineMockOp("create_import_lc_from_po", ({ path, body }) => lcMock.applyFromPurchaseOrder(path!.purchase_order_id, body!));
  defineMockOp("list_lc_presentations_received", ({ path }) => lcMock.presentationsReceived(path!.letter_of_credit_id));
  defineMockOp("create_lc_presentation_received", ({ path, body }) => lcMock.recordPresentationReceived(path!.letter_of_credit_id, body!));
  defineMockOp("decide_lc_presentation_received", ({ path, body, ifMatch }) => lcMock.decidePresentationReceived(path!.presentation_id, body!, requireIfMatch(ifMatch)) as never);
  defineMockOp("set_lc_presentation_payable", ({ path, body, ifMatch }) => lcMock.makePresentationPayable(path!.presentation_id, body?.due_date ?? null, requireIfMatch(ifMatch)));
  defineMockOp("list_lc_amendments", ({ path }) => lcMock.amendments(path!.letter_of_credit_id));
  defineMockOp("add_lc_amendment", ({ path, body }) => lcMock.addAmendment(path!.letter_of_credit_id, body!));
  defineMockOp("accept_lc_amendment", ({ path, body }) => lcMock.acceptAmendment(path!.letter_of_credit_id, path!.amendment_id, body?.note));
  defineMockOp("reject_lc_amendment", ({ path, body }) => lcMock.rejectAmendment(path!.letter_of_credit_id, path!.amendment_id, body?.note));
  defineMockOp("get_lc_scrutiny", ({ path }) => lcMock.scrutiny(path!.letter_of_credit_id));
  defineMockOp("put_lc_scrutiny", ({ path, body, ifMatch }) => lcMock.saveScrutiny(path!.letter_of_credit_id, body!, requireIfMatch(ifMatch)));
  defineMockOp("link_letter_of_credit", ({ path, body }) => lcMock.link(path!.letter_of_credit_id, body!));
  defineMockOp("unlink_letter_of_credit", ({ path }) => lcMock.unlink(path!.letter_of_credit_id, path!.link_id) as never);
  defineMockOp("get_lc_utilisation", ({ path }) => lcMock.utilisation(path!.letter_of_credit_id));
}
