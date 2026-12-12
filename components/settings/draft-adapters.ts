// Put the fields of an AI draft (backend kinds `company_profile` and `registration`) into the company and
// registration forms. Form state only: nothing is saved here. The caller has already dropped paths the person filled.
import type { DraftField } from "@/lib/api/ai-drafts";
import type { FormValues } from "@/components/patterns";

const ADDRESS = ["line1", "line2", "city", "region", "postal_code", "country"] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type DraftPatch = { values: Record<string, string>; applied: DraftField[] };

/** The company's identity section: legal name and trade name. The name, country, currency, zone, roles and signatories are never drafted. */
export function applyCompanyIdentityDraft(fields: readonly DraftField[]): DraftPatch {
  const take = fields.filter((f) => f.path === "legal_name" || f.path === "trade_name");
  return { values: Object.fromEntries(take.map((f) => [f.path, f.value])), applied: take };
}

/** The registered address: `registered_address.<part>` fills the address form's `<part>`. */
export function applyCompanyAddressDraft(fields: readonly DraftField[]): DraftPatch {
  const take = fields.filter((f) => ADDRESS.some((p) => f.path === `registered_address.${p}`));
  return { values: Object.fromEntries(take.map((f) => [f.path.slice("registered_address.".length), f.path.endsWith(".country") ? f.value.toUpperCase() : f.value])), applied: take };
}

/** A registration: the country first (the type list follows it), then type, number, issuer and dates. `document_id` is the source certificate. */
export function applyRegistrationDraft(fields: readonly DraftField[]): DraftPatch & { documentId: string | null } {
  const by = new Map(fields.map((f) => [f.path, f]));
  const values: Record<string, string> = {};
  const applied: DraftField[] = [];
  const put = (path: string, name: string, v: (x: string) => string = (x) => x) => {
    const f = by.get(path);
    if (!f) return;
    values[name] = v(f.value);
    applied.push(f);
  };
  put("country", "country", (x) => x.toUpperCase());
  put("type_code", "type_code", (x) => x.toUpperCase());
  put("number", "number");
  put("issuer", "issuer");
  for (const d of ["valid_from", "valid_to"]) {
    const f = by.get(d);
    if (f && DATE.test(f.value)) put(d, d);
  }
  const doc = by.get("document_id");
  if (doc) applied.push(doc);
  return { values, applied, documentId: doc?.value ?? null };
}

/** Write a patch into a form, in order (a later value may depend on an earlier one). */
export function putValues(setValue: (name: string, v: string | boolean | null) => void, values: Record<string, string>): void {
  for (const [k, v] of Object.entries(values)) setValue(k, v);
}

/** The form values the draft may read: filled strings only. */
export function filledStrings(values: FormValues, names: readonly string[]): Record<string, string> {
  return Object.fromEntries(names.map((n) => [n, String(values[n] ?? "").trim()]).filter(([, v]) => v !== ""));
}
