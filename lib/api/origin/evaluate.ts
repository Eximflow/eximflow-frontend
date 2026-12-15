/**
 * The mock's rule engine: a simplified tariff-shift + regional-value-content check on exact decimals. Internal to
 * the mock adapter and its tests; screens only ever show what the API (or the mock) answers.
 */
import { add, cmp, div, mul, sub, sum, toFixed, tryDec } from "@/lib/api/products/decimal";
import { chapterOf, heading } from "./logic";
import type { InputFinding, OriginAgreement, OriginInput, OriginResult, OriginRule } from "./types";

/** What the mock knows beyond the agreement list: the rule each synthetic agreement applies. */
export const MOCK_RULES: Record<string, { rule: OriginRule; threshold: string | null }> = {
  "SYN-FTA": { rule: "CTH_OR_RVC", threshold: "40" },
  "SYN-RVC": { rule: "RVC", threshold: "60" },
  "SYN-CTH": { rule: "CTH", threshold: null },
  "SYN-PARTY": { rule: "CTH_OR_RVC", threshold: "40" },
  "SYN-EU": { rule: "CTH", threshold: null },
};

/** Synthetic: 6-digit codes the mock treats as "amended after the agreement's edition" (never the WCO list). */
export const MOCK_CHANGED_HS: Partial<Record<OriginAgreement["hs_edition"], readonly string[]>> = {
  HS2007: ["630260", "999901", "999902"],
};

const TEXTILE_CHAPTERS = Array.from({ length: 14 }, (_, i) => String(50 + i));


export const MOCK_AGREEMENTS: OriginAgreement[] = [
  { code: "SYN-FTA", name: "Synthetic trade agreement (CTH or RVC 40 %)", parties: ["IN", "AE", "SG"], party_countries: ["IN", "AE", "SG"], cumulation: ["bilateral"], effective_from: "2022-05-01", de_minimis_pct: "10", rvc_method: "build_down", status: "verified", price_bases: ["FOB"], fob_rvc_uplift_pct: "0",  de_minimis_excluded_chapters: [], pair_entry_into_force: {}, hs_edition: "HS2022", party_entry_into_force: {} },
  { code: "SYN-RVC", name: "Synthetic regional value agreement (RVC 60 %)", parties: ["IN", "AE"], party_countries: ["IN", "AE"], cumulation: [], effective_from: "2021-01-01", de_minimis_pct: "0", rvc_method: "build_down", status: "to_verify", price_bases: ["FOB"], fob_rvc_uplift_pct: "0",  de_minimis_excluded_chapters: [], pair_entry_into_force: {}, hs_edition: "HS2022", party_entry_into_force: {} },
  { code: "SYN-CTH", name: "Synthetic heading-shift agreement (CTH)", parties: ["IN", "VN"], party_countries: ["IN", "VN"], cumulation: ["diagonal"], effective_from: "2023-03-01", de_minimis_pct: "7", rvc_method: "both", status: "verified", price_bases: ["FOB"], fob_rvc_uplift_pct: "0",  de_minimis_excluded_chapters: [], pair_entry_into_force: {}, hs_edition: "HS2022", party_entry_into_force: {} },
  // Per-party dates, one party not in force, both price bases (FOB is 5 points stricter).
  { code: "SYN-PARTY", name: "Synthetic agreement with party dates (CTH or RVC 40 %)", parties: ["IN", "PH", "MM"], party_countries: ["IN", "MM", "PH"], cumulation: [], effective_from: "2022-01-01", de_minimis_pct: "10", rvc_method: "build_down", status: "verified", price_bases: ["EXW", "FOB"], fob_rvc_uplift_pct: "5", de_minimis_excluded_chapters: [], pair_entry_into_force: {}, hs_edition: "HS2022", party_entry_into_force: { PH: "2023-06-02", MM: null } },
  // A region party (expanded), rules written in HS 2007, no value tolerance for textile chapters, ex-works only.
  { code: "SYN-EU", name: "Synthetic regional agreement (heading shift, HS 2007)", parties: ["EU", "KR"], party_countries: ["DE", "ES", "FR", "IT", "KR", "NL"], cumulation: ["NO"], effective_from: "2011-07-01", de_minimis_pct: "10", rvc_method: "build_down", status: "verified", price_bases: ["EXW"], fob_rvc_uplift_pct: "0", de_minimis_excluded_chapters: TEXTILE_CHAPTERS, pair_entry_into_force: {}, hs_edition: "HS2007", party_entry_into_force: {} },
];

/** Inputs from these countries originate: the agreement's parties (regions expanded) and its cumulation countries. */
export function originatingCountries(a: Pick<OriginAgreement, "party_countries" | "cumulation">): string[] {
  return [...a.party_countries, ...a.cumulation.map((c) => c.toUpperCase())];
}

/** The first input (or the product, index `null`) whose HS code the mock treats as amended after the agreement's edition. */
export function changedAfterEdition(agreement: OriginAgreement, productHs: string, inputs: readonly OriginInput[]): { hs: string; index: number | null } | null {
  const changed = MOCK_CHANGED_HS[agreement.hs_edition];
  if (!changed) return null;
  const hit = (hs: string) => changed.some((c) => hs.replace(/\D/g, "").startsWith(c));
  if (hit(productHs)) return { hs: productHs, index: null };
  const { rule } = MOCK_RULES[agreement.code] ?? { rule: "CTH" as OriginRule };
  if (rule === "RVC") return null;
  const i = inputs.findIndex((x) => !(x.origin && originatingCountries(agreement).includes(x.origin.toUpperCase())) && hit(x.hs_code));
  return i >= 0 ? { hs: inputs[i].hs_code, index: i } : null;
}

/**
 * Pass or fail the way the backend explains it: inputs from a party country originate; the others must shift
 * the heading away from the product's (CTH) unless they fit the de minimis share of the price; RVC build-down
 * is (price − non-originating) / price. `rule` decides which tests must pass.
 */
export function evaluateOrigin(agreement: OriginAgreement, productHs: string, price: string, inputs: readonly OriginInput[]): OriginResult {
  const { rule, threshold } = MOCK_RULES[agreement.code] ?? { rule: "CTH" as OriginRule, threshold: null };
  const productHeading = heading(productHs);
  const live = inputs.map((i) => ({ i, originating: !!i.origin && originatingCountries(agreement).includes(i.origin.toUpperCase()) }));
  const originatingValue = sum(live.filter((x) => x.originating).map((x) => x.i.value as string));
  const nonOriginatingValue = sum(live.filter((x) => !x.originating).map((x) => x.i.value as string));
  const base = tryDec(price);
  const rvc = base && cmp(base, 0) > 0 ? mul(div(sub(base, nonOriginatingValue), base, 8), 100) : null;
  const excluded = agreement.de_minimis_excluded_chapters.includes(chapterOf(productHs));
  const dePct = excluded ? "0" : agreement.de_minimis_pct;
  const deMinimisCap = base ? mul(base, div(dePct, 100, 8)) : null;

  // Inputs that don't shift the heading: tolerated together when they stay within the de minimis share.
  const failing = live.filter((x) => !x.originating && heading(x.i.hs_code) === productHeading);
  const failingValue = sum(failing.map((x) => x.i.value as string));
  const deMinimisUsed = failing.length > 0 && !!deMinimisCap && cmp(deMinimisCap, 0) > 0 && cmp(failingValue, deMinimisCap) <= 0;
  const shiftOk = failing.length === 0 || deMinimisUsed;

  const findings: InputFinding[] = live.map((x, index) => {
    if (x.originating) return { index, originating: true, shift_ok: null, de_minimis: false, note: `Made in ${x.i.origin!.toUpperCase()}, a party to ${agreement.code}.` };
    const shifts = heading(x.i.hs_code) !== productHeading;
    if (shifts) return { index, originating: false, shift_ok: true, de_minimis: false, note: `Heading ${heading(x.i.hs_code)} changes to ${productHeading}.` };
    if (deMinimisUsed) return { index, originating: false, shift_ok: false, de_minimis: true, note: `Same heading ${productHeading}, within the ${dePct} % de minimis.` };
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
    ...(excluded ? [`${agreement.name} gives chapter ${chapterOf(productHs)} products no value tolerance (its textile tolerances are by weight), so every non-originating input must change heading.`] : []),
    ...(deMinimisUsed ? [`de minimis used (${dePct} %)`] : []),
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
    de_minimis_pct: dePct,
    originating_value: toFixed(originatingValue, 4),
    non_originating_value: toFixed(add(nonOriginatingValue, 0), 4),
    inputs: findings,
    explanation: parts.join(" · "),
  };
}
