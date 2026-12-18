import { trimDecimal } from "@/lib/api/setup/decimal";
/**
 * Pure purchase-order logic: the status machine (order_states.py), what may be edited when
 * (purchase_order_service.py), and the order arithmetic (pricing.py, ADR 0023): line amounts rounded once to the
 * currency's ISO 4217 minor unit, totals as exact sums of printed amounts, Incoterm rules for freight and
 * insurance, insurance from a rate on 110 % of CIF. Used by the GridEditor's running total, the record page's
 * buttons, and the mock adapter.
 */
import { CURRENCIES } from "@/lib/api/reference/data/currencies";
import { add, cmp, dec, div, mul, quantize, sub, sum, toFixed, tryDec, type Dec, type DecInput } from "@/lib/api/products/decimal";
import { has, PERM, type Issue, type Permissions } from "@/lib/api/products/logic";
import type { CurrencyTotal, IncotermCode, OutgoingPayment, PurchaseOrderDetail, PurchaseOrderLineIn, PurchaseOrderLineRead, PurchaseOrderRead, PurchaseOrderStatus, PurchaseOrderUpdate } from "./types";

/* ================================================================ status machine */

export const PO_STATUSES: readonly PurchaseOrderStatus[] = ["draft", "issued", "acknowledged", "in_production", "ready", "dispatched", "closed", "cancelled"];

export const PO_TRANSITIONS: Readonly<Record<PurchaseOrderStatus, readonly PurchaseOrderStatus[]>> = {
  draft: ["issued", "cancelled"],
  issued: ["acknowledged", "in_production", "ready", "dispatched", "cancelled"],
  acknowledged: ["in_production", "ready", "dispatched", "cancelled"],
  in_production: ["ready", "dispatched", "cancelled"],
  ready: ["dispatched", "cancelled"],
  dispatched: ["closed"],
  closed: [],
  cancelled: [],
};

/** Moving into these needs a reason (kept on the record and in history). */
export const REASON_REQUIRED: ReadonlySet<PurchaseOrderStatus> = new Set(["cancelled"]);
/** Lines, prices and terms change only on a draft. */
export const PRICES_EDITABLE: ReadonlySet<PurchaseOrderStatus> = new Set(["draft"]);
export const OPEN: ReadonlySet<PurchaseOrderStatus> = new Set(PO_STATUSES.filter((s) => s !== "closed" && s !== "cancelled"));
/** Header fields still editable after issue (PO-04: the supplier's dates). */
export const OPERATIONAL_FIELDS: ReadonlySet<string> = new Set(["cargo_ready_date", "notes", "acknowledged_on"]);
/** Where the supplier's confirmation can be recorded. */
export const ACKNOWLEDGEABLE: ReadonlySet<PurchaseOrderStatus> = new Set(["issued", "acknowledged", "in_production", "ready"]);

export const STATUS_LABEL: Record<PurchaseOrderStatus, string> = {
  draft: "Draft",
  issued: "Issued",
  acknowledged: "Acknowledged",
  in_production: "In production",
  ready: "Ready",
  dispatched: "Dispatched",
  closed: "Closed",
  cancelled: "Cancelled",
};

export function canTransition(from: PurchaseOrderStatus, to: PurchaseOrderStatus): boolean {
  return PO_TRANSITIONS[from].includes(to);
}

/** null when allowed; otherwise `bad_transition` or `reason_required` (409 in the API). */
export function transitionIssue(from: PurchaseOrderStatus, to: PurchaseOrderStatus, reason?: string | null): Issue | null {
  if (!canTransition(from, to)) return { code: "bad_transition", params: { from, to, current: STATUS_LABEL[from], target: STATUS_LABEL[to] } };
  if (REASON_REQUIRED.has(to) && !reason?.trim()) return { code: "reason_required", field: "reason", params: { to } };
  return null;
}

/**
 * What a PATCH may change now (backend `update`): archived → 409 `subject_archived`; any field outside the
 * operational ones needs a draft; operational ones need an open order; `acknowledged_on` needs an order that can
 * be acknowledged.
 */
export function updateIssue(po: Pick<PurchaseOrderRead, "status" | "archived_at">, body: PurchaseOrderUpdate): Issue | null {
  if (po.archived_at) return { code: "subject_archived" };
  const fields = Object.keys(body).filter((k) => (body as Record<string, unknown>)[k] !== undefined);
  const outside = fields.filter((f) => !OPERATIONAL_FIELDS.has(f));
  if (outside.length && !PRICES_EDITABLE.has(po.status)) return { code: "not_editable", params: { status: po.status, fields: outside.join(", ") } };
  if (!OPEN.has(po.status)) return { code: "not_editable", params: { status: po.status, fields: fields.join(", ") } };
  if (body.acknowledged_on && !ACKNOWLEDGEABLE.has(po.status)) return { code: "ack_status", params: { status: po.status } };
  return null;
}

/** The record page's primary action for a status (PO-02), and the secondary moves. */
export function nextActions(status: PurchaseOrderStatus): { primary: PurchaseOrderStatus | "acknowledge" | null; others: PurchaseOrderStatus[] } {
  switch (status) {
    case "draft":
      return { primary: "issued", others: ["cancelled"] };
    case "issued":
      return { primary: "acknowledge", others: ["in_production", "ready", "dispatched", "cancelled"] };
    case "acknowledged":
      return { primary: "in_production", others: ["ready", "dispatched", "cancelled"] };
    case "in_production":
      return { primary: "ready", others: ["dispatched", "cancelled"] };
    case "ready":
      return { primary: "dispatched", others: ["cancelled"] };
    case "dispatched":
      return { primary: "closed", others: [] };
    default:
      return { primary: null, others: [] };
  }
}

/**
 * Advice before issuing (the API allows it, but the PO document would print without totals): the missing prices,
 * freight or insurance, as catalogue keys.
 */
export function issueWarnings(po: Pick<PurchaseOrderRead, "pricing_status" | "pricing_missing" | "cargo_ready_date">): Issue[] {
  const out: Issue[] = [];
  if (po.pricing_status === "incomplete") out.push({ code: "pricing_incomplete", params: { missing: po.pricing_missing.join(", ") } });
  if (!po.cargo_ready_date) out.push({ code: "cargo_ready_missing", field: "cargo_ready_date" });
  return out;
}

export interface PurchaseOrderGuards {
  canEditLines: boolean;
  canEditDates: boolean;
  canAcknowledge: boolean;
  canArchive: boolean;
  canRestore: boolean;
  canCancel: boolean;
  /** Amounts are our costs: roles without finance:read or trade:write see "Hidden for your role". */
  costsVisible: boolean;
  canRecordAdvance: boolean;
  readOnlyReason: "archived" | "closed" | "no_permission" | null;
}

export function purchaseOrderGuards(po: Pick<PurchaseOrderRead, "status" | "archived_at" | "costs_visible"> & Partial<Pick<PurchaseOrderRead, "supplier_id">>, perms: Permissions): PurchaseOrderGuards {
  const write = has(perms, PERM.tradeWrite);
  const archived = !!po.archived_at;
  const open = OPEN.has(po.status);
  return {
    canEditLines: write && po.costs_visible && po.supplier_id !== null && !archived && PRICES_EDITABLE.has(po.status),
    canEditDates: write && !archived && open,
    canAcknowledge: write && !archived && ACKNOWLEDGEABLE.has(po.status),
    canArchive: write && !archived && po.status === "draft",
    canRestore: archived && has(perms, PERM.recordsArchived),
    canCancel: write && !archived && canTransition(po.status, "cancelled"),
    costsVisible: po.costs_visible,
    /** Outgoing payments are written with finance:write alone (backend WRITE guard); trade:write does not suffice. */
    canRecordAdvance: has(perms, PERM.financeWrite) && !archived && open && po.status !== "draft",
    readOnlyReason: archived ? "archived" : !open ? "closed" : write ? null : "no_permission",
  };
}

/* ================================================================ arithmetic (pricing.py) */

/** ISO 4217 minor units; null for codes that can't be priced. */
export function minorUnits(currency: string): number | null {
  const c = CURRENCIES.find((x) => x.code === currency);
  return c && typeof c.minor_units === "number" ? c.minor_units : null;
}

type ChargeRule = "required" | "optional" | "forbidden";
const FREIGHT_INCLUDED: ReadonlySet<string> = new Set(["CFR", "CIF", "CPT", "CIP", "DAP", "DPU", "DDP"]);
const INSURANCE_REQUIRED: ReadonlySet<string> = new Set(["CIF", "CIP"]);
const INSURANCE_OPTIONAL: ReadonlySet<string> = new Set(["DAP", "DPU", "DDP"]);

/** (freight, insurance) rule for an Incoterm. No Incoterm (a domestic purchase): both optional. */
export function chargeRules(incoterm: IncotermCode | string | null | undefined): { freight: ChargeRule; insurance: ChargeRule } {
  if (!incoterm) return { freight: "optional", insurance: "optional" };
  return {
    freight: FREIGHT_INCLUDED.has(incoterm) ? "required" : "forbidden",
    insurance: INSURANCE_REQUIRED.has(incoterm) ? "required" : INSURANCE_OPTIONAL.has(incoterm) ? "optional" : "forbidden",
  };
}

export interface LineInput {
  quantity: DecInput;
  unit_price: DecInput | null;
  discount_pct?: DecInput | null;
  currency?: string | null;
}

export interface OrderInput {
  currency: string;
  incoterm?: string | null;
  lines: readonly LineInput[];
  freight?: DecInput | null;
  insurance?: DecInput | null;
  insurance_rate_pct?: DecInput | null;
  insurance_cover_pct?: DecInput | null;
  discount_pct?: DecInput | null;
  discount_amount?: DecInput | null;
}

export interface LineResult {
  gross: string;
  discount: string;
  net: string;
}

export interface OrderTotals {
  currency: string;
  minor_units: number;
  lines: (LineResult | null)[];
  subtotal: string;
  discount: string;
  goods: string;
  freight: string;
  insurance: string;
  insured_value: string | null;
  total: string;
  exact_total: string;
  rounding_difference: string;
}

/** `complete` with totals, `incomplete` with what's missing (a draft), or `error` with a PricingError code. */
export type PricingResult =
  | { status: "complete"; totals: OrderTotals }
  | { status: "incomplete"; missing: string[]; lines: (LineResult | null)[] }
  | { status: "error"; issue: Issue };

const HUNDRED = dec(100);
const isSet = (v: DecInput | null | undefined) => v !== undefined && v !== null && v !== "";
const d = (v: DecInput | null | undefined): Dec | null => (isSet(v) ? tryDec(v as DecInput) : null);

function fail(code: string, params?: Record<string, string>, field?: string): PricingResult {
  return { status: "error", issue: { code, params, field } };
}

/** Amounts for one line on its own (drafts still missing other values). null without a price. */
export function priceLine(line: LineInput, currency: string): LineResult | null {
  const mu = minorUnits(currency) ?? 2;
  const price = d(line.unit_price);
  if (!price) return null;
  const qty = dec(line.quantity);
  const pct = d(line.discount_pct) ?? dec(0);
  const exactGross = mul(qty, price);
  const gross = quantize(exactGross, mu);
  const discount = quantize(div(mul(exactGross, pct), HUNDRED, 30), mu);
  return { gross: toFixed(gross), discount: toFixed(discount), net: toFixed(sub(gross, discount)) };
}

function inPercent(v: Dec, allowZero = true): boolean {
  return cmp(v, 0) >= 0 && cmp(v, 100) <= 0 && (allowZero || cmp(v, 0) !== 0);
}

/** Price an order (backend `price`): validation, then the arithmetic. Never throws for bad input. */
export function priceOrder(q: OrderInput): PricingResult {
  const mu = minorUnits(q.currency);
  if (mu === null) return fail("unknown_currency", { currency: q.currency }, "currency");
  if (!q.lines.length) return fail("no_lines", undefined, "lines");
  const missing: string[] = [];
  const lineResults: (LineResult | null)[] = [];
  for (const [i, ln] of q.lines.entries()) {
    const no = String(i + 1);
    if (ln.currency && ln.currency !== q.currency) return fail("currency_mismatch", { currency: ln.currency, expected: q.currency }, `lines.${i}.currency`);
    const qty = tryDec(ln.quantity);
    if (!qty || cmp(qty, 0) <= 0) return fail("quantity_not_positive", { line: no }, `lines.${i}.quantity`);
    const price = d(ln.unit_price);
    if (isSet(ln.unit_price) && !price) return fail("not_finite", { line: no }, `lines.${i}.unit_price`);
    if (price && cmp(price, 0) < 0) return fail("negative_amount", { line: no }, `lines.${i}.unit_price`);
    const pct = d(ln.discount_pct) ?? dec(0);
    if (!inPercent(pct)) return fail("percent_out_of_range", { line: no }, `lines.${i}.discount_pct`);
    if (!price) missing.push(`price:${no}`);
    lineResults.push(priceLine(ln, q.currency));
  }
  const quantum = (v: Dec) => cmp(quantize(v, mu, "half_up"), v) === 0;
  const discPct = d(q.discount_pct);
  const discAmt = d(q.discount_amount);
  if (discPct && discAmt) return fail("discount_both", undefined, "discount_amount");
  if (discPct && !inPercent(discPct)) return fail("percent_out_of_range", undefined, "discount_pct");
  if (discAmt && cmp(discAmt, 0) < 0) return fail("negative_amount", undefined, "discount_amount");
  if (discAmt && !quantum(discAmt)) return fail("too_precise", { currency: q.currency }, "discount_amount");
  const rules = chargeRules(q.incoterm);
  const freight = d(q.freight);
  const insurance = d(q.insurance);
  const rate = d(q.insurance_rate_pct);
  const cover = d(q.insurance_cover_pct) ?? dec(110);
  for (const [v, field] of [
    [freight, "freight_amount"],
    [insurance, "insurance_amount"],
  ] as const) {
    if (v && cmp(v, 0) < 0) return fail("negative_amount", undefined, field);
    if (v && !quantum(v)) return fail("too_precise", { currency: q.currency }, field);
  }
  const hasFreight = !!freight && cmp(freight, 0) > 0;
  const hasInsurance = (!!insurance && cmp(insurance, 0) > 0) || !!rate;
  const term = q.incoterm ?? "-";
  if (rules.freight === "forbidden" && hasFreight) return fail("freight_not_allowed", { incoterm: term }, "freight_amount");
  if (rules.insurance === "forbidden" && hasInsurance) return fail("insurance_not_allowed", { incoterm: term }, "insurance_amount");
  if (insurance && rate) return fail("insurance_both", undefined, "insurance_rate_pct");
  if (rate) {
    if (!inPercent(rate, false)) return fail("percent_out_of_range", undefined, "insurance_rate_pct");
    if (cmp(cover, 100) < 0 || cmp(cover, 200) > 0) return fail("cover_out_of_range", undefined, "insurance_cover_pct");
    if (cmp(mul(rate, cover), 10000) >= 0) return fail("insurance_rate_too_high", undefined, "insurance_rate_pct");
  }
  if (rules.freight === "required" && !hasFreight) {
    if (freight) return fail("freight_required", { incoterm: term }, "freight_amount");
    missing.push("freight");
  }
  if (rules.insurance === "required" && !hasInsurance) missing.push("insurance");
  if (missing.length) return { status: "incomplete", missing, lines: lineResults };

  const rnd = (v: Dec) => quantize(v, mu);
  let exactSubtotal = dec(0);
  for (const ln of q.lines) {
    const g = mul(ln.quantity, ln.unit_price!);
    exactSubtotal = add(exactSubtotal, sub(g, div(mul(g, d(ln.discount_pct) ?? 0), HUNDRED, 30)));
  }
  const subtotal = sum(lineResults.map((r) => r!.net));
  let discount: Dec;
  let exactDiscount: Dec;
  if (discPct) {
    discount = rnd(div(mul(subtotal, discPct), HUNDRED, 30));
    exactDiscount = div(mul(exactSubtotal, discPct), HUNDRED, 30);
  } else {
    discount = rnd(discAmt ?? dec(0));
    exactDiscount = discount;
  }
  if (cmp(discount, subtotal) > 0) return fail("discount_exceeds_subtotal", undefined, discPct ? "discount_pct" : "discount_amount");
  const goods = sub(subtotal, discount);
  const exactGoods = sub(exactSubtotal, exactDiscount);
  const freightR = rnd(freight ?? dec(0));
  let insuranceR: Dec;
  let exactInsurance: Dec;
  let insured: Dec | null = null;
  if (rate) {
    const rk = div(mul(rate, cover), 10000, 30);
    const oneMinus = sub(1, rk);
    insuranceR = rnd(div(mul(rk, add(goods, freightR)), oneMinus, 30));
    exactInsurance = div(mul(rk, add(exactGoods, freightR)), oneMinus, 30);
    insured = rnd(div(mul(add(add(goods, freightR), insuranceR), cover), HUNDRED, 30));
  } else {
    insuranceR = rnd(insurance ?? dec(0));
    exactInsurance = insuranceR;
  }
  const total = add(add(goods, freightR), insuranceR);
  const exactTotal = add(add(exactGoods, freightR), exactInsurance);
  return {
    status: "complete",
    totals: {
      currency: q.currency,
      minor_units: mu,
      lines: lineResults,
      subtotal: toFixed(rnd(subtotal)),
      discount: toFixed(discount),
      goods: toFixed(rnd(goods)),
      freight: toFixed(freightR),
      insurance: toFixed(insuranceR),
      insured_value: insured ? toFixed(insured) : null,
      total: toFixed(rnd(total)),
      exact_total: toFixed(quantize(exactTotal, 10)),
      rounding_difference: toFixed(quantize(sub(total, exactTotal), 10)),
    },
  };
}

/* ================================================================ lists, boards, view models */

/** Sum amounts per currency (a board group mixing USD and INR shows both, never a wrong single total). */
export function totalsByCurrency(items: readonly { currency: string; total_amount: string | null }[]): CurrencyTotal[] {
  const map = new Map<string, Dec>();
  for (const i of items) {
    if (!i.total_amount) continue;
    map.set(i.currency, add(map.get(i.currency) ?? dec(0), i.total_amount));
  }
  return [...map].map(([currency, amount]) => ({ currency, amount: toFixed(quantize(amount, minorUnits(currency) ?? 2)) }));
}

export interface PurchaseOrderRow {
  id: string;
  ref: string;
  supplier: string;
  status: PurchaseOrderStatus;
  statusKey: `status.${PurchaseOrderStatus}`;
  total: { amount: string; currency: string } | null;
  /** "Hidden for your role" instead of an amount. */
  costsHidden: boolean;
  pricingIncomplete: boolean;
  orderDate: string;
  cargoReady: string | null;
  acknowledged: boolean;
  linkedSalesOrder: boolean;
  /** Days until (positive) or since (negative) cargo-ready; null when not set or not open. */
  cargoReadyInDays: number | null;
  archived: boolean;
}

export function toPurchaseOrderRow(po: PurchaseOrderRead, today: string): PurchaseOrderRow {
  const open = OPEN.has(po.status) && po.status !== "dispatched";
  return {
    id: po.id,
    ref: po.ref,
    supplier: po.supplier_name ?? "",
    status: po.status,
    statusKey: `status.${po.status}`,
    total: po.total_amount ? { amount: po.total_amount, currency: po.currency } : null,
    costsHidden: !po.costs_visible,
    pricingIncomplete: po.pricing_status === "incomplete",
    orderDate: po.order_date,
    cargoReady: po.cargo_ready_date,
    acknowledged: !!po.acknowledged_on,
    linkedSalesOrder: !!po.sales_order_id,
    cargoReadyInDays: po.cargo_ready_date && open ? Math.round((Date.parse(`${po.cargo_ready_date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000) : null,
    archived: !!po.archived_at,
  };
}

/** Tone for the cargo-ready countdown: > 7 days ink, ≤ 7 warn, overdue block. */
export function cargoReadyTone(days: number | null): "neutral" | "warn" | "block" {
  if (days === null) return "neutral";
  if (days < 0) return "block";
  return days <= 7 ? "warn" : "neutral";
}

/* ================================================================ supplier advances (PO-05) */

/** The total of payments that count against the order: drafted and recorded (not cancelled). */
export function advancesTotal(payments: readonly Pick<OutgoingPayment, "amount" | "currency" | "status">[], currency: string): string {
  const counted = payments.filter((p) => p.currency === currency && p.status !== "cancelled");
  return toFixed(quantize(sum(counted.map((p) => p.amount)), minorUnits(currency) ?? 2));
}

/** An advance form check: positive amount in the order's currency, not above what's left to pay. */
export function advanceIssue(d: { amount: string; currency: string }, order: { currency: string; total_amount: string | null }, alreadyCounted: string): Issue | null {
  const amt = tryDec(d.amount);
  if (!amt || cmp(amt, 0) <= 0) return { code: "amount_positive", field: "amount" };
  const mu = minorUnits(d.currency) ?? 2;
  if (cmp(quantize(amt, mu, "down"), amt) !== 0) return { code: "too_precise", field: "amount", params: { currency: d.currency } };
  if (d.currency !== order.currency) return { code: "currency_mismatch", field: "currency", params: { currency: d.currency, expected: order.currency } };
  if (order.total_amount && cmp(add(alreadyCounted, amt), order.total_amount) > 0) {
    return { code: "advance_exceeds_total", field: "amount", params: { left: toFixed(quantize(sub(order.total_amount, alreadyCounted), mu)) } };
  }
  return null;
}

/* ================================================================ the lines grid (PO-02, GridEditor) */


/** One editable row of the purchase-order lines grid; strings as typed. */
export interface PoGridRow {
  key: string;
  product_id: string | null;
  description: string;
  quantity: string;
  unit: string;
  packing: string;
  unit_price: string;
  discount_pct: string;
  sales_order_line_id: string | null;
}

export function toPoGridRows(lines: readonly PurchaseOrderLineRead[]): PoGridRow[] {
  return [...lines]
    .sort((a, b) => a.line_no - b.line_no)
    .map((l) => ({ key: l.id, product_id: l.product_id, description: l.description, quantity: trimDecimal(l.quantity), unit: l.unit, packing: l.packing ?? "", unit_price: l.unit_price ?? "", discount_pct: trimDecimal(l.discount_pct), sales_order_line_id: l.sales_order_line_id }));
}

/** The PATCH `lines` body. Empty price stays null (a draft may be priced later). */
export function toPoLinesIn(rows: readonly PoGridRow[]): PurchaseOrderLineIn[] {
  return rows
    .filter((r) => r.product_id)
    .map((r) => ({
      product_id: r.product_id!,
      description: r.description.trim(),
      quantity: r.quantity.trim(),
      unit: r.unit,
      packing: r.packing.trim() || null,
      unit_price: r.unit_price.trim() || null,
      discount_pct: r.discount_pct.trim() || "0",
    }));
}

export interface PoCellIssue extends Issue {
  row: number;
  column: "product" | "description" | "quantity" | "unit" | "unit_price" | "discount_pct";
}

/** Per-cell checks before the grid saves (the API's 422s, shown on the cell instead of a toast). */
export function validatePoGrid(rows: readonly PoGridRow[], currency: string): PoCellIssue[] {
  const out: PoCellIssue[] = [];
  if (minorUnits(currency) === null) return [{ row: -1, column: "unit_price", code: "unknown_currency", params: { currency } }];
  rows.forEach((r, row) => {
    const push = (column: PoCellIssue["column"], code: string, params?: Record<string, string>) => out.push({ row, column, code, field: column, params });
    if (!r.product_id) push("product", "product_required");
    if (!r.description.trim()) push("description", "description_required");
    else if (r.description.length > 1000) push("description", "description_too_long");
    const q = tryDec(r.quantity.trim());
    if (!q || cmp(q, 0) <= 0) push("quantity", "quantity_not_positive");
    if (!r.unit) push("unit", "unit_required");
    if (r.unit_price.trim()) {
      const p = tryDec(r.unit_price.trim());
      if (!p) push("unit_price", "not_finite");
      else if (cmp(p, 0) < 0) push("unit_price", "negative_amount");
      else if (cmp(quantize(p, 4, "down"), p) !== 0) push("unit_price", "price_too_precise", { places: "4" });
    }
    if (r.discount_pct.trim()) {
      const dpct = tryDec(r.discount_pct.trim());
      if (!dpct || cmp(dpct, 0) < 0 || cmp(dpct, 100) > 0) push("discount_pct", "percent_out_of_range");
    }
  });
  return out;
}

/** The running total bar under the grid: what the order would total now, or what's still missing. */
export function runningTotals(rows: readonly PoGridRow[], header: Pick<PurchaseOrderDetail, "currency" | "incoterm" | "freight_amount" | "insurance_amount" | "insurance_rate_pct" | "insurance_cover_pct" | "discount_pct" | "discount_amount">): PricingResult {
  const valid = rows.filter((r) => r.product_id && tryDec(r.quantity) && cmp(r.quantity, 0) > 0);
  return priceOrder({
    currency: header.currency,
    incoterm: header.incoterm,
    lines: valid.map((r) => ({ quantity: r.quantity, unit_price: r.unit_price.trim() || null, discount_pct: r.discount_pct.trim() || "0" })),
    freight: header.freight_amount,
    insurance: header.insurance_rate_pct ? null : header.insurance_amount,
    insurance_rate_pct: header.insurance_rate_pct,
    insurance_cover_pct: header.insurance_cover_pct,
    discount_pct: header.discount_pct,
    discount_amount: header.discount_amount,
  });
}
