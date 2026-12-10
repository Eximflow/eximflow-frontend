/**
 * Credit limits and exposure (PTY-11, PTY-03e, SO-08). Exact decimals only.
 * - A limit is active from `valid_from` to `valid_to` (inclusive, dates in the workspace's calendar), upcoming
 *   before it starts and expired after it ends; the backend computes `state`, the mock mirrors it.
 * - Exposure (backend, ADR 0132) = open sales orders + unpaid invoices + shipped-not-invoiced, converted to the
 *   workspace base currency. Amounts without an FX rate come back in `unconverted`: shown as a warning, never added.
 * - The binding limit is the one with the least headroom; over it a sales order needs a credit approval.
 */
import { addDecimals, compareDecimal, isPositive, percentOf, subtractDecimal, toCurrencyAmount } from "./decimal";
import type { CreditLimitStatus, ExposureAmount, ExposureLimit, ExposureStatus, PartyCreditLimit, PartyCreditLimitCreate, PartyExposure } from "../types";

/** The utilisation at which the screens turn the bar amber. */
export const NEAR_LIMIT_PCT = "80";

/** "YYYY-MM-DD" of an instant, UTC (fixtures and tests); screens pass the workspace's today. */
export function today(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** The day before a "YYYY-MM-DD". */
export function dayBefore(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}

export function limitStatus(l: Pick<PartyCreditLimit, "valid_from" | "valid_to">, on: string): CreditLimitStatus {
  if (l.valid_from && l.valid_from > on) return "upcoming";
  if (l.valid_to && l.valid_to < on) return "expired";
  return "active";
}

/** The limit in force on `on`: the latest-starting live one whose validity covers the day. */
export function activeLimit<T extends Pick<PartyCreditLimit, "valid_from" | "valid_to"> & { archived_at?: string | null }>(limits: readonly T[], on: string): T | null {
  return [...limits].filter((l) => !l.archived_at && limitStatus(l, on) === "active").sort((a, b) => (b.valid_from ?? "").localeCompare(a.valid_from ?? ""))[0] ?? null;
}

export type CreditIssueCode = "amount_positive" | "currency_required" | "valid_from_required" | "valid_to_before_from" | "provider_required";
export interface CreditIssue {
  field: keyof PartyCreditLimitCreate;
  code: CreditIssueCode;
}

export function validateCreditLimit(input: Partial<PartyCreditLimitCreate>): CreditIssue[] {
  const issues: CreditIssue[] = [];
  if (!input.amount || !isPositive(String(input.amount))) issues.push({ field: "amount", code: "amount_positive" });
  if (!input.currency || !/^[A-Z]{3}$/.test(input.currency)) issues.push({ field: "currency", code: "currency_required" });
  if (!input.valid_from) issues.push({ field: "valid_from", code: "valid_from_required" });
  if (input.valid_from && input.valid_to && input.valid_to < input.valid_from) issues.push({ field: "valid_to", code: "valid_to_before_from" });
  if (input.source && input.source !== "internal" && !input.insurer_name?.trim()) issues.push({ field: "insurer_name", code: "provider_required" });
  return issues;
}

export const CREDIT_ISSUE_TEXT: Record<CreditIssueCode, string> = {
  amount_positive: "The limit must be more than zero.",
  currency_required: "Choose the currency.",
  valid_from_required: "Choose when the limit starts.",
  valid_to_before_from: "The end date is before the start date.",
  provider_required: "Name the insurer that set this limit.",
};

export const EXPOSURE_STATUS_LABEL: Record<ExposureStatus, string> = {
  no_limit: "No credit limit set",
  within_limit: "Within the limit",
  over_limit: "Over the limit",
  unknown: "Can't be worked out",
};

type Counted = { amount: string; currency: string; count: number };
const asExposure = (c: Counted, base: string): ExposureAmount => ({ amount: c.amount, currency: c.currency, count: c.count, base_amount: c.currency === base ? c.amount : null });

/**
 * The mock's exposure, shaped like the backend's `ExposureRead`. Only amounts already in the base currency are
 * added; the rest go to `unconverted` (the mock has no FX rates).
 */
export function computeExposure(input: {
  partyId: string;
  limits: readonly Pick<PartyCreditLimit, "id" | "amount" | "currency" | "source" | "valid_to">[];
  baseCurrency: string;
  openOrders: readonly Counted[];
  unpaidInvoices: readonly Counted[];
  shippedNotInvoiced?: readonly Counted[];
  asOf: string;
}): PartyExposure {
  const base = input.baseCurrency;
  const group = (xs: readonly Counted[]) => xs.map((c) => asExposure(c, base));
  const open_orders = group(input.openOrders);
  const unpaid_invoices = group(input.unpaidInvoices);
  const shipped_not_invoiced = group(input.shippedNotInvoiced ?? []);
  const all = [...open_orders, ...unpaid_invoices, ...shipped_not_invoiced];
  const unconverted = all.filter((a) => a.base_amount === null);
  const total = toCurrencyAmount(addDecimals(all.filter((a) => a.base_amount !== null).map((a) => a.amount), 6), base);
  const limits: ExposureLimit[] = input.limits.map((l) => {
    const inBase = l.currency === base ? toCurrencyAmount(l.amount, base) : null;
    return {
      id: l.id,
      amount: l.amount,
      currency: l.currency,
      base_amount: inBase,
      source: l.source,
      valid_to: l.valid_to,
      headroom: inBase === null ? null : toCurrencyAmount(subtractDecimal(inBase, total, 6), base),
      utilisation_pct: inBase === null ? null : percentOf(total, inBase, 2),
    };
  });
  const binding = limits.filter((l) => l.headroom !== null).sort((a, b) => compareDecimal(a.headroom as string, b.headroom as string))[0] ?? null;
  const status: ExposureStatus = !limits.length ? "no_limit" : !binding ? "unknown" : compareDecimal(binding.headroom as string, "0") < 0 ? "over_limit" : "within_limit";
  return {
    party_id: input.partyId,
    as_of: input.asOf,
    base_currency: base,
    binding_limit_id: binding?.id ?? null,
    headroom: binding?.headroom ?? null,
    limits,
    open_orders,
    shipped_not_invoiced,
    unpaid_invoices,
    unconverted,
    unvalued_shipments: [],
    total,
    status,
    status_label: EXPOSURE_STATUS_LABEL[status],
  };
}

/** The limit the backend says binds: `binding_limit_id`, else the first one listed. */
export function bindingLimit(e: Pick<PartyExposure, "limits" | "binding_limit_id">): ExposureLimit | null {
  return e.limits.find((l) => l.id === e.binding_limit_id) ?? e.limits[0] ?? null;
}

/** Sum of the base-currency amounts of a list (amounts without a base value, i.e. unconverted, are left out). */
export function sumBase(xs: readonly ExposureAmount[], base: string): string {
  return toCurrencyAmount(addDecimals(xs.filter((x) => x.base_amount != null).map((x) => x.base_amount as string), 6), base);
}

/** How much of the binding limit is used, as the backend's "62.40" percent; null without a limit (or one in another currency). */
export function utilisationPct(e: Pick<PartyExposure, "limits" | "binding_limit_id">): string | null {
  return bindingLimit(e)?.utilisation_pct ?? null;
}

/** Whether a new order of `amount` would take the party over its binding limit (SO-08 asks for approval then). */
export function wouldExceed(e: Pick<PartyExposure, "headroom" | "base_currency">, amount: { amount: string; currency: string }): boolean {
  if (e.headroom == null || amount.currency !== e.base_currency) return false;
  return compareDecimal(amount.amount, e.headroom) > 0;
}
