/**
 * Mock state for the P1 money resources: forward contracts (FX-02, the contract's `/fx-contracts`), and those not in
 * openapi.json yet (`// MOCK:` endpoints): vendor bills (CST-01/02), realisation requests (RLS-05), duty-credit scrips
 * (INC-03), licences (LIC-01…03) and the compliance calendar (CMP-01). Same rules as the contract resources:
 * versions (412), state checks (409), input checks (422), role checks (403), live events.
 */
import { dayFromNow, mockError, mockPage } from "@/lib/api/core/mock";
import type { ApiError } from "@/lib/api/core/errors";
import { mockServiceBills } from "@/lib/api/supplier-bills/mock";
import { vendorBillFromApi } from "../real-bills";
import * as D from "../decimal";
import { addDays, compareDates } from "../dates";
import { conflict, notFound, unprocessable } from "../adapter";
import type { MoneyCopyKey } from "../copy";
import {
  FORWARD_STATUS_LABELS,
  VENDOR_BILL_STATUS_LABELS,
  forwardCancelProblem,
  forwardCreateProblem,
  forwardGainLoss,
  forwardRolloverProblem,
  forwardStatus,
  forwardUtiliseProblem,
  fmtMoney,
  marginTotals,
  vendorBillProblem,
  vendorBillStatus,
  vendorBillTotals,
  type RuleProblem,
} from "../logic";
import type {
  ForwardCancel,
  ForwardContract,
  ForwardCreate,
  ForwardQuery,
  ForwardRolloverRequest,
  ForwardUtilise,
  MarginLine,
  Page,
  ReceiptForwardUtilisation,
  MarginRead,
  VendorBill,
  VendorBillCreate,
  VendorBillQuery,
  VendorBillTransitionInput,
  VendorBillUpdate,
} from "../types";
import type { RealisationRequest, RealisationRequestCreate, RealisationRequestPage, RealisationRequestSend, RealisationRequestUpdate } from "@/lib/api/proceeds/api";
import { mockPackDetails } from "@/lib/api/me/packs-fixtures";
import { proposeMock } from "@/lib/api/approvals/mock/state";
import { REQUEST_KIND_LABELS, REQUEST_STATUS_LABELS, realisationRequestProblem, requestTransitionProblem } from "@/lib/api/proceeds/logic";
import type { Declaration } from "@/lib/api/customs/types";
import type { ComplianceItem, ComplianceQuery, Licence, LicenceCreate, LicenceDeclarationLink, LicenceLinkCreate, LicencePage, LicenceQuery, LicenceTransition, LicenceUpdate, Scrip, ScripCreate, ScripTransfer, ScripUpdate, ScripUtilise } from "@/lib/api/incentives/api";
import {
  COMPLIANCE_KIND_LABELS,
  LICENCE_STATUS_LABELS,
  SCRIP_STATUS_LABELS,
  isOverEntitlementProblem,
  licenceLinkProblem,
  licenceStatus,
  programmeFor,
  scripBalance,
  scripProblem,
  scripStatus,
} from "@/lib/api/incentives/logic";
import { mockReliefProgramme } from "@/lib/api/me/packs-fixtures";
import { amountsVisible, checkVersion, db, emit, invoiceRecs, incentiveRecs, newId, realisationRecs, requireRead, requireWrite, setForwardUtilisationLookup, today } from "./db";
import { KIND, SHIPMENTS, VENDORS, WORKSPACE, salesOrder, shipment, uid } from "./directory";

const day = (n: number) => dayFromNow(n);
const at = (n: number) => `${day(n)}T10:00:00.000Z`;
const now = () => new Date().toISOString();

interface P1State {
  forwards: ForwardContract[];
  bills: VendorBill[];
  requests: RealisationRequest[];
  scrips: Scrip[];
  licences: Licence[];
}

let p1: P1State | null = null;

export function resetMoneyP1Mock(): void {
  p1 = null;
  finalLetters.clear();
  lettersAutoFinal = true;
}

function s(): P1State {
  if (!p1) {
    p1 = seedP1();
    seedSentRequest(p1);
  }
  return p1;
}

/** The rules' own keys to the backend's codes (ADR 0373); `forward_exceeds_balance` stays, an existing test asserts it. */
const BACKEND_CODE: Partial<Record<RuleProblem["key"], MoneyCopyKey>> = {
  fx_same_currency: "fx_contract_currencies",
  forward_maturity_before_booking: "fx_contract_dates",
  forward_rollover_date: "rollover_date",
  forward_payment_currency: "payment_currency_mismatch",
};

function raise(p: RuleProblem): never {
  const key = BACKEND_CODE[p.key] ?? p.key;
  if (p.status === 409) throw conflict(key, p.params);
  throw unprocessable(key, p.params, p.field);
}

// ---------------------------------------------------------------- FX-02 forward contracts

function refreshForward(c: ForwardContract): ForwardContract {
  c.balance_amount = D.roundMoney(D.sub(c.amount, c.utilised_amount), c.base);
  c.status = forwardStatus(c, today());
  c.status_label = FORWARD_STATUS_LABELS[c.status];
  return c;
}

function forwardRead(c: ForwardContract): ForwardContract {
  const r = structuredClone(refreshForward(c));
  if (amountsVisible()) return { ...r, amounts_visible: true };
  return { ...r, amounts_visible: false, gain_loss: "0", utilisations: r.utilisations.map((u) => ({ ...u, gain_loss: "0" })) };
}

function findForward(id: string): ForwardContract {
  const c = s().forwards.find((x) => x.id === id);
  if (!c) throw notFound("forward_not_found");
  return c;
}

export function listForwards(q: ForwardQuery = {}): Page<ForwardContract> {
  requireRead();
  const rows = s()
    .forwards.map(forwardRead)
    .filter((c) => (!q.status?.length || q.status.includes(c.status)) && (!q.base || c.base === q.base) && (!q.maturity_before || compareDates(c.maturity_date, q.maturity_before) < 0) && (q.include_archived || !c.archived_at))
    .sort((a, b) => compareDates(a.maturity_date, b.maturity_date));
  return mockPage(rows, { cursor: q.cursor, limit: q.limit ?? 50 });
}

export function getForward(id: string): ForwardContract {
  requireRead();
  return forwardRead(findForward(id));
}

export function bookForward(body: ForwardCreate): ForwardContract {
  requireWrite();
  const p = forwardCreateProblem(body, today());
  if (p) raise(p);
  const c: ForwardContract = {
    id: newId(KIND.forward),
    ref: `FWD-2026-${String(s().forwards.length + 1).padStart(3, "0")}`,
    bank_name: body.bank_name,
    bank_party_id: body.bank_party_id ?? null,
    bank_ref: body.bank_ref ?? null,
    base: body.base,
    quote: body.quote,
    amount: D.roundMoney(body.amount, body.base),
    rate: D.normalize(body.rate),
    booked_on: body.booked_on ?? today(),
    maturity_date: body.maturity_date,
    utilised_amount: D.roundMoney("0", body.base),
    balance_amount: D.roundMoney(body.amount, body.base),
    status: "booked",
    status_label: FORWARD_STATUS_LABELS.booked,
    utilisations: [],
    rollovers: [],
    cancelled_on: null,
    cancel_reason: null,
    cancel_spot_rate: null,
    archived_at: null,
    gain_loss: D.roundMoney("0", body.quote),
    notes: body.notes ?? null,
    amounts_visible: true,
    version: 1,
    created_at: now(),
  };
  s().forwards.unshift(c);
  emit("fx_contract.booked", "fx_contract", c.id);
  return forwardRead(c);
}

export function utiliseForward(id: string, body: ForwardUtilise, ifMatch?: string | number | null): ForwardContract {
  requireWrite();
  const c = refreshForward(findForward(id));
  checkVersion(c.version, ifMatch, true);
  const payment = body.payment_id ? db().payments.find((p) => p.id === body.payment_id) : null;
  if (body.payment_id && !payment) throw notFound("payment_not_found");
  const p = forwardUtiliseProblem(c, body, today(), payment?.currency);
  if (p) raise(p);
  if (payment) {
    const already = D.sum(allUtilisations().filter((u) => u.payment_id === payment.id).map((u) => u.amount));
    if (D.gt(D.add(already, body.amount), payment.amount)) throw unprocessable("exceeds_payment", { amount: fmtMoney(D.sub(payment.amount, already), payment.currency) }, "amount");
  }
  const gl = forwardGainLoss(body.amount, c.rate, body.spot_rate, c.quote);
  c.utilisations.push({
    id: newId(KIND.forward),
    payment_id: body.payment_id ?? null,
    reference: body.reference ?? payment?.bank_reference ?? null,
    amount: D.roundMoney(body.amount, c.base),
    utilised_on: body.utilised_on ?? today(),
    spot_rate: D.normalize(body.spot_rate),
    gain_loss: gl,
  });
  c.utilised_amount = D.roundMoney(D.add(c.utilised_amount, body.amount), c.base);
  c.gain_loss = D.roundMoney(D.add(c.gain_loss, gl), c.quote);
  c.version += 1;
  emit("fx_contract.utilised", "fx_contract", c.id);
  return forwardRead(c);
}

export function rolloverForward(id: string, body: ForwardRolloverRequest, ifMatch?: string | number | null): ForwardContract {
  requireWrite();
  const c = refreshForward(findForward(id));
  checkVersion(c.version, ifMatch, true);
  const p = forwardRolloverProblem(c, body, today());
  if (p) raise(p);
  c.rollovers.push({ id: newId(KIND.forward), from_maturity: c.maturity_date, to_maturity: body.to_maturity, from_rate: c.rate, to_rate: D.normalize(body.to_rate), rolled_on: today(), amount: c.balance_amount });
  c.maturity_date = body.to_maturity;
  c.rate = D.normalize(body.to_rate);
  c.status = "rolled_over";
  c.version += 1;
  emit("fx_contract.rolled_over", "fx_contract", c.id);
  return forwardRead(c);
}

export function cancelForward(id: string, body: ForwardCancel, ifMatch?: string | number | null): ForwardContract {
  requireWrite();
  const c = refreshForward(findForward(id));
  checkVersion(c.version, ifMatch, true);
  const p = forwardCancelProblem(c, body, today());
  if (p) raise(p);
  // Cancelling the balance settles the difference to spot: the opposite of delivering it.
  c.gain_loss = D.roundMoney(D.add(c.gain_loss, forwardGainLoss(c.balance_amount, c.rate, body.spot_rate, c.quote)), c.quote);
  c.status = "cancelled";
  c.cancelled_on = body.cancelled_on ?? today();
  c.cancel_reason = body.reason;
  c.cancel_spot_rate = D.normalize(body.spot_rate);
  c.version += 1;
  emit("fx_contract.cancelled", "fx_contract", c.id);
  return forwardRead(c);
}

export function undoForwardUtilisation(id: string, utilisationId: string, reason: string, ifMatch?: string | number | null): ForwardContract {
  requireWrite();
  const c = refreshForward(findForward(id));
  checkVersion(c.version, ifMatch, true);
  const u = c.utilisations.find((x) => x.id === utilisationId);
  if (!u) throw notFound("forward_utilisation_not_found");
  if (!reason.trim()) throw unprocessable("cancel_reason_required", undefined, "reason");
  c.utilisations = c.utilisations.filter((x) => x.id !== utilisationId);
  c.utilised_amount = D.roundMoney(D.sub(c.utilised_amount, u.amount), c.base);
  c.gain_loss = D.roundMoney(D.sub(c.gain_loss, u.gain_loss), c.quote);
  c.version += 1;
  emit("fx_contract.utilisation_undone", "fx_contract", c.id);
  return forwardRead(c);
}

function allUtilisations(): { payment_id: string | null; amount: string }[] {
  return s().forwards.flatMap((c) => c.utilisations);
}

/** What the receipt detail (RCP-01) lists: the forward utilisations booked against one payment. */
export function forwardUtilisationsOfPayment(paymentId: string): ReceiptForwardUtilisation[] {
  return s()
    .forwards.flatMap((c) => c.utilisations.filter((u) => u.payment_id === paymentId).map((u) => ({ fx_contract_id: c.id, ref: c.ref, amount: u.amount, rate: u.spot_rate, gain_loss: u.gain_loss, quote: c.quote })))
    .map((u) => structuredClone(u));
}
setForwardUtilisationLookup(forwardUtilisationsOfPayment);

// ---------------------------------------------------------------- CST-01/02 vendor bills

function billRead(b: VendorBill): VendorBill {
  const r = structuredClone(b);
  if (amountsVisible()) return r;
  const z = "0";
  return { ...r, amounts_visible: false, subtotal: z, tax_total: z, total: z, paid_amount: z, outstanding_amount: z, allocated_amount: z, unallocated_amount: z, lines: r.lines.map((l) => ({ ...l, amount: z, tax_amount: z })), allocations: r.allocations.map((a) => ({ ...a, amount: z })) };
}

function findBill(id: string): VendorBill {
  const b = s().bills.find((x) => x.id === id);
  if (!b) throw notFound("vendor_bill_not_found");
  return b;
}

function materialise(b: Omit<VendorBillCreate, "vendor_id"> & { currency: string }, existing?: VendorBill) {
  const totals = vendorBillTotals(b.lines, b.currency);
  const allocations = (b.allocations ?? []).map((a) => ({ id: newId(KIND.vendorBill), shipment_id: a.shipment_id, shipment_ref: shipment(a.shipment_id)?.ref ?? null, amount: D.roundMoney(a.amount, b.currency) }));
  return {
    lines: b.lines.map((l) => ({ id: newId(KIND.vendorBill), category: l.category, description: l.description, amount: D.roundMoney(l.amount, b.currency), tax_amount: D.roundMoney(l.tax_amount ?? "0", b.currency) })),
    ...totals,
    allocations: b.allocations ? allocations : (existing?.allocations ?? []),
    allocated_amount: D.roundMoney(D.sum((b.allocations ? allocations : (existing?.allocations ?? [])).map((a) => a.amount)), b.currency),
    unallocated_amount: D.roundMoney(D.sub(totals.total, D.sum((b.allocations ? allocations : (existing?.allocations ?? [])).map((a) => a.amount))), b.currency),
  };
}

export function listVendorBills(q: VendorBillQuery = {}): Page<VendorBill> {
  requireRead();
  const rows = s()
    .bills.filter(
      (b) =>
        (q.include_archived || !b.archived_at) &&
        (!q.vendor_id || b.vendor_id === q.vendor_id) &&
        (!q.shipment_id || b.allocations.some((a) => a.shipment_id === q.shipment_id)) &&
        (!q.category || b.lines.some((l) => l.category === q.category)) &&
        (!q.status?.length || q.status.includes(b.status)) &&
        (!q.q || `${b.bill_no} ${b.vendor_name ?? ""}`.toLowerCase().includes(q.q.toLowerCase())),
    )
    .sort((a, b) => compareDates(b.bill_date, a.bill_date))
    .map(billRead);
  return mockPage(rows, { cursor: q.cursor, limit: q.limit ?? 50 });
}

export function getVendorBill(id: string): VendorBill {
  requireRead();
  return billRead(findBill(id));
}

export function createVendorBill(body: VendorBillCreate, created = now()): VendorBill {
  requireWrite();
  const vendor = VENDORS.find((v) => v.id === body.vendor_id);
  if (!vendor) throw unprocessable("payer_not_found", undefined, "vendor_id");
  const p = vendorBillProblem(body);
  if (p) raise(p);
  if (s().bills.some((b) => b.vendor_id === body.vendor_id && b.bill_no.toUpperCase() === body.bill_no.toUpperCase() && !b.archived_at)) throw conflict("vendor_bill_duplicate", { bill_no: body.bill_no });
  for (const a of body.allocations ?? []) if (!shipment(a.shipment_id)) throw notFound("shipment_not_found");
  const m = materialise(body);
  const b: VendorBill = {
    id: newId(KIND.vendorBill),
    vendor_id: vendor.id,
    vendor_name: vendor.name,
    bill_no: body.bill_no,
    bill_date: body.bill_date,
    due_date: body.due_date ?? null,
    currency: body.currency,
    ...m,
    paid_amount: D.roundMoney("0", body.currency),
    outstanding_amount: m.total,
    status: "unpaid",
    status_label: VENDOR_BILL_STATUS_LABELS.unpaid,
    notes: body.notes ?? null,
    archived_at: null,
    amounts_visible: true,
    version: 1,
    created_at: created,
  };
  s().bills.unshift(b);
  emit("vendor_bill.recorded", "vendor_bill", b.id);
  return billRead(b);
}

export function updateVendorBill(id: string, body: VendorBillUpdate, ifMatch?: string | number | null): VendorBill {
  requireWrite();
  const b = findBill(id);
  checkVersion(b.version, ifMatch, true);
  if (b.archived_at) throw conflict("vendor_bill_not_found");
  const currency = body.currency ?? b.currency;
  const lines = body.lines ?? b.lines;
  const allocations = body.allocations ?? b.allocations.map((a) => ({ shipment_id: a.shipment_id, amount: a.amount }));
  const p = vendorBillProblem({ currency, lines, allocations });
  if (p) raise(p);
  const m = materialise({ ...b, ...body, currency, lines, allocations: body.allocations ?? undefined }, b);
  const paid = body.paid_amount !== undefined ? D.roundMoney(body.paid_amount, currency) : b.paid_amount;
  if (D.gt(paid, m.total)) throw unprocessable("vendor_bill_paid_exceeds", { total: m.total }, "paid_amount");
  if (body.bill_no && body.bill_no !== b.bill_no && s().bills.some((x) => x.id !== b.id && x.vendor_id === b.vendor_id && x.bill_no.toUpperCase() === body.bill_no!.toUpperCase()))
    throw conflict("vendor_bill_duplicate", { bill_no: body.bill_no });
  Object.assign(b, {
    bill_no: body.bill_no ?? b.bill_no,
    bill_date: body.bill_date ?? b.bill_date,
    due_date: body.due_date !== undefined ? body.due_date : b.due_date,
    notes: body.notes !== undefined ? body.notes : b.notes,
    currency,
    ...m,
    paid_amount: paid,
    outstanding_amount: D.roundMoney(D.sub(m.total, paid), currency),
  });
  b.status = vendorBillStatus(b.total, b.paid_amount, body.status === "disputed");
  b.status_label = VENDOR_BILL_STATUS_LABELS[b.status];
  b.version += 1;
  emit("vendor_bill.updated", "vendor_bill", b.id);
  return billRead(b);
}

/** Archive (DELETE). Refused with dependents while it is allocated to shipments that are closed. */
export function archiveVendorBill(id: string, ifMatch?: string | number | null): VendorBill {
  requireWrite();
  const b = findBill(id);
  checkVersion(b.version, ifMatch, true);
  const closed = b.allocations.filter((a) => CLOSED_SHIPMENTS.has(a.shipment_id));
  if (closed.length) {
    throw conflict("vendor_bill_has_allocations", undefined, {
      code: "has_dependents",
      dependents: [{ subject_type: "shipment", label: "Closed shipments", count: closed.length, refs: closed.map((a) => a.shipment_ref ?? a.shipment_id) }],
    });
  }
  b.archived_at = now();
  b.version += 1;
  emit("vendor_bill.archived", "vendor_bill", b.id);
  return billRead(b);
}

// --- #79
/** Approve, cancel or reopen a bill (the real API's transitions; the demo's own statuses stay as they are). */
export function transitionVendorBill(id: string, body: VendorBillTransitionInput, ifMatch?: string | number | null): VendorBill {
  requireWrite();
  const b = findBill(id);
  checkVersion(b.version, ifMatch, true);
  const labels = { approved: "Approved", draft: "Draft", cancelled: "Cancelled" } as const;
  b.api_status = body.to;
  b.status_label = labels[body.to];
  b.version += 1;
  emit("vendor_bill.updated", "vendor_bill", b.id);
  return billRead(b);
}
// --- end #79

/** Shipments whose books are closed (synthetic): a bill allocated to them can't be archived. */
const CLOSED_SHIPMENTS = new Set([SHIPMENTS[10].id]);

// ---------------------------------------------------------------- MRG-01 shipment margin

const MARGIN_LABELS: Record<MarginLine["key"], string> = {
  revenue: "Revenue",
  product_cost: "Product cost",
  freight: "Freight",
  customs_broker: "Customs broker and terminal",
  inland: "Inland transport",
  insurance: "Insurance",
  inspection: "Inspection",
  bank_charges: "Bank charges",
  fx: "Exchange gain or loss",
  incentives: "Incentives",
  other: "Other costs",
};

const CATEGORY_TO_LINE: Record<string, MarginLine["key"]> = {
  freight: "freight",
  customs_broker: "customs_broker",
  port: "customs_broker",
  transport: "inland",
  insurance: "insurance",
  inspection: "inspection",
  bank: "bank_charges",
  other: "other",
};

/** Rate to the base currency on the latest recorded date (the margin view is indicative). */
function toBase(amount: string, currency: string): string | null {
  if (currency === WORKSPACE.baseCurrency) return amount;
  const r = [...db().rates].filter((x) => x.base === currency && x.quote === WORKSPACE.baseCurrency).sort((a, b) => compareDates(b.rate_date, a.rate_date))[0];
  return r ? D.convert(amount, r.rate, WORKSPACE.baseCurrency) : null;
}

export function shipmentMargin(shipmentId: string): MarginRead {
  requireRead();
  const ship = shipment(shipmentId);
  if (!ship) throw notFound("shipment_not_found");
  const base = WORKSPACE.baseCurrency;
  const invoices = invoiceRecs().filter((i) => i.shipment_id === shipmentId && i.kind === "commercial" && i.status !== "cancelled");
  const revenueActual = D.sum(invoices.map((i) => toBase(D.sub(D.add(i.total, i.debited), i.credited), i.currency) ?? "0"));
  const costedRevenue = D.sum(invoices.map((i) => toBase(i.total, i.currency) ?? "0"));
  // Costed figures: the quotation's cost sheet (synthetic shares of revenue for the demo).
  const share = (pct: string) => D.roundMoney(D.percentOf(costedRevenue, pct), base);
  const actualByLine = new Map<MarginLine["key"], string>();
  for (const b of s().bills.filter((x) => !x.archived_at)) {
    const mine = b.allocations.filter((a) => a.shipment_id === shipmentId);
    if (!mine.length) continue;
    const allocated = D.sum(mine.map((a) => a.amount));
    for (const l of b.lines) {
      const part = D.isZero(b.subtotal) ? "0" : D.div(D.mul(l.amount, allocated), b.total, 6);
      const key = CATEGORY_TO_LINE[l.category] ?? "other";
      actualByLine.set(key, D.add(actualByLine.get(key) ?? "0", toBase(part, b.currency) ?? "0"));
    }
  }
  const allocations = db().allocations.filter((a) => !a.reversed_at && invoices.some((i) => i.id === a.invoice_id));
  const charges = D.sum(allocations.map((a) => toBase(a.bank_charges, a.invoice_currency ?? a.currency) ?? "0"));
  const received = D.sum(
    db()
      .payments.filter((p) => allocations.some((a) => a.payment_id === p.id) && p.converted_currency === base && p.converted_amount)
      .map((p) => p.converted_amount!),
  );
  const bookedAtInvoice = D.sum(
    allocations.map((a) => {
      const p = db().payments.find((x) => x.id === a.payment_id);
      return p?.converted_currency === base ? (toBase(a.amount, a.currency) ?? "0") : "0";
    }),
  );
  const fx = D.sub(received, bookedAtInvoice);
  const incentives = D.sum(incentiveRecs().filter((c) => c.shipment_id === shipmentId && c.currency === base).map((c) => c.received_amount ?? c.expected_amount ?? "0"));
  const line = (key: MarginLine["key"], kind: MarginLine["kind"], costed: string | null, actual: string | null): MarginLine => ({
    key,
    label: MARGIN_LABELS[key],
    kind,
    costed: costed === null ? null : D.roundMoney(costed, base),
    actual: actual === null ? null : D.roundMoney(actual, base),
  });
  const fxKind: MarginLine["kind"] = D.isNegative(fx) ? "cost" : "income";
  const lines: MarginLine[] = [
    line("revenue", "income", costedRevenue, revenueActual),
    line("product_cost", "cost", share("72"), share("72")),
    line("freight", "cost", share("6"), actualByLine.get("freight") ?? "0"),
    line("customs_broker", "cost", share("1.2"), actualByLine.get("customs_broker") ?? "0"),
    line("inland", "cost", share("0.8"), actualByLine.get("inland") ?? "0"),
    line("insurance", "cost", share("0.3"), actualByLine.get("insurance") ?? "0"),
    line("inspection", "cost", share("0.2"), actualByLine.get("inspection") ?? "0"),
    line("bank_charges", "cost", share("0.15"), charges),
    line("fx", fxKind, "0", D.abs(fx)),
    line("incentives", "income", share("1.8"), incentives),
    line("other", "cost", "0", actualByLine.get("other") ?? "0"),
  ];
  const t = marginTotals(lines, base, 2);
  const visible = amountsVisible();
  const open = invoices.some((i) => i.status === "open" || i.status === "partially_paid");
  const incentivesPending = incentiveRecs().some((c) => c.shipment_id === shipmentId && c.currency === base && !c.received_amount);
  const costsMissing = lines.some((l) => l.kind === "cost" && l.key !== "fx" && l.costed !== null && D.isZero(l.actual ?? "0") && !D.isZero(l.costed) && l.key !== "product_cost");
  // The backend's codes (MARGIN_PROVISIONAL_REASONS): money_track_open, invoice_unpaid, incentive_not_credited, actual_missing.
  const provisional_reasons = [open || !invoices.length ? "money_track_open" : null, open ? "invoice_unpaid" : null, incentivesPending ? "incentive_not_credited" : null, costsMissing ? "actual_missing" : null].filter((r): r is string => r !== null);
  return {
    subject_type: "shipment",
    subject_id: shipmentId,
    shipment_id: shipmentId,
    currency: base,
    lines: visible ? lines : lines.map((l) => ({ ...l, costed: null, actual: null })),
    costed_margin: visible ? t.costed : null,
    actual_margin: visible ? t.actual : null,
    costed_margin_pct: visible ? t.costedPct : null,
    actual_margin_pct: visible ? t.actualPct : null,
    amounts_visible: visible,
    provisional: provisional_reasons.length > 0,
    provisional_reasons,
    unconverted: invoices.some((i) => toBase(i.total, i.currency) === null),
  };
}

const LINE_KEYS: MarginLine["key"][] = ["revenue", "product_cost", "freight", "customs_broker", "inland", "insurance", "inspection", "bank_charges", "fx", "incentives", "other"];
const LINE_KIND: Record<MarginLine["key"], MarginLine["kind"]> = {
  revenue: "income",
  product_cost: "cost",
  freight: "cost",
  customs_broker: "cost",
  inland: "cost",
  insurance: "cost",
  inspection: "cost",
  bank_charges: "cost",
  fx: "income",
  incentives: "income",
  other: "cost",
};

/**
 * SO-02f: the order's margin is its shipments' lines added up; like the API it always answers every line (null amounts
 * until a shipment exists). Invoices raised against the order but not yet on a shipment are not modelled here.
 */
export function salesOrderMargin(orderId: string): MarginRead {
  requireRead();
  if (!salesOrder(orderId)) throw notFound("sales_order_not_found");
  return combineMargins(
    orderId,
    SHIPMENTS.filter((x) => x.sales_order_id === orderId).map((x) => shipmentMargin(x.id)),
  );
}

/** Adds shipments' margins into the order's (exported for tests). */
export function combineMargins(orderId: string, parts: readonly MarginRead[]): MarginRead {
  const base = WORKSPACE.baseCurrency;
  const visible = amountsVisible();
  const lines: MarginLine[] = LINE_KEYS.map((key) => {
    const rows = parts.map((p) => p.lines.find((l) => l.key === key)).filter((l): l is MarginLine => !!l);
    const total = (pick: "costed" | "actual") => {
      if (!parts.length || rows.some((l) => l[pick] === null)) return null;
      // The exchange line carries its sign in its kind (a loss is a cost): add signed, then name the kind from the result.
      return D.sum(rows.map((l) => (key === "fx" && l.kind === "cost" ? D.neg(l[pick] as string) : (l[pick] as string))));
    };
    if (key === "fx") {
      const actual = total("actual");
      const costed = total("costed");
      return { key, label: MARGIN_LABELS[key], kind: actual !== null && D.isNegative(actual) ? "cost" : "income", costed: costed === null ? null : D.roundMoney(D.abs(costed), base), actual: actual === null ? null : D.roundMoney(D.abs(actual), base) };
    }
    const costed = total("costed");
    const actual = total("actual");
    return { key, label: MARGIN_LABELS[key], kind: LINE_KIND[key], costed: costed === null ? null : D.roundMoney(costed, base), actual: actual === null ? null : D.roundMoney(actual, base) };
  });
  const t = marginTotals(lines, base, 2);
  const reasons = parts.length ? [...new Set(parts.flatMap((p) => p.provisional_reasons))] : ["money_track_open"];
  const shown = visible && parts.length > 0;
  return {
    subject_type: "sales_order",
    subject_id: orderId,
    shipment_id: null,
    currency: base,
    lines: visible ? lines : lines.map((l) => ({ ...l, costed: null, actual: null })),
    costed_margin: shown ? t.costed : null,
    actual_margin: shown ? t.actual : null,
    costed_margin_pct: shown ? t.costedPct : null,
    actual_margin_pct: shown ? t.actualPct : null,
    amounts_visible: visible,
    provisional: reasons.length > 0,
    provisional_reasons: reasons,
    unconverted: parts.some((p) => p.unconverted),
  };
}

// ---------------------------------------------------------------- RLS-05 realisation requests

function findRequest(id: string): RealisationRequest {
  const r = s().requests.find((x) => x.id === id);
  if (!r) throw notFound("request_not_found");
  return r;
}

export function getRequest(id: string): RealisationRequest {
  requireRead();
  return structuredClone(findRequest(id));
}

export function listRequests(query?: { kind?: string | null; status?: string[] | null; realisation_id?: string | null }): RealisationRequestPage {
  requireRead();
  const items = s().requests.filter((r) => (!query?.kind || r.kind === query.kind) && (!query?.status?.length || query.status.includes(r.status)) && (!query?.realisation_id || r.realisation_ids.includes(query.realisation_id)));
  return mockPage(items, { limit: 200 });
}

/** The pack's limit for a request kind, as the backend warns about it (advisory). Only an extension longer than a year is above it. */
function requestWarnings(kind: string, asked: string | null, deadline: string | null): RealisationRequest["warnings"] {
  if (kind !== "extension" || !asked || !deadline) return [];
  const months = (Number(asked.slice(0, 4)) - Number(deadline.slice(0, 4))) * 12 + Number(asked.slice(5, 7)) - Number(deadline.slice(5, 7));
  if (months <= 12) return [];
  return [
    {
      code: "above_pack_limit",
      message: "Above the limit the bank usually allows",
      limit: "extension_months",
      label: "Extension the bank can grant without RBI",
      measure: "months",
      limit_value: "12",
      unit: "months",
      actual: String(months),
      invoice_ref: null,
      sources: ["https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=11264"],
      accessed_on: "2026-12-01",
      verified: true,
    },
  ];
}

type RealisationTarget = ReturnType<typeof realisationRecs>[number];

/** The request row for the chosen records (no permission or pack checks: `createRequest` and the seed do those). */
function buildRequest(body: RealisationRequestCreate, targets: readonly RealisationTarget[], count = s().requests.length): RealisationRequest {
  const outstanding = D.sum(targets.filter((r) => r.status === "open").map((r) => r.amount ?? "0"));
  const latest = targets.reduce<string | null>((acc, r) => (r.deadline && (!acc || r.deadline > acc) ? r.deadline : acc), null);
  const stamp = now();
  const req: RealisationRequest = {
    id: newId(KIND.request),
    ref: `RRQ-2026-${String(count + 1).padStart(3, "0")}`,
    kind: body.kind,
    kind_label: REQUEST_KIND_LABELS[body.kind],
    status: "draft",
    status_label: REQUEST_STATUS_LABELS.draft,
    entity_id: uid(KIND.request, 900),
    pack_code: targets[0].pack_code,
    authority: "Authorised dealer bank",
    invoice_ids: [...new Set(targets.map((t) => t.invoice_id))],
    invoices: targets.map((t) => ({ invoice_id: t.invoice_id, invoice_ref: t.invoice_ref, outstanding_at_request: t.amount ?? "0", credit_note_id: null, credit_note_ref: null, credited_amount: null })),
    credit_note_ids: [],
    realisation_ids: targets.map((t) => t.id),
    declaration_refs: targets.map((t) => t.declaration_ref ?? "").filter(Boolean),
    reason: body.reason,
    requested_date: body.kind === "extension" ? (body.requested_date ?? null) : null,
    extended_deadline: null,
    amount: body.kind === "extension" || body.amount == null ? null : D.roundMoney(String(body.amount), targets[0].currency),
    currency: targets[0].currency,
    outstanding,
    letter_document_id: null,
    approval_id: null,
    bank_reference: null,
    decided_on: null,
    decision_note: null,
    warnings: requestWarnings(body.kind, body.requested_date ?? null, latest),
    version: 1,
    created_at: stamp,
    updated_at: stamp,
  };
  return req;
}

export function createRequest(body: RealisationRequestCreate): RealisationRequest {
  requireWrite();
  const invoiceIds = body.invoice_ids ?? [];
  const wanted = body.realisation_ids ?? [];
  // The API names invoices; the mock falls back to the open records of those invoices when no record is named.
  const targets = realisationRecs().filter((r) => (wanted.length ? wanted.includes(r.id) : invoiceIds.includes(r.invoice_id)));
  if (!targets.length || (wanted.length && targets.length !== wanted.length)) throw notFound("realisation_not_found");
  const packCode = targets[0].pack_code;
  const rules = mockPackDetails([packCode], packCode).find((d) => d.code === packCode)?.realisation?.requests ?? [];
  if (!rules.some((r) => r.kind === body.kind)) throw conflict("request_not_in_pack", {});
  const form = { kind: body.kind, realisation_ids: targets.map((t) => t.id), reason: body.reason, requested_date: body.requested_date, amount: body.amount == null ? null : String(body.amount) };
  const p = realisationRequestProblem(form, targets);
  if (p) raise(p);
  const req = buildRequest(body, targets);
  s().requests.unshift(req);
  emit("realisation_request.drafted", "realisation_request", req.id, {});
  return structuredClone(req);
}

/**
 * One request already sent to the bank and waiting for its answer, so "Record approval / rejection" can be tried in demo
 * mode (a new one can be sent to the synthetic bank in the parties fixtures, #412).
 */
function seedSentRequest(st: P1State): void {
  const rec = realisationRecs().find((r) => r.status === "open" && r.deadline);
  if (!rec) return;
  const req = buildRequest({ kind: "extension", invoice_ids: [rec.invoice_id], realisation_ids: [rec.id], reason: "Buyer's bank is reconciling the payment.", requested_date: addDays(rec.deadline!, 45) }, [rec], 0);
  Object.assign(req, { status: "sent", status_label: REQUEST_STATUS_LABELS.sent, letter_document_id: uid(KIND.document, 100), approval_id: uid(KIND.approval, 100), version: 4 });
  st.requests.push(req);
  finalLetters.add(req.id);
}

/**
 * The mock's document engine has no editor for these letters, so a drafted letter counts as final (otherwise Send could
 * never be reached in demo mode). `setMockRequestLettersFinal(false)` leaves them as drafts, for the `letter_not_final` refusal.
 */
let lettersAutoFinal = true;
const finalLetters = new Set<string>();
export function setMockRequestLettersFinal(auto: boolean): void {
  lettersAutoFinal = auto;
}
export function finaliseRequestLetter(id: string): void {
  finalLetters.add(findRequest(id).id);
}

/** Draft the letter to the bank: the request gets its document (a redraft keeps the same one). */
export function draftRequestLetter(id: string): RealisationRequest {
  requireWrite();
  const r = findRequest(id);
  if (r.status !== "draft") throw conflict("request_not_draft", {});
  if (!r.letter_document_id) r.letter_document_id = uid(KIND.document, 100 + s().requests.indexOf(r));
  if (lettersAutoFinal) finalLetters.add(r.id);
  else finalLetters.delete(r.id);
  r.version += 1;
  r.updated_at = now();
  emit("realisation_request.letter_drafted", "realisation_request", r.id, { document_id: r.letter_document_id });
  return structuredClone(r);
}

/**
 * Propose sending the letter: one pending `send_document` approval in the Approvals mock; the request stays a draft
 * until that approval is approved (`settleRequestApproval`, wired by the proceeds mock), as the backend does when
 * the email is delivered. `bank_party_role` (the party must be a bank) is checked by the proceeds adapter, which can read parties.
 */
export function sendRequest(id: string, body: RealisationRequestSend, ifMatch?: string | number | null): RealisationRequest {
  requireWrite();
  const r = findRequest(id);
  checkVersion(r.version, ifMatch, true);
  if (r.status !== "draft") throw conflict("request_not_draft", {});
  if (!r.letter_document_id) throw conflict("letter_missing", {});
  if (!finalLetters.has(r.id)) throw conflict("letter_not_final", {});
  if (!body.contact_ids.length) throw unprocessable("request_contacts_required", undefined, "contact_ids");
  const approval = proposeMock({
    action_type: "send_document",
    action_label: "Send a document",
    automation: "document_drafting",
    automation_name: "Document drafting",
    channel: "email",
    confidence: "1.0000",
    decided_at: null,
    decided_by: null,
    decided_by_policy: false,
    edit_diff: null,
    expires_at: null,
    final_payload: null,
    money: null,
    never_automatic: false,
    outbox_item_id: null,
    ai_run_id: null,
    payload: { subject: `${r.kind_label}: ${r.ref}`, body: body.message ?? "", attachments: [] },
    reasoning: { summary: "You asked to send the letter to the bank.", signals: [] } as never,
    recipient: { class_label: null, contacts: [], effective_class: "other", first_contact: false, party_id: body.bank_party_id, party_name: null, recipient_class: "other" },
    reject_reason: null,
    risk_flags: [],
    risk_labels: [],
    route: "sent_by_person",
    route_reason: "sent_by_person",
    route_reason_label: "You sent it for approval",
    scan_findings: [],
    sent_by_person: true,
    subject_id: r.letter_document_id,
    subject_type: "document",
    summary: `Letter to the bank: ${r.ref}`,
    target_system: null,
    desk: "documentation",
    subject_ref: r.ref,
  });
  r.approval_id = approval.id;
  r.version += 1;
  r.updated_at = now();
  emit("approval.created", "realisation_request", r.id, { approval_id: r.approval_id, action_type: "send_document" });
  return structuredClone(r);
}

/** Approvals decided the letter's approval: an approved one sends the email (the request becomes `sent`); a refused one frees the request to be sent again. */
export function settleRequestApproval(approvalId: string, decision: "approved" | "rejected"): boolean {
  const r = s().requests.find((x) => x.approval_id === approvalId);
  if (!r || r.status !== "draft") return false;
  if (decision === "approved") {
    r.status = "sent";
    r.status_label = REQUEST_STATUS_LABELS.sent;
  } else {
    r.approval_id = null;
  }
  r.version += 1;
  r.updated_at = now();
  emit("realisation_request.updated", "realisation_request", r.id, { status: r.status });
  return true;
}

export function updateRequest(id: string, body: RealisationRequestUpdate, ifMatch?: string | number | null): RealisationRequest {
  requireWrite();
  const r = findRequest(id);
  checkVersion(r.version, ifMatch, true);
  if (body.status) {
    const p = requestTransitionProblem(r, body.status);
    if (p) raise(p);
  }
  if (r.status !== "draft" && (body.reason || body.amount != null || body.requested_date != null)) throw conflict("request_closed", { status: r.status_label.toLowerCase() });
  Object.assign(r, {
    reason: body.reason ?? r.reason,
    requested_date: body.requested_date !== undefined ? body.requested_date : r.requested_date,
    amount: body.amount !== undefined ? (body.amount == null ? null : String(body.amount)) : r.amount,
    bank_reference: body.bank_reference !== undefined ? body.bank_reference : r.bank_reference,
    decided_on: body.decided_on !== undefined ? body.decided_on : r.decided_on,
    decision_note: body.decision_note !== undefined ? body.decision_note : r.decision_note,
  });
  if (body.status && body.status !== r.status) {
    r.status = body.status;
    r.status_label = REQUEST_STATUS_LABELS[body.status];
    if ((body.status === "approved" || body.status === "rejected") && !r.decided_on) r.decided_on = today();
    // An approved extension moves the realisation deadline.
    if (body.status === "approved" && r.kind === "extension" && r.requested_date) {
      r.extended_deadline = r.requested_date;
      for (const rec of db().realisations.filter((x) => r.realisation_ids.includes(x.id))) {
        rec.deadline = r.requested_date;
        rec.version += 1;
      }
    }
  }
  r.version += 1;
  r.updated_at = now();
  emit("realisation_request.updated", "realisation_request", r.id, { status: r.status });
  return structuredClone(r);
}

// ---------------------------------------------------------------- INC-03 scrips

/** A movement as the API returns it (the mock fills the fields the screens don't use). */
function scripMovement(id: string, kind: "utilise" | "transfer", amount: string, on: string, extra: { reference?: string | null; counterparty?: string | null; price?: string | null; discount?: string | null }, at_ = now()): Scrip["movements"][number] {
  return {
    id,
    kind,
    kind_label: kind === "utilise" ? "Used against a bill of entry" : "Transferred",
    amount,
    on,
    reference: extra.reference ?? null,
    customs_declaration_id: null,
    counterparty: extra.counterparty ?? null,
    price: extra.price ?? null,
    discount: extra.discount ?? null,
    created_at: at_,
    created_by: null,
    reversed_at: null,
    reversal_reason: null,
  };
}

function scripRead(x: Scrip): Scrip {
  const r = structuredClone(x);
  r.transfer_discount = D.roundMoney(r.movements.filter((m) => m.kind === "transfer" && !m.reversed_at).reduce((sum, m) => D.add(sum, m.discount ?? "0"), "0"), r.currency);
  r.balance_amount = D.roundMoney(scripBalance(r), r.currency);
  r.status = scripStatus(r, today());
  r.status_label = SCRIP_STATUS_LABELS[r.status];
  if (amountsVisible()) return r;
  return { ...r, amounts_visible: false, face_value: "0", utilised_amount: "0", transferred_amount: "0", balance_amount: "0", transfer_discount: "0", credited_total: null, movements: r.movements.map((m) => ({ ...m, amount: "0", price: null, discount: null })) };
}

/** The backend's scrip error codes (`details.code`) that have no shared money copy. */
function scripError(status: 409 | 422, code: string, detail: string): ApiError {
  return mockError(status, detail, { code }, status === 409 ? "Conflict" : "Unprocessable");
}

function findScrip(id: string): Scrip {
  const x = s().scrips.find((y) => y.id === id);
  if (!x) throw notFound("scrip_not_found");
  return x;
}

export function listScrips(q: { status?: string[] | null; programme_code?: string | null; expiring_before?: string | null; cursor?: string | null; limit?: number | null } = {}): { items: Scrip[]; next_cursor: string | null } {
  requireRead();
  const rows = s()
    .scrips.map(scripRead)
    .filter((x) => (!q.status?.length || q.status.includes(x.status)) && (!q.programme_code || x.programme_code === q.programme_code) && (!q.expiring_before || compareDates(x.expires_on, q.expiring_before) <= 0));
  return mockPage(rows.sort((a, b) => compareDates(a.expires_on, b.expires_on)), { cursor: q.cursor, limit: q.limit ?? 50 });
}

/** The pack gives a scrip its validity when the caller leaves the expiry out (mock: 12 months from issue). */
function scripExpiry(issued: string): string {
  const d = new Date(`${issued}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

export function createScrip(body: ScripCreate): Scrip {
  requireWrite();
  const prog = programmeFor(WORKSPACE.pack, body.programme_code);
  if (!prog) throw unprocessable("programme_unknown", { programme: body.programme_code }, "programme_code");
  if (!prog.scrip) throw scripError(422, "programme_has_no_scrips", `${prog.name} doesn't pay in scrips.`);
  if (!D.isPositiveAmount(body.face_value)) throw unprocessable("amount_not_positive", undefined, "face_value");
  if (!D.fitsMinorUnit(body.face_value, body.currency)) throw unprocessable("amount_precision", { currency: body.currency }, "face_value");
  const credited: string[] = [];
  for (const cid of body.incentive_ids ?? []) {
    const c = incentiveRecs().find((y) => y.id === cid);
    if (!c) throw unprocessable("incentive_not_found");
    if (c.programme_code !== prog.code) throw scripError(422, "incentive_programme_mismatch", `That claim is under ${c.programme_code}, not ${prog.code}.`);
    if (c.status !== "received" || c.received_amount == null) throw scripError(422, "incentive_not_credited", "That claim hasn't been credited yet.");
    if (c.currency !== body.currency) throw scripError(422, "incentive_currency_mismatch", `That claim is in ${c.currency ?? ""}, the scrip in ${body.currency}.`);
    credited.push(c.received_amount);
  }
  const x: Scrip = {
    id: newId(KIND.scrip),
    number: body.number,
    pack_code: WORKSPACE.pack,
    programme_code: prog.code,
    programme_name: prog.name,
    currency: body.currency,
    face_value: D.roundMoney(body.face_value, body.currency),
    issued_on: body.issued_on,
    expires_on: body.expires_on ?? scripExpiry(body.issued_on),
    utilised_amount: D.roundMoney("0", body.currency),
    transferred_amount: D.roundMoney("0", body.currency),
    balance_amount: D.roundMoney(body.face_value, body.currency),
    status: "active",
    status_label: SCRIP_STATUS_LABELS.active,
    incentive_ids: body.incentive_ids ?? [],
    credited_total: credited.length ? D.roundMoney(D.sum(credited), body.currency) : null,
    transfer_discount: "0",
    sale_outstanding: "0",
    notes: body.notes ?? null,
    movements: [],
    amounts_visible: true,
    version: 1,
    created_at: now(),
  };
  s().scrips.unshift(x);
  emit("scrip.recorded", "scrip", x.id);
  return scripRead(x);
}

function move(id: string, kind: "utilise" | "transfer", body: ScripUtilise | ScripTransfer, ifMatch?: string | number | null): Scrip {
  requireWrite();
  const x = findScrip(id);
  checkVersion(x.version, ifMatch, true);
  if (kind === "transfer" && !programmeFor(x.pack_code, x.programme_code)?.scrip) throw scripError(422, "scrip_not_transferable", `${x.programme_name} scrips can't be transferred.`);
  const p = scripProblem(x, body, today());
  if (p) raise(p);
  const amount = D.roundMoney(body.amount, x.currency);
  const price = "price" in body ? D.roundMoney(body.price, x.currency) : null;
  x.movements.push(
    scripMovement(newId(KIND.scrip), kind, amount, body.on ?? today(), {
      reference: "reference" in body ? body.reference : null,
      counterparty: "counterparty" in body ? body.counterparty : null,
      price,
      discount: price ? D.roundMoney(D.sub(amount, price), x.currency) : null,
    }),
  );
  if (kind === "utilise") x.utilised_amount = D.roundMoney(D.add(x.utilised_amount, body.amount), x.currency);
  else x.transferred_amount = D.roundMoney(D.add(x.transferred_amount, body.amount), x.currency);
  x.version += 1;
  emit(`scrip.${kind === "utilise" ? "utilised" : "transferred"}`, "scrip", x.id);
  return scripRead(x);
}

export const utiliseScrip = (id: string, body: ScripUtilise, ifMatch?: string | number | null) => move(id, "utilise", body, ifMatch);
export const transferScrip = (id: string, body: ScripTransfer, ifMatch?: string | number | null) => move(id, "transfer", body, ifMatch);

export function updateScrip(id: string, body: ScripUpdate, ifMatch?: string | number | null): Scrip {
  requireWrite();
  const x = findScrip(id);
  checkVersion(x.version, ifMatch, true);
  if (body.expires_on && compareDates(body.expires_on, x.issued_on) <= 0) throw scripError(422, "scrip_dates", "The expiry must be after the issue date.");
  if (body.expires_on) x.expires_on = body.expires_on;
  if (body.notes !== undefined) x.notes = body.notes;
  x.version += 1;
  return scripRead(x);
}

export function reverseScripMovement(id: string, movementId: string, reason: string, ifMatch?: string | number | null): Scrip {
  requireWrite();
  const x = findScrip(id);
  checkVersion(x.version, ifMatch, true);
  const m = x.movements.find((y) => y.id === movementId);
  if (!m) throw notFound("scrip_not_found");
  if (m.reversed_at) throw scripError(409, "movement_reversed", "That entry is already reversed.");
  m.reversed_at = now();
  m.reversal_reason = reason;
  if (m.kind === "utilise") x.utilised_amount = D.roundMoney(D.sub(x.utilised_amount, m.amount), x.currency);
  else x.transferred_amount = D.roundMoney(D.sub(x.transferred_amount, m.amount), x.currency);
  x.version += 1;
  emit("scrip.movement_reversed", "scrip", x.id);
  return scripRead(x);
}

// ---------------------------------------------------------------- LIC-01…03 licences

/** Errors only the licence rules raise: English detail and the backend's code (the other rules share `MONEY_COPY`). */
const LICENCE_ERRORS = {
  licence_exists: [409, "A licence with this number is already recorded for that programme."],
  licence_programme_not_relief: [422, "That programme is not a duty-relief scheme."],
  licence_dates: [422, "The dates must not be before the issue date."],
  licence_closed: [409, "This licence is closed; its links can't change."],
  licence_in_use: [409, "This licence has links; remove them before archiving it."],
  licence_items_in_use: [409, "Items can't change once a link uses them."],
  link_from_claim: [409, "This link follows its claim; change the claim instead."],
  invalid_transition: [409, "The licence can't move to that step from where it is now."],
  declaration_not_found: [422, "We couldn't find that declaration."],
  declaration_not_final: [422, "That declaration isn't filed yet."],
  link_currency_mismatch: [422, "That declaration isn't in the licence's currency."],
  link_item_required: [422, "Choose the licence item these import lines use."],
} as const;

function licenceError(code: keyof typeof LICENCE_ERRORS, field?: string): ApiError {
  const [status, detail] = LICENCE_ERRORS[code];
  const err = mockError(status, detail, { code }, status === 409 ? "Conflict" : "Unprocessable");
  if (field && status === 422) err.problem.errors = [{ loc: ["body", ...field.split(".")], msg: detail, type: code }];
  return err;
}

function nextDue(l: Licence, t: string): Licence["next_due"] {
  const open: NonNullable<Licence["next_due"]>[] = [];
  if (compareDates(l.import_valid_until, t) >= 0) open.push({ kind: "import_validity", on: l.import_valid_until });
  if (l.status === "active" || l.status === "expired") open.push({ kind: "obligation_due", on: l.eo_due_on });
  if (l.closing_due_on && l.status !== "closed") open.push({ kind: "closing_due", on: l.closing_due_on });
  return open.sort((a, b) => compareDates(a.on, b.on)).find((d) => compareDates(d.on, t) >= 0) ?? null;
}

/** Items past their entitlement are flagged, never refused (the data comes from customs). */
function itemWarnings(l: Licence): void {
  for (const i of l.items) {
    const over = (i.allowed_value != null && D.gt(i.used_value ?? "0", i.allowed_value)) || (i.allowed_quantity != null && D.gt(i.used_quantity, i.allowed_quantity));
    i.warnings = over ? ["over_entitlement"] : [];
  }
  l.warnings = l.items.some((i) => i.warnings.length) ? ["over_entitlement"] : [];
}

function licenceRead(l: Licence): Licence {
  const r = structuredClone(l);
  if (r.status !== "closed" && r.status !== "closure_applied") r.status = licenceStatus(r, today());
  r.status_label = LICENCE_STATUS_LABELS[r.status];
  r.next_due = nextDue(r, today());
  itemWarnings(r);
  if (amountsVisible()) return r;
  return {
    ...r,
    amounts_visible: false,
    duty_saved: null,
    eo_required_value: null,
    eo_fulfilled_value: null,
    items: r.items.map((i) => ({ ...i, allowed_value: null, used_value: null })),
    links: r.links.map((k) => ({ ...k, value: null })),
  };
}

function findLicence(id: string): Licence {
  const l = s().licences.find((x) => x.id === id);
  if (!l) throw notFound("licence_not_found");
  return l;
}

export function listLicences(q: LicenceQuery = {}): LicencePage {
  requireRead(true);
  const rows = s()
    .licences.map(licenceRead)
    .filter((l) => (!q.status?.length || q.status.includes(l.status)) && (!q.pack_code || l.pack_code === q.pack_code) && (!q.programme_code || l.programme_code === q.programme_code) && (!q.due_before || compareDates(l.eo_due_on, q.due_before) <= 0))
    .sort((a, b) => compareDates(a.eo_due_on, b.eo_due_on));
  return mockPage(rows, { limit: q.limit ?? 200, cursor: q.cursor ?? undefined });
}

export function getLicence(id: string): Licence {
  requireRead(true);
  return licenceRead(findLicence(id));
}

function checkMoney(currency: string, values: readonly (string | number | null | undefined)[]): void {
  for (const v of values) {
    if (v == null) continue;
    if (!D.isDecimal(String(v)) || D.isNegative(String(v))) throw unprocessable("amount_not_positive");
    if (!D.fitsMinorUnit(String(v), currency)) throw unprocessable("amount_precision", { currency });
  }
}

export function createLicence(body: LicenceCreate): Licence {
  requireWrite();
  const pack = body.pack_code ?? WORKSPACE.pack;
  const programme = mockReliefProgramme(pack, body.programme_code);
  if (!programme) throw licenceError("licence_programme_not_relief", "programme_code");
  if (s().licences.some((l) => l.number === body.number && l.programme_code === body.programme_code)) throw licenceError("licence_exists");
  checkMoney(body.currency, [body.duty_saved, body.eo_required_value, ...body.items.map((i) => i.allowed_value)]);
  if (compareDates(body.import_valid_until, body.issued_on) < 0 || compareDates(body.eo_due_on, body.issued_on) < 0) throw licenceError("licence_dates");
  const l: Licence = {
    id: newId(KIND.licence),
    number: body.number,
    pack_code: pack,
    programme_code: body.programme_code,
    programme_name: programme.name,
    authorisation_label: programme.relief.authorisation_label,
    issued_on: body.issued_on,
    import_valid_until: body.import_valid_until,
    eo_due_on: body.eo_due_on,
    closing_due_on: null,
    next_due: null,
    currency: body.currency,
    duty_saved: D.roundMoney(body.duty_saved, body.currency),
    eo_required_value: D.roundMoney(body.eo_required_value, body.currency),
    eo_fulfilled_value: D.roundMoney("0", body.currency),
    items: body.items.map((i, n) => ({
      id: newId(KIND.licence),
      line_no: n + 1,
      description: i.description,
      hs_code: i.hs_code ?? null,
      unit: i.unit,
      allowed_quantity: i.allowed_quantity == null ? null : String(i.allowed_quantity),
      allowed_value: D.roundMoney(i.allowed_value, body.currency),
      used_quantity: "0",
      used_value: D.roundMoney("0", body.currency),
      warnings: [],
    })),
    links: [],
    status: "active",
    status_label: LICENCE_STATUS_LABELS.active,
    eodc_ref: null,
    closed_on: null,
    notes: body.notes ?? null,
    warnings: [],
    amounts_visible: true,
    version: 1,
    created_at: now(),
    updated_at: now(),
  };
  s().licences.unshift(l);
  emit("licence.recorded", "licence", l.id);
  return licenceRead(l);
}

export function updateLicence(id: string, body: LicenceUpdate, ifMatch?: string | number | null): Licence {
  requireWrite();
  const l = findLicence(id);
  checkVersion(l.version, ifMatch, true);
  if (body.items && l.links.some((k) => k.item_id)) throw licenceError("licence_items_in_use");
  checkMoney(l.currency, [body.duty_saved, body.eo_required_value, ...(body.items ?? []).map((i) => i.allowed_value)]);
  if (body.issued_on) l.issued_on = body.issued_on;
  if (body.import_valid_until) l.import_valid_until = body.import_valid_until;
  if (body.eo_due_on) l.eo_due_on = body.eo_due_on;
  if (body.duty_saved != null) l.duty_saved = D.roundMoney(body.duty_saved, l.currency);
  if (body.eo_required_value != null) l.eo_required_value = D.roundMoney(body.eo_required_value, l.currency);
  if (body.notes !== undefined) l.notes = body.notes;
  if (body.items) {
    l.items = body.items.map((i, n) => ({
      id: newId(KIND.licence),
      line_no: n + 1,
      description: i.description,
      hs_code: i.hs_code ?? null,
      unit: i.unit,
      allowed_quantity: i.allowed_quantity == null ? null : String(i.allowed_quantity),
      allowed_value: D.roundMoney(i.allowed_value, l.currency),
      used_quantity: "0",
      used_value: D.roundMoney("0", l.currency),
      warnings: [],
    }));
  }
  l.version += 1;
  l.updated_at = now();
  emit("licence.updated", "licence", l.id);
  return licenceRead(l);
}

export function archiveLicence(id: string, ifMatch?: string | number | null): void {
  requireWrite();
  const l = findLicence(id);
  checkVersion(l.version, ifMatch, true);
  if (l.links.length) throw licenceError("licence_in_use");
  s().licences = s().licences.filter((x) => x.id !== id);
  emit("licence.archived", "licence", id);
}

export function listLicenceLinks(id: string): { items: Licence["links"]; next_cursor: string | null } {
  requireRead(true);
  return mockPage(licenceRead(findLicence(id)).links, { limit: 200 });
}

/** Debit an import line against its item, or credit an export line to the obligation. */
function applyLink(l: Licence, link: Licence["links"][number]): void {
  const value = link.value ?? "0";
  if (link.kind === "import") {
    const item = l.items.find((i) => i.id === link.item_id);
    if (item) {
      item.used_value = D.roundMoney(D.add(item.used_value ?? "0", value), l.currency);
      if (link.quantity) item.used_quantity = D.add(item.used_quantity, link.quantity);
    }
  } else {
    l.eo_fulfilled_value = D.roundMoney(D.add(l.eo_fulfilled_value ?? "0", value), l.currency);
  }
}

function openForLinks(l: Licence): void {
  if (l.status === "closed") throw licenceError("licence_closed");
}

export function linkLicence(id: string, body: LicenceLinkCreate, ifMatch?: string | number | null): Licence {
  requireWrite();
  const l = findLicence(id);
  checkVersion(l.version, ifMatch, true);
  openForLinks(l);
  const p = licenceLinkProblem(l, body);
  if (p && !isOverEntitlementProblem(p)) {
    if (p.key === "licence_not_found") throw unprocessable("licence_not_found", undefined, "item_id");
    raise(p);
  }
  const link: Licence["links"][number] = {
    id: newId(KIND.licence),
    kind: body.kind,
    source: "manual",
    claim_id: null,
    customs_declaration_id: body.customs_declaration_id ?? null,
    document_ref: body.document_ref,
    document_date: body.document_date,
    line_no: body.line_no,
    item_id: body.item_id ?? null,
    quantity: body.quantity == null ? null : String(body.quantity),
    unit: body.unit ?? null,
    value: D.roundMoney(body.value, l.currency),
    created_at: now(),
  };
  l.links.push(link);
  applyLink(l, link);
  l.version += 1;
  emit("licence.linked", "licence", l.id, { kind: body.kind });
  return licenceRead(l);
}

/** `d` is the declaration the body names, read by the caller from the customs mock. */
export function linkLicenceDeclaration(id: string, body: LicenceDeclarationLink, d: Declaration | null, ifMatch?: string | number | null): Licence {
  requireWrite();
  const l = findLicence(id);
  checkVersion(l.version, ifMatch, true);
  openForLinks(l);
  if (!d) throw licenceError("declaration_not_found", "customs_declaration_id");
  if (d.status === "draft" || d.status === "cancelled") throw licenceError("declaration_not_final", "customs_declaration_id");
  if (d.currency && d.currency !== l.currency) throw licenceError("link_currency_mismatch", "customs_declaration_id");
  const kind = d.trade_direction === "import" ? "import" : "export";
  if (kind === "import" && !body.item_id) throw licenceError("link_item_required", "item_id");
  const lines = (d.lines ?? []).filter((x) => !body.line_nos || body.line_nos.includes(x.line_no));
  for (const x of lines) {
    if (l.links.some((k) => k.customs_declaration_id === d.id && k.line_no === x.line_no)) throw conflict("licence_link_duplicate");
  }
  for (const x of lines) {
    const link: Licence["links"][number] = {
      id: newId(KIND.licence),
      kind,
      source: "declaration",
      claim_id: null,
      customs_declaration_id: d.id,
      document_ref: d.number ?? d.id.slice(0, 8),
      document_date: d.declaration_date ?? today(),
      line_no: x.line_no,
      item_id: kind === "import" ? (body.item_id ?? null) : null,
      quantity: x.quantity ?? null,
      unit: x.quantity_unit ?? null,
      value: D.roundMoney(x.value ?? "0", l.currency),
      created_at: now(),
    };
    l.links.push(link);
    applyLink(l, link);
  }
  l.version += 1;
  emit("licence.linked", "licence", l.id, { kind });
  return licenceRead(l);
}

export function deleteLicenceLink(id: string, linkId: string, ifMatch?: string | number | null): Licence {
  requireWrite();
  const l = findLicence(id);
  checkVersion(l.version, ifMatch, true);
  openForLinks(l);
  const link = l.links.find((k) => k.id === linkId);
  if (!link) throw notFound("licence_not_found");
  if (link.source === "claim") throw licenceError("link_from_claim");
  l.links = l.links.filter((k) => k.id !== linkId);
  // Recompute use and fulfilment from the links that remain.
  for (const i of l.items) {
    const mine = l.links.filter((k) => k.kind === "import" && k.item_id === i.id);
    i.used_value = D.roundMoney(D.sum(mine.map((k) => k.value)), l.currency);
    i.used_quantity = D.sum(mine.map((k) => k.quantity));
  }
  l.eo_fulfilled_value = D.roundMoney(D.sum(l.links.filter((k) => k.kind === "export").map((k) => k.value)), l.currency);
  l.version += 1;
  emit("licence.unlinked", "licence", l.id);
  return licenceRead(l);
}

export function transitionLicence(id: string, body: LicenceTransition, ifMatch?: string | number | null): Licence {
  requireWrite();
  const l = findLicence(id);
  const current = licenceRead(l).status;
  const ok = body.to === "closure_applied" ? current === "active" || current === "obligation_fulfilled" || current === "expired" : current === "closure_applied";
  if (!ok) throw licenceError("invalid_transition");
  checkVersion(l.version, ifMatch, true);
  l.status = body.to;
  l.closed_on = body.on;
  if (body.to === "closure_applied") l.closing_due_on = null;
  l.eodc_ref = body.reference;
  l.version += 1;
  l.updated_at = now();
  emit("licence.transitioned", "licence", l.id, { to: body.to });
  return licenceRead(l);
}

// ---------------------------------------------------------------- CMP-01 compliance calendar

/** Registrations the calendar tracks (synthetic: renewals the workspace's pack asks for). */
const REGISTRATIONS = [
  { id: uid(KIND.document, 1), title: "LUT for FY 2027-28 (export without IGST)", due: 119 },
  { id: uid(KIND.document, 2), title: "IEC annual update", due: 16 },
  { id: uid(KIND.document, 3), title: "RCMC renewal (CHEMEXCIL)", due: 54 },
  { id: uid(KIND.document, 4), title: "AEO certificate renewal", due: -3 },
];

export function complianceCalendar(q: ComplianceQuery = {}): { items: ComplianceItem[] } {
  requireRead(true);
  const t = today();
  const item = (kind: ComplianceItem["kind"], id: string, title: string, due_on: string, subject_type: string, href: string, done = false): ComplianceItem => ({
    id: `${kind}:${id}`,
    kind,
    kind_label: COMPLIANCE_KIND_LABELS[kind],
    title,
    due_on,
    subject_type,
    subject_id: id,
    href,
    pack_code: WORKSPACE.pack,
    done,
  });
  const items: ComplianceItem[] = [
    ...REGISTRATIONS.map((r) => item("registration_renewal", r.id, r.title, addDays(t, r.due), "company_registration", "/settings/registrations")),
    ...realisationRecs()
      .filter((r) => r.deadline && r.status !== "cancelled")
      .map((r) => item("realisation_deadline", r.id, `Realise ${r.invoice_ref ?? "invoice"} (${r.declaration_ref ?? "no declaration"})`, r.deadline!, "realisation", "/payments/realisation", r.status === "complete")),
    ...incentiveRecs()
      .filter((c) => c.claim_deadline)
      .map((c) => item("claim_deadline", c.id, `${c.programme_name} claim · ${c.declaration_ref ?? ""}`.trim(), c.claim_deadline!, "incentive_claim", "/payments/incentives", !["eligible", "blocked"].includes(c.status))),
    ...s().scrips.map((x) => item("scrip_expiry", x.id, `Scrip ${x.number} expires`, x.expires_on, "scrip", "/payments/incentives/scrips", !D.isPositive(scripBalance(x)))),
    ...s().licences.flatMap((l) => [
      item("licence_expiry", l.id, `${l.programme_name} ${l.number}: import validity ends`, l.import_valid_until, "licence", `/licences/${l.id}`),
      item("eo_due", l.id, `${l.programme_name} ${l.number}: export obligation due`, l.eo_due_on, "licence", `/licences/${l.id}`, D.gte(l.eo_fulfilled_value ?? "0", l.eo_required_value ?? "0")),
    ]),
  ];
  const filtered = items
    .filter((i) => (!q.from || compareDates(i.due_on, q.from) >= 0) && (!q.to || compareDates(i.due_on, q.to) <= 0) && (!q.kind?.length || q.kind.includes(i.kind)))
    .sort((a, b) => compareDates(a.due_on, b.due_on));
  return { items: filtered };
}

// ---------------------------------------------------------------- seed

function seedP1(): P1State {
  const st: P1State = { forwards: [], bills: [], requests: [], scrips: [], licences: [] };
  const fwd = (n: number, bank: string, base: string, amount: string, rate: string, booked: number, maturity: number, used: { amount: string; spot: string; on: number }[] = [], status?: "cancelled"): ForwardContract => {
    const utilisations = used.map((u, i) => ({
      id: uid(KIND.forward, n * 10 + i),
      payment_id: null,
      reference: null,
      amount: D.roundMoney(u.amount, base),
      utilised_on: day(u.on),
      spot_rate: u.spot,
      gain_loss: forwardGainLoss(u.amount, rate, u.spot, "INR"),
    }));
    const utilised = D.roundMoney(D.sum(utilisations.map((u) => u.amount)), base);
    return {
      id: uid(KIND.forward, n),
      ref: `FWD-2026-${String(n).padStart(3, "0")}`,
      bank_name: bank,
      bank_party_id: null,
      bank_ref: null,
      base,
      quote: "INR",
      amount: D.roundMoney(amount, base),
      rate,
      booked_on: day(booked),
      maturity_date: day(maturity),
      utilised_amount: utilised,
      balance_amount: D.roundMoney(D.sub(amount, utilised), base),
      status: status ?? "booked",
      status_label: "",
      utilisations,
      rollovers: [],
      cancelled_on: status ? day(-15) : null,
      cancel_reason: status ? "Order cancelled by the buyer" : null,
      cancel_spot_rate: status ? "107.1000" : null,
      archived_at: null,
      gain_loss: D.roundMoney(D.sum(utilisations.map((u) => u.gain_loss)), "INR"),
      notes: null,
      amounts_visible: true,
      version: 1,
      created_at: at(booked),
    };
  };
  st.forwards = [
    fwd(1, "HDFC Bank", "USD", "100000.00", "84.6500", -60, 30, [{ amount: "40000.00", spot: "84.0100", on: -3 }]),
    fwd(2, "ICICI Bank", "EUR", "50000.00", "90.1200", -45, 45),
    fwd(3, "HDFC Bank", "USD", "25000.00", "84.2000", -90, -5),
    fwd(4, "Axis Bank", "GBP", "20000.00", "107.4000", -40, 60, [], "cancelled"),
  ];
  for (const f of st.forwards) {
    f.status = forwardStatus(f, today());
    f.status_label = FORWARD_STATUS_LABELS[f.status];
  }
  const bill = (n: number, vendor: number, billNo: string, date: number, due: number, currency: string, lines: VendorBillCreate["lines"], allocations: { ship: number; amount: string }[], paid = "0", disputed = false): VendorBill => {
    const totals = vendorBillTotals(lines, currency);
    const v = VENDORS[vendor - 1];
    return {
      id: uid(KIND.vendorBill, n),
      vendor_id: v.id,
      vendor_name: v.name,
      bill_no: billNo,
      bill_date: day(date),
      due_date: day(due),
      currency,
      lines: lines.map((l, i) => ({ id: uid(KIND.vendorBill, n * 100 + i), category: l.category, description: l.description, amount: D.roundMoney(l.amount, currency), tax_amount: D.roundMoney(l.tax_amount ?? "0", currency) })),
      ...totals,
      paid_amount: D.roundMoney(paid, currency),
      outstanding_amount: D.roundMoney(D.sub(totals.total, paid), currency),
      allocations: allocations.map((a, i) => ({ id: uid(KIND.vendorBill, n * 1000 + i), shipment_id: SHIPMENTS[a.ship - 1].id, shipment_ref: SHIPMENTS[a.ship - 1].ref, amount: D.roundMoney(a.amount, currency) })),
      allocated_amount: D.roundMoney(D.sum(allocations.map((a) => a.amount)), currency),
      unallocated_amount: D.roundMoney(D.sub(totals.total, D.sum(allocations.map((a) => a.amount))), currency),
      status: vendorBillStatus(totals.total, paid, disputed),
      status_label: VENDOR_BILL_STATUS_LABELS[vendorBillStatus(totals.total, paid, disputed)],
      notes: null,
      archived_at: null,
      amounts_visible: true,
      version: 1,
      created_at: at(date),
    };
  };
  st.bills = [
    bill(1, 1, "BWF/26/1187", -30, 0, "USD", [{ category: "freight", description: "Ocean freight Nhava Sheva → Hamburg, 2×20'", amount: "2800.00", tax_amount: "0" }], [{ ship: 1, amount: "2800.00" }], "2800.00"),
    bill(2, 2, "HCB-2611-042", -28, 2, "INR", [
      { category: "customs_broker", description: "Customs clearance and documentation", amount: "8500.00", tax_amount: "1530.00" },
      { category: "port", description: "Terminal handling charges", amount: "14200.00", tax_amount: "2556.00" },
    ], [{ ship: 1, amount: "13393.00" }, { ship: 9, amount: "13393.00" }]),
    bill(3, 3, "KRC/1104", -12, 18, "INR", [{ category: "transport", description: "Factory to ICD Tughlakabad, 40' trailer", amount: "38000.00", tax_amount: "1900.00" }], [{ ship: 6, amount: "39900.00" }], "20000.00"),
    bill(4, 4, "VIS-26-3381", -8, 22, "INR", [{ category: "inspection", description: "Pre-shipment inspection and sampling", amount: "12500.00", tax_amount: "2250.00" }], [{ ship: 3, amount: "14750.00" }], "0", true),
    bill(5, 5, "HDFC-TS-77812", -170, -140, "INR", [{ category: "bank", description: "Collection charges and courier, documents against payment", amount: "4200.00", tax_amount: "756.00" }], [{ ship: 11, amount: "4956.00" }], "4956.00"),
    ...mockServiceBills().map(vendorBillFromApi),
  ];
  const scrip = (n: number, number: string, face: string, issued: number, expires: number, used: string, transferred: string): Scrip => ({
    id: uid(KIND.scrip, n),
    number,
    pack_code: "IN",
    programme_code: "RODTEP",
    programme_name: "RoDTEP",
    currency: "INR",
    face_value: face,
    issued_on: day(issued),
    expires_on: day(expires),
    utilised_amount: used,
    transferred_amount: transferred,
    balance_amount: D.roundMoney(D.sub(D.sub(face, used), transferred), "INR"),
    status: "active",
    status_label: "",
    incentive_ids: [],
    movements: [
      ...(D.isPositive(used) ? [scripMovement(uid(KIND.scrip, n * 10 + 1), "utilise", used, day(issued + 30), { reference: "BE 4471893" }, at(issued + 30))] : []),
      ...(D.isPositive(transferred)
        ? [scripMovement(uid(KIND.scrip, n * 10 + 2), "transfer", transferred, day(issued + 45), { counterparty: "Coastal Polymers Pvt Ltd", price: D.roundMoney(D.percentOf(transferred, "97.5"), "INR"), discount: D.roundMoney(D.sub(transferred, D.percentOf(transferred, "97.5")), "INR") }, at(issued + 45))]
        : []),
    ],
    credited_total: face,
    transfer_discount: "0",
    sale_outstanding: "0",
    notes: null,
    amounts_visible: true,
    version: 1,
    created_at: at(issued),
  });
  st.scrips = [scrip(1, "RODTEP-SCRIP-2026-000814", "26850.00", -140, 225, "12000.00", "0"), scrip(2, "RODTEP-SCRIP-2026-000655", "41200.00", -330, 35, "0", "41200.00"), scrip(3, "RODTEP-SCRIP-2025-009120", "8800.00", -400, -35, "5000.00", "0")];
  const lic = (o: Pick<Licence, "id" | "number" | "pack_code" | "programme_code" | "programme_name" | "authorisation_label" | "currency" | "duty_saved" | "eo_required_value" | "eo_fulfilled_value" | "items" | "links"> & Partial<Licence> & { issued: number; validUntil: number; eoDue: number }): Licence => ({
    closing_due_on: null,
    next_due: null,
    status: "active",
    status_label: "",
    eodc_ref: null,
    closed_on: null,
    notes: null,
    warnings: [],
    amounts_visible: true,
    version: 1,
    ...o,
    issued_on: day(o.issued),
    import_valid_until: day(o.validUntil),
    eo_due_on: day(o.eoDue),
    created_at: at(o.issued),
    updated_at: at(o.issued),
  });
  const item = (id: string, line_no: number, o: Omit<Licence["items"][number], "id" | "line_no" | "warnings">): Licence["items"][number] => ({ id, line_no, warnings: [], ...o });
  st.licences = [
    lic({
      id: uid(KIND.licence, 1),
      number: "0310876543",
      pack_code: "IN",
      programme_code: "ADVANCE_AUTHORISATION",
      programme_name: "Advance Authorisation",
      authorisation_label: "Advance Authorisation",
      issued: -210,
      validUntil: 155,
      eoDue: 330,
      currency: "INR",
      duty_saved: "1840000.00",
      eo_required_value: "21500000.00",
      eo_fulfilled_value: "9875000.00",
      items: [
        item(uid(KIND.licence, 11), 1, { description: "Titanium dioxide (rutile grade)", hs_code: "32061110", unit: "MT", allowed_quantity: "120.000", allowed_value: "16800000.00", used_quantity: "74.500", used_value: "10430000.00" }),
        item(uid(KIND.licence, 12), 2, { description: "Alkyd resin", hs_code: "39075000", unit: "MT", allowed_quantity: "40.000", allowed_value: "3600000.00", used_quantity: "12.000", used_value: "1080000.00" }),
      ],
      links: [
        { id: uid(KIND.licence, 21), kind: "import", source: "manual", claim_id: null, customs_declaration_id: null, document_ref: "BE 4471893", document_date: day(-180), line_no: 1, item_id: uid(KIND.licence, 11), quantity: "74.500", unit: "MT", value: "10430000.00", created_at: at(-180) },
        { id: uid(KIND.licence, 22), kind: "import", source: "manual", claim_id: null, customs_declaration_id: null, document_ref: "BE 4519022", document_date: day(-150), line_no: 2, item_id: uid(KIND.licence, 12), quantity: "12.000", unit: "MT", value: "1080000.00", created_at: at(-150) },
        { id: uid(KIND.licence, 23), kind: "export", source: "claim", claim_id: uid(KIND.licence, 91), customs_declaration_id: null, document_ref: "SB 7338701", document_date: day(-74), line_no: 1, item_id: null, quantity: null, unit: null, value: "9875000.00", created_at: at(-74) },
      ],
    }),
    lic({
      id: uid(KIND.licence, 2),
      number: "0330112244",
      pack_code: "IN",
      programme_code: "EPCG",
      programme_name: "EPCG (capital goods)",
      authorisation_label: "EPCG authorisation",
      issued: -900,
      validUntil: -535,
      eoDue: 1290,
      currency: "INR",
      duty_saved: "2450000.00",
      eo_required_value: "14700000.00",
      eo_fulfilled_value: "6120000.00",
      items: [item(uid(KIND.licence, 31), 1, { description: "Bead mill with chiller (capital goods)", hs_code: "84742090", unit: "set", allowed_quantity: "1", allowed_value: "13600000.00", used_quantity: "1", used_value: "13600000.00" })],
      links: [],
    }),
    lic({
      id: uid(KIND.licence, 3),
      number: "IP-DE-SYN-001",
      pack_code: "EU",
      programme_code: "INWARD_PROCESSING",
      programme_name: "Inward processing",
      authorisation_label: "Inward processing authorisation",
      issued: -120,
      validUntil: 245,
      eoDue: 520,
      currency: "EUR",
      duty_saved: "0.00",
      eo_required_value: "250000.00",
      eo_fulfilled_value: "40000.00",
      items: [item(uid(KIND.licence, 41), 1, { description: "Synthetic fibre, polyester staple", hs_code: "55032000", unit: "KG", allowed_quantity: "20000.000", allowed_value: "80000.00", used_quantity: "21600.000", used_value: "86400.00" })],
      links: [
        { id: uid(KIND.licence, 51), kind: "import", source: "declaration", claim_id: null, customs_declaration_id: uid(KIND.licence, 92), document_ref: "IM-DE-2026-0412", document_date: day(-90), line_no: 1, item_id: uid(KIND.licence, 41), quantity: "21600.000", unit: "KG", value: "86400.00", created_at: at(-90) },
        { id: uid(KIND.licence, 52), kind: "export", source: "manual", claim_id: null, customs_declaration_id: null, document_ref: "EX-DE-2026-0215", document_date: day(-30), line_no: 1, item_id: null, quantity: null, unit: null, value: "40000.00", created_at: at(-30) },
      ],
    }),
  ];
  return st;
}
