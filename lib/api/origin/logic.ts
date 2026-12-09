/**
 * Origin worksheet logic (ORG-01), pure and unit-tested: the grid's row model, its checks, how a finding reads,
 * and the mock's rule engine (a simplified tariff-shift + regional-value-content check on exact decimals).
 */
import { add, cmp, div, mul, sub, sum, toFixed, tryDec } from "@/lib/api/products/decimal";
import type { InputFinding, OriginAgreement, OriginInput, OriginInputRead, OriginResult, OriginRule } from "./types";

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

/* ------------------------------------------------------------- the mock's rule engine */

/** What the mock knows beyond the agreement list: the rule each synthetic agreement applies. */
export const MOCK_RULES: Record<string, { rule: OriginRule; threshold: string | null }> = {
  "SYN-FTA": { rule: "CTH_OR_RVC", threshold: "40" },
  "SYN-RVC": { rule: "RVC", threshold: "60" },
  "SYN-CTH": { rule: "CTH", threshold: null },
};

export const MOCK_AGREEMENTS: OriginAgreement[] = [
  { code: "SYN-FTA", name: "Synthetic trade agreement (CTH or RVC 40 %)", parties: ["IN", "AE", "SG"], cumulation: ["bilateral"], effective_from: "2022-05-01", de_minimis_pct: "10", rvc_method: "build_down", status: "verified" },
  { code: "SYN-RVC", name: "Synthetic regional value agreement (RVC 60 %)", parties: ["IN", "AE"], cumulation: [], effective_from: "2021-01-01", de_minimis_pct: "0", rvc_method: "build_down", status: "to_verify" },
  { code: "SYN-CTH", name: "Synthetic heading-shift agreement (CTH)", parties: ["IN", "VN"], cumulation: ["diagonal"], effective_from: "2023-03-01", de_minimis_pct: "7", rvc_method: "both", status: "verified" },
];

/**
 * Pass or fail the way the backend explains it: inputs from a party country originate; the others must shift
 * the heading away from the product's (CTH) unless they fit the de minimis share of the price; RVC build-down
 * is (price − non-originating) / price. `rule` decides which tests must pass.
 */
export function evaluateOrigin(agreement: OriginAgreement, productHs: string, price: string, inputs: readonly OriginInput[]): OriginResult {
  const { rule, threshold } = MOCK_RULES[agreement.code] ?? { rule: "CTH" as OriginRule, threshold: null };
  const productHeading = heading(productHs);
  const live = inputs.map((i) => ({ i, originating: !!i.origin && agreement.parties.includes(i.origin.toUpperCase()) }));
  const originatingValue = sum(live.filter((x) => x.originating).map((x) => x.i.value as string));
  const nonOriginatingValue = sum(live.filter((x) => !x.originating).map((x) => x.i.value as string));
  const base = tryDec(price);
  const rvc = base && cmp(base, 0) > 0 ? mul(div(sub(base, nonOriginatingValue), base, 8), 100) : null;
  const deMinimisCap = base ? mul(base, div(agreement.de_minimis_pct, 100, 8)) : null;

  // Inputs that don't shift the heading: tolerated together when they stay within the de minimis share.
  const failing = live.filter((x) => !x.originating && heading(x.i.hs_code) === productHeading);
  const failingValue = sum(failing.map((x) => x.i.value as string));
  const deMinimisUsed = failing.length > 0 && !!deMinimisCap && cmp(deMinimisCap, 0) > 0 && cmp(failingValue, deMinimisCap) <= 0;
  const shiftOk = failing.length === 0 || deMinimisUsed;

  const findings: InputFinding[] = live.map((x, index) => {
    if (x.originating) return { index, originating: true, shift_ok: null, de_minimis: false, note: `Made in ${x.i.origin!.toUpperCase()}, a party to ${agreement.code}.` };
    const shifts = heading(x.i.hs_code) !== productHeading;
    if (shifts) return { index, originating: false, shift_ok: true, de_minimis: false, note: `Heading ${heading(x.i.hs_code)} changes to ${productHeading}.` };
    if (deMinimisUsed) return { index, originating: false, shift_ok: false, de_minimis: true, note: `Same heading ${productHeading}, within the ${agreement.de_minimis_pct} % de minimis.` };
    return { index, originating: false, shift_ok: false, de_minimis: false, note: `Heading ${productHeading} doesn't change.` };
  });

  const rvcOk = rvc !== null && threshold !== null && cmp(rvc, threshold) >= 0;
  const cthOk = shiftOk;
  const pass = rule === "CTH" ? cthOk : rule === "RVC" ? rvcOk : cthOk || rvcOk;
  const ruleText = rule === "CTH_OR_RVC" ? `CTH or RVC ${threshold} %` : rule === "RVC" ? `RVC ${threshold} %` : "CTH";
  const shifted = live.filter((x, n) => !x.originating && findings[n].shift_ok);
  const parts = [
    `${pass ? "Qualifies" : "Doesn't qualify"} under ${ruleText}`,
    ...(rule !== "CTH" && rvc ? [`RVC ${toFixed(rvc, 1)} % ${rvcOk ? "≥" : "<"} ${threshold} %`] : []),
    ...(shifted.length ? [`${shifted.length} non-originating input${shifted.length === 1 ? "" : "s"} (heading ${shifted.map((x) => `${heading(x.i.hs_code)} → ${productHeading}`).join(", ")}) shift${shifted.length === 1 ? "s" : ""} heading`] : []),
    ...(failing.length && !deMinimisUsed ? [`${failing.length} input${failing.length === 1 ? "" : "s"} keep${failing.length === 1 ? "s" : ""} heading ${productHeading}`] : []),
    ...(deMinimisUsed ? [`de minimis used (${agreement.de_minimis_pct} %)`] : []),
  ];
  return {
    status: pass ? "pass" : "fail",
    rule,
    hs_prefix: productHeading,
    rvc_method: agreement.rvc_method,
    rvc_pct: rvc ? toFixed(rvc, 1) : null,
    threshold_pct: threshold,
    tariff_shift_ok: rule === "RVC" ? null : cthOk,
    de_minimis_used: deMinimisUsed,
    de_minimis_pct: agreement.de_minimis_pct,
    originating_value: toFixed(originatingValue, 4),
    non_originating_value: toFixed(add(nonOriginatingValue, 0), 4),
    inputs: findings,
    explanation: parts.join(" · "),
  };
}
