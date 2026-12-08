// Put the fields of an AI draft (backend kinds `party` and `contact`) into the PTY-02 / PTY-04 forms. Form state
// only: nothing is saved here. The caller has already dropped paths the person filled.
import type { FormState } from "@/components/patterns";
import type { DraftField } from "@/lib/api/ai-drafts";
import { lookupPath, type OutcomeNormaliser } from "@/lib/api/ai-drafts/form-drafts";
import { normalizeEmailDomain, normalizeTaxId } from "@/lib/api/parties/logic";
import { valuesFromTaxIds } from "./registrations";

const SIMPLE_PARTY = new Set(["legal_name", "display_name", "website"]);

/** `country` also sets the country the registration fields follow; `tax_ids.N.*` and `email_domains.N` merge. */
export function applyPartyDraft(form: FormState, fields: readonly DraftField[], setCountry: (c: string) => void, offered: readonly DraftField[] = fields): DraftField[] {
  const applied: DraftField[] = [];
  const next: Record<string, string | boolean | null> = {};
  const byPath = new Map(fields.map((f) => [f.path, f]));
  const offeredType = (n: string) => byPath.get(`tax_ids.${n}.type`)?.value ?? offered.find((f) => f.path === `tax_ids.${n}.type`)?.value;
  const country = (byPath.get("country")?.value ?? String(form.values.country ?? "")).toUpperCase();
  const domains = String(form.values.email_domains ?? "")
    .split(/[\s,;]+/)
    .filter(Boolean);
  let domainsChanged = false;
  for (const f of fields) {
    const tax = /^tax_ids\.(\d+)\.(type|value)$/.exec(f.path);
    if (SIMPLE_PARTY.has(f.path)) {
      next[f.path] = f.value;
      applied.push(f);
    } else if (f.path === "country") {
      next.country = f.value.toUpperCase();
      setCountry(f.value.toUpperCase());
      applied.push(f);
    } else if (tax && tax[2] === "value") {
      const type = offeredType(tax[1]) ?? "OTHER";
      const [key] = Object.keys(valuesFromTaxIds(country, [{ type, value: f.value }]));
      if (key && !String(form.values[key] ?? "").trim() && !next[key]) {
        next[key] = f.value;
        applied.push(f);
        const typeField = byPath.get(`tax_ids.${tax[1]}.type`);
        if (typeField) applied.push(typeField);
      }
    } else if (/^email_domains\.\d+$/.test(f.path)) {
      const d = normalizeEmailDomain(f.value);
      if (d && !domains.includes(d)) domains.push(d);
      if (d) {
        domainsChanged = true;
        applied.push(f);
      }
    }
  }
  if (domainsChanged) next.email_domains = domains.join(", ");
  if (Object.keys(next).length) form.setValues({ ...form.values, ...next });
  return applied;
}

/** The contact form takes the five text fields as they are. */
export function applyContactDraft(form: FormState, fields: readonly DraftField[]): DraftField[] {
  const take = fields.filter((f) => ["name", "title", "email", "phone", "whatsapp"].includes(f.path));
  if (take.length) form.setValues({ ...form.values, ...Object.fromEntries(take.map((f) => [f.path, f.value])) });
  return take;
}

/** Party list paths compare at any index: the saved order of registrations and domains can differ from the draft's. */
export const partyOutcomeNormaliser: OutcomeNormaliser = (path, drafted, saved, applied) => {
  const taxIds = (lookupPath(saved, "tax_ids") as { type: string; value: string }[] | undefined) ?? [];
  const m = /^tax_ids\.(\d+)\.(type|value)$/.exec(path);
  if (m?.[2] === "value") return taxIds.some((x) => normalizeTaxId(x.value) === normalizeTaxId(drafted));
  if (m?.[2] === "type") {
    const value = applied[`tax_ids.${m[1]}.value`];
    return !!value && taxIds.some((x) => normalizeTaxId(x.value) === normalizeTaxId(value) && x.type === drafted);
  }
  if (/^email_domains\.\d+$/.test(path)) {
    const list = (lookupPath(saved, "email_domains") as string[] | undefined) ?? [];
    return list.includes(normalizeEmailDomain(drafted));
  }
  return null;
};
