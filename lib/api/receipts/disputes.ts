/**
 * The bank's answer to a bank-charge dispute on a receipt (RCP-01, backend #876): refunded (with an amount, at
 * most the receipt's bank charges) or declined. One live answer per receipt; answers are immutable (withdraw with
 * If-Match, then record a new one). Money at risk reads the live answer on the server.
 */
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import { switchable } from "@/lib/api/payments/adapter";
import * as D from "@/lib/api/payments/decimal";
import { getPayment } from "@/lib/api/payments/mock";
import { act, checkIfMatch, checkIncludeArchived, mockTable, mockUuid, nowIso, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";

export type BankChargeDispute = Schema<"BankChargeDisputeRead">;
export type BankChargeDisputeCreate = Schema<"BankChargeDisputeCreate">;
export type DisputeOutcome = BankChargeDisputeCreate["outcome"];

export interface DisputesApi {
  list(paymentId: string, opts?: { includeArchived?: boolean }): Promise<BankChargeDispute[]>;
  /** No Idempotency-Key: a repeat is 409 `dispute_exists`. */
  create(paymentId: string, body: BankChargeDisputeCreate): Promise<BankChargeDispute>;
  /** `ifMatch` = `etagFor(version)`. */
  archive(paymentId: string, disputeId: string, ifMatch: string): Promise<void>;
}

/* ---------------------------------------------------------------- browser checks */

export interface DisputeFormValues {
  outcome: DisputeOutcome;
  refunded_amount: string;
  answered_on: string | null;
  bank_reference: string;
  notes: string;
}

export type DisputeField = keyof DisputeFormValues;
export type DisputeIssueKey = "amount_required" | "number" | "not_positive" | "above_charges" | "precision" | "date_required" | "date_future" | "reference_long" | "notes_long";
export interface DisputeIssue {
  field: DisputeField;
  key: DisputeIssueKey;
}

/** What blocks the call before it is made. `today` is the workspace's day (the server doesn't check the date). */
export function disputeIssues(form: DisputeFormValues, ctx: { charges: string; currency: string; today: string }): DisputeIssue[] {
  const out: DisputeIssue[] = [];
  if (form.outcome === "refunded") {
    const v = form.refunded_amount.trim();
    if (!v) out.push({ field: "refunded_amount", key: "amount_required" });
    else if (!D.isDecimal(v)) out.push({ field: "refunded_amount", key: "number" });
    else if (!D.isPositive(v)) out.push({ field: "refunded_amount", key: "not_positive" });
    else if (D.cmp(v, ctx.charges) > 0) out.push({ field: "refunded_amount", key: "above_charges" });
    else if (!D.fitsMinorUnit(v, ctx.currency)) out.push({ field: "refunded_amount", key: "precision" });
  }
  if (!form.answered_on) out.push({ field: "answered_on", key: "date_required" });
  else if (form.answered_on > ctx.today) out.push({ field: "answered_on", key: "date_future" });
  if (form.bank_reference.length > 120) out.push({ field: "bank_reference", key: "reference_long" });
  if (form.notes.length > 500) out.push({ field: "notes", key: "notes_long" });
  return out;
}

/** The request body: no `refunded_amount` key for a declined answer; empty optional fields left out. */
export function disputeBody(form: DisputeFormValues): BankChargeDisputeCreate {
  const body: BankChargeDisputeCreate = { outcome: form.outcome, answered_on: form.answered_on ?? "" };
  if (form.outcome === "refunded") body.refunded_amount = form.refunded_amount.trim();
  if (form.bank_reference.trim()) body.bank_reference = form.bank_reference.trim();
  if (form.notes.trim()) body.notes = form.notes.trim();
  return body;
}

/* ---------------------------------------------------------------- http adapter */

const path = (payment_id: string) => ({ payment_id });

export const disputesHttp: DisputesApi = {
  list: (id, opts) => callOp("list_charge_disputes", { path: path(id), query: { include_archived: opts?.includeArchived ?? false } }),
  create: (id, body) => callOp("create_charge_dispute", { path: path(id), body, idempotencyKey: false }),
  archive: async (id, disputeId, ifMatch) => {
    await callOp("archive_charge_dispute", { path: { payment_id: id, dispute_id: disputeId }, ifMatch });
  },
};

/* ---------------------------------------------------------------- mock adapter (backend order and codes) */

export const disputesTable = mockTable<BankChargeDispute>(() => [], "Answer");

/** The backend's copy (`app/core/copy/bank_charge_disputes.py`), word for word. */
const TEXT = {
  amount_required: "Enter the amount the bank refunded.",
  declined_amount: "A declined dispute has no refunded amount.",
  no_bank_charges: "This receipt has no bank charges to dispute.",
  refund_above_charges: "The refund is more than the bank charges on this receipt.",
  dispute_exists: "The bank's answer is already recorded for this receipt. Archive it first to record a different one.",
  already_archived: "This answer is already archived.",
  not_found: "We couldn't find that answer from the bank.",
  if_match_missing: "Send the If-Match header from your last read.",
  if_match_malformed: "If-Match must be an ETag returned by this API.",
} as const;

/** The endpoint parses If-Match before the service runs: missing is 428, malformed 412. */
function checkIfMatchHeader(ifMatch: string): void {
  if (!ifMatch.trim()) throw problem(428, TEXT.if_match_missing);
  if (!/^(?:W\/)?"\d+"$/.test(ifMatch.trim())) throw problem(412, TEXT.if_match_malformed);
}

function bodyError(msg: string) {
  return problem(422, msg, { code: "invalid", errors: [{ loc: ["body"], msg, type: "value_error" }] });
}

function fieldProblem(field: string, msg: string) {
  return problem(422, msg, { code: "invalid", details: { field }, errors: [{ loc: ["body", field], msg, type: "value_error" }] });
}

function checkBody(body: BankChargeDisputeCreate): void {
  if (body.outcome !== "refunded" && body.outcome !== "declined") throw fieldProblem("outcome", "Choose refunded or declined.");
  const amount = body.refunded_amount === undefined || body.refunded_amount === null ? null : String(body.refunded_amount);
  if (body.outcome === "refunded" && amount === null) throw bodyError(TEXT.amount_required);
  if (body.outcome === "declined" && amount !== null) throw bodyError(TEXT.declined_amount);
  if (amount !== null) {
    if (!D.isDecimal(amount) || !D.isPositive(amount)) throw fieldProblem("refunded_amount", "Enter an amount above zero.");
    if ((amount.split(".")[1]?.length ?? 0) > 4) throw fieldProblem("refunded_amount", "Use at most 4 decimal places.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.answered_on ?? ""))) throw fieldProblem("answered_on", "Enter a date.");
  if ((body.bank_reference ?? "").length > 120) throw fieldProblem("bank_reference", "Use at most 120 characters.");
  if ((body.notes ?? "").length > 500) throw fieldProblem("notes", "Use at most 500 characters.");
}

export const disputesMock: DisputesApi = {
  async list(paymentId, opts) {
    requirePermission("finance:read");
    checkIncludeArchived(opts?.includeArchived);
    getPayment(paymentId);
    const rows = disputesTable
      .all()
      .filter((d) => d.payment_id === paymentId && (opts?.includeArchived || !d.archived_at))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return respond(rows);
  },
  create: (paymentId, body) =>
    act(() => {
      requirePermission("finance:write");
      checkBody(body);
      const payment = getPayment(paymentId);
      const charges = payment.bank_charges === null || payment.bank_charges === undefined ? null : String(payment.bank_charges);
      if (charges === null || !D.isPositive(charges)) throw problem(409, TEXT.no_bank_charges, { code: "no_bank_charges" });
      const refunded = body.outcome === "refunded" ? String(body.refunded_amount) : null;
      if (refunded !== null && D.cmp(refunded, charges) > 0) throw problem(409, TEXT.refund_above_charges, { code: "refund_above_charges" });
      if (refunded !== null && !D.fitsMinorUnit(refunded, payment.currency)) throw problem(422, `${payment.currency} amounts can't have that many decimal places.`, { code: "amount_precision" });
      if (disputesTable.all().some((d) => d.payment_id === paymentId && !d.archived_at)) throw problem(409, TEXT.dispute_exists, { code: "dispute_exists" });
      const row: BankChargeDispute = {
        id: mockUuid(),
        payment_id: paymentId,
        outcome: body.outcome,
        currency: payment.currency,
        refunded_amount: refunded === null ? null : D.round(refunded, 4),
        answered_on: body.answered_on,
        bank_reference: body.bank_reference?.trim() ? body.bank_reference.trim() : null,
        notes: body.notes?.trim() ? body.notes.trim() : null,
        archived_at: null,
        version: 1,
        created_at: nowIso(),
      };
      disputesTable.insert(row);
      return row;
    }),
  archive: (paymentId, disputeId, ifMatch) =>
    act(() => {
      requirePermission("finance:write");
      checkIfMatchHeader(ifMatch);
      getPayment(paymentId);
      const row = disputesTable.maybe(disputeId);
      if (!row || row.payment_id !== paymentId) throw problem(404, TEXT.not_found);
      if (row.archived_at) throw problem(409, TEXT.already_archived, { code: "already_archived" });
      checkIfMatch(row.version, ifMatch);
      disputesTable.put({ ...row, archived_at: nowIso(), version: row.version + 1 });
    }),
};

export const disputesApi: DisputesApi = switchable({ mock: disputesMock, http: disputesHttp });

let registered = false;

/** Serve the generated dispute operations in mock mode too. */
export function registerDisputeMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_charge_disputes", ({ path: p, query }) => disputesMock.list(p!.payment_id, { includeArchived: !!query?.include_archived }));
  defineMockOp("create_charge_dispute", ({ path: p, body }) => disputesMock.create(p!.payment_id, body!));
  defineMockOp("archive_charge_dispute", async ({ path: p, ifMatch }) => {
    await disputesMock.archive(p!.payment_id, p!.dispute_id, ifMatch ?? "");
    return undefined as never;
  });
}
