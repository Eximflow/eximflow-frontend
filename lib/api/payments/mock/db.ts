/**
 * The money mock database: one in-memory workspace shared by the invoices, receipts, payments, proceeds and
 * incentives mock adapters, because the backend links them (an allocation settles an invoice and starts its
 * realisation; a note moves the balance; an IRM maps to invoices). Every write enforces the backend's rules with
 * its codes and copy (409 state, 422 input, 412 stale version, 428 missing If-Match, 403 role), bumps versions,
 * and announces the same live events. Amounts are withheld (null) for roles without `finance:read`.
 */
import { dayFromNow, mockError, mockPage } from "@/lib/api/core/mock";
import { etagFor, versionOf } from "@/lib/api/core/etag";
import { currentDemo } from "@/lib/auth/demo";
import { ROLE_PERMISSIONS, type Permission } from "@/lib/permissions-map";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import * as D from "../decimal";
import { addDays, compareDates, daysBetween } from "../dates";
import { conflict, forbidden, notFound, unprocessable } from "../adapter";
import {
  BUCKET_LABELS,
  INCENTIVE_STATUS_LABELS,
  INVOICE_NOTE_KIND_LABELS,
  INVOICE_NOTE_STATUS_LABELS,
  INVOICE_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  REALISATION_STATUS_LABELS,
  REMINDER_STATE_LABELS,
  REMINDER_TONE_LABELS,
  REMITTANCE_STATUS_LABELS,
  CERTIFICATE_STATUS_LABELS,
  type MoneyCopyKey,
} from "../copy";
import { BUCKET_ORDER, buildAgeingReport, bucketFor, fmtMoney, totalsByCurrency, type RateRow, type RuleProblem } from "../logic";
import type { AgeingQuery, AgeingReport, BucketTotal, PaymentSettings, PaymentSettingsUpdate, PaymentsSummary } from "../types";
import {
  balanceValid,
  balanceWithNote,
  composeReminder,
  issuedStatus,
  noteDelta,
  outstandingOf,
  adjustedOf,
  paymentPattern,
  planReminder,
  type Balance,
} from "@/lib/api/invoices/logic";
import type {
  Invoice,
  InvoiceBoard,
  InvoiceBoardQuery,
  InvoiceCreate,
  InvoiceDetail,
  InvoiceFinalize,
  InvoiceGroup,
  InvoiceListQuery,
  InvoiceNote,
  InvoiceNoteCreate,
  InvoiceNotePage,
  InvoiceNoteUpdate,
  InvoicePage,
  InvoiceStatus,
  InvoiceUpdate,
  NotesQuery,
  PaymentPattern,
  Reminder,
  ReminderListItem,
  ReminderOutcome,
  ReminderPage,
  ReminderQuery,
} from "@/lib/api/invoices/api";
import type {
  AllocateRequest,
  AllocateResult,
  Allocation,
  Payment,
  PaymentAdviceSuggestion,
  PaymentCreate,
  PaymentDetail,
  PaymentPage,
  ReceiptQuery,
  StatementImportResult,
  SuggestionList,
} from "@/lib/api/receipts/api";
import { dedupeKey, parseStatementCsv, planAllocation, receiptProblem, suggestMatches, type AllocInvoice } from "@/lib/api/receipts/logic";
import type {
  Certificate,
  CertificateImportResult,
  CertificatePage,
  CertificateQuery,
  Realisation,
  RealisationPage,
  RealisationQuery,
  RemittanceAllocate,
  RemittanceAllocation,
  RemittanceCreate,
  Remittance,
  RemittanceDetail,
  RemittancePage,
  RemittanceQuery,
  StageRecord,
} from "@/lib/api/proceeds/api";
import {
  applyStage,
  certificateEligible,
  initialStages,
  matchCertificate,
  parseCertificateCsv,
  realisationDeadline,
  remittancePlanProblem,
  remittanceProblem,
  remittanceSchemeFor,
  schemeFor,
  stageProblem,
  type FilingFacts,
  type MappableInvoice,
} from "@/lib/api/proceeds/logic";
import type { Incentive, IncentiveCreate, IncentivePage, IncentiveQuery, IncentiveUpdate } from "@/lib/api/incentives/api";
import { computedStatus, evaluateBlockers, incentiveUpdateProblem, OPEN_INCENTIVE_STATUSES, programmeFor, programmesFor } from "@/lib/api/incentives/logic";
import { BANK_ACCOUNTS, BROKER_ID, CUSTOMERS, FX_RATES, KIND, WORKSPACE, customer, salesOrder, shipment, shipmentByDeclaration, uid } from "./directory";

// ---------------------------------------------------------------- records

export interface InvoiceRec {
  id: string;
  ref: string | null;
  kind: "commercial" | "proforma";
  status: InvoiceStatus;
  customer_id: string;
  sales_order_id: string | null;
  shipment_id: string | null;
  currency: string;
  total: string;
  credited: string;
  debited: string;
  settled: string;
  issue_date: string;
  due_date: string;
  payment_terms_days: number | null;
  buyer_reference: string | null;
  pi_number: string | null;
  notes: string | null;
  finalized_at: string | null;
  cancel_reason: string | null;
  settled_on: string | null;
  expected_payment_date: string | null;
  created_at: string;
  version: number;
}

export interface PaymentRec extends Omit<Payment, "status_label" | "unallocated_amount"> {
  dedupe_key: string | null;
}

export interface AllocationRec extends Allocation {
  fx_rate_id: string | null;
}

export interface RealisationRec extends Omit<Realisation, "amounts_visible"> {
  allocation_id: string;
}

export interface RemittanceRec {
  id: string;
  reference: string;
  amount: string;
  currency: string;
  remittance_date: string;
  issue_date: string | null;
  bank_code: string | null;
  branch_code: string | null;
  purpose_code: string | null;
  remitter_name: string | null;
  remitter_country: string | null;
  customer_id: string | null;
  payment_id: string | null;
  notes: string | null;
  pack_code: string;
  created_at: string;
  version: number;
}

export interface ReminderRec extends Reminder {
  invoice_id: string;
}

export interface MoneyState {
  invoices: InvoiceRec[];
  notes: InvoiceNote[];
  reminders: ReminderRec[];
  payments: PaymentRec[];
  allocations: AllocationRec[];
  realisations: RealisationRec[];
  remittances: RemittanceRec[];
  remittanceAllocations: RemittanceAllocation[];
  certificates: Certificate[];
  incentives: Omit<Incentive, "amounts_visible">[];
  settings: PaymentSettings;
  rates: RateRow[];
  seq: Record<string, number>;
}

let state: MoneyState | null = null;
let seeder: (() => MoneyState) | null = null;

/** The seed registers itself (seed.ts) so db.ts has no import cycle. */
export function setMoneySeeder(fn: () => MoneyState): void {
  seeder = fn;
}

export function emptyState(): MoneyState {
  return {
    invoices: [],
    notes: [],
    reminders: [],
    payments: [],
    allocations: [],
    realisations: [],
    remittances: [],
    remittanceAllocations: [],
    certificates: [],
    incentives: [],
    settings: {
      auto_apply_currency: null,
      auto_apply_max_amount: null,
      auto_apply_min_confidence: "0.95",
      charges_caps: {},
      charges_tolerance_pct: "5",
      reminder_min_gap_days: 7,
      reminders_enabled: true,
      version: 1,
    },
    rates: FX_RATES.map((r) => ({ ...r })),
    seq: {},
  };
}

export function db(): MoneyState {
  if (!state) state = seeder ? seeder() : emptyState();
  return state;
}

/** Tests: back to the seed (or a given state). */
export function resetMoneyMock(next?: MoneyState): void {
  state = next ?? null;
}

/** Run a function against a fresh state without touching the shared one (seed building). */
export function withState<T>(s: MoneyState, fn: () => T): T {
  const prev = state;
  state = s;
  try {
    return fn();
  } finally {
    state = prev;
  }
}

// ---------------------------------------------------------------- context

export const today = () => dayFromNow(0);
const now = () => new Date().toISOString();

function permissions(): readonly Permission[] {
  return ROLE_PERMISSIONS[currentDemo()?.identity.role ?? "owner"];
}

/** Amounts visible to the current role (`finance:read`). */
export function amountsVisible(): boolean {
  return permissions().includes("finance:read");
}

let systemDepth = 0;
/** Seeds run as the system: no permission checks. */
export function asSystem<T>(fn: () => T): T {
  systemDepth += 1;
  try {
    return fn();
  } finally {
    systemDepth -= 1;
  }
}

function requireWrite() {
  if (systemDepth) return;
  if (!permissions().includes("finance:write")) throw forbidden("finance:write");
}

/** `statusOk`: trade roles may read status (amounts hidden). */
function requireRead(statusOk = false) {
  if (systemDepth) return;
  const p = permissions();
  if (p.includes("finance:read") || (statusOk && p.includes("trade:read"))) return;
  throw forbidden("finance:read");
}

function nextSeq(series: string): number {
  const s = db().seq;
  s[series] = (s[series] ?? 0) + 1;
  return s[series];
}

function newId(kind: number): string {
  return uid(kind, 5000 + nextSeq(`id:${kind}`));
}

function checkVersion(current: number, ifMatch: string | number | null | undefined, required: boolean) {
  if (ifMatch === undefined || ifMatch === null || ifMatch === "") {
    if (required && !systemDepth) throw mockError(428, "Reload the record before changing it.", { code: "precondition_required" }, "Precondition required");
    return;
  }
  const expected = typeof ifMatch === "number" ? ifMatch : versionOf(ifMatch);
  if (expected !== current) {
    throw mockError(412, "Someone changed this record after you loaded it. Reload and try again.", { current_version: current }, "The record changed since you loaded it");
  }
}

function raise(p: RuleProblem): never {
  if (p.status === 409) throw conflict(p.key, p.params);
  throw unprocessable(p.key, p.params, p.field);
}

function emit(type: string, subject_type: string, subject_id: string, payload: Record<string, unknown> = {}) {
  if (systemDepth) return;
  emitMockStreamEvent({ type, subject_type, subject_id, payload });
}

const hide = <T>(v: T): T | null => (amountsVisible() ? v : null);

// ---------------------------------------------------------------- invoices

function findInvoice(id: string): InvoiceRec {
  const inv = db().invoices.find((i) => i.id === id);
  if (!inv) throw notFound("invoice_not_found");
  return inv;
}

function balance(inv: InvoiceRec): Balance {
  return { total: inv.total, debited: inv.debited, credited: inv.credited, settled: inv.settled };
}

const OPEN = new Set<InvoiceStatus>(["open", "partially_paid"]);
const ISSUED = new Set<InvoiceStatus>(["open", "partially_paid", "paid", "credited"]);

export function invoiceRead(inv: InvoiceRec): Invoice {
  const open = OPEN.has(inv.status);
  const bucket = open ? bucketFor(inv.due_date, today()) : null;
  const cur = (v: string) => hide(D.roundMoney(v, inv.currency));
  return {
    id: inv.id,
    ref: inv.ref,
    kind: inv.kind,
    status: inv.status,
    status_label: INVOICE_STATUS_LABELS[inv.status],
    trade_direction: "export",
    sales_order_id: inv.sales_order_id,
    shipment_id: inv.shipment_id,
    customer_id: inv.customer_id,
    customer_name: customer(inv.customer_id)?.name ?? null,
    pi_number: inv.pi_number,
    buyer_reference: inv.buyer_reference,
    currency: inv.currency,
    issue_date: inv.issue_date,
    due_date: inv.due_date,
    payment_terms_days: inv.payment_terms_days,
    days_overdue: open ? Math.max(daysBetween(inv.due_date, today()), 0) : 0,
    bucket,
    bucket_label: bucket ? BUCKET_LABELS[bucket] : null,
    amounts_visible: amountsVisible(),
    total_amount: cur(inv.total),
    settled_amount: cur(inv.settled),
    outstanding_amount: inv.status === "cancelled" ? cur("0") : cur(outstandingOf(balance(inv))),
    settled_on: inv.settled_on,
    created_at: inv.created_at,
    version: inv.version,
    credited_amount: cur(inv.credited),
    debited_amount: cur(inv.debited),
    adjusted_total: cur(adjustedOf(balance(inv))),
    finalized_at: inv.finalized_at,
    cancel_reason: inv.cancel_reason,
  };
}

function patternFor(customerId: string): PaymentPattern {
  const c = customer(customerId);
  const past = (c?.history ?? []).map((h) => ({ due_date: dayFromNow(h.due_offset), settled_on: dayFromNow(h.paid_offset) }));
  const settled = db()
    .invoices.filter((i) => i.customer_id === customerId && i.status === "paid" && i.settled_on)
    .map((i) => ({ due_date: i.due_date, settled_on: i.settled_on! }));
  return paymentPattern([...past, ...settled]);
}

function allocationRead(a: AllocationRec): Allocation {
  const { fx_rate_id: _id, ...rest } = a;
  void _id;
  if (amountsVisible()) return { ...rest };
  return { ...rest, amount: "0", invoice_amount: "0", bank_charges: "0" };
}

export function invoiceDetail(inv: InvoiceRec): InvoiceDetail {
  const s = db();
  const allocations = s.allocations.filter((a) => a.invoice_id === inv.id);
  return {
    ...invoiceRead(inv),
    allocations: allocations.filter((a) => !a.reversed_at).map(allocationRead),
    reversed_allocations: allocations.filter((a) => a.reversed_at).map(allocationRead),
    adjustments: s.notes.filter((n) => n.invoice_id === inv.id).map(noteRead),
    reminders: s.reminders.filter((r) => r.invoice_id === inv.id).map(reminderRead),
    payment_pattern: patternFor(inv.customer_id),
    expected_payment_date: inv.expected_payment_date,
  };
}

function matchesQuery(inv: InvoiceRec, q: InvoiceListQuery | InvoiceBoardQuery): boolean {
  if (q.status?.length && !q.status.includes(inv.status)) return false;
  if (q.customer_id && inv.customer_id !== q.customer_id) return false;
  if (q.shipment_id && inv.shipment_id !== q.shipment_id) return false;
  if (q.bucket && (!OPEN.has(inv.status) || bucketFor(inv.due_date, today()) !== q.bucket)) return false;
  if (q.q) {
    const needle = q.q.toLowerCase();
    const hay = [inv.ref, inv.pi_number, inv.buyer_reference, customer(inv.customer_id)?.name].filter(Boolean).join(" ").toLowerCase();
    if (!hay.includes(needle)) return false;
  }
  return true;
}

const byNewest = (a: InvoiceRec, b: InvoiceRec) => compareDates(b.issue_date, a.issue_date) || b.created_at.localeCompare(a.created_at);

export function listInvoices(q: InvoiceListQuery = {}): InvoicePage {
  requireRead(true);
  const rows = db().invoices.filter((i) => matchesQuery(i, q)).sort(byNewest).map(invoiceRead);
  return mockPage(rows, { cursor: q.cursor, limit: q.limit ?? 50 });
}

export function boardInvoices(q: InvoiceBoardQuery): InvoiceBoard {
  requireRead(true);
  const rows = db().invoices.filter((i) => matchesQuery(i, q)).sort(byNewest);
  const limit = q.limit ?? 50;
  const group = (key: string, label: string, items: InvoiceRec[], pattern?: PaymentPattern | null): InvoiceGroup => {
    const reads = items.map(invoiceRead);
    return {
      key,
      label,
      count: items.length,
      items: reads.slice(0, limit),
      next_cursor: items.length > limit ? String(limit) : null,
      payment_pattern: pattern ?? null,
      totals: totalsByCurrency(reads.filter((r) => OPEN.has(r.status)).map((r) => ({ currency: r.currency, amount: r.outstanding_amount }))),
    };
  };
  if (q.group_by === "bucket") {
    const open = rows.filter((i) => OPEN.has(i.status));
    const groups = BUCKET_ORDER.map((b) => group(b, BUCKET_LABELS[b], open.filter((i) => bucketFor(i.due_date, today()) === b)));
    return { group_by: "bucket", groups: q.show_empty ? groups : groups.filter((g) => g.count > 0) };
  }
  const ids = [...new Set(rows.map((i) => i.customer_id))];
  const groups = ids
    .map((id) => group(id, customer(id)?.name ?? "Not stated", rows.filter((i) => i.customer_id === id), patternFor(id)))
    .sort((a, b) => a.label.localeCompare(b.label));
  return { group_by: "customer", groups };
}

export function getInvoice(id: string): InvoiceDetail {
  requireRead(true);
  return invoiceDetail(findInvoice(id));
}

function invoicedOnOrder(orderId: string, kind: InvoiceRec["kind"], exclude?: string): string {
  return D.sum(db().invoices.filter((i) => i.sales_order_id === orderId && i.kind === kind && i.status !== "cancelled" && i.id !== exclude).map((i) => i.total));
}

function checkWithinOrder(orderId: string, kind: InvoiceRec["kind"], amount: string, exclude?: string) {
  const order = salesOrder(orderId);
  if (!order) throw notFound("sales_order_not_found");
  const remaining = D.sub(order.total, invoicedOnOrder(orderId, kind, exclude));
  if (D.gt(amount, remaining)) throw unprocessable("over_invoiced", { remaining: fmtMoney(D.max(remaining, "0"), order.currency) }, "amount");
}

function checkShipment(shipmentId: string, orderId: string, customerId: string) {
  const s = shipment(shipmentId);
  if (!s) throw notFound("shipment_not_found");
  if (s.customer_id !== customerId) throw unprocessable("shipment_other_customer", undefined, "shipment_id");
  if (s.sales_order_id !== orderId) throw unprocessable("shipment_other_order", undefined, "shipment_id");
}

function nextInvoiceRef(kind: InvoiceRec["kind"]): string {
  const n = nextSeq(`ref:${kind}`);
  return kind === "proforma" ? `PI-2026-${String(30 + n).padStart(4, "0")}` : `INV-2026-${String(140 + n).padStart(4, "0")}`;
}

export function createInvoice(body: InvoiceCreate, at?: { created_at?: string }): InvoiceDetail {
  requireWrite();
  const order = salesOrder(body.sales_order_id);
  if (!order) throw notFound("sales_order_not_found");
  const kind = body.kind ?? "commercial";
  const remaining = D.sub(order.total, invoicedOnOrder(order.id, kind));
  const amount = body.amount !== undefined && body.amount !== null ? String(body.amount) : kind === "proforma" ? D.roundMoney(D.percentOf(order.total, order.advance_pct), order.currency) : remaining;
  if (!D.isPositiveAmount(amount)) throw unprocessable("amount_not_positive", undefined, "amount");
  if (!D.fitsMinorUnit(amount, order.currency)) throw unprocessable("amount_precision", { currency: order.currency }, "amount");
  checkWithinOrder(order.id, kind, amount);
  if (body.shipment_id) checkShipment(body.shipment_id, order.id, order.customer_id);
  const issue = body.issue_date ?? today();
  const terms = body.due_date ? null : (body.payment_terms_days ?? order.payment_terms_days);
  const due = body.due_date ?? addDays(issue, terms ?? 0);
  if (compareDates(due, issue) < 0) throw unprocessable("due_before_issue", undefined, "due_date");
  const inv: InvoiceRec = {
    id: newId(KIND.invoice),
    ref: null,
    kind,
    status: "draft",
    customer_id: order.customer_id,
    sales_order_id: order.id,
    shipment_id: body.shipment_id ?? null,
    currency: order.currency,
    total: D.roundMoney(amount, order.currency),
    credited: "0",
    debited: "0",
    settled: "0",
    issue_date: issue,
    due_date: due,
    payment_terms_days: terms,
    buyer_reference: body.buyer_reference ?? null,
    pi_number: null,
    notes: body.notes ?? null,
    finalized_at: null,
    cancel_reason: null,
    settled_on: null,
    expected_payment_date: null,
    created_at: at?.created_at ?? now(),
    version: 1,
  };
  db().invoices.unshift(inv);
  emit("invoice.drafted", "invoice", inv.id);
  // The API issues at once unless asked for a draft.
  if (!body.draft) return finalizeInvoice(inv.id, null, inv.version, at?.created_at);
  return invoiceDetail(inv);
}

export function updateInvoice(id: string, body: InvoiceUpdate, ifMatch?: string | number | null): InvoiceDetail {
  requireWrite();
  const inv = findInvoice(id);
  checkVersion(inv.version, ifMatch, true);
  if (inv.status === "cancelled") throw conflict("invoice_cancelled");
  if (inv.status !== "draft") throw conflict("invoice_locked");
  const next = { ...inv };
  if (body.shipment_id !== undefined) {
    if (body.shipment_id) checkShipment(body.shipment_id, inv.sales_order_id!, inv.customer_id);
    next.shipment_id = body.shipment_id;
  }
  if (body.amount !== undefined && body.amount !== null) {
    const a = String(body.amount);
    if (!D.isPositiveAmount(a)) throw unprocessable("amount_not_positive", undefined, "amount");
    if (!D.fitsMinorUnit(a, inv.currency)) throw unprocessable("amount_precision", { currency: inv.currency }, "amount");
    checkWithinOrder(inv.sales_order_id!, inv.kind, a, inv.id);
    next.total = D.roundMoney(a, inv.currency);
  }
  const issue = body.issue_date ?? inv.issue_date;
  next.issue_date = issue;
  if (body.due_date) {
    next.payment_terms_days = null;
    next.due_date = body.due_date;
  } else if (body.payment_terms_days !== undefined && body.payment_terms_days !== null) {
    next.payment_terms_days = body.payment_terms_days;
    next.due_date = addDays(issue, body.payment_terms_days);
  } else if (body.issue_date && inv.payment_terms_days !== null) {
    next.due_date = addDays(issue, inv.payment_terms_days);
  }
  if (compareDates(next.due_date, next.issue_date) < 0) throw unprocessable("due_before_issue", undefined, "due_date");
  if (body.buyer_reference !== undefined) next.buyer_reference = body.buyer_reference;
  if (body.notes !== undefined) next.notes = body.notes;
  const changed = JSON.stringify(next) !== JSON.stringify(inv);
  if (changed) {
    next.version = inv.version + 1;
    Object.assign(inv, next);
    emit("invoice.updated", "invoice", inv.id);
  }
  return invoiceDetail(inv);
}

export function finalizeInvoice(id: string, body: InvoiceFinalize | null, ifMatch?: string | number | null, at?: string): InvoiceDetail {
  requireWrite();
  const inv = findInvoice(id);
  checkVersion(inv.version, ifMatch, true);
  if (inv.status === "cancelled") throw conflict("invoice_cancelled");
  if (inv.status !== "draft") throw conflict("invoice_not_draft");
  checkWithinOrder(inv.sales_order_id!, inv.kind, inv.total, inv.id);
  if (body?.issue_date && body.issue_date !== inv.issue_date) {
    const due = inv.payment_terms_days !== null ? addDays(body.issue_date, inv.payment_terms_days) : inv.due_date;
    if (compareDates(due, body.issue_date) < 0) throw unprocessable("due_before_issue", undefined, "due_date");
    inv.issue_date = body.issue_date;
    inv.due_date = due;
  }
  inv.ref = nextInvoiceRef(inv.kind);
  if (inv.kind === "proforma") inv.pi_number = inv.ref;
  inv.status = "open";
  inv.finalized_at = at ?? now();
  inv.version += 1;
  emit("invoice.issued", "invoice", inv.id, { ref: inv.ref, shipment_id: inv.shipment_id });
  return invoiceDetail(inv);
}

export function transitionInvoice(id: string, body: { to: "cancelled"; reason: string }, ifMatch?: string | number | null): InvoiceDetail {
  requireWrite();
  const inv = findInvoice(id);
  checkVersion(inv.version, ifMatch, true);
  if (!body.reason?.trim()) throw unprocessable("cancel_reason_required", undefined, "reason");
  if (inv.status === "cancelled") throw conflict("invoice_cancelled");
  const s = db();
  if (D.isPositive(inv.settled) || s.allocations.some((a) => a.invoice_id === id && !a.reversed_at)) throw conflict("invoice_has_allocations");
  if (s.notes.some((n) => n.invoice_id === id && n.status === "issued")) throw conflict("invoice_has_notes");
  if (s.remittanceAllocations.some((a) => a.invoice_id === id && !a.reversed_at)) throw conflict("invoice_has_remittances");
  inv.status = "cancelled";
  inv.cancel_reason = body.reason;
  inv.version += 1;
  emit("invoice.cancelled", "invoice", inv.id, { reason: body.reason });
  return invoiceDetail(inv);
}

/** Recompute an issued invoice's status after its balance moved (notes, settlements). */
function rebalance(inv: InvoiceRec, on: string) {
  if (!ISSUED.has(inv.status)) return;
  const before = inv.status;
  inv.status = issuedStatus(balance(inv));
  if (inv.status === "paid" || inv.status === "credited") inv.settled_on = inv.settled_on ?? on;
  else inv.settled_on = null;
  if (before !== inv.status) {
    const event = inv.status === "paid" ? "invoice.paid" : inv.status === "credited" ? "invoice.credited" : before === "paid" || before === "credited" ? "invoice.reopened" : null;
    if (event) emit(event, "invoice", inv.id);
  }
}

// ---------------------------------------------------------------- notes (INV-03)

function noteRead(n: InvoiceNote): InvoiceNote {
  if (amountsVisible()) return { ...n };
  return { ...n, amount: "0", tax_amount: null };
}

export function listNotes(invoiceId: string, q: NotesQuery = {}): InvoiceNotePage {
  requireRead();
  findInvoice(invoiceId);
  const rows = db().notes.filter((n) => n.invoice_id === invoiceId).map(noteRead);
  return mockPage(rows, { cursor: q.cursor, limit: q.limit ?? 50 });
}

function checkNoteBalance(inv: InvoiceRec, after: Balance) {
  if (balanceValid(after)) return;
  const before = balance(inv);
  if (D.gt(after.credited, before.credited)) throw conflict("credit_exceeds_outstanding", { outstanding: fmtMoney(outstandingOf(before), inv.currency) });
  throw conflict("note_reduces_below_settled", { settled: fmtMoney(before.settled, inv.currency) });
}

export function createNote(invoiceId: string, body: InvoiceNoteCreate, at?: string): InvoiceNote {
  requireWrite();
  const inv = findInvoice(invoiceId);
  if (inv.status === "draft") throw conflict("invoice_is_draft");
  if (inv.status === "cancelled") throw conflict("invoice_cancelled");
  const amount = String(body.amount);
  const tax = body.tax_amount === undefined || body.tax_amount === null ? null : String(body.tax_amount);
  for (const [v, f] of [
    [amount, "amount"],
    [tax, "tax_amount"],
  ] as const) {
    if (v !== null && (!D.isDecimal(v) || !D.fitsMinorUnit(v, inv.currency))) throw unprocessable("amount_precision", { currency: inv.currency }, f);
  }
  if (!D.isPositive(amount)) throw unprocessable("amount_not_positive", undefined, "amount");
  if (tax !== null && D.gt(tax, amount)) throw unprocessable("note_tax_exceeds_amount", undefined, "tax_amount");
  checkNoteBalance(inv, balanceWithNote(balance(inv), body.kind, amount));
  const n = nextSeq(`note:${body.kind}`);
  const note: InvoiceNote = {
    id: newId(KIND.note),
    invoice_id: inv.id,
    kind: body.kind,
    kind_label: INVOICE_NOTE_KIND_LABELS[body.kind],
    ref: `${body.kind === "credit" ? "CN" : "DN"}-2026-${String(n).padStart(4, "0")}`,
    status: "issued",
    status_label: INVOICE_NOTE_STATUS_LABELS.issued,
    note_date: body.note_date ?? today(),
    currency: inv.currency,
    amount: D.roundMoney(amount, inv.currency),
    tax_amount: tax === null ? null : D.roundMoney(tax, inv.currency),
    reason: body.reason,
    cancel_reason: null,
    cancelled_at: null,
    created_at: at ?? now(),
    version: 1,
  };
  db().notes.unshift(note);
  if (body.kind === "credit") inv.credited = D.add(inv.credited, amount);
  else inv.debited = D.add(inv.debited, amount);
  rebalance(inv, note.note_date);
  inv.version += 1;
  emit("invoice_note.issued", "invoice_note", note.id, { invoice_id: inv.id, ref: note.ref });
  return noteRead(note);
}

export function updateNote(invoiceId: string, noteId: string, body: InvoiceNoteUpdate, ifMatch?: string | number | null): InvoiceNote {
  requireWrite();
  const inv = findInvoice(invoiceId);
  const note = db().notes.find((n) => n.id === noteId && n.invoice_id === invoiceId);
  if (!note) throw notFound("note_not_found");
  checkVersion(note.version, ifMatch, true);
  if (note.status === "cancelled") throw conflict("note_cancelled");
  const cancelling = body.status === "cancelled";
  const amount = body.amount !== undefined && body.amount !== null ? String(body.amount) : note.amount;
  const tax = body.tax_amount !== undefined ? (body.tax_amount === null ? null : String(body.tax_amount)) : note.tax_amount;
  for (const v of [amount, tax]) if (v !== null && (!D.isDecimal(v) || !D.fitsMinorUnit(v, inv.currency))) throw unprocessable("amount_precision", { currency: inv.currency }, "amount");
  if (!cancelling && tax !== null && D.gt(tax, amount)) throw unprocessable("note_tax_exceeds_amount", undefined, "tax_amount");
  const delta = noteDelta(note, body);
  checkNoteBalance(inv, balanceWithNote(balance(inv), note.kind, delta));
  const before = JSON.stringify(note);
  if (cancelling) {
    note.status = "cancelled";
    note.status_label = INVOICE_NOTE_STATUS_LABELS.cancelled;
    note.cancel_reason = body.cancel_reason ?? null;
    note.cancelled_at = now();
  } else {
    note.amount = D.roundMoney(amount, inv.currency);
    note.tax_amount = tax === null ? null : D.roundMoney(tax, inv.currency);
    if (body.reason) note.reason = body.reason;
    if (body.note_date) note.note_date = body.note_date;
  }
  if (JSON.stringify(note) === before) return noteRead(note);
  note.version += 1;
  if (!D.isZero(delta)) {
    if (note.kind === "credit") inv.credited = D.add(inv.credited, delta);
    else inv.debited = D.add(inv.debited, delta);
    rebalance(inv, note.note_date);
    inv.version += 1;
  }
  emit(cancelling ? "invoice_note.cancelled" : "invoice_note.updated", "invoice_note", note.id, { invoice_id: inv.id });
  return noteRead(note);
}

// ---------------------------------------------------------------- reminders (REM-01)

function reminderRead(r: ReminderRec): Reminder {
  const { invoice_id: _i, ...rest } = r;
  void _i;
  return rest;
}

function priorOf(invoiceId: string) {
  return db()
    .reminders.filter((r) => r.invoice_id === invoiceId && r.approval_status !== "rejected")
    .map((r) => ({ tone: r.tone, drafted_on: r.drafted_on }));
}

export function listReminders(q: ReminderQuery = {}): ReminderPage {
  requireRead(true);
  const within = q.due_within_days ?? 7;
  const t = today();
  const rows: ReminderListItem[] = [];
  for (const inv of db().invoices.filter((i) => OPEN.has(i.status)).sort((a, b) => compareDates(a.due_date, b.due_date))) {
    const days = daysBetween(inv.due_date, t);
    if (days < -within) continue;
    const st = days > 0 ? "overdue" : "due";
    if (q.state && q.state !== st) continue;
    if (q.customer_id && inv.customer_id !== q.customer_id) continue;
    const mine = db().reminders.filter((r) => r.invoice_id === inv.id);
    const last = mine.reduce<ReminderRec | null>((a, b) => (!a || b.drafted_on >= a.drafted_on ? b : a), null);
    const next = db().settings.reminders_enabled ? planReminder(days, priorOf(inv.id), t, db().settings.reminder_min_gap_days) : null;
    rows.push({
      invoice: invoiceRead(inv),
      days_overdue: days,
      last_reminder: last ? reminderRead(last) : null,
      next_tone: next,
      next_tone_label: next ? REMINDER_TONE_LABELS[next] : null,
      reminders_count: mine.length,
      can_draft: next !== null && !mine.some((r) => r.approval_status === "pending"),
      state: st,
      state_label: REMINDER_STATE_LABELS[st],
    });
  }
  return mockPage(rows, { cursor: q.cursor, limit: q.limit ?? 50 });
}

export function draftReminder(invoiceId: string, at?: string): ReminderOutcome & { subject: string; body: string } {
  requireWrite();
  const inv = findInvoice(invoiceId);
  if (!OPEN.has(inv.status)) throw conflict(inv.status === "draft" ? "invoice_is_draft" : inv.status === "cancelled" ? "invoice_cancelled" : "invoice_settled");
  const drafted = at ?? today();
  const days = daysBetween(inv.due_date, drafted);
  const tone = planReminder(days, priorOf(inv.id), drafted, db().settings.reminder_min_gap_days);
  if (!tone) throw conflict("reminder_not_due");
  const c = customer(inv.customer_id);
  if (!c?.contact) throw unprocessable("no_reminder_contact", { customer: c?.name ?? "this customer" });
  const approval_id = newId(KIND.approval);
  const rec: ReminderRec = {
    id: newId(KIND.reminder),
    invoice_id: inv.id,
    tone,
    tone_label: REMINDER_TONE_LABELS[tone],
    drafted_on: drafted,
    days_overdue: days,
    approval_id,
    approval_status: systemDepth ? "approved" : "pending",
  };
  db().reminders.push(rec);
  const draft = composeReminder(tone, {
    company: WORKSPACE.company,
    customer: c.name,
    contact: c.contact,
    invoiceRef: inv.ref ?? "",
    currency: inv.currency,
    outstanding: outstandingOf(balance(inv)),
    dueDate: inv.due_date,
    daysOverdue: days,
  });
  emit("payment.reminder_drafted", "invoice", inv.id, { approval_id, tone });
  emit("approval.created", "invoice", inv.id, { approval_id, action_type: "payment_reminder" });
  return { approval_id, reminder: reminderRead(rec), route: `/approvals?approval=${approval_id}`, ...draft };
}

/** Approvals resolved a drafted reminder (approve sends it through the outbox; reject drops it). */
export function resolveReminderApproval(approvalId: string, decision: "approved" | "rejected"): boolean {
  const r = db().reminders.find((x) => x.approval_id === approvalId);
  if (!r || r.approval_status !== "pending") return false;
  r.approval_status = decision;
  emit(decision === "approved" ? "payment.reminder_sent" : "payment.reminder_rejected", "invoice", r.invoice_id, { approval_id: approvalId });
  return true;
}

// ---------------------------------------------------------------- settings, summary, ageing

export function getSettings(): PaymentSettings {
  requireRead();
  return { ...db().settings, charges_caps: { ...db().settings.charges_caps } };
}

export function updateSettings(body: PaymentSettingsUpdate, ifMatch?: string | number | null): PaymentSettings {
  requireWrite();
  const s = db().settings;
  checkVersion(s.version, ifMatch, false);
  const hasMax = body.auto_apply_max_amount !== undefined && body.auto_apply_max_amount !== null;
  const hasCur = !!body.auto_apply_currency;
  if (hasMax !== hasCur) throw unprocessable("settings_threshold_currency", undefined, "auto_apply_currency");
  db().settings = {
    auto_apply_currency: body.auto_apply_currency ?? null,
    auto_apply_max_amount: hasMax ? D.normalize(String(body.auto_apply_max_amount)) : null,
    auto_apply_min_confidence: D.normalize(String(body.auto_apply_min_confidence)),
    charges_caps: Object.fromEntries(Object.entries(body.charges_caps ?? {}).map(([k, v]) => [k, D.normalize(String(v))])),
    charges_tolerance_pct: D.normalize(String(body.charges_tolerance_pct)),
    reminder_min_gap_days: body.reminder_min_gap_days,
    reminders_enabled: body.reminders_enabled,
    version: s.version + 1,
  };
  emit("payments.settings_updated", "payment", "settings");
  return getSettings();
}

function openInvoices() {
  return db().invoices.filter((i) => OPEN.has(i.status));
}

export function summary(): PaymentsSummary {
  requireRead(true);
  const t = today();
  const visible = amountsVisible();
  const cells = new Map<string, { bucket: (typeof BUCKET_ORDER)[number]; currency: string; amount: string; count: number }>();
  for (const inv of openInvoices()) {
    const bucket = bucketFor(inv.due_date, t);
    const key = `${bucket}|${inv.currency}`;
    const c = cells.get(key) ?? { bucket, currency: inv.currency, amount: "0", count: 0 };
    c.amount = D.add(c.amount, outstandingOf(balance(inv)));
    c.count += 1;
    cells.set(key, c);
  }
  const ageing: BucketTotal[] = [...cells.values()]
    .sort((a, b) => BUCKET_ORDER.indexOf(a.bucket) - BUCKET_ORDER.indexOf(b.bucket) || a.currency.localeCompare(b.currency))
    .map((c) => ({ bucket: c.bucket, label: BUCKET_LABELS[c.bucket], currency: c.currency, amount: visible ? D.roundMoney(c.amount, c.currency) : null, count: c.count }));
  const sumBy = (rows: { currency: string; amount: string }[]) => totalsByCurrency(rows).map((r) => ({ ...r, amount: visible ? r.amount : null }));
  const inMotion = sumBy(openInvoices().map((i) => ({ currency: i.currency, amount: outstandingOf(balance(i)) })));
  const overdue = sumBy(openInvoices().filter((i) => bucketFor(i.due_date, t) !== "current").map((i) => ({ currency: i.currency, amount: outstandingOf(balance(i)) })));
  const unallocated = visible
    ? totalsByCurrency(db().payments.filter((p) => p.status !== "allocated").map((p) => ({ currency: p.currency, amount: D.sub(p.amount, p.allocated_amount) })))
    : [];
  const incentivesDue = sumBy(
    db()
      .incentives.filter((c) => OPEN_INCENTIVE_STATUSES.has(c.status) && c.currency && c.expected_amount)
      .map((c) => ({ currency: c.currency!, amount: c.expected_amount! })),
  );
  return {
    amounts_visible: visible,
    money_in_motion: inMotion,
    overdue,
    ageing,
    unallocated_payments: unallocated,
    incentives_due: incentivesDue,
    incentives_blocked: db().incentives.filter((c) => c.status === "blocked").length,
    realisation_open: db().realisations.filter((r) => r.status === "open").length,
    reminders_waiting: db().reminders.filter((r) => r.approval_status === "pending").length,
  };
}

export function ageing(q: AgeingQuery = {}): AgeingReport {
  requireRead(true);
  // Like the backend: `currency` filters the invoices by their own currency (ADR 0103); the base is always the workspace's.
  const items = openInvoices().filter((inv) => !q.currency || inv.currency === q.currency).map((inv) => ({
    customer_id: inv.customer_id,
    customer_name: customer(inv.customer_id)?.name ?? null,
    currency: inv.currency,
    outstanding: outstandingOf(balance(inv)),
    due_date: inv.due_date,
    secured: shipment(inv.shipment_id)?.secured ?? false,
  }));
  return buildAgeingReport(items, {
    today: today(),
    baseCurrency: WORKSPACE.baseCurrency,
    rates: db().rates,
    groupBy: q.group_by ?? null,
    rateSource: q.rate_source ?? null,
    visible: amountsVisible(),
    timeZone: WORKSPACE.timeZone,
  });
}

// ---------------------------------------------------------------- payments (RCP-01…03)

function findPayment(id: string): PaymentRec {
  const p = db().payments.find((x) => x.id === id);
  if (!p) throw notFound("payment_not_found");
  return p;
}

function paymentRead(p: PaymentRec): Payment {
  const { dedupe_key: _k, ...rest } = p;
  void _k;
  return {
    ...rest,
    status_label: PAYMENT_STATUS_LABELS[p.status],
    unallocated_amount: D.roundMoney(D.sub(p.amount, p.allocated_amount), p.currency),
  };
}

let forwardLookup: ((paymentId: string) => PaymentDetail["forward_utilisations"]) | null = null;

/** The forward-contract mock (p1.ts) says which utilisations a receipt carries (RCP-01). */
export function setForwardUtilisationLookup(fn: (paymentId: string) => PaymentDetail["forward_utilisations"]): void {
  forwardLookup = fn;
}

export function paymentDetail(p: PaymentRec): PaymentDetail {
  const all = db().allocations.filter((a) => a.payment_id === p.id);
  return {
    ...paymentRead(p),
    forward_utilisations: forwardLookup?.(p.id) ?? [],
    allocations: all.filter((a) => !a.reversed_at).map(allocationRead),
    reversed_allocations: all.filter((a) => a.reversed_at).map(allocationRead),
    // BE #910: the mock seeds no scrip sales; the backend default is 0 and an empty list (FE #563 builds the real ones).
    scrip_sale_uses: [],
    scrip_sales_amount: "0.0000",
  };
}

export function listPayments(q: ReceiptQuery = {}): PaymentPage {
  requireRead();
  const rows = db()
    .payments.filter((p) => (!q.status?.length || q.status.includes(p.status)) && (!q.payer_party_id || p.payer_party_id === q.payer_party_id))
    .sort((a, b) => compareDates(b.value_date, a.value_date) || b.created_at.localeCompare(a.created_at))
    .map(paymentRead);
  return mockPage(rows, { cursor: q.cursor, limit: q.limit ?? 50 });
}

export function getPayment(id: string): PaymentDetail {
  requireRead();
  return paymentDetail(findPayment(id));
}

function matchSettings() {
  const s = db().settings;
  return {
    charges_tolerance_pct: s.charges_tolerance_pct,
    charges_caps: s.charges_caps,
    auto_apply_min_confidence: s.auto_apply_min_confidence,
    auto_apply_max_amount: s.auto_apply_max_amount,
    auto_apply_currency: s.auto_apply_currency,
  };
}

function allocInvoice(inv: InvoiceRec): AllocInvoice {
  return {
    id: inv.id,
    ref: inv.ref,
    status: inv.status,
    currency: inv.currency,
    outstanding: outstandingOf(balance(inv)),
    customer_id: inv.customer_id,
    customer_name: customer(inv.customer_id)?.name ?? null,
    due_date: inv.due_date,
    issue_date: inv.issue_date,
    buyer_reference: inv.buyer_reference,
    pi_number: inv.pi_number,
  };
}

function rawSuggestions(p: PaymentRec) {
  const duplicate = !!p.bank_reference && db().payments.some((x) => x.id !== p.id && x.bank_reference && x.bank_reference.replace(/\W/g, "") === p.bank_reference!.replace(/\W/g, ""));
  return suggestMatches(
    { ...p, bank_charges: p.bank_charges },
    openInvoices().map(allocInvoice),
    db().rates,
    matchSettings(),
    { duplicateReference: duplicate },
  );
}

export function recordPayment(body: PaymentCreate, at?: string): PaymentDetail {
  requireWrite();
  const p = receiptProblem(body);
  if (p) raise(p);
  if (body.payer_party_id && !customer(body.payer_party_id)) throw unprocessable("payer_not_found", undefined, "payer_party_id");
  if (body.bank_account_id && !BANK_ACCOUNTS.some((b) => b.id === body.bank_account_id && b.currency === body.currency))
    throw unprocessable("bank_account_invalid", { currency: body.currency }, "bank_account_id");
  const key = dedupeKey({ bank_reference: body.bank_reference, amount: String(body.amount), currency: body.currency, value_date: body.value_date });
  if (key && db().payments.some((x) => x.dedupe_key === key)) throw conflict("duplicate_payment");
  const rec: PaymentRec = {
    id: newId(KIND.payment),
    amount: D.roundMoney(String(body.amount), body.currency),
    currency: body.currency,
    value_date: body.value_date,
    payer_party_id: body.payer_party_id ?? null,
    payer_name: body.payer_name ?? customer(body.payer_party_id)?.name ?? null,
    remitter_text: body.remitter_text ?? null,
    bank_reference: body.bank_reference ?? null,
    bank_charges: body.bank_charges === undefined || body.bank_charges === null ? null : D.roundMoney(String(body.bank_charges), body.currency),
    converted_amount: body.converted_amount === undefined || body.converted_amount === null ? null : D.roundMoney(String(body.converted_amount), body.converted_currency!),
    converted_currency: body.converted_currency ?? null,
    fx_rate: body.fx_rate === undefined || body.fx_rate === null ? null : D.normalize(String(body.fx_rate)),
    fx_rate_date: body.fx_rate_date ?? null,
    source: body.source ?? "manual",
    source_document_id: body.source_document_id ?? null,
    bank_account_id: body.bank_account_id ?? BANK_ACCOUNTS.find((b) => b.currency === body.currency)?.id ?? null,
    allocated_amount: "0",
    status: "unallocated",
    created_at: at ?? now(),
    version: 1,
    dedupe_key: key,
  };
  db().payments.unshift(rec);
  emit("payment.recorded", "payment", rec.id);
  // Auto-apply only under the tenant's threshold (off by default: no auto_apply_currency).
  const s = db().settings;
  if (s.auto_apply_currency && !systemDepth) {
    const best = rawSuggestions(rec)[0];
    if (best?.auto_apply_eligible) {
      allocateInternal(rec, { confidence: best.confidence, lines: best.lines.map((l) => ({ invoice_id: l.invoice_id, amount: l.amount, bank_charges: l.bank_charges, fx_rate_id: l.fx_rate_id })) }, "auto");
    }
  }
  return paymentDetail(rec);
}

export function paymentSuggestions(id: string): SuggestionList {
  requireRead();
  const p = findPayment(id);
  const suggestions = rawSuggestions(p);
  const label = suggestions.length ? `${suggestions.length} possible ${suggestions.length === 1 ? "match" : "matches"}` : "No open invoice matches this payment";
  return { label, payment: paymentRead(p), suggestions };
}

function filingFacts(r: RealisationRec, inv: InvoiceRec, payment: PaymentRec | null): FilingFacts {
  const c = customer(inv.customer_id);
  return {
    declaration_ref: r.declaration_ref,
    declaration_date: r.declaration_date,
    invoice_ref: inv.ref,
    invoice_date: inv.issue_date,
    invoice_currency: inv.currency,
    invoice_amount: D.roundMoney(inv.total, inv.currency),
    realised_amount: r.amount ?? "0",
    realised_on: r.realised_on,
    payment_reference: payment?.bank_reference ?? null,
    bank_advice_ref: null,
    buyer_name: c?.name ?? null,
    buyer_country: c?.country ?? null,
  };
}

/** Start the realisation record for a commercial invoice the pack tracks (backend RealisationService.start). */
function startRealisation(payment: PaymentRec, alloc: AllocationRec, inv: InvoiceRec): string | null {
  const scheme = schemeFor(WORKSPACE.pack);
  if (!scheme || inv.kind !== "commercial") return null;
  const s = shipment(inv.shipment_id);
  const exportDate = s?.declaration_date ?? inv.issue_date;
  const deadline = realisationDeadline(scheme, exportDate, inv.currency);
  const rec: RealisationRec = {
    id: newId(KIND.realisation),
    allocation_id: alloc.id,
    amount: D.roundMoney(D.add(alloc.invoice_amount, alloc.bank_charges), inv.currency),
    currency: inv.currency,
    current_stage: scheme.stages[0].code,
    current_stage_label: scheme.stages[0].name,
    next_stage: scheme.stages[1]?.code ?? null,
    customs_declaration_id: s?.declaration_id ?? null,
    declaration_ref: s?.declaration_ref ?? null,
    declaration_date: s?.declaration_date ?? null,
    deadline,
    deadline_passed: compareDates(deadline, today()) < 0,
    filing_draft: null,
    filing_name: scheme.filing_name,
    invoice_id: inv.id,
    invoice_ref: inv.ref,
    pack_code: scheme.pack_code,
    payment_id: payment.id,
    realised_on: payment.value_date,
    scheme: scheme.name,
    shipment_id: inv.shipment_id,
    stages: initialStages(scheme, payment.value_date),
    status: "open",
    status_label: REALISATION_STATUS_LABELS.open,
    version: 1,
  };
  db().realisations.unshift(rec);
  emit("realisation.started", "realisation", rec.id, { invoice_id: inv.id });
  return rec.id;
}

function allocateInternal(p: PaymentRec, body: AllocateRequest, method: "confirmed" | "auto", at?: string): AllocateResult {
  const invoices = new Map(db().invoices.map((i) => [i.id, allocInvoice(i)] as const));
  const plan = planAllocation(p, body, invoices, db().rates, matchSettings());
  if (!plan.ok) {
    if (plan.problem.key === "invoice_not_found") throw notFound("invoice_not_found");
    raise(plan.problem);
  }
  const realisationIds: string[] = [];
  const touched: InvoiceRec[] = [];
  for (const line of plan.lines) {
    const inv = findInvoice(line.invoice_id);
    const alloc: AllocationRec = {
      id: newId(KIND.allocation),
      payment_id: p.id,
      invoice_id: inv.id,
      invoice_ref: inv.ref,
      invoice_currency: inv.currency,
      currency: p.currency,
      amount: line.amount,
      invoice_amount: line.invoice_amount,
      bank_charges: line.bank_charges,
      fx_rate: line.rate?.rate ?? null,
      fx_rate_date: line.rate?.rate_date ?? null,
      fx_rate_id: line.rate?.id ?? null,
      method,
      confidence: body.confidence === undefined || body.confidence === null ? null : D.normalize(String(body.confidence)),
      created_at: at ?? now(),
      reversed_at: null,
      reversed_by: null,
      reversal_reason: null,
    };
    db().allocations.push(alloc);
    inv.settled = D.add(inv.settled, D.add(line.invoice_amount, line.bank_charges));
    rebalance(inv, p.value_date);
    inv.version += 1;
    touched.push(inv);
    const rid = startRealisation(p, alloc, inv);
    if (rid) realisationIds.push(rid);
  }
  p.allocated_amount = D.roundMoney(D.add(p.allocated_amount, plan.total), p.currency);
  p.status = D.eq(p.allocated_amount, p.amount) ? "allocated" : "partially_allocated";
  p.version += 1;
  emit(method === "auto" ? "payment.auto_allocated" : "payment.allocated", "payment", p.id, { invoices: touched.map((i) => i.ref) });
  return { payment: paymentDetail(p), invoices: touched.map(invoiceRead), realisation_ids: realisationIds };
}

export function allocatePayment(id: string, body: AllocateRequest, ifMatch?: string | number | null, at?: string): AllocateResult {
  requireWrite();
  const p = findPayment(id);
  checkVersion(p.version, ifMatch, false);
  return allocateInternal(p, body, "confirmed", at);
}

export function undoAllocation(paymentId: string, allocationId: string, reason: string | null | undefined, ifMatch?: string | number | null): PaymentDetail {
  requireWrite();
  const p = findPayment(paymentId);
  checkVersion(p.version, ifMatch, true);
  const a = db().allocations.find((x) => x.id === allocationId && x.payment_id === paymentId);
  if (!a) throw notFound("allocation_not_found");
  if (a.reversed_at) throw conflict("allocation_reversed");
  const record = db().realisations.find((r) => r.allocation_id === a.id && r.status !== "cancelled");
  if (record) {
    const started = record.stages.filter((s) => s.done).length > 1;
    if (record.status === "complete" || started) throw conflict("realisation_in_progress", undefined, { realisation_id: record.id });
  }
  const inv = findInvoice(a.invoice_id);
  inv.settled = D.sub(inv.settled, D.add(a.invoice_amount, a.bank_charges));
  inv.settled_on = null;
  rebalance(inv, p.value_date);
  inv.version += 1;
  p.allocated_amount = D.roundMoney(D.sub(p.allocated_amount, a.amount), p.currency);
  p.status = D.isZero(p.allocated_amount) ? "unallocated" : "partially_allocated";
  p.version += 1;
  a.reversed_at = now();
  a.reversed_by = currentDemo()?.identity.userId ?? null;
  a.reversal_reason = reason ?? null;
  if (record) {
    record.status = "cancelled";
    record.status_label = REALISATION_STATUS_LABELS.cancelled;
    record.version += 1;
    emit("realisation.cancelled", "realisation", record.id);
  }
  emit("payment.allocation_reversed", "payment", p.id, { allocation_id: a.id, invoice: inv.ref });
  return paymentDetail(p);
}

export function importStatement(text: string, currency?: string | null): StatementImportResult {
  requireWrite();
  const parsed = parseStatementCsv(text, currency);
  if ("key" in parsed) raise(parsed);
  const created: Payment[] = [];
  let duplicates = 0;
  const issues = [...parsed.issues];
  for (const row of parsed.rows) {
    const key = dedupeKey({ bank_reference: row.body.bank_reference, amount: String(row.body.amount), currency: row.body.currency, value_date: row.body.value_date });
    if (key && db().payments.some((x) => x.dedupe_key === key)) {
      duplicates += 1;
      continue;
    }
    try {
      created.push(paymentRead(findPayment(recordPayment(row.body).id)));
    } catch (err) {
      issues.push({ line_no: row.line_no, code: "rejected", detail: err instanceof Error ? err.message : "Rejected" });
    }
  }
  return { account: null, already_imported: false, created, format: parsed.format, issues, skipped_debits: parsed.skipped_debits, skipped_duplicates: duplicates };
}

/** AI twin of RCP-02: a bank advice email read into a payment for a person to check. Synthetic but consistent. */
export function suggestPayment(messageId: string): PaymentAdviceSuggestion {
  requireWrite();
  const inv = openInvoices().find((i) => i.currency === "USD") ?? openInvoices()[0];
  if (!inv) {
    return { ai_run_id: null, confidence: null, evidence: [], invoice_candidates: [], is_payment_advice: false, message_id: messageId, model: null, next_step: "This email isn't a payment advice.", payer_name: null, payer_party_id: null, payment: null, prompt_version: null, thread_id: uid(KIND.message, 1), warnings: [] };
  }
  const c = customer(inv.customer_id)!;
  const amount = D.roundMoney(outstandingOf(balance(inv)), inv.currency);
  return {
    ai_run_id: uid(KIND.message, 900),
    confidence: "0.93",
    evidence: [
      { field: "amount", found: true, quote: `We have remitted ${inv.currency} ${amount} today` },
      { field: "bank_reference", found: true, quote: "Our ref: TT26-118-4471" },
      { field: "invoice", found: true, quote: `against invoice ${inv.ref}` },
    ],
    invoice_candidates: [{ invoice_id: inv.id, ref: inv.ref ?? "", currency: inv.currency, outstanding_amount: amount, due_date: inv.due_date, matched_by: "reference" }],
    is_payment_advice: true,
    message_id: messageId,
    model: "synthetic",
    next_step: "Check the amount and value date, then record the payment.",
    payer_name: c.name,
    payer_party_id: c.id,
    payment: { amount, currency: inv.currency, value_date: today(), bank_reference: "TT26-118-4471", payer_party_id: c.id, payer_name: c.name, remitter_text: `${c.name.toUpperCase()} ${inv.ref}`, source: "advice_email" },
    prompt_version: "payment_advice@3",
    thread_id: uid(KIND.message, 1),
    warnings: [],
  };
}

// ---------------------------------------------------------------- realisation (RLS-01, RLS-04)

function realisationRead(r: RealisationRec): Realisation {
  const { allocation_id: _a, ...rest } = r;
  void _a;
  return { ...rest, amount: hide(r.amount), amounts_visible: amountsVisible(), deadline_passed: !!r.deadline && r.status === "open" && compareDates(r.deadline, today()) < 0 };
}

export function listRealisations(q: RealisationQuery = {}): RealisationPage {
  requireRead(true);
  const rows = db()
    .realisations.filter(
      (r) =>
        (!q.realisation_id || r.id === q.realisation_id) &&
        (!q.status?.length || q.status.includes(r.status)) &&
        (!q.stage || r.current_stage === q.stage) &&
        (!q.invoice_id || r.invoice_id === q.invoice_id) &&
        (!q.shipment_id || r.shipment_id === q.shipment_id),
    )
    .sort((a, b) => compareDates(a.deadline ?? "9999-12-31", b.deadline ?? "9999-12-31"))
    .map(realisationRead);
  return mockPage(rows, { cursor: q.cursor, limit: q.limit ?? 50 });
}

export function recordStage(id: string, body: StageRecord, ifMatch?: string | number | null): Realisation {
  requireWrite();
  const r = db().realisations.find((x) => x.id === id);
  if (!r) throw notFound("realisation_not_found");
  checkVersion(r.version, ifMatch, false);
  const scheme = schemeFor(r.pack_code);
  const p = stageProblem(r, body.stage, scheme);
  if (p) raise(p);
  const inv = findInvoice(r.invoice_id);
  // An opening realisation (imported, ADR 0114) has no payment recorded here.
  const payment = r.payment_id ? findPayment(r.payment_id) : null;
  const next = applyStage({ ...realisationRead(r), amount: r.amount }, body, scheme!, today(), filingFacts(r, inv, payment));
  Object.assign(r, { ...next, allocation_id: r.allocation_id });
  delete (r as Partial<Realisation>).amounts_visible;
  emit("realisation.stage_recorded", "realisation", r.id, { stage: body.stage });
  if (r.status === "complete") emit("realisation.completed", "realisation", r.id);
  return realisationRead(r);
}

// ---------------------------------------------------------------- inward remittances (RLS-02/03)

function irmLive(id: string) {
  return db().remittanceAllocations.filter((a) => a.remittance_id === id && !a.reversed_at);
}

function remittanceRead(r: RemittanceRec): RemittanceDetail {
  const scheme = remittanceSchemeFor(r.pack_code);
  const allocated = D.sum(irmLive(r.id).map((a) => a.amount));
  const status = D.isZero(allocated) ? "unallocated" : D.gte(allocated, r.amount) ? "allocated" : "partially_allocated";
  const all = db().remittanceAllocations.filter((a) => a.remittance_id === r.id);
  const visible = amountsVisible();
  const amt = (v: string) => (visible ? D.roundMoney(v, r.currency) : "0");
  return {
    id: r.id,
    reference: r.reference,
    reference_label: scheme?.reference_label ?? "Reference",
    amount: amt(r.amount),
    allocated_amount: amt(allocated),
    available_amount: amt(D.sub(r.amount, allocated)),
    currency: r.currency,
    remittance_date: r.remittance_date,
    issue_date: r.issue_date,
    bank_code: r.bank_code,
    branch_code: r.branch_code,
    purpose_code: r.purpose_code,
    purpose_label: scheme?.purpose_codes.find((p) => p.code === r.purpose_code)?.name ?? null,
    certificate_eligible: certificateEligible(scheme, r.purpose_code),
    remitter_name: r.remitter_name,
    remitter_country: r.remitter_country,
    customer_id: r.customer_id,
    payment_id: r.payment_id,
    notes: r.notes,
    pack_code: r.pack_code,
    scheme: scheme?.name ?? "",
    status,
    status_label: REMITTANCE_STATUS_LABELS[status],
    created_at: r.created_at,
    version: r.version,
    allocations: all.filter((a) => !a.reversed_at),
    reversed_allocations: all.filter((a) => a.reversed_at),
  };
}

function remittanceSummary(d: RemittanceDetail): Remittance {
  const { allocations, reversed_allocations, ...rest } = d;
  void allocations;
  void reversed_allocations;
  return rest;
}

function findIrm(id: string): RemittanceRec {
  const r = db().remittances.find((x) => x.id === id);
  if (!r) throw notFound("remittance_not_found");
  return r;
}

export function listIrms(q: RemittanceQuery = {}): RemittancePage {
  requireRead();
  const rows = db()
    .remittances.map(remittanceRead)
    .filter(
      (r) =>
        (!q.status?.length || q.status.includes(r.status)) &&
        (!q.customer_id || r.customer_id === q.customer_id) &&
        (!q.payment_id || r.payment_id === q.payment_id) &&
        (!q.q || `${r.reference} ${r.remitter_name ?? ""}`.toLowerCase().includes(q.q.toLowerCase())),
    )
    .sort((a, b) => compareDates(b.remittance_date, a.remittance_date))
    .map(remittanceSummary);
  return mockPage(rows, { cursor: q.cursor, limit: q.limit ?? 50 });
}

export function getIrm(id: string): RemittanceDetail {
  requireRead();
  return remittanceRead(findIrm(id));
}

export function createIrm(body: RemittanceCreate, at?: string): RemittanceDetail {
  requireWrite();
  const scheme = remittanceSchemeFor(WORKSPACE.pack);
  const payment = body.payment_id ? db().payments.find((p) => p.id === body.payment_id) : null;
  if (body.payment_id && !payment) throw notFound("payment_not_found");
  const p = remittanceProblem(body, scheme, payment?.currency);
  if (p) raise(p);
  if (body.customer_id && !customer(body.customer_id)) throw unprocessable("payer_not_found", undefined, "customer_id");
  if (db().remittances.some((r) => r.reference.toUpperCase() === body.reference.toUpperCase())) throw conflict("duplicate_remittance");
  const rec: RemittanceRec = {
    id: newId(KIND.remittance),
    reference: body.reference,
    amount: D.roundMoney(String(body.amount), body.currency),
    currency: body.currency,
    remittance_date: body.remittance_date,
    issue_date: body.issue_date ?? null,
    bank_code: body.bank_code ?? null,
    branch_code: body.branch_code ?? null,
    purpose_code: body.purpose_code ?? null,
    remitter_name: body.remitter_name ?? null,
    remitter_country: body.remitter_country ?? null,
    customer_id: body.customer_id ?? payment?.payer_party_id ?? null,
    payment_id: body.payment_id ?? null,
    notes: body.notes ?? null,
    pack_code: WORKSPACE.pack,
    created_at: at ?? now(),
    version: 1,
  };
  db().remittances.unshift(rec);
  emit("remittance.recorded", "inward_remittance", rec.id);
  return remittanceRead(rec);
}

export function allocateIrm(id: string, body: RemittanceAllocate, ifMatch?: string | number | null, at?: string): RemittanceDetail {
  requireWrite();
  const r = findIrm(id);
  checkVersion(r.version, ifMatch, true);
  const available = D.sub(r.amount, D.sum(irmLive(r.id).map((a) => a.amount)));
  const mappable = new Map<string, MappableInvoice>(
    db().invoices.map((i) => [
      i.id,
      {
        id: i.id,
        ref: i.ref,
        status: i.status,
        currency: i.currency,
        value: adjustedOf(balance(i)),
        mapped: D.sum(db().remittanceAllocations.filter((a) => a.invoice_id === i.id && !a.reversed_at).map((a) => a.amount)),
      },
    ]),
  );
  const p = remittancePlanProblem({ currency: r.currency, available_amount: available }, body.lines, mappable);
  if (p) {
    if (p.key === "invoice_not_found") throw notFound("invoice_not_found");
    raise(p);
  }
  for (const l of body.lines) {
    const inv = l.invoice_id ? findInvoice(l.invoice_id) : null;
    const ship = l.customs_declaration_id
      ? (shipment(inv?.shipment_id) ?? null)
      : l.declaration_ref
        ? shipmentByDeclaration(l.declaration_ref)
        : shipment(inv?.shipment_id);
    db().remittanceAllocations.push({
      id: newId(KIND.remittanceAllocation),
      remittance_id: r.id,
      amount: D.roundMoney(String(l.amount), r.currency),
      currency: r.currency,
      invoice_id: inv?.id ?? null,
      invoice_ref: inv?.ref ?? null,
      customs_declaration_id: l.customs_declaration_id ?? ship?.declaration_id ?? null,
      declaration_ref: l.declaration_ref ?? ship?.declaration_ref ?? null,
      declaration_date: l.declaration_date ?? ship?.declaration_date ?? null,
      port_code: l.port_code ?? ship?.port_code ?? null,
      shipment_id: ship?.id ?? inv?.shipment_id ?? null,
      created_at: at ?? now(),
      reversed_at: null,
      reversed_by: null,
      reversal_reason: null,
    });
  }
  r.version += 1;
  emit("remittance.allocated", "inward_remittance", r.id);
  return remittanceRead(r);
}

export function undoIrmAllocation(id: string, allocationId: string, reason?: string | null, ifMatch?: string | number | null): RemittanceDetail {
  requireWrite();
  const r = findIrm(id);
  checkVersion(r.version, ifMatch, true);
  const a = db().remittanceAllocations.find((x) => x.id === allocationId && x.remittance_id === id);
  if (!a) throw notFound("remittance_allocation_not_found");
  if (a.reversed_at) throw conflict("remittance_allocation_reversed");
  a.reversed_at = now();
  a.reversed_by = currentDemo()?.identity.userId ?? null;
  a.reversal_reason = reason ?? null;
  r.version += 1;
  emit("remittance.allocation_reversed", "inward_remittance", r.id, { allocation_id: a.id });
  return remittanceRead(r);
}

// ---------------------------------------------------------------- certificates (RLS-04)

export function listCertificates(q: CertificateQuery = {}): CertificatePage {
  requireRead();
  const rows = db()
    .certificates.filter(
      (c) =>
        (!q.match_status?.length || q.match_status.includes(c.match_status)) &&
        (!q.q || `${c.number} ${c.declaration_ref ?? ""} ${c.bill_ref ?? ""}`.toLowerCase().includes(q.q.toLowerCase())),
    )
    .sort((a, b) => compareDates(b.issued_on, a.issued_on))
    .map((c) => ({ ...c, realised_amount: amountsVisible() ? c.realised_amount : "0" }));
  return mockPage(rows, { cursor: q.cursor, limit: q.limit ?? 50 });
}

export function importCertificates(text: string, at?: string): CertificateImportResult {
  requireWrite();
  const scheme = schemeFor(WORKSPACE.pack);
  if (!scheme?.certificate_name) throw unprocessable("certificates_not_in_pack");
  const parsed = parseCertificateCsv(text);
  if ("key" in parsed) raise(parsed);
  const created: Certificate[] = [];
  const rematched: Certificate[] = [];
  let duplicates = 0;
  let matched = 0;
  let unmatched = 0;
  for (const row of parsed.rows) {
    if (db().certificates.some((c) => c.number === row.number)) {
      duplicates += 1;
      continue;
    }
    const open = db().realisations.map((r) => ({ id: r.id, status: r.status, currency: r.currency, amount: r.amount ?? "0", declaration_ref: r.declaration_ref, invoice_ref: r.invoice_ref }));
    const m = matchCertificate(row, open);
    const cert: Certificate = {
      id: newId(KIND.certificate),
      name: scheme.certificate_name,
      number: row.number,
      issued_on: row.issued_on,
      declaration_ref: row.declaration_ref,
      declaration_date: row.declaration_date,
      port_code: row.port_code,
      bill_ref: row.bill_ref,
      currency: row.currency,
      realised_amount: D.roundMoney(row.realised_amount, row.currency),
      realised_on: row.realised_on,
      source: "import",
      status: row.status,
      status_label: CERTIFICATE_STATUS_LABELS[row.status],
      match_status: m.status,
      match_label: m.label,
      match_note: m.note,
      match_note_label: m.note_label,
      realisation_ids: m.realisation_ids,
      pack_code: scheme.pack_code,
      utilisation: null,
      created_at: at ?? now(),
    };
    db().certificates.unshift(cert);
    created.push(cert);
    if (m.status === "matched") {
      matched += 1;
      for (const rid of m.realisation_ids) completeFromCertificate(rid, cert);
    } else unmatched += 1;
  }
  emit("certificates.imported", "realisation_certificate", created[0]?.id ?? "none", { matched, unmatched });
  return { created, duplicates, format: "csv", issues: parsed.issues, matched, name: scheme.certificate_name, rematched, rows: parsed.rows.length + parsed.issues.length, unmatched };
}

/** A matched certificate completes the realisation: every remaining stage is recorded with its number. */
function completeFromCertificate(realisationId: string, cert: Certificate) {
  const r = db().realisations.find((x) => x.id === realisationId);
  if (!r || r.status !== "open") return;
  const last = r.stages[r.stages.length - 1];
  r.stages = r.stages.map((s) => (s.done ? s : { ...s, done: true, occurred_on: s.code === last.code ? cert.issued_on : cert.realised_on, reference: s.code === last.code ? cert.number : s.reference, recorded_by: "person" }));
  r.current_stage = last.code;
  r.current_stage_label = last.name;
  r.next_stage = null;
  r.status = "complete";
  r.status_label = REALISATION_STATUS_LABELS.complete;
  r.version += 1;
  emit("realisation.certified", "realisation", r.id, { certificate: cert.number });
}

// ---------------------------------------------------------------- incentives (INC-01/02)

type IncentiveRec = MoneyState["incentives"][number];

function incentiveRead(c: IncentiveRec): Incentive {
  const visible = amountsVisible();
  return {
    ...c,
    amounts_visible: visible,
    expected_amount: visible ? c.expected_amount : null,
    claimed_amount: visible ? c.claimed_amount : null,
    received_amount: visible ? c.received_amount : null,
  };
}

function findIncentive(id: string): IncentiveRec {
  const c = db().incentives.find((x) => x.id === id);
  if (!c) throw notFound("incentive_not_found");
  return c;
}

function factsFor(c: Pick<IncentiveRec, "declaration_ref" | "declaration_data" | "invoice_id">) {
  const inv = c.invoice_id ? db().invoices.find((i) => i.id === c.invoice_id) : null;
  return {
    declaration_ref: c.declaration_ref,
    declaration: (c.declaration_data ?? {}) as Record<string, unknown>,
    invoice_ref: inv?.ref ?? null,
    invoice_amount: inv ? inv.total : null,
    invoice_currency: inv?.currency ?? null,
  };
}

export function listIncentives(q: IncentiveQuery = {}): IncentivePage {
  requireRead(true);
  const rows = db()
    .incentives.filter(
      (c) => (!q.status?.length || q.status.includes(c.status)) && (!q.programme || c.programme_code === q.programme) && (!q.shipment_id || c.shipment_id === q.shipment_id),
    )
    .map(incentiveRead);
  return mockPage(rows, { cursor: q.cursor, limit: q.limit ?? 50 });
}

export function getIncentive(id: string): Incentive {
  requireRead(true);
  return incentiveRead(findIncentive(id));
}

function checkAmounts(currency: string | null, values: (string | number | null | undefined)[]) {
  const present = values.filter((v) => v !== null && v !== undefined).map(String);
  if (present.length && !currency) throw unprocessable("incentive_amounts_currency", undefined, "currency");
  for (const v of present) {
    if (!D.isDecimal(v) || D.isNegative(v)) throw unprocessable("amount_not_positive");
    if (!D.fitsMinorUnit(v, currency!)) throw unprocessable("amount_precision", { currency: currency! });
  }
}

function maybeDraftAmendment(c: IncentiveRec, before: string[]) {
  const amend = c.blockers.filter((b) => b.action === "amend_declaration");
  const codes = c.blockers.map((b) => b.code);
  if (amend.length && c.broker_party_id && JSON.stringify(codes) !== JSON.stringify(before)) {
    c.amendment_approval_id = newId(KIND.approval);
    emit("incentive.amendment_drafted", "incentive_claim", c.id, { approval_id: c.amendment_approval_id });
    emit("approval.created", "incentive_claim", c.id, { approval_id: c.amendment_approval_id, action_type: "declaration_amendment" });
  }
  if (!amend.length) c.amendment_approval_id = null;
}

export function createIncentive(body: IncentiveCreate, at?: string): Incentive {
  requireWrite();
  const programmes = programmesFor(WORKSPACE.pack);
  if (!programmes.length) throw unprocessable("no_programmes");
  const programme = programmeFor(WORKSPACE.pack, body.programme_code);
  if (!programme) throw unprocessable("programme_unknown", { programme: body.programme_code }, "programme_code");
  const s = shipment(body.shipment_id);
  if (!s) throw notFound("shipment_not_found");
  if (db().incentives.some((c) => c.shipment_id === s.id && c.programme_code === programme.code)) throw conflict("duplicate_claim", { programme: programme.name });
  if (body.broker_party_id && body.broker_party_id !== BROKER_ID) throw unprocessable("broker_not_found", undefined, "broker_party_id");
  const invoice = body.invoice_id ? findInvoice(body.invoice_id) : (db().invoices.find((i) => i.shipment_id === s.id && i.kind === "commercial" && i.status !== "cancelled") ?? null);
  if (invoice && invoice.shipment_id !== s.id) throw unprocessable("invoice_other_shipment", undefined, "invoice_id");
  const currency = body.currency ?? null;
  checkAmounts(currency, [body.expected_amount, body.claimed_amount, body.received_amount]);
  const declaration = (body.declaration_data as Record<string, unknown> | undefined) ?? (body.declaration_ref ? {} : s.declaration);
  const rec: IncentiveRec = {
    id: newId(KIND.incentive),
    pack_code: WORKSPACE.pack,
    programme_code: programme.code,
    programme_name: programme.name,
    programme_kind: programme.kind,
    shipment_id: s.id,
    invoice_id: invoice?.id ?? null,
    customs_declaration_id: body.customs_declaration_id ?? (body.declaration_ref ? null : s.declaration_id),
    declaration_ref: body.declaration_ref ?? s.declaration_ref,
    declaration_date: body.declaration_date ?? s.declaration_date,
    declaration_data: declaration as Incentive["declaration_data"],
    declaration_fields: programme.declaration_fields,
    currency,
    expected_amount: body.expected_amount === undefined || body.expected_amount === null ? null : D.roundMoney(String(body.expected_amount), currency!),
    claimed_amount: body.claimed_amount === undefined || body.claimed_amount === null ? null : D.roundMoney(String(body.claimed_amount), currency!),
    claimed_amount_source: body.claimed_amount === undefined || body.claimed_amount === null ? null : "person",
    received_amount: body.received_amount === undefined || body.received_amount === null ? null : D.roundMoney(String(body.received_amount), currency!),
    claim_deadline: body.claim_deadline ?? null,
    broker_party_id: body.broker_party_id ?? null,
    notes: body.notes ?? null,
    scrip_ref: null,
    blockers: [],
    amendment_approval_id: null,
    status: "eligible",
    status_label: INCENTIVE_STATUS_LABELS.eligible,
    created_at: at ?? now(),
    version: 1,
  };
  rec.blockers = evaluateBlockers(programme, factsFor(rec));
  rec.status = computedStatus(rec.status, rec.blockers);
  rec.status_label = INCENTIVE_STATUS_LABELS[rec.status];
  maybeDraftAmendment(rec, []);
  db().incentives.unshift(rec);
  emit("incentive.recorded", "incentive_claim", rec.id);
  if (rec.blockers.length) emit("incentive.blocked", "incentive_claim", rec.id);
  return incentiveRead(rec);
}

export function updateIncentive(id: string, body: IncentiveUpdate, ifMatch?: string | number | null): Incentive {
  requireWrite();
  const c = findIncentive(id);
  checkVersion(c.version, ifMatch, true);
  const programme = programmeFor(c.pack_code, c.programme_code);
  if (!programme) throw notFound("incentive_not_found");
  if (body.invoice_id) {
    const inv = findInvoice(body.invoice_id);
    if (inv.shipment_id !== c.shipment_id) throw unprocessable("invoice_other_shipment", undefined, "invoice_id");
  }
  if (body.broker_party_id && body.broker_party_id !== BROKER_ID) throw unprocessable("broker_not_found", undefined, "broker_party_id");
  const next: IncentiveRec = { ...c };
  for (const k of ["declaration_ref", "declaration_date", "currency", "claim_deadline", "scrip_ref", "broker_party_id", "notes", "invoice_id", "customs_declaration_id"] as const) {
    if (body[k] !== undefined) (next as Record<string, unknown>)[k] = body[k];
  }
  for (const k of ["expected_amount", "claimed_amount", "received_amount"] as const) {
    if (body[k] !== undefined) next[k] = body[k] === null ? null : D.normalize(String(body[k]));
  }
  // A typed amount (or a clear) takes the source over; a body without the key leaves amount and source alone.
  if (body.claimed_amount !== undefined) next.claimed_amount_source = body.claimed_amount === null ? null : "person";
  // Backend #703: a currency change on a claim whose amount came from the shipping bill drops that amount and its source
  // (the copied value was in the old currency). A person's own amount in the same request wins, so it is left alone.
  if (body.claimed_amount === undefined && body.currency !== undefined && body.currency !== c.currency && c.claimed_amount_source === "declaration") {
    next.claimed_amount = null;
    next.claimed_amount_source = null;
  }
  if (body.declaration_data !== undefined && body.declaration_data !== null) next.declaration_data = { ...body.declaration_data } as Incentive["declaration_data"];
  const blockers = evaluateBlockers(programme, factsFor(next));
  const p = incentiveUpdateProblem(c, body, blockers);
  if (p) raise(p);
  checkAmounts(next.currency, [next.expected_amount, next.claimed_amount, next.received_amount]);
  for (const k of ["expected_amount", "claimed_amount", "received_amount"] as const) if (next[k] !== null && next.currency) next[k] = D.roundMoney(next[k]!, next.currency);
  const before = c.blockers.map((b) => b.code);
  next.blockers = blockers;
  next.status = body.status && body.status !== c.status ? body.status : computedStatus(c.status, blockers);
  next.status_label = INCENTIVE_STATUS_LABELS[next.status];
  if (JSON.stringify(next) === JSON.stringify(c)) return incentiveRead(c);
  next.version = c.version + 1;
  Object.assign(c, next);
  maybeDraftAmendment(c, before);
  emit("incentive.updated", "incentive_claim", c.id, { status: c.status });
  if (blockers.length && JSON.stringify(before) !== JSON.stringify(blockers.map((b) => b.code))) emit("incentive.blocked", "incentive_claim", c.id);
  return incentiveRead(c);
}

// ---------------------------------------------------------------- helpers for other adapters (P1, tests)

export function invoiceRecs(): readonly InvoiceRec[] {
  return db().invoices;
}

export function paymentRecs(): readonly PaymentRec[] {
  return db().payments;
}

export function realisationRecs(): readonly RealisationRec[] {
  return db().realisations;
}

export function incentiveRecs(): readonly IncentiveRec[] {
  return db().incentives;
}

export { requireRead, requireWrite, checkVersion, raise, emit, newId, nextSeq, etagFor, CUSTOMERS };
export type { MoneyCopyKey };
