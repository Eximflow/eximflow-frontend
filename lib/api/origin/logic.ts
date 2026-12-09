/**
 * Origin worksheet logic (ORG-01), pure and unit-tested: the grid's row model, its checks, how a finding reads,
 * and how a finding reads. The mock's rule engine lives in ./evaluate.
 */
import type { InputFinding, OriginInput, OriginInputRead, OriginResult } from "./types";

/* ------------------------------------------------------------- grid rows */

/** One bill-of-materials row in the grid. `supplier_party_id` and `evidence_document_id` ride along unchanged. */
export interface InputRow {
  id: string;
  description: string;
  hs_code: string;
  origin: string;
  value: string;
  currency: string;
  supplier_party_id: string | null;
  evidence_document_id: string | null;
  [key: string]: unknown;
}

let seq = 0;
export function blankInputRow(currency: string): InputRow {
  seq += 1;
  return { id: `in_${Date.now().toString(36)}_${seq}`, description: "", hs_code: "", origin: "", value: "", currency, supplier_party_id: null, evidence_document_id: null };
}

export function toRows(inputs: readonly OriginInputRead[]): InputRow[] {
  return inputs.map((i, n) => ({
    id: `in_${n}`,
    description: i.description,
    hs_code: i.hs_code,
    origin: i.origin ?? "",
    value: i.value,
    currency: i.currency,
    supplier_party_id: i.supplier_party_id ?? null,
    evidence_document_id: i.evidence_document_id ?? null,
  }));
}

export const isBlankRow = (r: InputRow) => !r.description.trim() && !r.hs_code.trim() && !r.value.trim() && !r.origin.trim();

export type RowIssue = "description_required" | "hs_format" | "value_required" | "value_format" | "origin_required";

/** The first problem with a row, per column (the grid shows it on the cell). */
export function rowIssues(r: InputRow): Partial<Record<"description" | "hs_code" | "value" | "origin", RowIssue>> {
  const out: Partial<Record<"description" | "hs_code" | "value" | "origin", RowIssue>> = {};
  if (!r.description.trim()) out.description = "description_required";
  if (!/^\d{4,12}$/.test(r.hs_code.replace(/[.\s-]/g, ""))) out.hs_code = "hs_format";
  if (!r.origin.trim()) out.origin = "origin_required";
  if (!r.value.trim()) out.value = "value_required";
  else if (!/^\d+(\.\d{1,4})?$/.test(r.value.trim())) out.value = "value_format";
  return out;
}

/** True when every non-blank row can be sent. */
export function rowsReady(rows: readonly InputRow[]): boolean {
  return rows.filter((r) => !isBlankRow(r)).every((r) => Object.keys(rowIssues(r)).length === 0);
}

export function toInputs(rows: readonly InputRow[]): OriginInput[] {
  return rows
    .filter((r) => !isBlankRow(r))
    .map((r) => ({
      description: r.description.trim(),
      hs_code: r.hs_code.replace(/[.\s-]/g, ""),
      origin: r.origin.trim().toUpperCase() || null,
      value: r.value.trim(),
      currency: r.currency || null,
      supplier_party_id: r.supplier_party_id,
      evidence_document_id: r.evidence_document_id,
    }));
}

/** The 4-digit heading of an HS code ("29051220" → "2905"). */
export const heading = (hs: string): string => hs.replace(/\D/g, "").slice(0, 4);

/* ------------------------------------------------------------- reading a result */

export type FindingKind = "originating" | "shift_ok" | "fails" | "de_minimis";

/** What the chip beside an input says. */
export function findingKind(f: InputFinding | undefined): FindingKind | null {
  if (!f) return null;
  if (f.originating) return "originating";
  if (f.de_minimis) return "de_minimis";
  return f.shift_ok ? "shift_ok" : "fails";
}

export const FINDING_TONE = { originating: "ok", shift_ok: "ok", de_minimis: "info", fails: "block" } as const;

/** Does the worksheet's inputs and header match what was last saved? (A fresh result only follows a save.) */
export function sameInputs(a: readonly OriginInput[], b: readonly OriginInputRead[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => x.description === b[i].description && x.hs_code === b[i].hs_code && (x.origin ?? "") === (b[i].origin ?? "") && Number(x.value) === Number(b[i].value) && (x.currency ?? "") === b[i].currency);
}

/** The RVC % as a number for the Ring (0 when there is none). */
export function rvcNumber(result: OriginResult): number {
  const n = Number(result.rvc_pct ?? "0");
  return Number.isFinite(n) ? n : 0;
}

/** A price as the field shows it: the server's 4 decimals trimmed to what the amount needs ("1000.0000" → "1000"). */
export function trimDecimal(v: string): string {
  return v.includes(".") ? v.replace(/\.?0+$/, "") : v;
}
