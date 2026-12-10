/**
 * Autonomy, earned autonomy, shadow mode and accuracy (plan §6.7–6.8, ADR 0026, ADR 0210 §5–6).
 *
 * Every type here comes from openapi.json: policies, suggestions, readiness (`AutomationReadinessRead`),
 * accuracy and shadow samples (with their review fields) and the workspace AI settings.
 */
import type { Schema } from "@/lib/api/core/typed";
import type { RejectReasonCode } from "./catalogue";

export type PolicyRead = Schema<"PolicyRead">;
export type PolicyWrite = Schema<"PolicyWrite">;
export type PolicyConditions = Schema<"PolicyConditions">;
export type PolicyStats = Schema<"PolicyStats">;
export type AutonomySuggestion = Schema<"AutonomySuggestionRead">;
export type LevelSuggestion = Schema<"LevelSuggestionRead">;

/** Why a policy was lowered without a person asking (backend `DemotionReason`). */
export type DemotionReason = "critical_error" | "scan_blocked" | "gate_reset";

/** Policy rows carry `demoted_at`, `demoted_reason` and `max_auto_per_day` from the API (backend #30). */
export type Policy = PolicyRead;

/* ------------------------------------------------------------------ readiness (AI-13) */

/** One rate with its sample size and Wilson interval (decimal strings). */
export type MeasuredRate = Schema<"MeasuredRate">;
/** What a gate measured for one action × recipient class in this workspace (last 90 days). */
export type GateEvidence = Schema<"GateEvidenceRead">;
export type ReadinessExample = Schema<"ReadinessExampleRead">;
/** `GET /automations/{key}/readiness` row, per action × recipient class. */
export type ReadinessRow = Schema<"ReadinessRowRead">;
export type AutomationReadiness = Schema<"AutomationReadinessRead">;

/* ------------------------------------------------------------------ accuracy and shadow mode (AI-12) */

/** `GET /ai/accuracy`: the window (`date_from`–`date_to`) and the 7 shadow-mode jobs the backend measures. */
export type AccuracyRead = Schema<"AccuracyRead">;
export type AccuracyJobRead = Schema<"AccuracyJobRead">;
/** A measured rate: `successes` of `n`, with its Wilson interval (numbers from 0 to 1; `value` is null when n = 0). */
export type RateRead = Schema<"RateRead">;
export type VerdictCounts = Schema<"VerdictCounts">;
export type ShadowMatchRead = Schema<"ShadowMatchRead">;
/** A job the backend measures in shadow mode (`document_reading`, `follow_ups`, …). */
export type JobKey = Schema<"ShadowJob">;
export type ShadowVerdict = Schema<"Verdict">;
/** The verdict filter of `GET /ai/accuracy/{job}/samples`: a verdict, or `pending` (not compared yet). */
export type VerdictFilter = ShadowVerdict | "pending";

/** One shadow run; `reviewed`, `review_note`, `reviewed_at` and `reviewed_by` say whether a person has looked at it. */
export type ShadowSample = Schema<"ShadowSampleRead">;
export type SampleReviewCreate = Schema<"SampleReviewCreate">;

/** `GET /ai/accuracy/{job}/samples`: one page, newest first. */
export interface ShadowSamplePage {
  items: ShadowSample[];
  next_cursor?: string | null;
}

export interface SampleFilters {
  verdict?: VerdictFilter;
  /** Only samples with a critical error. */
  critical?: boolean;
  /** true: only samples a reviewer has noted; false: only the ones not reviewed yet. */
  reviewed?: boolean;
}

/* ------------------------------------------------------------------ workspace AI settings */

/** `GET|PUT /ai/settings` (ADR 0210 §5.2–5.3). */
export type AiWorkspaceSettings = Schema<"AIWorkspaceSettingsRead">;
export type AiWorkspaceSettingsUpdate = Schema<"AIWorkspaceSettingsUpdate">;

/** `POST /outbox/{id}/report-wrong` — "this was wrong" on an automatic item. */
export interface ReportWrongInput {
  reason_code: RejectReasonCode;
  note?: string | null;
}

export interface ReportWrongResult {
  outbox_item_id: string;
  /** The policy was lowered to always ask (critical codes). */
  demoted: boolean;
  policy_id: string | null;
}
