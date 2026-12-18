/**
 * The autonomy interface (plan §6.7–6.8, AI-06 policies, AI-12 accuracy, AI-13 readiness): policy writes,
 * earned-autonomy proposals, gates, shadow-mode accuracy and the workspace's AI limits.
 */
import type { AutomationKey } from "./catalogue";
import type { CallOpts, PageOpts, WriteOpts } from "./shared";
import type {
  AccuracyRead,
  AiWorkspaceSettings,
  AiWorkspaceSettingsUpdate,
  AutomationReadiness,
  AutonomySuggestion,
  JobKey,
  Policy,
  SampleReviewCreate,
  PolicyWrite,
  SampleFilters,
  ShadowSample,
  ShadowSamplePage,
} from "./types";

export interface AutonomyApi {
  /** `PUT /automations/{key}/policy` (put_policy): set one exact policy's level, threshold and conditions. */
  setPolicy(key: AutomationKey, body: PolicyWrite, version?: number): Promise<Policy>;
  /** `GET /automations/suggestions` (list_autonomy_suggestions): earned-autonomy proposals, never applied on their own. */
  suggestions(opts?: CallOpts): Promise<AutonomySuggestion[]>;
  /** `GET /automations/{key}/readiness` (get_automation_readiness): gate progress and evidence per action × recipient class. */
  readiness(key: AutomationKey, opts?: CallOpts): Promise<AutomationReadiness>;
  /** `GET /ai/accuracy` (get_accuracy): per-job accuracy with intervals, shadow mode included. */
  accuracy(opts?: CallOpts): Promise<AccuracyRead>;
  /** `GET /ai/accuracy/{job}/samples` (list_accuracy_samples): what AI would have done next to what staff did. */
  samples(job: JobKey, filters?: SampleFilters, opts?: PageOpts): Promise<ShadowSamplePage>;
  /** `POST /ai/accuracy/samples/{id}/review` (review_accuracy_sample): a reviewer's note on a compared sample. */
  reviewSample(id: string, body: SampleReviewCreate): Promise<ShadowSample>;
  /** `GET /ai/settings` (get_ai_settings) */
  settings(opts?: CallOpts): Promise<AiWorkspaceSettings>;
  /** `PUT /ai/settings` (put_ai_settings; If-Match: the version you loaded). */
  saveSettings(body: AiWorkspaceSettingsUpdate, opts: WriteOpts): Promise<AiWorkspaceSettings>;
}
