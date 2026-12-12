// Put the fields of an AI draft (backend kind `product`) into the New product dialog. Form state only: nothing is
// saved here. The caller has already dropped paths the person filled.
import type { DraftField } from "@/lib/api/ai-drafts";
import { lookupPath, type OutcomeNormaliser } from "@/lib/api/ai-drafts/form-drafts";
import { normalizeHs } from "@/lib/api/products";

/** The dialog's text inputs, by draft path. Everything else the draft names has no input and is left out. */
const TEXT = ["sku", "name", "unit", "technical_name", "grade", "cas_number", "net_weight_per_unit", "weight_unit"] as const;

/** Draft paths the dialog has no input for: not applied, and `is_dg` is never offered. */
export const PRODUCT_DRAFT_UNUSED = ["description", "default_packing", "customs_description"] as const;

export interface ProductFormValues {
  sku: string;
  name: string;
  category: string;
  unit: string;
  hs_code: string;
  hs_country: string;
  origin_country: string;
  cas_number: string;
  technical_name: string;
  grade: string;
  net_weight_per_unit: string;
  weight_unit: string;
}

/** Every filled input, in the create-body shape (never `is_dg`). */
export function productDraftCurrent(d: ProductFormValues): Record<string, unknown> {
  const keys: (keyof ProductFormValues)[] = ["sku", "name", "category", "unit", "hs_code", "hs_country", "origin_country", "cas_number", "technical_name", "grade", "net_weight_per_unit", "weight_unit"];
  return Object.fromEntries(keys.map((k) => [k, d[k].trim()]).filter(([, v]) => v !== ""));
}

/**
 * What a draft puts in the dialog: a patch of input values and the fields it used. `offered` is the whole draft: an HS
 * code the person ticks brings the draft's HS country with it when the dialog's is still empty.
 */
export function applyProductDraft(fields: readonly DraftField[], offered: readonly DraftField[] = fields, form?: Pick<ProductFormValues, "hs_country">): { patch: Partial<Omit<ProductFormValues, "category">>; applied: DraftField[] } {
  const patch: Partial<Omit<ProductFormValues, "category">> = {};
  const applied: DraftField[] = [];
  const taken = new Set<string>();
  for (const f of fields) {
    if ((TEXT as readonly string[]).includes(f.path)) patch[f.path as (typeof TEXT)[number]] = f.value;
    else if (f.path === "origin_country" || f.path === "hs_country") patch[f.path] = f.value.toUpperCase();
    else if (f.path === "hs_code") patch.hs_code = normalizeHs(f.value);
    else continue;
    applied.push(f);
    taken.add(f.path);
  }
  if (taken.has("hs_code") && !taken.has("hs_country") && !(form?.hs_country ?? "").trim()) {
    const c = offered.find((f) => f.path === "hs_country");
    if (c) {
      patch.hs_country = c.value.toUpperCase();
      applied.push(c);
    }
  }
  return { patch, applied };
}

/** The drafted fields still showing in the dialog: an applied field the person has retyped no longer says "Suggested by AI". */
export function stillSuggested(applied: readonly DraftField[], form: ProductFormValues): DraftField[] {
  return applied.filter((f) => {
    const now = (form as unknown as Record<string, string>)[f.path] ?? "";
    const was = f.path === "hs_code" ? normalizeHs(f.value) : f.path === "origin_country" || f.path === "hs_country" ? f.value.toUpperCase() : f.value;
    return now === was;
  });
}

/* ------------------------------------------------------------------ dangerous goods (backend kind `product_dg`) */

export interface DgDraftValues {
  un_number: string;
  proper_shipping_name: string;
  imdg_class: string;
  subsidiary_risks: string[];
  packing_group: "" | "I" | "II" | "III";
  flash_point_c: string;
  ems: string;
}

/** The most subsidiary risks a product takes. */
export const DG_MAX_RISKS = 3;

/**
 * Every filled DG input, in the write-body shape (never `marine_pollutant`, never the subsidiary risks: both the backend and
 * `skipFilled` treat `subsidiary_risks.N` as filled by position, which would drop a drafted risk the form doesn't have yet).
 */
export function dgDraftCurrent(f: DgDraftValues): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of ["un_number", "proper_shipping_name", "imdg_class", "packing_group", "flash_point_c", "ems"] as const) if (f[k].trim()) out[k] = f[k].trim();
  return out;
}

/**
 * What a DG draft puts in the form: a patch of input values and the fields it used. `marine_pollutant` is never offered.
 * Subsidiary risks join the ones the form already has (at most three, none twice, never the main class).
 */
export function applyDgDraft(fields: readonly DraftField[], form: DgDraftValues): { patch: Partial<DgDraftValues>; applied: DraftField[] } {
  const patch: Partial<DgDraftValues> = {};
  const applied: DraftField[] = [];
  const risks = [...form.subsidiary_risks];
  const cls = fields.find((f) => f.path === "imdg_class")?.value.trim() || form.imdg_class;
  for (const f of fields) {
    const value = f.value.trim();
    if (!value) continue;
    if (f.path === "un_number") {
      const digits = value.replace(/\D/g, "");
      if (digits.length !== 4) continue;
      patch.un_number = digits;
    } else if (f.path === "proper_shipping_name") patch.proper_shipping_name = value.toUpperCase();
    else if (f.path === "imdg_class") patch.imdg_class = value;
    else if (/^subsidiary_risks\.\d+$/.test(f.path)) {
      if (risks.length >= DG_MAX_RISKS || risks.includes(value) || value === cls) continue;
      risks.push(value);
      patch.subsidiary_risks = [...risks];
    } else if (f.path === "packing_group") {
      if (value !== "I" && value !== "II" && value !== "III") continue;
      patch.packing_group = value;
    } else if (f.path === "flash_point_c") {
      if (!/^-?\d+(\.\d+)?$/.test(value)) continue;
      patch.flash_point_c = value;
    } else if (f.path === "ems") patch.ems = value.toUpperCase();
    else continue;
    applied.push(f);
  }
  return { patch, applied };
}

/** Subsidiary risks compare at any index; the rest compare by value. */
export const dgOutcomeNormaliser: OutcomeNormaliser = (path, drafted, saved) => {
  if (!/^subsidiary_risks\.\d+$/.test(path)) return null;
  const list = lookupPath(saved, "subsidiary_risks");
  return Array.isArray(list) && list.includes(drafted.trim());
};

/** The drafted DG fields still showing in the form: an applied field the person has changed no longer says "Suggested by AI". */
export function stillSuggestedDg(applied: readonly DraftField[], form: DgDraftValues): DraftField[] {
  return applied.filter((f) => {
    const value = f.value.trim();
    if (/^subsidiary_risks\.\d+$/.test(f.path)) return form.subsidiary_risks.includes(value);
    const now = (form as unknown as Record<string, string>)[f.path] ?? "";
    return now === (f.path === "un_number" ? value.replace(/\D/g, "") : f.path === "proper_shipping_name" || f.path === "ems" ? value.toUpperCase() : value);
  });
}
