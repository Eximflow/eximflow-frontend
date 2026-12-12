/**
 * Origin worksheet logic (ORG-01), pure and unit-tested: the grid's row model, its checks, how a finding reads,
 * and how a finding reads. The mock's rule engine lives in ./evaluate.
 */
import type { HsEdition, InputFinding, OriginAgreement, OriginInput, OriginInputRead, OriginResult, PairField, PriceBasis, TradingPair } from "./types";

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

/* ------------------------------------------------------------- trading pair, price basis, editions (#739, #942 to #944) */

type AgreementFacts = Pick<OriginAgreement, "effective_from" | "party_countries" | "party_entry_into_force" | "price_bases" | "fob_rvc_uplift_pct" | "hs_edition" | "de_minimis_excluded_chapters">;

const BASIS_ORDER: readonly PriceBasis[] = ["EXW", "FOB"];

/** The price bases the agreement measures value on, ex-works first. */
export function acceptedBases(a: Pick<AgreementFacts, "price_bases"> | undefined): PriceBasis[] {
  if (!a) return [...BASIS_ORDER];
  const out = BASIS_ORDER.filter((b) => a.price_bases.includes(b));
  return out.length ? out : [...BASIS_ORDER];
}

/** The basis to use under this agreement: the current one when accepted, else the first accepted one. */
export function basisFor(a: Pick<AgreementFacts, "price_bases"> | undefined, current: PriceBasis): PriceBasis {
  const ok = acceptedBases(a);
  return ok.includes(current) ? current : ok[0];
}

/** The countries a worksheet's exporting and importing country may be (regions already expanded). */
export const pairCountries = (a: Pick<AgreementFacts, "party_countries"> | undefined): string[] => (a ? [...a.party_countries] : []);

/** Does the agreement have per-party dates, so both countries are required? */
export const needsPair = (a: Pick<AgreementFacts, "party_entry_into_force"> | undefined): boolean => !!a && Object.keys(a.party_entry_into_force).length > 0;

/** The day the agreement came into force for a country: its own date, else the agreement's. `null` = not in force there. */
export function inForceFrom(a: Pick<AgreementFacts, "effective_from" | "party_entry_into_force">, country: string): string | null {
  return country in a.party_entry_into_force ? a.party_entry_into_force[country] : a.effective_from;
}

/** The earliest valid-from day: the latest of the agreement's date and the chosen countries' dates (a missing date is skipped). */
export function minValidFrom(a: Pick<AgreementFacts, "effective_from" | "party_entry_into_force">, pair: TradingPair): string {
  let min = a.effective_from;
  for (const c of [pair.exporting, pair.importing]) {
    const d = c ? inForceFrom(a, c) : null;
    if (d && d > min) min = d;
  }
  return min;
}

/** The first chosen country the agreement isn't in force for (with the field it sits in), if any. */
export function notInForce(a: Pick<AgreementFacts, "effective_from" | "party_entry_into_force">, pair: TradingPair): { field: PairField; country: string } | null {
  if (pair.exporting && inForceFrom(a, pair.exporting) === null) return { field: "exporting_country", country: pair.exporting };
  if (pair.importing && inForceFrom(a, pair.importing) === null) return { field: "importing_country", country: pair.importing };
  return null;
}

/** The pair to start from: the workspace's country as exporter when it is a party of the agreement. */
export function defaultPair(a: Pick<AgreementFacts, "party_countries"> | undefined, home: string | null | undefined): TradingPair {
  const h = (home ?? "").toUpperCase();
  return { exporting: a && h && a.party_countries.includes(h) ? h : "", importing: "" };
}

/** After the agreement changed: a country that isn't one of the new agreement's parties is cleared. */
export function keepPartiesOnly(a: Pick<AgreementFacts, "party_countries"> | undefined, pair: TradingPair): TradingPair {
  const ok = (c: string) => (a && a.party_countries.includes(c) ? c : "");
  return { exporting: ok(pair.exporting), importing: ok(pair.importing) };
}

/** The first country still missing when the agreement has per-party dates, with the field it sits in. */
export function missingPartyField(a: Pick<AgreementFacts, "party_entry_into_force"> | undefined, pair: TradingPair): PairField | null {
  if (!needsPair(a)) return null;
  if (!pair.exporting) return "exporting_country";
  if (!pair.importing) return "importing_country";
  return null;
}

/** The request fields for a pair: ISO alpha-2 or `null` (an explicit `null` on PATCH clears). */
export const pairBody = (pair: TradingPair): { exporting_country: string | null; importing_country: string | null } => ({ exporting_country: pair.exporting || null, importing_country: pair.importing || null });

/** The pair a stored worksheet has. */
export const pairOf = (w: { exporting_country?: string | null; importing_country?: string | null }): TradingPair => ({ exporting: w.exporting_country ?? "", importing: w.importing_country ?? "" });

/** "HS2007" -> "HS 2007". */
export const editionLabel = (e: HsEdition | string): string => e.replace(/^HS(?=\d)/, "HS ");

/** The 2-digit chapter of an HS code ("5208.21" -> "52"). */
export const chapterOf = (hs: string | null | undefined): string => (hs ?? "").replace(/\D/g, "").slice(0, 2);

/** Does the agreement give this product's chapter no value tolerance (textiles)? */
export const isExcludedChapter = (a: Pick<AgreementFacts, "de_minimis_excluded_chapters"> | undefined, hs: string | null | undefined): boolean => {
  const c = chapterOf(hs);
  return !!a && c.length === 2 && a.de_minimis_excluded_chapters.includes(c);
};

/** What changing the agreement does to the rest of the form: the basis switches to an accepted one, a non-party country is cleared. */
export function changeAgreement(
  next: Pick<AgreementFacts, "party_countries" | "price_bases"> | undefined,
  prev: { basis: PriceBasis; pair: TradingPair },
  home?: string | null,
): { basis: PriceBasis; basisChanged: boolean; pair: TradingPair } {
  const basis = basisFor(next, prev.basis);
  const kept = keepPartiesOnly(next, prev.pair);
  const pair = home !== undefined && !kept.exporting ? { ...kept, exporting: defaultPair(next, home).exporting } : kept;
  return { basis, basisChanged: basis !== prev.basis, pair };
}
