/**
 * Bank submissions in mock mode, with the backend's rules (bank_submission_service.py, ADR 0100): parties must
 * be banks, accounts live, shipments and documents in the workspace and each document once; under an LC the
 * currency must match and the amount fit the balance (the bill's own amount not counted twice); the status
 * machine with reasons and dates; acceptance for usance bills only; settlement blocked while discrepancies are
 * open; discrepancies recorded only once the documents are with the bank; edits locked after submission.
 * Nothing here moves money or talks to a bank: people record what the bank did.
 *
 * Bank facilities (BNK-05): the mock keeps their limits and drawdowns and answers the `/bank-facilities` operations.
 */
import { mockPage } from "@/lib/api/core/mock";
import { defineMockOp } from "@/lib/api/core/ops";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import { accountById, documentById, newId, onShipmentFactsChanged, partyById, shipmentFacts, shipmentRef } from "@/lib/api/customs/directory";
import { actorId, addDaysIso, conflict, ensureVersion, notFound, nowIso, requireIfMatch, requirePermission, run, todayIso, unprocessable } from "@/lib/api/customs/mock-support";
import { gt, money, sub as subtract, toPlain } from "@/lib/api/lc/decimal";
import { drawnTotals, isEnded, utilisation } from "@/lib/api/lc/logic";
import { db, findLc, nextRef, submissionsUnder, type FacilityRecord, type SubmissionRecord } from "@/lib/api/lc/mock-db";
import type { BankSubmissionsApi } from "./api";
import {
  acceptanceRefusal,
  allowedMoves,
  daysToMaturity,
  discrepancyUpdateRefusal,
  drawdownRefusal,
  drawdownStatus,
  facilityFigures,
  isOverdue,
  lockedFields,
  moveRefusal,
  newDiscrepancyRefusal,
  openDiscrepancyCount,
  presentationWarnings,
} from "./logic";
import type {
  BankDiscrepancy,
  BankFacility,
  FacilityKind,
  BankSubmission,
  BankSubmissionCreateInput,
  BankSubmissionStatus,
  BankSubmissionUpdate,
  DiscrepancyUpdate,
  SubmissionDocumentIn,
} from "./types";
import { DRAWN_STATUSES } from "./types";

const STATUS_LABELS: Record<BankSubmissionStatus, string> = {
  draft: "Draft",
  submitted: "Submitted to bank",
  forwarded: "Forwarded by bank",
  accepted: "Accepted",
  settled: "Settled",
  refused: "Refused",
  cancelled: "Cancelled",
};

const ROUTE_LABELS = { lc: "Under LC", dp: "D/P (documents against payment)", da: "D/A (documents against acceptance)", direct: "Direct to buyer" } as const;

const TERMS = ["bank_id", "credit_account_id", "counterparty_bank", "drawee_id", "currency", "amount", "tenor_days", "tenor_text", "bank_reference", "notes"] as const;

function emit(type: string, rec: SubmissionRecord, payload: Record<string, unknown> = {}) {
  emitMockStreamEvent({ type, subject_type: "bank_submission", subject_id: rec.sub.id, payload: { ref: rec.sub.ref, route: rec.sub.route, lc_id: rec.sub.lc_id, ...payload } });
  if (rec.sub.lc_id) emitMockStreamEvent({ type: "letter_of_credit.drawing_changed", subject_type: "letter_of_credit", subject_id: rec.sub.lc_id, payload: { bank_submission_id: rec.sub.id } });
}

function requireSub(id: string): SubmissionRecord {
  const rec = db.submissions.find((s) => s.sub.id === id);
  if (!rec) notFound("Bank submission not found.");
  return rec;
}

const writer = () => requirePermission("trade:write", "finance:write");

/* ------------------------------------------------------------------ */
/* checks                                                              */
/* ------------------------------------------------------------------ */

function checkParties(bankId: string | null | undefined, draweeId: string | null | undefined) {
  if (bankId) {
    const bank = partyById(bankId);
    if (!bank || bank.archived) unprocessable("Choose the bank from your parties.", "bank_not_found");
    if (!bank.roles.includes("bank")) unprocessable("That party isn't marked as a bank; add the role to it first.", "bank_role");
  }
  if (draweeId) {
    const drawee = partyById(draweeId);
    if (!drawee || drawee.archived) unprocessable("Choose the drawee from your parties.", "drawee_not_found");
  }
}

function checkAccount(id: string | null | undefined) {
  if (!id) return;
  const acct = accountById(id);
  if (!acct || acct.archived) unprocessable("Choose one of the company's bank accounts.", "account_not_found");
}

function checkShipments(ids: readonly string[]) {
  const missing = ids.filter((id) => {
    const s = shipmentFacts(id);
    return !s || s.status === "cancelled";
  });
  if (missing.length) unprocessable("Choose shipments from this workspace.", "shipment_not_found", { shipment_ids: [...missing].sort() });
}

function checkDocuments(docs: readonly SubmissionDocumentIn[]) {
  const ids = docs.map((d) => d.document_id);
  if (new Set(ids).size !== ids.length) unprocessable("Each document once.", "document_twice");
  const missing = ids.filter((id) => !documentById(id));
  if (missing.length) unprocessable("One of those documents doesn't exist in this workspace.", "document_not_found", { document_ids: [...missing].sort() });
}

function lcOf(id: string) {
  const rec = findLc(id);
  if (!rec) unprocessable("Choose a letter of credit from this workspace.", "lc_not_found");
  return rec;
}

/** Under an LC: same currency, the LC still running, the amount within its balance. */
function checkLc(lcId: string, currency: string, amount: string, own: SubmissionRecord | null) {
  const { lc } = lcOf(lcId);
  if (isEnded(lc.status)) conflict(`LC ${lc.lc_number} is ${lc.status}; it can't be changed.`, "lc_closed", { status: lc.status });
  if (currency !== lc.currency) unprocessable(`A bill under this LC is drawn in ${lc.currency}.`, "lc_currency", { lc_currency: lc.currency });
  const totals = drawnTotals(submissionsUnder(lcId).map((s) => s.sub));
  let drawn = totals.drawn;
  if (own && DRAWN_STATUSES.includes(own.sub.status)) drawn = toPlain(subtract(drawn, own.sub.amount));
  const u = utilisation({ amount: lc.amount, currency: lc.currency, tolerancePlusPct: lc.tolerance_plus_pct, toleranceMinusPct: lc.tolerance_minus_pct, partialShipments: null, drawn, settled: totals.settled });
  if (gt(amount, u.balance)) conflict(`This LC has ${u.balance} ${lc.currency} left to draw.`, "lc_amount_exceeded", { available: u.balance, currency: lc.currency });
}

function ensureNoOpenDiscrepancies(rec: SubmissionRecord) {
  const count = openDiscrepancyCount(rec.discrepancies);
  if (count) conflict(`${count} discrepancy(ies) are still open; resolve them first.`, "open_discrepancies", { count });
}

const asString = (v: number | string) => (typeof v === "number" ? String(v) : v);

/* ------------------------------------------------------------------ */
/* reads                                                               */
/* ------------------------------------------------------------------ */

function firstSailed(rec: SubmissionRecord): string | null {
  const dates = rec.shipment_ids.map((id) => shipmentFacts(id)?.shipped_on).filter((d): d is string => !!d).sort();
  return dates[0] ?? null;
}

export function readSubmission(rec: SubmissionRecord): BankSubmission {
  const today = todayIso();
  const { sub } = rec;
  const lc = sub.lc_id ? findLc(sub.lc_id)?.lc : undefined;
  return {
    ...sub,
    lc_number: lc?.lc_number ?? null,
    bank_name: partyById(sub.bank_id)?.name ?? null,
    drawee_name: partyById(sub.drawee_id)?.name ?? null,
    credit_account_label: accountById(sub.credit_account_id)?.label ?? null,
    shipments: rec.shipment_ids.map((id) => ({ shipment_id: id, ref: shipmentRef(id) ?? "" })),
    documents: rec.documents.map((d) => {
      const doc = documentById(d.document_id);
      return { document_id: d.document_id, file_name: doc?.file_name ?? "", document_type_code: doc?.document_type_code ?? "OTHER", originals: d.originals ?? null, copies: d.copies ?? null };
    }),
    discrepancies: [...rec.discrepancies].sort((a, b) => (a.raised_on < b.raised_on ? -1 : 1)),
    open_discrepancies: openDiscrepancyCount(rec.discrepancies),
    overdue: isOverdue(sub, today),
    days_to_maturity: daysToMaturity(sub, today),
    warnings: presentationWarnings({ submittedOn: sub.submitted_on, lc: lc ?? null, firstSailed: lc ? firstSailed(rec) : null }),
    transitions: allowedMoves(sub.status, sub.route, sub.tenor_days),
  };
}

/** The demo workspace is an India one: its pack names the two pre-shipment kinds locally; the rest read generically. */
const KIND_LABELS: Record<FacilityKind, string> = {
  pre_shipment: "Packing credit",
  pre_shipment_fc: "PCFC",
  bill_discounting: "Bill discounting",
  bill_negotiation: "Bill negotiation",
  overdraft: "Overdraft",
  import_loan: "Import loan",
  trade_loan: "Trade loan",
};

function readFacility(f: FacilityRecord): BankFacility {
  const today = todayIso();
  const figures = facilityFigures(f, f.drawdowns);
  return {
    ...f,
    kind_label: KIND_LABELS[f.kind],
    bank_name: partyById(f.bank_id)?.name ?? null,
    drawn_amount: figures.drawn,
    available_amount: figures.available,
    utilised_pct: figures.utilisedPct,
    drawdowns: [...f.drawdowns]
      .sort((a, b) => (a.drawn_on < b.drawn_on ? 1 : -1))
      .map((d) => ({ ...d, status: drawdownStatus(d, today), days_to_due: d.repaid_on || !d.due_on ? null : Math.round((Date.parse(d.due_on) - Date.parse(today)) / 86_400_000) })),
  };
}

/* ------------------------------------------------------------------ */
/* writes                                                              */
/* ------------------------------------------------------------------ */

function create(body: BankSubmissionCreateInput): BankSubmission {
  writer();
  if (body.route === "lc" && !body.lc_id) unprocessable("Choose the letter of credit this bill is drawn under.", "lc_required");
  checkParties(body.bank_id, body.drawee_id);
  checkAccount(body.credit_account_id);
  if (!body.shipment_ids.length) unprocessable("Choose at least one shipment.", "shipments_required");
  checkShipments(body.shipment_ids);
  checkDocuments(body.documents ?? []);
  const amount = asString(body.amount);
  if (body.lc_id) checkLc(body.lc_id, body.currency, amount, null);
  const now = nowIso();
  const rec: SubmissionRecord = {
    sub: {
      id: newId("bs"),
      ref: nextRef("bank_submission"),
      route: body.route,
      lc_id: body.lc_id ?? null,
      status: "draft",
      status_reason: null,
      status_since: now,
      bank_id: body.bank_id,
      credit_account_id: body.credit_account_id ?? null,
      counterparty_bank: body.counterparty_bank ?? null,
      drawee_id: body.drawee_id ?? null,
      currency: body.currency,
      amount,
      tenor_days: body.tenor_days ?? 0,
      tenor_text: body.tenor_text ?? null,
      bank_reference: body.bank_reference ?? null,
      notes: body.notes ?? null,
      submitted_on: null,
      forwarded_on: null,
      acceptance_date: null,
      acceptance_ref: null,
      maturity_date: null,
      settled_on: null,
      settled_amount: null,
      created_at: now,
      updated_at: now,
      version: 1,
      open_discrepancies: 0,
      overdue: false,
    },
    shipment_ids: [...body.shipment_ids],
    documents: [...(body.documents ?? [])],
    discrepancies: [],
  };
  db.submissions.unshift(rec);
  emit("bank_submission.created", rec, { route_label: ROUTE_LABELS[body.route] });
  return readSubmission(rec);
}

function update(id: string, body: BankSubmissionUpdate, version: number): BankSubmission {
  writer();
  const rec = requireSub(id);
  ensureVersion(version, rec.sub.version);
  const sent = Object.keys(body) as (keyof BankSubmissionUpdate)[];
  const locked = lockedFields(rec.sub.status, sent);
  if (locked.length) conflict("This bill is with the bank: only its reference, the counterparty bank, notes and documents can change.", "submission_locked", { fields: locked });
  for (const f of ["bank_id", "currency", "amount", "tenor_days"] as const) {
    if (f in body && (body[f] === null || body[f] === undefined)) unprocessable(`${f} can be changed but not removed.`, "field_required", { field: f });
  }
  if ("bank_id" in body || "drawee_id" in body) checkParties(body.bank_id, body.drawee_id);
  if ("credit_account_id" in body) checkAccount(body.credit_account_id);
  if (body.shipment_ids) checkShipments(body.shipment_ids);
  if (body.documents) checkDocuments(body.documents);
  const next = { ...rec.sub } as Record<string, unknown>;
  let changed = false;
  for (const f of TERMS) {
    if (!(f in body)) continue;
    const v = f === "amount" && body.amount !== null && body.amount !== undefined ? asString(body.amount) : body[f];
    if (String(next[f] ?? "") !== String(v ?? "")) changed = true;
    next[f] = v ?? null;
  }
  const nextSub = next as unknown as BankSubmission;
  if (rec.sub.lc_id && ("currency" in body || "amount" in body)) checkLc(rec.sub.lc_id, nextSub.currency, nextSub.amount, rec);
  if (body.shipment_ids) {
    rec.shipment_ids = [...body.shipment_ids];
    changed = true;
  }
  if (body.documents) {
    rec.documents = [...body.documents];
    changed = true;
  }
  if (changed) {
    rec.sub = { ...nextSub, version: rec.sub.version + 1, updated_at: nowIso() };
    emit("bank_submission.updated", rec);
  }
  return readSubmission(rec);
}

function transition(id: string, body: { to: BankSubmissionStatus; date?: string | null; reference?: string | null; amount?: number | string | null; reason?: string | null }, version: number): BankSubmission {
  writer();
  const rec = requireSub(id);
  ensureVersion(version, rec.sub.version);
  const current = rec.sub.status;
  const code = moveRefusal(current, body.to, { reason: body.reason, hasDate: !!body.date });
  if (code) {
    const copy = {
      illegal_transition: `A bill that is ${STATUS_LABELS[current]} can't move to ${STATUS_LABELS[body.to]}.`,
      use_acceptance: "Record the acceptance with its date and maturity.",
      reason_required: "Give a reason.",
      date_required: "Give the date.",
    };
    conflict(copy[code], code, { from: current, to: body.to });
  }
  const today = todayIso();
  if (body.date && body.date > addDaysIso(today, 1)) unprocessable("The date can't be in the future.", "future_date");
  if (body.to === "submitted" && rec.sub.lc_id) checkLc(rec.sub.lc_id, rec.sub.currency, rec.sub.amount, rec);
  if (body.to === "settled") ensureNoOpenDiscrepancies(rec);
  const next: BankSubmission = { ...rec.sub, status: body.to, status_since: nowIso(), updated_at: nowIso(), version: rec.sub.version + 1 };
  switch (body.to) {
    case "submitted":
      next.submitted_on = body.date ?? null;
      if (body.reference) next.bank_reference = body.reference;
      break;
    case "forwarded":
      next.forwarded_on = body.date ?? today;
      break;
    case "settled":
      next.settled_on = body.date ?? null;
      next.settled_amount = body.amount !== null && body.amount !== undefined ? asString(body.amount) : rec.sub.amount;
      break;
    default:
      next.status_reason = body.reason ?? null;
  }
  rec.sub = next;
  emit(`bank_submission.${body.to}`, rec, { from: current, to: body.to, ...(body.reason ? { reason: body.reason } : {}) });
  if (body.to === "submitted") for (const s of rec.shipment_ids) onShipmentFactsChanged(s, "documents_lodged");
  return readSubmission(rec);
}

function accept(id: string, body: { date: string; maturity: string; ref?: string | null }, version: number): BankSubmission {
  writer();
  const rec = requireSub(id);
  ensureVersion(version, rec.sub.version);
  const code = acceptanceRefusal(rec.sub, { date: body.date, maturity: body.maturity, today: todayIso(), openDiscrepancies: openDiscrepancyCount(rec.discrepancies) });
  if (code === "acceptance_not_applicable") conflict("Only usance bills (D/A, or a tenor after sight) that are with the bank are accepted.", code, { status: rec.sub.status });
  if (code === "acceptance_before_submission") unprocessable("The bill can't be accepted before it was submitted.", code);
  if (code === "future_date") unprocessable("The date can't be in the future.", code);
  if (code === "maturity_before_acceptance") unprocessable("The maturity can't be before the acceptance.", code);
  if (code === "open_discrepancies") ensureNoOpenDiscrepancies(rec);
  const from = rec.sub.status;
  rec.sub = { ...rec.sub, status: "accepted", status_since: nowIso(), acceptance_date: body.date, maturity_date: body.maturity, acceptance_ref: body.ref ?? null, updated_at: nowIso(), version: rec.sub.version + 1 };
  emit("bank_submission.accepted", rec, { from, acceptance_date: body.date, maturity_date: body.maturity, amount: rec.sub.amount, currency: rec.sub.currency });
  return readSubmission(rec);
}

function addDiscrepancy(id: string, body: { description: string; document_type_code?: string | null; fee_amount?: number | string | null; fee_currency?: string | null; raised_on: string }): BankDiscrepancy {
  writer();
  const rec = requireSub(id);
  const code = newDiscrepancyRefusal(rec.sub, body.raised_on);
  if (code === "discrepancy_not_presented") conflict("Discrepancies are recorded once the documents are with the bank.", "not_presented", { status: rec.sub.status });
  if (code === "discrepancy_before_submission") unprocessable("A discrepancy can't be dated before the submission.", code);
  const fee = body.fee_amount === null || body.fee_amount === undefined ? null : asString(body.fee_amount);
  if ((fee === null) !== !body.fee_currency) unprocessable("A discrepancy fee needs its currency (and a currency its amount).", "fee_currency");
  const now = nowIso();
  const row: BankDiscrepancy = {
    id: newId("bsd"),
    description: body.description,
    document_type_code: body.document_type_code ?? null,
    fee_amount: fee,
    fee_currency: body.fee_currency ?? null,
    raised_on: body.raised_on,
    resolved_on: null,
    resolution_note: null,
    status: "open",
    created_at: now,
    created_by: actorId(),
    updated_at: now,
    version: 1,
  };
  rec.discrepancies.push(row);
  emit("bank_submission.discrepancy_raised", rec, { discrepancy_id: row.id, description: body.description.slice(0, 200) });
  return row;
}

function updateDiscrepancy(id: string, discrepancyId: string, body: DiscrepancyUpdate, version: number): BankDiscrepancy {
  writer();
  const rec = requireSub(id);
  const idx = rec.discrepancies.findIndex((d) => d.id === discrepancyId);
  if (idx < 0) notFound("Discrepancy not found.");
  const row = rec.discrepancies[idx];
  ensureVersion(version, row.version);
  const today = todayIso();
  const code = discrepancyUpdateRefusal(row, body, today);
  if (code === "discrepancy_resolved") conflict("This discrepancy is resolved and can't change.", code, { status: row.status });
  if (code === "fee_currency") unprocessable("A discrepancy fee needs its currency (and a currency its amount).", code);
  if (code === "resolved_before_raised") unprocessable("A discrepancy can't be resolved before it was raised.", code);
  if (code === "resolved_on_open") unprocessable("An open discrepancy has no resolution date.", code);
  const status = body.status ?? row.status;
  const resolved = status !== "open" && status !== "waiver_sought";
  const next: BankDiscrepancy = {
    ...row,
    status,
    resolved_on: resolved ? (body.resolved_on ?? today) : row.resolved_on,
    resolution_note: "resolution_note" in body ? (body.resolution_note ?? null) : row.resolution_note,
    description: body.description ?? row.description,
    fee_amount: "fee_amount" in body ? (body.fee_amount === null || body.fee_amount === undefined ? null : asString(body.fee_amount)) : row.fee_amount,
    fee_currency: "fee_currency" in body ? (body.fee_currency ?? null) : row.fee_currency,
    updated_at: nowIso(),
    version: row.version + 1,
  };
  rec.discrepancies[idx] = next;
  emit("bank_submission.discrepancy_updated", rec, { discrepancy_id: discrepancyId, status });
  return next;
}

/* ------------------------------------------------------------------ */
/* facilities                                                          */
/* ------------------------------------------------------------------ */

function requireFacility(id: string): FacilityRecord {
  const f = db.facilities.find((x) => x.id === id);
  if (!f) notFound("Bank facility not found.");
  return f;
}

function emitFacility(f: FacilityRecord, type: string) {
  emitMockStreamEvent({ type: `bank_facility.${type}`, subject_type: "bank_facility", subject_id: f.id, payload: { name: f.name } });
}

/* ------------------------------------------------------------------ */
/* the adapter                                                         */
/* ------------------------------------------------------------------ */

export const bankSubmissionsMock: BankSubmissionsApi = {
  list: (query = {}) =>
    run(() => {
      requirePermission("trade:read");
      const today = todayIso();
      const rows = db.submissions
        .filter((s) => !query.route || s.sub.route === query.route)
        .filter((s) => !query.status || s.sub.status === query.status)
        .filter((s) => !query.lc_id || s.sub.lc_id === query.lc_id)
        .filter((s) => !query.shipment_id || s.shipment_ids.includes(query.shipment_id))
        .filter((s) => !query.overdue || isOverdue(s.sub, today))
        .sort((a, b) => (a.sub.created_at < b.sub.created_at ? 1 : -1))
        .map(readSubmission);
      return mockPage(rows, { cursor: query.cursor, limit: query.limit ?? undefined });
    }),
  get: (id) =>
    run(() => {
      requirePermission("trade:read");
      return readSubmission(requireSub(id));
    }),
  create: (body) => run(() => create(body)),
  update: (id, body, version) => run(() => update(id, body, version)),
  transition: (id, body, version) => run(() => transition(id, body, version)),
  accept: (id, body, version) => run(() => accept(id, body, version)),
  addDiscrepancy: (id, body) => run(() => addDiscrepancy(id, body)),
  updateDiscrepancy: (id, did, body, version) => run(() => updateDiscrepancy(id, did, body, version)),

  facilities: (query = {}) =>
    run(() => {
      requirePermission("finance:read", "trade:read");
      const items = db.facilities.filter((f) => query.include_archived || !f.archived_at).map(readFacility);
      return { items, next_cursor: null };
    }),
  facility: (id) =>
    run(() => {
      requirePermission("finance:read", "trade:read");
      return readFacility(requireFacility(id));
    }),
  createFacility: (body) =>
    run(() => {
      requirePermission("finance:write");
      checkParties(body.bank_id, null);
      if (!gt(String(body.limit_amount), 0)) unprocessable("The limit must be more than zero.", "amount_positive");
      const now = nowIso();
      const f: FacilityRecord = {
        id: newId("fac"),
        bank_id: body.bank_id,
        kind: body.kind,
        name: body.name,
        currency: body.currency,
        limit_amount: money(String(body.limit_amount), body.currency),
        tenor_days: body.tenor_days ?? null,
        interest_rate_pct: body.interest_rate_pct == null ? null : String(body.interest_rate_pct),
        sanctioned_on: body.sanctioned_on ?? null,
        review_on: body.review_on ?? null,
        notes: body.notes ?? null,
        archived_at: null,
        version: 1,
        created_at: now,
        updated_at: now,
        drawdowns: [],
      };
      db.facilities.push(f);
      emitFacility(f, "created");
      return readFacility(f);
    }),
  updateFacility: (id, body, version) =>
    run(() => {
      requirePermission("finance:write");
      const f = requireFacility(id);
      ensureVersion(version, f.version);
      if (f.archived_at) conflict("This record is archived. Restore it to change it.", "subject_archived");
      if (body.bank_id) checkParties(body.bank_id, null);
      const { limit_amount, interest_rate_pct, name, currency, ...rest } = body;
      if (limit_amount != null) {
        const drawn = facilityFigures(f, f.drawdowns).drawn;
        if (gt(drawn, String(limit_amount))) conflict(`The limit can't be below what is drawn (${drawn} ${f.currency}).`, "limit_below_drawn", { drawn });
        f.limit_amount = money(String(limit_amount), f.currency);
      }
      if (interest_rate_pct !== undefined) f.interest_rate_pct = interest_rate_pct === null ? null : String(interest_rate_pct);
      if (name != null) f.name = name;
      if (currency != null && currency !== f.currency) {
        if (f.drawdowns.length) unprocessable("The currency can't change once a drawdown exists.", "currency_locked");
        f.currency = currency;
      }
      if (rest.bank_id) f.bank_id = rest.bank_id;
      if (rest.tenor_days !== undefined) f.tenor_days = rest.tenor_days;
      if (rest.notes !== undefined) f.notes = rest.notes;
      if (rest.review_on !== undefined) f.review_on = rest.review_on;
      if (rest.sanctioned_on !== undefined) f.sanctioned_on = rest.sanctioned_on;
      f.version += 1;
      f.updated_at = nowIso();
      emitFacility(f, "updated");
      return readFacility(f);
    }),
  archiveFacility: (id, version) =>
    run(() => {
      requirePermission("finance:write");
      const f = requireFacility(id);
      ensureVersion(version, f.version);
      const open = f.drawdowns.filter((d) => !d.repaid_on);
      if (open.length) {
        conflict("Drawdowns are still outstanding on this facility; repay them first.", "facility_has_outstanding", { outstanding: open.length });
      }
      f.archived_at = nowIso();
      f.version += 1;
      emitFacility(f, "archived");
    }),
  addDrawdown: (facilityId, body) =>
    run(() => {
      requirePermission("finance:write");
      const f = requireFacility(facilityId);
      const code = drawdownRefusal(f, f.drawdowns, { ...body, amount: String(body.amount) });
      if (code === "facility_archived") conflict("This record is archived. Restore it to change it.", "subject_archived");
      if (code === "amount_positive") unprocessable("The amount must be more than zero.", code);
      if (body.currency && body.currency !== f.currency) unprocessable(`This facility is in ${f.currency}.`, "drawdown_currency_mismatch");
      if (code === "limit_exceeded" && !body.allow_excess) unprocessable(`Only ${facilityFigures(f, f.drawdowns).available} ${f.currency} is available on this facility.`, "facility_limit_exceeded");
      if (body.due_on && body.due_on < body.drawn_on) unprocessable("The due date can't be before the drawdown.", "due_before_drawn");
      f.drawdowns.push({
        id: newId("dd"),
        facility_id: f.id,
        amount: money(String(body.amount), f.currency),
        currency: f.currency,
        drawn_on: body.drawn_on,
        due_on: body.due_on ?? (f.tenor_days ? addDaysIso(body.drawn_on, f.tenor_days) : null),
        repaid_on: null,
        reference: body.reference ?? null,
        shipment_id: body.shipment_id ?? null,
        bank_submission_id: body.bank_submission_id ?? null,
      });
      f.version += 1;
      emitFacility(f, "drawn");
      return readFacility(f);
    }),
  repayDrawdown: (facilityId, drawdownId, body) =>
    run(() => {
      requirePermission("finance:write");
      const f = requireFacility(facilityId);
      const d = f.drawdowns.find((x) => x.id === drawdownId);
      if (!d) notFound("Drawdown not found.");
      if (d.repaid_on) conflict("This drawdown is already repaid.", "already_repaid");
      if (body.repaid_on < d.drawn_on) unprocessable("A drawdown can't be repaid before it was drawn.", "repaid_before_drawn");
      d.repaid_on = body.repaid_on;
      f.version += 1;
      emitFacility(f, "repaid");
      return readFacility(f);
    }),
};

let registered = false;

/** Answer the bank-submission operations in mock mode (so `callOp` works too). Idempotent. */
export function registerBankSubmissionMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_bank_submissions", ({ query }) => bankSubmissionsMock.list(query ?? {}));
  defineMockOp("get_bank_submission", ({ path }) => bankSubmissionsMock.get(path!.bank_submission_id));
  defineMockOp("create_bank_submission", ({ body }) => bankSubmissionsMock.create(body!));
  defineMockOp("update_bank_submission", ({ path, body, ifMatch }) => bankSubmissionsMock.update(path!.bank_submission_id, body!, requireIfMatch(ifMatch)));
  defineMockOp("transition_bank_submission", ({ path, body, ifMatch }) => bankSubmissionsMock.transition(path!.bank_submission_id, body!, requireIfMatch(ifMatch)));
  defineMockOp("accept_bank_submission", ({ path, body, ifMatch }) => bankSubmissionsMock.accept(path!.bank_submission_id, body!, requireIfMatch(ifMatch)));
  defineMockOp("add_bank_discrepancy", ({ path, body }) => bankSubmissionsMock.addDiscrepancy(path!.bank_submission_id, body!));
  defineMockOp("update_bank_discrepancy", ({ path, body, ifMatch }) => bankSubmissionsMock.updateDiscrepancy(path!.bank_submission_id, path!.discrepancy_id, body!, requireIfMatch(ifMatch)));
  defineMockOp("list_bank_facilities", ({ query }) => bankSubmissionsMock.facilities(query ?? {}));
  defineMockOp("get_bank_facility", ({ path }) => bankSubmissionsMock.facility(path!.facility_id));
  defineMockOp("create_bank_facility", ({ body }) => bankSubmissionsMock.createFacility(body!));
  defineMockOp("update_bank_facility", ({ path, body, ifMatch }) => bankSubmissionsMock.updateFacility(path!.facility_id, body!, requireIfMatch(ifMatch)));
  defineMockOp("archive_bank_facility", async ({ path, ifMatch }) => {
    await bankSubmissionsMock.archiveFacility(path!.facility_id, requireIfMatch(ifMatch));
    return undefined;
  });
  defineMockOp("add_facility_drawdown", ({ path, body }) => bankSubmissionsMock.addDrawdown(path!.facility_id, body!));
  defineMockOp("repay_facility_drawdown", ({ path, body }) => bankSubmissionsMock.repayDrawdown(path!.facility_id, path!.drawdown_id, body!));
}
