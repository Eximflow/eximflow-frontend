/**
 * Merge duplicates (PTY-09, P1). The person picks the surviving record and, field by field, which value wins.
 * Lists (roles, tax ids, email domains) are unioned; contacts, addresses, bank accounts and open work move to
 * the survivor; the duplicate is archived. Bank accounts keep their verification state (a merge isn't a
 * change of bank details) but are flagged on the survivor's Bank tab.
 */
import { partyName } from "./party";
import type { MergeableField, Party, TaxId } from "../types";

export const MERGEABLE_FIELDS: readonly MergeableField[] = [
  "legal_name",
  "display_name",
  "website",
  "default_currency",
  "default_incoterm",
  "default_incoterm_place",
  "payment_terms_days",
  "preferred_channel",
  "language",
  "notes",
];

export type MergeRefusal = "same_party" | "archived" | "no_permission";

export function mergeRefusal(duplicate: Pick<Party, "id" | "archived_at">, survivor: Pick<Party, "id" | "archived_at">, actor: { permissions: readonly string[] }): MergeRefusal | null {
  if (!actor.permissions.includes("master:write")) return "no_permission";
  if (duplicate.id === survivor.id) return "same_party";
  if (duplicate.archived_at || survivor.archived_at) return "archived";
  return null;
}

export const MERGE_REFUSAL_TEXT: Record<MergeRefusal, string> = {
  same_party: "Pick two different parties to merge.",
  archived: "Restore archived parties before merging them.",
  no_permission: "Your role can't merge parties.",
};

export interface FieldComparison {
  field: MergeableField;
  survivor: unknown;
  duplicate: unknown;
  /** Both set and different: the person has to choose. */
  conflict: boolean;
  /** Survivor is empty and the duplicate has a value: taken from the duplicate by default. */
  fillFromDuplicate: boolean;
}

const empty = (v: unknown) => v === null || v === undefined || v === "";

export function compareForMerge(survivor: Party, duplicate: Party): FieldComparison[] {
  return MERGEABLE_FIELDS.map((field) => {
    const s = survivor[field];
    const d = duplicate[field];
    return { field, survivor: s, duplicate: d, conflict: !empty(s) && !empty(d) && s !== d, fillFromDuplicate: empty(s) && !empty(d) };
  });
}

/** Default picks: fill the survivor's blanks from the duplicate; keep the survivor's value on conflicts. */
export function defaultTakeFromDuplicate(rows: readonly FieldComparison[]): MergeableField[] {
  return rows.filter((r) => r.fillFromDuplicate).map((r) => r.field);
}

function unionBy<T>(a: readonly T[], b: readonly T[], key: (x: T) => string): T[] {
  const seen = new Set(a.map(key));
  return [...a, ...b.filter((x) => !seen.has(key(x)) && (seen.add(key(x)), true))];
}

/** The survivor after the merge (what the mock writes and the dialog previews). */
export function mergedParty(survivor: Party, duplicate: Party, takeFromDuplicate: readonly MergeableField[]): Party {
  const out: Party = { ...survivor };
  for (const f of takeFromDuplicate) (out as Record<string, unknown>)[f] = duplicate[f];
  out.roles = [...new Set([...survivor.roles, ...duplicate.roles])];
  out.tax_ids = unionBy(survivor.tax_ids, duplicate.tax_ids, (t) => `${t.type}:${t.value}`).slice(0, 10);
  out.email_domains = [...new Set([...survivor.email_domains, ...duplicate.email_domains])].slice(0, 20);
  if (empty(out.credit_limit_amount) && !empty(duplicate.credit_limit_amount)) {
    out.credit_limit_amount = duplicate.credit_limit_amount;
    out.credit_limit_currency = duplicate.credit_limit_currency;
  }
  return out;
}

/** Tax ids on both records that conflict (same type, different value): the person should check before merging. */
export function conflictingTaxIds(a: { tax_ids: readonly TaxId[] }, b: { tax_ids: readonly TaxId[] }): string[] {
  return a.tax_ids.filter((x) => b.tax_ids.some((y) => y.type === x.type && y.value !== x.value)).map((x) => x.type);
}

export function mergeSummary(survivor: Party, duplicate: Party): string {
  return `${partyName(duplicate)} will be merged into ${partyName(survivor)}.`;
}
