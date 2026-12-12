/**
 * The mock's copy of the backend's judging of quality-check results (ADR 0133 §3, `app/services/quality/evaluation.py`).
 * The real API judges every result and the inspection; screens never do. A numeric result is read as a range
 * (`99.82`, `< 0.05`, `NLT 98`), the parameter's limits are a range too (each end inclusive or not); a result inside
 * the limits passes, one with no part inside fails, anything else needs a person's decision. Units are compared by
 * spelling only (the backend also converts within a family: the mock says "doesn't convert").
 */
import { quantize, tryDec, toPlain, cmp, type Dec } from "@/lib/api/products/decimal";
import type { InspectionOutcome, ResultOutcome } from "./types";
import type { Schema } from "@/lib/api/core/typed";

type Parameter = Schema<"SpecParameterRead">;

export interface Judgement {
  outcome: ResultOutcome;
  /** Why it failed or wasn't judged: below_min, above_max, not_accepted, unreadable, unit_conflict, unit_not_convertible, straddles_limit. */
  reason: string | null;
  /** The exact value in the parameter's unit, when the result is one number. */
  value: string | null;
}

export const INSPECTION_STATUS_LABELS = { draft: "In progress", completed: "Completed", cancelled: "Cancelled" } as const;
export const INSPECTION_OUTCOME_LABELS = { pass: "Passed", fail: "Failed", incomplete: "Incomplete" } as const;
export const RESULT_OUTCOME_LABELS = { pass: "Within specification", fail: "Out of specification", reported: "Reported", not_evaluated: "Needs a decision" } as const;
export const RESULT_REASONS: Record<string, string> = {
  below_min: "Below the minimum.",
  above_max: "Above the maximum.",
  not_accepted: "Not one of the accepted answers.",
  unreadable: "Not a number we can read (write it like 0.05 or < 0.05).",
  unit_conflict: "The value's unit and the unit given don't match.",
  unit_not_convertible: "This unit doesn't convert to the specification's unit.",
  straddles_limit: "The reported range lies on both sides of a limit.",
};

/** Comparators, longest first: side "<" is an upper bound, ">" a lower one. */
const COMPARATORS: readonly (readonly [string, "<" | ">" | "=", boolean])[] = [
  ["not more than", "<", true],
  ["not less than", ">", true],
  ["greater than", ">", false],
  ["more than", ">", false],
  ["less than", "<", false],
  ["nmt", "<", true],
  ["nlt", ">", true],
  ["max.", "<", true],
  ["min.", ">", true],
  ["max", "<", true],
  ["min", ">", true],
  ["<=", "<", true],
  ["=<", "<", true],
  [">=", ">", true],
  ["=>", ">", true],
  ["≤", "<", true],
  ["≥", ">", true],
  ["<", "<", false],
  [">", ">", false],
  ["=", "=", true],
];

interface Reading {
  lo: Dec | null;
  loInc: boolean;
  hi: Dec | null;
  hiInc: boolean;
  unit: string | null;
  exact: Dec | null;
}

const NUMBER = /^[+-]?(?:\d{1,3}(?:,\d{3})+\.\d+|\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;

/** A reported number with an optional comparator and unit, or null when it isn't one. */
function parseNumeric(raw: string): Reading | null {
  let text = raw.replace(/[−–‒]/g, "-").trim();
  const lowered = text.toLowerCase();
  let side: "<" | ">" | "=" = "=";
  let inclusive = true;
  for (const [word, s, inc] of COMPARATORS) {
    if (lowered.startsWith(word)) {
      side = s;
      inclusive = inc;
      text = text.slice(word.length).trim();
      break;
    }
  }
  const m = NUMBER.exec(text);
  if (!m) return null;
  const rest = text.slice(m[0].length).trim();
  if (rest && !/^[^\W\d_]|^[%°º/µμ]/u.test(rest)) return null;
  const value = tryDec(m[0].replace(/,/g, ""));
  if (!value) return null;
  const unit = rest || null;
  if (side === "<") return { lo: null, loInc: false, hi: value, hiInc: inclusive, unit, exact: null };
  if (side === ">") return { lo: value, loInc: inclusive, hi: null, hiInc: false, unit, exact: null };
  return { lo: value, loInc: true, hi: value, hiInc: true, unit, exact: value };
}

const normText = (v: string) => v.toLowerCase().replace(/[.,;:!]/g, " ").split(/\s+/).filter(Boolean).join(" ");
const unitKey = (u: string) => u.toLowerCase().replace(/\s+/g, "");

function judged(p: Parameter): boolean {
  return p.kind === "text" ? p.accepted_values.length > 0 : p.min_value !== null || p.max_value !== null;
}

/** Judge one reported result (`unit` when it was given apart from the text). */
export function judgeResult(p: Parameter, result: string, unit?: string | null): Judgement {
  if (p.kind === "text") {
    if (!p.accepted_values.length) return { outcome: "reported", reason: null, value: null };
    return p.accepted_values.some((v) => normText(v) === normText(result)) ? { outcome: "pass", reason: null, value: null } : { outcome: "fail", reason: "not_accepted", value: null };
  }
  const reading = parseNumeric(result);
  if (!judged(p)) return { outcome: "reported", reason: null, value: reading?.exact ? toPlain(reading.exact) : null };
  if (!reading) return { outcome: "not_evaluated", reason: "unreadable", value: null };
  if (unit && reading.unit && unitKey(unit) !== unitKey(reading.unit)) return { outcome: "not_evaluated", reason: "unit_conflict", value: null };
  const given = unit || reading.unit;
  if (p.unit && given && unitKey(given) !== unitKey(p.unit)) return { outcome: "not_evaluated", reason: "unit_not_convertible", value: null };
  let r = reading;
  if (r.exact && p.round_to !== null) {
    const rounded = quantize(r.exact, p.round_to);
    r = { ...r, lo: rounded, hi: rounded, exact: rounded };
  }
  const value = r.exact ? toPlain(r.exact) : null;
  const min = tryDec(p.min_value);
  const max = tryDec(p.max_value);
  const aboveMin = !min || (r.lo !== null && (cmp(r.lo, min) > 0 || (cmp(r.lo, min) === 0 && !(r.loInc && !p.min_inclusive))));
  const belowMax = !max || (r.hi !== null && (cmp(r.hi, max) < 0 || (cmp(r.hi, max) === 0 && !(r.hiInc && !p.max_inclusive))));
  if (aboveMin && belowMax) return { outcome: "pass", reason: null, value };
  const below = !!min && r.hi !== null && (cmp(r.hi, min) < 0 || (cmp(r.hi, min) === 0 && !(r.hiInc && p.min_inclusive)));
  if (below) return { outcome: "fail", reason: "below_min", value };
  const above = !!max && r.lo !== null && (cmp(r.lo, max) > 0 || (cmp(r.lo, max) === 0 && !(r.loInc && p.max_inclusive)));
  if (above) return { outcome: "fail", reason: "above_max", value };
  return { outcome: "not_evaluated", reason: "straddles_limit", value };
}

/** Any failure fails; anything undecided or a required parameter without a result leaves it incomplete; otherwise it passes. */
export function inspectionOutcomeOf(parameters: readonly Pick<Parameter, "id" | "required">[], outcomes: ReadonlyMap<string, ResultOutcome>): InspectionOutcome {
  if (!parameters.length) return "incomplete";
  const given = parameters.filter((p) => outcomes.has(p.id)).map((p) => outcomes.get(p.id));
  if (given.includes("fail")) return "fail";
  if (given.includes("not_evaluated")) return "incomplete";
  if (parameters.some((p) => p.required && !outcomes.has(p.id))) return "incomplete";
  return "pass";
}

/** How a parameter's limits print: `99.5 to 100.5 %`, `>= 99.5 %`, `Complies`, or `Report` when it is only reported. */
export function limitText(p: Parameter): string {
  if (p.kind === "text") return p.accepted_values.length ? p.accepted_values.join(" / ") : "Report";
  const lo = tryDec(p.min_value);
  const hi = tryDec(p.max_value);
  if (!lo && !hi) return "Report";
  const unit = p.unit ? ` ${p.unit}` : "";
  if (lo && hi && p.min_inclusive && p.max_inclusive) return `${toPlain(lo)} to ${toPlain(hi)}${unit}`;
  const parts: string[] = [];
  if (lo) parts.push(`${p.min_inclusive ? ">=" : ">"} ${toPlain(lo)}`);
  if (hi) parts.push(`${p.max_inclusive ? "<=" : "<"} ${toPlain(hi)}`);
  return parts.join(" and ") + unit;
}
