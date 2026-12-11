/**
 * Pure money logic shared by the money screens and the mock adapter: ageing buckets, FX rate choice and
 * conversion, the bank-charges band, the ageing report, summary view models, and the P1 calculators (forward
 * contracts, vendor bills, shipment margin). Ports of the backend's `app/services/payments/*` where one exists.
 * Exact decimals only (`./decimal`).
 */
import { BUCKET_LABELS, type MoneyCopyKey } from "./copy";
import * as D from "./decimal";
import { addDays, compareDates, daysBetween } from "./dates";
import type {
  AgeingAmount,
  AgeingBase,
  AgeingBucket,
  AgeingCurrency,
  AgeingGroup,
  AgeingRateUsed,
  AgeingReport,
  CurrencyAmount,
  ForwardCancel,
  ForwardContract,
  ForwardCreate,
  ForwardQuery,
  ForwardRolloverRequest,
  ForwardStatus,
  ForwardUtilise,
  FxRateSource,
  MarginLine,
  Money,
  VendorBillCreate,
  VendorBillLineInput,
  VendorBillStatus,
} from "./types";

/** A rule broken, in the backend's terms: the copy key (`MONEY_COPY`), its parameters, and the field. */
export interface RuleProblem {
  key: MoneyCopyKey;
  params?: Record<string, string | number>;
  field?: string;
  /** 409 (state) or 422 (input), as the server would answer. */
  status?: 409 | 422;
}

export const problem = (key: MoneyCopyKey, params?: Record<string, string | number>, field?: string, status: 409 | 422 = 422): RuleProblem => ({
  key,
  params,
  field,
  status,
});

/** "USD 1,250.00" for problem parameters (the backend's `fmt`); screens format with lib/format. */
export function fmtMoney(amount: string, currency: string): string {
  const fixed = D.roundMoney(amount, currency);
  const [whole, frac] = fixed.replace("-", "").split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${currency} ${fixed.startsWith("-") ? "-" : ""}${grouped}${frac ? `.${frac}` : ""}`;
}

// ---------------------------------------------------------------- ageing buckets (ADR 0044)

export const BUCKET_ORDER: readonly AgeingBucket[] = ["current", "1_30", "31_60", "61_90", "90_plus"];

/** Positive when late, 0 on the due date, negative before it. */
export function daysOverdue(dueDate: string, today: string): number {
  return daysBetween(dueDate, today);
}

/** An invoice due today is current; due yesterday is 1 day late. */
export function bucketFor(dueDate: string, today: string): AgeingBucket {
  const late = daysOverdue(dueDate, today);
  if (late <= 0) return "current";
  if (late <= 30) return "1_30";
  if (late <= 60) return "31_60";
  if (late <= 90) return "61_90";
  return "90_plus";
}

export function bucketLabel(bucket: AgeingBucket): string {
  return BUCKET_LABELS[bucket];
}

/** Countdown tone for a due date: block when late, warn within 7 days, neutral otherwise. */
export function dueTone(dueDate: string, today: string): "block" | "warn" | "neutral" {
  const late = daysOverdue(dueDate, today);
  if (late > 0) return "block";
  if (late > -7) return "warn";
  return "neutral";
}

// ---------------------------------------------------------------- FX rates

/** A recorded rate: 1 `base` = `rate` `quote` on `rate_date`. */
export interface RateRow {
  id: string;
  base: string;
  quote: string;
  rate: string;
  rate_date: string;
  source: FxRateSource;
  archived_at?: string | null;
}

export interface ChosenRate {
  id: string;
  /** 1 `from` = `rate` `to`. */
  rate: string;
  rate_date: string;
  source: FxRateSource;
  inverse: boolean;
}

/** Days a payment may look back for a rate when matching (backend MatchSettings.fx_max_age_days). */
export const FX_MAX_AGE_DAYS = 7;
/** Days the ageing report may look back (backend REPORT_RATE_MAX_AGE_DAYS). */
export const REPORT_RATE_MAX_AGE_DAYS = 31;
const SOURCE_PREFERENCE: readonly FxRateSource[] = ["reference", "bank", "manual"];

/**
 * The rate to convert `from` → `to` on `on`: the most recent one dated on or before `on` and at most `maxAgeDays`
 * old, direct or the inverse of the opposite pair; on the same date the preferred source wins (reference, bank,
 * manual), then a direct rate. Archived rates never count. Null when there is none.
 */
export function findRate(
  rates: readonly RateRow[],
  from: string,
  to: string,
  on: string,
  opts: { maxAgeDays?: number; source?: FxRateSource | null } = {},
): ChosenRate | null {
  const maxAge = opts.maxAgeDays ?? FX_MAX_AGE_DAYS;
  const candidates: { row: RateRow; inverse: boolean }[] = [];
  for (const r of rates) {
    if (r.archived_at) continue;
    if (opts.source && r.source !== opts.source) continue;
    if (compareDates(r.rate_date, on) > 0 || daysBetween(r.rate_date, on) > maxAge || !D.isPositive(r.rate)) continue;
    if (r.base === from && r.quote === to) candidates.push({ row: r, inverse: false });
    else if (r.base === to && r.quote === from) candidates.push({ row: r, inverse: true });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => {
    const byDate = compareDates(b.row.rate_date, a.row.rate_date);
    if (byDate) return byDate;
    const bySource = SOURCE_PREFERENCE.indexOf(a.row.source) - SOURCE_PREFERENCE.indexOf(b.row.source);
    if (bySource) return bySource;
    return Number(a.inverse) - Number(b.inverse);
  });
  const { row, inverse } = candidates[0];
  return { id: row.id, rate: inverse ? D.invertRate(row.rate) : D.normalize(row.rate), rate_date: row.rate_date, source: row.source, inverse };
}

/** `amount` in `to`, rounded once; the same amount when the currencies match; null without a rate. */
export function toCurrency(amount: string, from: string, to: string, rate: ChosenRate | null): string | null {
  if (from === to) return D.roundMoney(amount, to);
  if (!rate) return null;
  return D.convert(amount, rate.rate, to);
}

// ---------------------------------------------------------------- bank charges (ADR 0043)

/** Caps of the bank-charges band per currency, major units (backend DEFAULT_CHARGES_CAPS). */
export const DEFAULT_CHARGES_CAPS: Readonly<Record<string, string>> = {
  USD: "100",
  EUR: "100",
  GBP: "80",
  CHF: "100",
  CAD: "130",
  AUD: "150",
  SGD: "130",
  AED: "370",
  SAR: "375",
  INR: "8500",
  JPY: "15000",
  CNY: "700",
};

export interface ChargesSettings {
  charges_tolerance_pct: string;
  charges_caps: Record<string, string>;
}

/** The shortfall that may be accepted as bank charges on an invoice: min(outstanding × pct, the currency's cap). */
export function chargesBand(outstanding: string, currency: string, settings: ChargesSettings): string {
  const pct = D.percentOf(outstanding, settings.charges_tolerance_pct);
  const cap = settings.charges_caps[currency] ?? DEFAULT_CHARGES_CAPS[currency];
  const band = cap === undefined ? pct : D.min(pct, cap);
  return D.roundMoney(D.max(band, "0"), currency);
}

// ---------------------------------------------------------------- ageing report (AGE-01, ADR 0103)

export interface AgeingItem {
  customer_id: string;
  customer_name: string | null;
  currency: string;
  outstanding: string;
  due_date: string;
  /** Backed by a letter of credit or credit insurance. */
  secured: boolean;
}

interface Cell {
  currency: string;
  count: number;
  total: string;
  secured: string;
  buckets: Map<AgeingBucket, { amount: string; count: number }>;
}

function newCell(currency: string): Cell {
  return { currency, count: 0, total: "0", secured: "0", buckets: new Map(BUCKET_ORDER.map((b) => [b, { amount: "0", count: 0 }])) };
}

function addTo(cell: Cell, item: AgeingItem, bucket: AgeingBucket) {
  cell.count += 1;
  cell.total = D.add(cell.total, item.outstanding);
  if (item.secured) cell.secured = D.add(cell.secured, item.outstanding);
  const b = cell.buckets.get(bucket)!;
  b.amount = D.add(b.amount, item.outstanding);
  b.count += 1;
}

function currencyRead(cell: Cell, visible: boolean): AgeingCurrency {
  const amt = (v: string) => (visible ? D.roundMoney(v, cell.currency) : null);
  return {
    currency: cell.currency,
    count: cell.count,
    total: amt(cell.total),
    secured: amt(cell.secured),
    unsecured: amt(D.sub(cell.total, cell.secured)),
    buckets: BUCKET_ORDER.map((bucket) => {
      const b = cell.buckets.get(bucket)!;
      return { bucket, label: BUCKET_LABELS[bucket], amount: amt(b.amount), count: b.count } satisfies AgeingAmount;
    }),
  };
}

function baseRead(cells: Cell[], base: string, rates: Map<string, ChosenRate>, visible: boolean): AgeingBase | null {
  const conv = (amount: string, currency: string) => toCurrency(amount, currency, base, rates.get(currency) ?? null);
  const parts = cells.map((c) => ({ c, total: conv(c.total, c.currency), secured: conv(c.secured, c.currency) }));
  if (parts.some((p) => p.total === null)) return null;
  const buckets = BUCKET_ORDER.map((bucket) => {
    let amount = "0";
    let count = 0;
    for (const { c } of parts) {
      const b = c.buckets.get(bucket)!;
      amount = D.add(amount, conv(b.amount, c.currency)!);
      count += b.count;
    }
    return { bucket, label: BUCKET_LABELS[bucket], amount: visible ? D.roundMoney(amount, base) : null, count } satisfies AgeingAmount;
  });
  const total = D.sum(parts.map((p) => p.total));
  const secured = D.sum(parts.map((p) => p.secured));
  return {
    currency: base,
    buckets,
    total: visible ? D.roundMoney(total, base) : null,
    secured: visible ? D.roundMoney(secured, base) : null,
    unsecured: visible ? D.roundMoney(D.sub(total, secured), base) : null,
  };
}

export interface AgeingOptions {
  today: string;
  baseCurrency: string;
  rates: readonly RateRow[];
  groupBy?: "buyer" | null;
  rateSource?: FxRateSource | null;
  visible: boolean;
  timeZone?: string;
}

/**
 * Open receivables by bucket, per currency (never summed across currencies), with the same figures in the base
 * currency at the listed rates. A currency without a rate leaves `base` null and is named in `missing_rates`.
 */
export function buildAgeingReport(items: readonly AgeingItem[], o: AgeingOptions): AgeingReport {
  const base = o.baseCurrency;
  const byCurrency = new Map<string, Cell>();
  const byBuyer = new Map<string, { label: string; cells: Map<string, Cell> }>();
  for (const item of items) {
    if (!D.isPositive(item.outstanding)) continue;
    const bucket = bucketFor(item.due_date, o.today);
    if (!byCurrency.has(item.currency)) byCurrency.set(item.currency, newCell(item.currency));
    addTo(byCurrency.get(item.currency)!, item, bucket);
    if (o.groupBy === "buyer") {
      if (!byBuyer.has(item.customer_id)) byBuyer.set(item.customer_id, { label: item.customer_name ?? "Not stated", cells: new Map() });
      const g = byBuyer.get(item.customer_id)!;
      if (!g.cells.has(item.currency)) g.cells.set(item.currency, newCell(item.currency));
      addTo(g.cells.get(item.currency)!, item, bucket);
    }
  }
  const currencies = [...byCurrency.keys()].sort();
  const chosen = new Map<string, ChosenRate>();
  const missing: string[] = [];
  for (const c of currencies) {
    if (c === base) continue;
    const r = findRate(o.rates, c, base, o.today, { maxAgeDays: REPORT_RATE_MAX_AGE_DAYS, source: o.rateSource ?? null });
    if (r) chosen.set(c, r);
    else missing.push(c);
  }
  const cells = currencies.map((c) => byCurrency.get(c)!);
  const groups: AgeingGroup[] = [...byBuyer.entries()]
    .map(([key, g]) => {
      const gc = [...g.cells.values()].sort((a, b) => a.currency.localeCompare(b.currency));
      return { key, label: g.label, currencies: gc.map((c) => currencyRead(c, o.visible)), base: baseRead(gc, base, chosen, o.visible) };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
  const rates: AgeingRateUsed[] = [...chosen.entries()].map(([currency, r]) => ({
    currency,
    rate: r.rate,
    rate_date: r.rate_date,
    source: r.source,
    fx_rate_id: r.id,
    inverse: r.inverse,
  }));
  return {
    as_of: o.today,
    time_zone: o.timeZone ?? "UTC",
    base_currency: base,
    group_by: o.groupBy ?? null,
    amounts_visible: o.visible,
    buckets: BUCKET_ORDER.map((code) => ({ code, label: BUCKET_LABELS[code] })),
    totals: cells.map((c) => currencyRead(c, o.visible)),
    base: missing.length ? null : baseRead(cells, base, chosen, o.visible),
    groups,
    rates,
    missing_rates: missing,
    next_cursor: null,
  };
}

/** AGE-01 table rows: one per group (or one per currency without grouping), with each bucket's share of the total. */
export interface AgeingRow {
  key: string;
  label: string;
  currencies: AgeingCurrency[];
  base: AgeingBase | null;
  /** Share of each bucket in the base total (or the single currency's total), percent with 1 decimal. */
  shares: Record<AgeingBucket, string> | null;
}

export function ageingRows(report: AgeingReport): AgeingRow[] {
  const shares = (amounts: AgeingAmount[], total: string | null) => {
    if (!total || amounts.some((a) => a.amount === null)) return null;
    return Object.fromEntries(amounts.map((a) => [a.bucket, D.share(a.amount!, total, 1)])) as Record<AgeingBucket, string>;
  };
  if (report.group_by) {
    return report.groups.map((g) => ({
      key: g.key,
      label: g.label,
      currencies: g.currencies,
      base: g.base,
      shares: g.base ? shares(g.base.buckets, g.base.total) : g.currencies.length === 1 ? shares(g.currencies[0].buckets, g.currencies[0].total) : null,
    }));
  }
  return report.totals.map((c) => ({ key: c.currency, label: c.currency, currencies: [c], base: null, shares: shares(c.buckets, c.total) }));
}

// ---------------------------------------------------------------- per-currency amounts (summary, list footers)

/** Sum amounts per currency (never across currencies). Null amounts (hidden) are counted but not summed. */
export function totalsByCurrency(rows: readonly { currency: string | null | undefined; amount: string | null | undefined }[]): CurrencyAmount[] {
  const map = new Map<string, { amount: string | null; count: number }>();
  for (const r of rows) {
    if (!r.currency) continue;
    const cur = map.get(r.currency) ?? { amount: "0", count: 0 };
    cur.count += 1;
    cur.amount = r.amount === null || r.amount === undefined || cur.amount === null ? null : D.add(cur.amount, r.amount);
    map.set(r.currency, cur);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, v]) => ({ currency, count: v.count, amount: v.amount === null ? null : D.roundMoney(v.amount, currency) }));
}

/** Per-currency lines for a KPI tile, largest count first; `hidden` when amounts are withheld from this role. */
export interface TileLine {
  money: Money | null;
  count: number;
}

export function tileLines(amounts: readonly CurrencyAmount[]): { lines: TileLine[]; hidden: boolean; count: number } {
  const lines = [...amounts]
    .sort((a, b) => b.count - a.count || a.currency.localeCompare(b.currency))
    .map((a) => ({ money: a.amount === null ? null : { amount: a.amount, currency: a.currency }, count: a.count }));
  return { lines, hidden: amounts.some((a) => a.amount === null), count: amounts.reduce((n, a) => n + a.count, 0) };
}

// ---------------------------------------------------------------- FX-02 forward contracts (P1)

export const FORWARD_STATUS_LABELS: Record<ForwardStatus, string> = {
  booked: "Booked",
  partly_utilised: "Partly utilised",
  utilised: "Utilised",
  rolled_over: "Rolled over",
  cancelled: "Cancelled",
  expired: "Expired",
};

/** Gain (positive) or loss in the quote currency on `amount` delivered at `forwardRate` instead of `spotRate`. */
export function forwardGainLoss(amount: string, forwardRate: string, spotRate: string, quote: string): string {
  return D.convert(amount, D.sub(forwardRate, spotRate), quote);
}

/** Status from the balances and dates (a manual cancel or roll-over is kept as recorded). */
export function forwardStatus(c: Pick<ForwardContract, "amount" | "utilised_amount" | "maturity_date" | "status">, today: string): ForwardStatus {
  if (c.status === "cancelled") return "cancelled";
  if (D.gte(c.utilised_amount, c.amount)) return "utilised";
  if (compareDates(c.maturity_date, today) < 0) return "expired";
  if (c.status === "rolled_over") return "rolled_over";
  return D.isPositive(c.utilised_amount) ? "partly_utilised" : "booked";
}

const OPEN_FORWARD: ReadonlySet<ForwardStatus> = new Set(["booked", "partly_utilised", "rolled_over"]);

export function forwardCreateProblem(input: ForwardCreate, today: string): RuleProblem | null {
  if (input.base === input.quote) return problem("fx_same_currency", undefined, "quote");
  if (!D.isPositiveAmount(input.amount)) return problem("amount_not_positive", undefined, "amount");
  if (!D.fitsMinorUnit(input.amount, input.base)) return problem("amount_precision", { currency: input.base }, "amount");
  if (!D.isPositiveAmount(input.rate)) return problem("amount_not_positive", undefined, "rate");
  if (compareDates(input.maturity_date, input.booked_on ?? today) < 0) return problem("forward_maturity_before_booking", undefined, "maturity_date");
  return null;
}

export function forwardUtiliseProblem(c: ForwardContract, input: ForwardUtilise, today: string, paymentCurrency?: string | null): RuleProblem | null {
  const status = forwardStatus(c, today);
  if (status === "expired") return problem("forward_matured", { date: c.maturity_date }, undefined, 409);
  if (!OPEN_FORWARD.has(status)) return problem("forward_closed", { status: FORWARD_STATUS_LABELS[status].toLowerCase() }, undefined, 409);
  if (paymentCurrency && paymentCurrency !== c.base) return problem("forward_payment_currency", { currency: paymentCurrency, base: c.base }, "payment_id");
  if (!D.isPositiveAmount(input.amount)) return problem("amount_not_positive", undefined, "amount");
  if (!D.fitsMinorUnit(input.amount, c.base)) return problem("amount_precision", { currency: c.base }, "amount");
  if (D.gt(input.amount, c.balance_amount)) return problem("forward_exceeds_balance", { balance: fmtMoney(c.balance_amount, c.base) }, "amount");
  if (!D.isPositiveAmount(input.spot_rate)) return problem("amount_not_positive", undefined, "spot_rate");
  return null;
}

export function forwardRolloverProblem(c: ForwardContract, input: ForwardRolloverRequest, today: string): RuleProblem | null {
  const status = forwardStatus(c, today);
  if (!OPEN_FORWARD.has(status) && status !== "expired") return problem("forward_closed", { status: FORWARD_STATUS_LABELS[status].toLowerCase() }, undefined, 409);
  if (compareDates(input.to_maturity, c.maturity_date) <= 0) return problem("forward_rollover_date", { date: c.maturity_date }, "to_maturity");
  if (!D.isPositiveAmount(input.to_rate)) return problem("amount_not_positive", undefined, "to_rate");
  return null;
}

export function forwardCancelProblem(c: ForwardContract, input: ForwardCancel, today: string): RuleProblem | null {
  const status = forwardStatus(c, today);
  if (status === "cancelled" || status === "utilised") return problem("forward_closed", { status: FORWARD_STATUS_LABELS[status].toLowerCase() }, undefined, 409);
  if (!input.reason?.trim()) return problem("cancel_reason_required", undefined, "reason");
  if (!D.isPositiveAmount(input.spot_rate)) return problem("amount_not_positive", undefined, "spot_rate");
  return null;
}

/** A rate for people: trailing zeros dropped, at least two decimals ("83.900000" is "83.90"). Text only, no arithmetic. */
export function formatRate(rate: string): string {
  const [int, frac = ""] = rate.trim().split(".");
  const trimmed = frac.replace(/0+$/, "");
  return `${int}.${trimmed.padEnd(2, "0")}`;
}

/**
 * The list filters the API understands (`status`, `base`, `maturity_before`), from the filter clauses. Each is the
 * same or a wider set than the clause, so the screen's own filter still gives the exact rows.
 */
export function forwardServerQuery(clauses: readonly { field: string; op: string; values: readonly string[] }[], today: string): Pick<ForwardQuery, "status" | "base" | "maturity_before"> {
  const out: Pick<ForwardQuery, "status" | "base" | "maturity_before"> = {};
  const status = [...new Set(clauses.filter((c) => c.field === "status" && c.op === "in").flatMap((c) => c.values))] as ForwardStatus[];
  if (status.length) out.status = status;
  const base = clauses.find((c) => c.field === "base" && c.op === "eq" && /^[A-Za-z]{3}$/.test(c.values[0] ?? ""));
  if (base) out.base = base.values[0].toUpperCase();
  const limits: string[] = [];
  for (const c of clauses) {
    if (c.field !== "maturity_date") continue;
    const v = c.values[0]?.slice(0, 10);
    if (c.op === "before" && v) limits.push(v);
    else if (c.op === "on" && v) limits.push(addDays(v, 1));
    else if (c.op === "between" && c.values[1]) limits.push(addDays(c.values[1].slice(0, 10), 1));
    else if (c.op === "next_days") limits.push(addDays(today, (Number.parseInt(v ?? "", 10) || 0) + 1));
  }
  if (limits.length) out.maturity_before = limits.reduce((a, b) => (compareDates(a, b) <= 0 ? a : b));
  return out;
}

// ---------------------------------------------------------------- CST-01/02 vendor bills (P1)

export const VENDOR_BILL_STATUS_LABELS: Record<VendorBillStatus, string> = {
  unpaid: "Unpaid",
  partly_paid: "Partly paid",
  paid: "Paid",
  disputed: "Disputed",
};

export function vendorBillTotals(lines: readonly VendorBillLineInput[], currency: string): { subtotal: string; tax_total: string; total: string } {
  const subtotal = D.sum(lines.map((l) => l.amount));
  const tax = D.sum(lines.map((l) => l.tax_amount ?? "0"));
  return { subtotal: D.roundMoney(subtotal, currency), tax_total: D.roundMoney(tax, currency), total: D.roundMoney(D.add(subtotal, tax), currency) };
}

export function vendorBillStatus(total: string, paid: string, disputed = false): VendorBillStatus {
  if (disputed) return "disputed";
  if (D.gte(paid, total)) return "paid";
  return D.isPositive(paid) ? "partly_paid" : "unpaid";
}

/** What the server checks on create/update: lines, precision, allocations equal to the total exactly. */
export function vendorBillProblem(input: Pick<VendorBillCreate, "currency" | "lines" | "allocations">): RuleProblem | null {
  if (!input.lines.length) return problem("vendor_bill_no_lines", undefined, "lines");
  for (const [i, l] of input.lines.entries()) {
    if (!D.isDecimal(l.amount) || D.isNegative(l.amount)) return problem("amount_not_positive", undefined, `lines.${i}.amount`);
    if (!D.fitsMinorUnit(l.amount, input.currency)) return problem("amount_precision", { currency: input.currency }, `lines.${i}.amount`);
    if (l.tax_amount && (!D.isDecimal(l.tax_amount) || D.isNegative(l.tax_amount) || !D.fitsMinorUnit(l.tax_amount, input.currency)))
      return problem("amount_precision", { currency: input.currency }, `lines.${i}.tax_amount`);
  }
  const { total } = vendorBillTotals(input.lines, input.currency);
  if (!D.isPositive(total)) return problem("amount_not_positive", undefined, "lines");
  if (input.allocations?.length) {
    const allocated = D.sum(input.allocations.map((a) => a.amount));
    if (!D.eq(allocated, total)) return problem("vendor_bill_allocation_total", { allocated: fmtMoney(allocated, input.currency), total: fmtMoney(total, input.currency) }, "allocations");
  }
  return null;
}

/**
 * Split a bill across shipments in proportion to `weights` (e.g. containers or value), exact to the minor unit:
 * the rounding remainder goes to the largest share so the parts always add up to the total.
 */
export function splitByWeights(total: string, currency: string, weights: readonly { id: string; weight: string }[]): { id: string; amount: string }[] {
  const all = D.sum(weights.map((w) => w.weight));
  if (!weights.length || !D.isPositive(all)) return [];
  const parts = weights.map((w) => ({ id: w.id, amount: D.roundMoney(D.div(D.mul(total, w.weight), all, D.minorUnits(currency) + 4), currency) }));
  const diff = D.sub(total, D.sum(parts.map((p) => p.amount)));
  if (!D.isZero(diff)) {
    let at = 0;
    for (let i = 1; i < parts.length; i++) if (D.gt(parts[i].amount, parts[at].amount)) at = i;
    parts[at] = { ...parts[at], amount: D.roundMoney(D.add(parts[at].amount, diff), currency) };
  }
  return parts;
}

// ---------------------------------------------------------------- MRG-01 shipment margin (P1)

export interface MarginTotals {
  costed: string | null;
  actual: string | null;
  costedPct: string | null;
  actualPct: string | null;
}

function marginOf(lines: readonly MarginLine[], pick: "costed" | "actual", digits: number): { margin: string | null; pct: string | null } {
  if (lines.some((l) => l[pick] === null && l.key === "revenue")) return { margin: null, pct: null };
  let income = "0";
  let cost = "0";
  let revenue = "0";
  for (const l of lines) {
    const v = l[pick];
    if (v === null) continue;
    if (l.key === "revenue") revenue = D.add(revenue, v);
    if (l.kind === "income") income = D.add(income, v);
    else cost = D.add(cost, v);
  }
  const margin = D.sub(income, cost);
  return { margin, pct: D.isZero(revenue) ? null : D.share(margin, revenue, digits) };
}

/** Costed and actual margin (income − costs) and margin % of revenue. */
export function marginTotals(lines: readonly MarginLine[], currency: string, digits = 1): MarginTotals {
  const c = marginOf(lines, "costed", digits);
  const a = marginOf(lines, "actual", digits);
  return {
    costed: c.margin === null ? null : D.roundMoney(c.margin, currency),
    actual: a.margin === null ? null : D.roundMoney(a.margin, currency),
    costedPct: c.pct,
    actualPct: a.pct,
  };
}

/** Actual − costed for one line, signed so that positive is good for the margin. */
export function marginVariance(line: MarginLine): string | null {
  if (line.costed === null || line.actual === null) return null;
  const diff = D.sub(line.actual, line.costed);
  return line.kind === "income" ? diff : D.neg(diff);
}
