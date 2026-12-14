import type { MoneyAtRiskKind, MoneyAtRiskKindTotal, MoneyAtRiskLine } from "./types";

/** The kinds in the server's fixed order (the `MoneyAtRiskKind` enum; the response's `kinds` follow it too). */
export const MONEY_AT_RISK_KINDS = [
  "incentive_unclaimed",
  "incentive_not_credited",
  "scrip_expiring",
  "proceeds_deadline",
  "ebrc_missing",
  "forward_cover_unused",
  "lc_presentation_closing",
  "refund_held",
  "bank_overcharge",
  "proceeds_caution_risk",
  "scrip_sale_unpaid",
] as const satisfies readonly MoneyAtRiskKind[];

const isKind = (v: string): v is MoneyAtRiskKind => (MONEY_AT_RISK_KINDS as readonly string[]).includes(v);

/** `?kind=a&kind=b` as a list in the server's order; unknown values and repeats are dropped. */
export function kindsFromParams(params: { getAll(name: string): string[] }): MoneyAtRiskKind[] {
  const picked = new Set(params.getAll("kind").filter(isKind));
  return MONEY_AT_RISK_KINDS.filter((k) => picked.has(k));
}

/** The current search string with `kind` replaced by `kinds` (other parameters stay). Empty = all kinds, no `kind`. */
export function paramsWithKinds(params: { toString(): string }, kinds: readonly MoneyAtRiskKind[]): string {
  const sp = new URLSearchParams(params.toString());
  sp.delete("kind");
  for (const k of kinds) sp.append("kind", k);
  return sp.toString();
}

export function toggleKind(kinds: readonly MoneyAtRiskKind[], kind: MoneyAtRiskKind): MoneyAtRiskKind[] {
  const next = new Set(kinds);
  if (next.has(kind)) next.delete(kind);
  else next.add(kind);
  return MONEY_AT_RISK_KINDS.filter((k) => next.has(k));
}

export type DueState = { state: "overdue" | "today" | "upcoming"; days: number } | null;

/** The server's `days_left` as a state: negative = overdue, 0 = today; `null` (no due date) = nothing to say. */
export function dueState(line: Pick<MoneyAtRiskLine, "days_left">): DueState {
  const d = line.days_left;
  if (d === null || d === undefined) return null;
  if (d < 0) return { state: "overdue", days: -d };
  if (d === 0) return { state: "today", days: 0 };
  return { state: "upcoming", days: d };
}

/** Whether the amount is in another currency than the base and the server converted it (shows "≈ base"). */
export function showsBase(line: Pick<MoneyAtRiskLine, "currency" | "base_amount">, baseCurrency: string): boolean {
  return line.currency !== baseCurrency && line.base_amount != null;
}

/** The kind totals the grand total counts: the server's `in_grand_total` (false only for the caution kind, whose money is listed under proceeds deadline too). */
export function inGrandTotal(kinds: readonly Pick<MoneyAtRiskKindTotal, "kind" | "in_grand_total">[]): ReadonlySet<MoneyAtRiskKind> {
  return new Set(kinds.filter((k) => k.in_grand_total).map((k) => k.kind));
}

/** How many lines the grand total counts: kinds with `in_grand_total: false` are left out, never added. */
export function grandTotalCount(kinds: readonly Pick<MoneyAtRiskKindTotal, "count" | "in_grand_total">[]): number {
  return kinds.reduce((n, k) => (k.in_grand_total ? n + k.count : n), 0);
}

/** The proceeds countdown for a declaration (the shape the #244 alert uses). */
export function countdownHref(declarationId: string): string {
  return `/payments/realisation/countdown?declaration_id=${encodeURIComponent(declarationId)}`;
}
