/**
 * The seven pack documents (customs invoice, SLI, non-hazardous and wood packaging declarations, EVD, broker
 * authority, AD bank letters): which of them a workspace is offered, the purposes of an AD bank letter and the
 * plain-language refusals the drafting API answers with. Pure: the Generate dialog, the templates list and the
 * mock adapter share it.
 */
import type { BuiltinTemplate, ComposeDocType } from "../types";

/** The types added with the document packs. Every other compose type is offered everywhere. */
export const PACK_DOC_TYPES: readonly ComposeDocType[] = ["CUSTOMS_INV", "SLI", "NON_HAZ", "NWPD", "EVD", "CB_AUTH", "AD_LETTER"];

export function isPackDocType(type: string | null | undefined): boolean {
  return !!type && (PACK_DOC_TYPES as readonly string[]).includes(type);
}

/**
 * The compose types to offer. The types that predate the packs are always offered. A pack type is offered only
 * when the built-ins list it (an older backend leaves it out) and its `countries` is null (every country) or names
 * the workspace's home country. While the built-ins load or fail, or the home country is not known yet, nothing
 * country-bound is offered and nothing is guessed. `countries` holds pack codes, which are country codes today: a
 * future pack named otherwise (say "EU") would not match a DE workspace here and would need the workspace's pack list.
 */
export function offeredTypes<T extends { type: ComposeDocType }>(all: readonly T[], builtins: readonly BuiltinTemplate[] | null | undefined, country: string | null | undefined): T[] {
  const home = country?.trim().toUpperCase() || null;
  return all.filter(({ type }) => {
    if (!isPackDocType(type)) return true;
    if (!builtins) return false;
    const rows = builtins.filter((b) => b.document_type_code === type);
    return rows.some((b) => b.countries == null || (home !== null && b.countries.some((c) => c.toUpperCase() === home)));
  });
}

/** What a letter to the AD bank is for, in the order the Purpose field lists them. */
export const AD_LETTER_PURPOSES: readonly string[] = ["bill_submission", "irm_realisation", "edpms_closure"];

/** The purposes a type takes: only `AD_LETTER` has any. The API's own list (`details.purposes`) wins when it sent one. */
export function typePurposes(type: ComposeDocType | string, details?: { purposes?: unknown } | null): string[] {
  if (type !== "AD_LETTER") return [];
  const given = details?.purposes;
  if (Array.isArray(given)) {
    const list = given.filter((p): p is string => typeof p === "string");
    if (list.length) return list;
  }
  return [...AD_LETTER_PURPOSES];
}

/** The `purpose` a request carries: the chosen one for `AD_LETTER`, never anything for another type. */
export function purposeFor(type: ComposeDocType | string, purpose: string | null | undefined): string | undefined {
  return type === "AD_LETTER" && purpose ? purpose : undefined;
}

/** Where a person fixes what a refusal names. */
export type FixTarget = "parties" | "cargo" | "customs" | "irm" | "dg";

/** Refusals of drafting a pack document, by `body.code`, and the screen that fixes each one. */
export const PACK_REFUSALS: Record<string, FixTarget | null> = {
  forwarder_required: "parties",
  customs_broker_required: "parties",
  // The shipment's packing material is edited with its parties and terms.
  packing_material_required: "parties",
  // A shipment with dangerous goods gets the dangerous goods declaration instead.
  dangerous_goods_present: "dg",
  unvalued_lines: "cargo",
  shipping_bill_required: "customs",
  // Inward remittances are allocated to shipments on the IRM mappings screen.
  no_remittance_allocated: "irm",
  doc_type_not_offered: null,
  purpose_required: null,
  purpose_unknown: null,
  purpose_not_supported: null,
};

export function fixHref(target: FixTarget, shipmentId: string): string {
  if (target === "irm") return "/payments/realisation/irm";
  const id = encodeURIComponent(shipmentId);
  return target === "dg" ? `/shipments/${id}/dg-declaration` : `/shipments/${id}/${target}`;
}
