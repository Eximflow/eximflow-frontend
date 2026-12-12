/**
 * AI admin: skills and evals, AI switches (via lib/api/me) and the usage meter, all on contract operations.
 */
import type { Schema } from "@/lib/api/core/typed";

export type SkillRead = Schema<"SkillRead">;
export type SkillDetail = Schema<"SkillDetail">;
export type SkillCreate = Schema<"SkillCreate">;
export type SkillVersionCreate = Schema<"SkillVersionCreate">;
export type SkillVersionRead = Schema<"SkillVersionRead">;
export type SkillExample = Schema<"SkillExample">;
export type SkillStatus = Schema<"SkillStatus">;
export type SkillEvalStatus = Schema<"SkillEvalStatus">;
export type AiFeatureRead = Schema<"AIFeatureRead">;
export type AiFeaturesRead = Schema<"AIFeaturesRead">;

/** `SkillVersionRead.eval_result` (backend `EvalResult`; typed as a free object in the contract). */
export interface EvalResult {
  suite: string;
  content_hash: string;
  passed: boolean;
  /** 0..1 */
  score: number;
  cases: { name: string; passed: boolean; detail: string }[];
}

/** Where a version stands against its eval gate (ADR 0062). */
export type VersionGate = "active" | "ready" | "needs_eval" | "failed" | "stale" | "retired";

/* ---------------------------------------------------------------- usage (contract: get_ai_usage, set_ai_usage_behaviour) */

/** The nine meters (ADR 0210 §9). */
export type UsageMeter = Schema<"Meter">;
export type UsageUnit = Schema<"MeterUnit">;
/** What happens at 100% of an allowance. */
export type AllowanceBehaviour = Schema<"AllowanceBehaviour">;
export type AllowanceStatus = Schema<"AllowanceStatus">;
export type UsageMeterRead = Schema<"AIUsageMeterRead">;
export type UsageRead = Schema<"AIUsageRead">;

/** One meter's behaviour change: `PUT /ai/usage/allowances/{meter}` with `{behaviour}` (that meter only). */
export interface UsageSettingsUpdate {
  meter: UsageMeter;
  behaviour: AllowanceBehaviour;
}

/** One meter as the usage page shows it. */
export interface MeterView {
  meter: UsageMeter;
  unit: UsageUnit;
  /** Used so far this period (decimal string; voice minutes in tenths, the rest whole). */
  quantity: string;
  /** Included in the plan; null = unlimited. */
  allowance: string | null;
  /** Percentage of the allowance used, null when unlimited. */
  pct: string | null;
  tone: "neutral" | "warn" | "block";
  /** Counts each record once a month (record_month, container_month). */
  distinct: boolean;
  /** Units beyond the allowance (billed as overage when behaviour = continue). */
  overage: string;
  behaviour: AllowanceBehaviour;
  /** True when this meter reached 100% and its behaviour is `pause`. */
  paused: boolean;
}
