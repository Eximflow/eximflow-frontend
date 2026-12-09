/** Legal entities (SET-18) and members' entity scope (SET-06): types from the contract and the checks the forms run first. */
import type { Schema } from "@/lib/api/core/typed";

export type Entity = Schema<"EntityRead">;
export type EntityDetail = Schema<"EntityDetail">;
export type EntityCreate = Schema<"EntityCreate">;
export type EntityUpdate = Schema<"EntityUpdate">;
export type GroupSummary = Schema<"GroupSummary">;
export type ConsolidatedAmount = Schema<"ConsolidatedAmount">;
export type EntitySummary = Schema<"EntitySummary">;
export type SummaryAmount = Schema<"SummaryAmount">;
export type IntercompanyLink = Schema<"IntercompanyLinkRead">;
export type MemberEntities = Schema<"MemberEntitiesRead">;

/** The group measures the backend reports, in display order. */
export const GROUP_MEASURES = ["open_sales_orders", "open_purchase_orders", "receivables"] as const;
export type GroupMeasure = (typeof GROUP_MEASURES)[number];

export const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"] as const;

/** Is this amount worth showing (a zero line is noise)? Decimal strings only; never converted to a float. */
export function isZeroAmount(amount: string | null | undefined): boolean {
  return !amount || /^-?0*(\.0*)?$/.test(amount.trim());
}

export type EntityFormValues = {
  code: string;
  legal_name: string;
  country: string;
  base_currency: string;
  fiscal_year_start_month: string;
  timezone: string;
};

/** Client-side checks that mirror the backend, keyed by field name. Messages are catalogue keys (the screen translates). */
export function validateEntityForm(v: Partial<EntityFormValues>): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.code?.trim()) e.code = "code";
  else if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$/.test(v.code.trim())) e.code = "codeFormat";
  if (!v.legal_name?.trim()) e.legal_name = "legalName";
  if (!/^[A-Za-z]{2}$/.test(v.country?.trim() ?? "")) e.country = "country";
  if (!/^[A-Za-z]{3}$/.test(v.base_currency?.trim() ?? "")) e.base_currency = "currency";
  const m = Number(v.fiscal_year_start_month);
  if (!Number.isInteger(m) || m < 1 || m > 12) e.fiscal_year_start_month = "month";
  if (!v.timezone?.trim()) e.timezone = "timezone";
  return e;
}

/** What a member row says about the entities they work in. */
export function scopeCodes(scope: Pick<MemberEntities, "entity_ids" | "restricted"> | undefined, entities: readonly Pick<Entity, "id" | "code">[]): string[] | null {
  if (!scope || !scope.restricted || scope.entity_ids.length === 0) return null;
  return scope.entity_ids.map((id) => entities.find((e) => e.id === id)?.code ?? id);
}
