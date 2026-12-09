/**
 * Autonomy gates (ADR 0210 §5.1): raising a level above "Always ask" needs measured evidence in this workspace.
 * `PUT /automations/{key}/policy` refuses with 409 `autonomy_gate_not_met` unless the gate passes; an action ×
 * recipient class with no gate can never be raised. Lowering is always allowed.
 */
import { gateFor, type ActionType, type AutonomyLevel, type Gate, type RecipientClass } from "../catalogue";
import { compareDecimal, isDecimal, ratioToPercent } from "./decimal";
import { isMoreAutonomous, policyViolation } from "./policy";
import type { GateEvidence } from "../types";

export type GateCheckKey = "samples" | "lower_bound" | "critical" | "golden";

export interface GateCheck {
  key: GateCheckKey;
  ok: boolean;
  /** Measured value, for "27/30 samples" or "lower bound 0.96 ≥ 0.95". */
  value: string | number | null;
  need: string | number;
}

export interface GateResult {
  gate: Gate | null;
  checks: GateCheck[];
  passes: boolean;
  /** Share of the sample target reached, 0..1, for a progress ring. */
  progress: number;
}

export function evaluateGate(gate: Gate | null, e: GateEvidence): GateResult {
  if (!gate) return { gate: null, checks: [], passes: false, progress: 0 };
  const checks: GateCheck[] = [
    { key: "samples", ok: e.samples >= gate.minSamples, value: e.samples, need: gate.minSamples },
    { key: "lower_bound", ok: e.lower_bound !== null && compareDecimal(e.lower_bound, gate.minLowerBound) >= 0, value: e.lower_bound, need: gate.minLowerBound },
    { key: "critical", ok: e.critical_errors === 0, value: e.critical_errors, need: 0 },
    { key: "golden", ok: e.golden_pass5 !== null && compareDecimal(e.golden_pass5, gate.minGolden) >= 0, value: e.golden_pass5, need: gate.minGolden },
  ];
  return { gate, checks, passes: checks.every((c) => c.ok), progress: Math.min(1, gate.minSamples ? e.samples / gate.minSamples : 1) };
}

export type RaiseRefusal = "never_automatic" | "sensitive_recipient" | "no_gate" | "above_gate" | "gate_not_met";

/**
 * Why `to` can't be set for this action × class (null when it can). Lowering, or staying, is always allowed.
 * `evidence` null means "not measured", which fails any gate.
 */
export function raiseRefusal(action: ActionType, recipientClass: RecipientClass, from: AutonomyLevel, to: AutonomyLevel, evidence: GateEvidence | null): RaiseRefusal | null {
  if (!isMoreAutonomous(to, from)) return null;
  const violation = policyViolation(action, recipientClass, to);
  if (violation) return violation;
  const gate = gateFor(action, recipientClass);
  if (!gate) return "no_gate";
  if (isMoreAutonomous(to, gate.maxLevel)) return "above_gate";
  if (!evidence || !evaluateGate(gate, evidence).passes) return "gate_not_met";
  return null;
}

/** The highest level a person may set now (always_ask when the gate isn't met). */
export function highestAllowed(action: ActionType, recipientClass: RecipientClass, evidence: GateEvidence | null): AutonomyLevel {
  for (const level of ["act_then_tell", "ask_if_unsure"] as const) {
    if (raiseRefusal(action, recipientClass, "always_ask", level, evidence) === null) return level;
  }
  return "always_ask";
}

/* ------------------------------------------------------------------ the 409's `details.missing` */

/** One unmet check of a refused raise, ready for a sentence ("Needs 38 more samples"). `raw` when it isn't a known line. */
export type MissingItem =
  | { kind: "samples"; more: number }
  | { kind: "lower_bound"; actual: number; need: number }
  | { kind: "critical_errors"; count: number }
  | { kind: "golden_not_run"; need: number }
  | { kind: "golden"; actual: number; need: number }
  | { kind: "max_auto_per_day"; actual: number; need: number }
  | { kind: "no_gate" }
  | { kind: "level_after_ask_if_unsure" }
  | { kind: "level_above" }
  | { kind: "raw"; text: string };

/** A ratio as a percent, with only as many decimals as keep the two sides of a comparison apart (94.6% < 95%, not 95% < 95%). */
const pcPair = (a: string, b: string): [number, number] => {
  for (const d of [0, 1, 2]) {
    const x = ratioToPercent(a, d) ?? Number.NaN;
    const y = ratioToPercent(b, d) ?? Number.NaN;
    if (x !== y || d === 2) return [x, y];
  }
  return [Number.NaN, Number.NaN];
};
const pc = (s: string) => ratioToPercent(s, 0) ?? Number.NaN;

/** `missing` lines the backend sends, e.g. `samples: 12 of 50`, `lower_bound: 0.8100 < 0.95` (app/core/autonomy_gates.py). */
export function parseMissing(line: string): MissingItem {
  let m: RegExpExecArray | null;
  if ((m = /^samples: (\d+) of (\d+)$/.exec(line))) return { kind: "samples", more: Math.max(0, Number(m[2]) - Number(m[1])) };
  if ((m = /^lower_bound: (\S+) < (\S+)$/.exec(line)) && isDecimal(m[1]) && isDecimal(m[2])) {
    const [actual, need] = pcPair(m[1], m[2]);
    return { kind: "lower_bound", actual, need };
  }
  if ((m = /^critical_errors: (\d+) /.exec(line))) return { kind: "critical_errors", count: Number(m[1]) };
  if ((m = /^golden_pass5: not run \(needs (\S+)\)$/.exec(line)) && isDecimal(m[1])) return { kind: "golden_not_run", need: pc(m[1]) };
  if ((m = /^golden_pass5: (\S+) < (\S+)$/.exec(line)) && isDecimal(m[1]) && isDecimal(m[2])) {
    const [actual, need] = pcPair(m[1], m[2]);
    return { kind: "golden", actual, need };
  }
  if ((m = /^max_auto_per_day: (\d+) above (\d+)$/.exec(line))) return { kind: "max_auto_per_day", actual: Number(m[1]), need: Number(m[2]) };
  if (line.startsWith("gate:")) return { kind: "no_gate" };
  if (line.startsWith("level:") && line.includes(" only after ")) return { kind: "level_after_ask_if_unsure" };
  if (line.startsWith("level:")) return { kind: "level_above" };
  return { kind: "raw", text: line };
}

/** The 409 `autonomy_gate_not_met` body's `details.missing` as items; empty when the refusal carried none. */
export function missingFrom(details: Record<string, unknown> | null | undefined): MissingItem[] {
  const list = details?.missing;
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string").map(parseMissing) : [];
}

/** What a gate still needs for this evidence, in the backend's `missing` wording (used by the mock). */
export function missingLines(result: GateResult): string[] {
  if (!result.gate) return ["gate: none for this action and recipient class"];
  const out: string[] = [];
  for (const c of result.checks) {
    if (c.ok) continue;
    if (c.key === "samples") out.push(`samples: ${c.value} of ${c.need}`);
    else if (c.key === "lower_bound") out.push(`lower_bound: ${c.value ?? "0"} < ${c.need}`);
    else if (c.key === "critical") out.push(`critical_errors: ${c.value} in the last 200`);
    else out.push(c.value === null ? `golden_pass5: not run (needs ${c.need})` : `golden_pass5: ${c.value} < ${c.need}`);
  }
  return out;
}
