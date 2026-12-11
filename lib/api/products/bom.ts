/**
 * Bill of materials (PRD-03 tab, backend #644): pure helpers the editor, the tab and the mock share, and the
 * synthetic fixtures. Quantities and scrap stay decimal strings end to end (never `Number()`).
 *
 * Saving always replaces the whole list and creates the next revision, so the editor works on a local draft
 * of every line and sends one PUT.
 */
import { DAY, fromNow } from "@/lib/api/core/mock";
import { isApiError } from "@/lib/api/core/errors";
import { cmp, dec, isDecimal, mul, add, placesOf, quantize, toPlain, tryDec } from "./decimal";
import { fixtureId } from "./mock-kit";
import { pid } from "./fixtures";
import type { Bom, BomLineRead, BomWrite } from "./types";

export const BOM_MAX_LINES = 200;
export const BOM_QUANTITY_PLACES = 6;
export const BOM_SCRAP_PLACES = 2;
export const BOM_NOTE_MAX = 500;

/* ================================================================ the draft the editor works on */

/** One line of the draft. `key` is a client id (stable while editing); the rest mirrors `BomLineIn`. */
export interface BomDraftLine {
  key: string;
  component_product_id: string;
  /** What the picker or the active BOM told us, for display only. */
  sku: string;
  name: string;
  archived: boolean;
  quantity: string;
  unit: string;
  scrap_pct: string;
  note: string;
}

export interface BomDraft {
  note: string;
  lines: BomDraftLine[];
}

let keySeq = 0;
export function newDraftKey(): string {
  keySeq += 1;
  return `bl-${keySeq}`;
}

export function emptyDraftLine(): BomDraftLine {
  return { key: newDraftKey(), component_product_id: "", sku: "", name: "", archived: false, quantity: "", unit: "", scrap_pct: "", note: "" };
}

/** The draft that starts from the active revision (or an empty one). */
export function draftFromBom(bom: Bom | null | undefined): BomDraft {
  if (!bom) return { note: "", lines: [] };
  return {
    note: bom.note ?? "",
    lines: bom.lines.map((l) => ({
      key: newDraftKey(),
      component_product_id: l.component_product_id,
      sku: l.component_sku,
      name: l.component_name,
      archived: l.component_archived,
      quantity: l.quantity,
      unit: l.unit,
      scrap_pct: l.scrap_pct,
      note: l.note ?? "",
    })),
  };
}

/** The whole `BomWrite` for the draft: decimal strings as typed (trimmed), empty scrap as "0", empty notes as null. */
export function bodyFromDraft(draft: BomDraft): BomWrite {
  return {
    note: draft.note.trim() || null,
    lines: draft.lines.map((l) => ({
      component_product_id: l.component_product_id,
      quantity: l.quantity.trim(),
      unit: l.unit,
      scrap_pct: l.scrap_pct.trim() || "0",
      note: l.note.trim() || null,
    })),
  };
}

/** Same number whatever the trailing zeros ("0.250000" = "0.25"); text that isn't a number compares as text. */
function sameNumber(a: string, b: string): boolean {
  const x = tryDec(a.trim() || "0");
  const y = tryDec(b.trim() || "0");
  return x && y ? cmp(x, y) === 0 : a.trim() === b.trim();
}

/** Whether saving the draft would create a revision identical to the active one (the Save button stays off). */
export function bomDraftEquals(draft: BomDraft, bom: Bom | null | undefined): boolean {
  const base = draftFromBom(bom);
  if ((draft.note.trim() || null) !== (base.note.trim() || null)) return false;
  if (draft.lines.length !== base.lines.length) return false;
  return draft.lines.every((l, i) => {
    const b = base.lines[i];
    return (
      l.component_product_id === b.component_product_id &&
      l.unit === b.unit &&
      sameNumber(l.quantity, b.quantity) &&
      sameNumber(l.scrap_pct, b.scrap_pct) &&
      (l.note.trim() || null) === (b.note.trim() || null)
    );
  });
}

/* ================================================================ client-side rules */

export type BomClientIssue = "bom_component_required" | "bom_quantity_invalid" | "bom_quantity_places" | "bom_unit_required" | "bom_scrap_invalid" | "bom_scrap_places" | "bom_duplicate_component" | "bom_self_component";

/**
 * What stops a draft from being saved, one issue per line (`{ [line key]: code }`; the first rule that fails):
 * a component is chosen, it isn't the product itself, it isn't listed twice, quantity > 0 with at most 6
 * decimals, a unit, scrap in [0, 100).
 */
export function bomClientIssues(draft: BomDraft, productId: string): Record<string, BomClientIssue> {
  const out: Record<string, BomClientIssue> = {};
  const seen = new Set<string>();
  for (const l of draft.lines) {
    let issue: BomClientIssue | null = null;
    const q = tryDec(l.quantity.trim());
    const scrap = l.scrap_pct.trim() === "" ? dec("0") : tryDec(l.scrap_pct.trim());
    if (!l.component_product_id) issue = "bom_component_required";
    else if (l.component_product_id === productId) issue = "bom_self_component";
    else if (seen.has(l.component_product_id)) issue = "bom_duplicate_component";
    else if (!q || !isDecimal(l.quantity.trim()) || cmp(q, 0) <= 0) issue = "bom_quantity_invalid";
    else if (placesOf(q) > BOM_QUANTITY_PLACES) issue = "bom_quantity_places";
    else if (!l.unit) issue = "bom_unit_required";
    else if (!scrap || cmp(scrap, 0) < 0 || cmp(scrap, 100) >= 0) issue = "bom_scrap_invalid";
    else if (placesOf(scrap) > BOM_SCRAP_PLACES) issue = "bom_scrap_places";
    if (l.component_product_id) seen.add(l.component_product_id);
    if (issue) out[l.key] = issue;
  }
  return out;
}

/** The quantity of a component for one unit of the product with scrap added: `quantity × (1 + scrap/100)`, exact. */
export function withScrap(quantity: string, scrapPct: string): string {
  const q = tryDec(quantity);
  const s = tryDec(scrapPct || "0");
  if (!q || !s) return "";
  return toPlain(mul(q, add(1, quantize(mul(s, dec("0.01")), 8))));
}

/** Decimal text without trailing zeros ("0.250000" → "0.25", "2.000000" → "2"). */
export function plainDecimal(value: string): string {
  const d = tryDec(value);
  return d ? toPlain(d) : value;
}

/* ================================================================ server errors, per line */

export interface BomLineIssue {
  code: string;
  params: Record<string, unknown>;
}

export interface BomErrors {
  /** 1-based `line_no` → what the server said about that line. */
  byLine: Record<number, BomLineIssue>;
  /** An error that names no line (or a code the screen has no message for). */
  general: BomLineIssue | null;
}

const LINE_CODES = new Set(["bom_self_component", "bom_cycle", "bom_duplicate_component", "bom_component_not_found", "bom_component_archived", "bom_unit_incompatible"]);

/**
 * Maps a failed PUT to the lines it names: 422 `details.code` + `details.line_no`. `bom_cycle` carries `path`
 * (SKUs, component first) which is shown as "A → B → C"; `bom_unit_incompatible` carries both units.
 */
export function bomErrorsByLine(err: unknown): BomErrors {
  const out: BomErrors = { byLine: {}, general: null };
  if (!isApiError(err)) return out;
  const details = (err.problem.details ?? {}) as Record<string, unknown>;
  const code = err.code;
  if (!code || !LINE_CODES.has(code)) return out;
  const params: Record<string, unknown> = { ...details };
  if (Array.isArray(details.path)) params.path = (details.path as unknown[]).map(String).join(" → ");
  const issue = { code, params };
  const lineNo = typeof details.line_no === "number" ? details.line_no : null;
  if (lineNo !== null) out.byLine[lineNo] = issue;
  else out.general = issue;
  return out;
}

/* ================================================================ fixtures (synthetic) */

export const BOM_KIND = 0x17;
const bomId = (n: number) => fixtureId(BOM_KIND, n);
const lineId = (n: number) => fixtureId(BOM_KIND + 1, n);

function line(n: number, lineNo: number, component: { n: number; sku: string; name: string; unit: string; archived?: boolean }, quantity: string, unit: string, scrap: string, note: string | null = null): BomLineRead {
  return {
    id: lineId(n),
    line_no: lineNo,
    component_product_id: pid(component.n),
    component_sku: component.sku,
    component_name: component.name,
    component_unit: component.unit,
    component_archived: !!component.archived,
    quantity,
    unit,
    scrap_pct: scrap,
    note,
  };
}

const POPLIN = { n: 7, sku: "TEX-CPW-58", name: 'Cotton poplin, dyed, 58"', unit: "MTR" };
const GREIGE = { n: 16, sku: "TEX-CPW-44", name: 'Cotton poplin, greige, 44"', unit: "MTR", archived: true };
const FLANGE = { n: 11, sku: "ENG-FLG-WN4", name: 'Weld-neck flange 4" ANSI 150 A105', unit: "C62" };
const TRANSFORMER = { n: 14, sku: "ELC-TRF-1K", name: "Control transformer 1 kVA", unit: "C62" };

/**
 * Two products with a bill of materials: the terry towel (two revisions, the second still uses an archived
 * greige fabric) and the pump (one revision). Every other product has none. All revisions, oldest first.
 */
export function bomFixtures(): Bom[] {
  const bom = (n: number, productN: number, revision: number, status: Bom["status"], ageDays: number, note: string | null, lines: BomLineRead[]): Bom => ({
    id: bomId(n),
    product_id: pid(productN),
    revision,
    status,
    note,
    created_at: fromNow(-ageDays * DAY),
    created_by: null,
    ended_at: status === "active" ? null : fromNow(-(ageDays - 20) * DAY),
    lines,
  });
  return [
    bom(1, 8, 1, "superseded", 90, "First costing", [line(1, 1, POPLIN, "0.600000", "MTR", "3.00")]),
    bom(2, 8, 2, "active", 30, "Terry towel, 2026 spec", [line(2, 1, POPLIN, "0.500000", "MTR", "5.00", "Face fabric"), line(3, 2, GREIGE, "0.100000", "MTR", "0.00", "Backing; being phased out")]),
    bom(3, 10, 1, "active", 45, "Pump 5 HP", [line(4, 1, FLANGE, "2.000000", "C62", "0.00"), line(5, 2, TRANSFORMER, "1.000000", "C62", "0.00")]),
  ];
}
