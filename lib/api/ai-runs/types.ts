/**
 * AI activity and runs (plan §6.6): every record's AI activity feed, the runs list (filters by desk, job,
 * outcome) and the run detail (provider calls and links). Served by `list_ai_runs`, `get_ai_run` and
 * `list_ai_activity` (backend #40). The backend sends no confidence, per-step evidence or raw inputs and outputs
 * (privacy), and `cost_usd` is null for roles that cannot see costs. `list_ai_activity` returns run summaries; the
 * feed lines (`ActivityEntry`) are derived from them in `activity.ts`.
 */
import type { components } from "@/lib/api/schema";
import type { AutomationKey, DeskKey } from "@/lib/api/autonomy/catalogue";

type S = components["schemas"];

/** `ai_runs.status`. */
export type AiRunStatus = "running" | "succeeded" | "needs_review" | "deferred" | "failed";
export type ModelTier = "decide" | "fast" | "frontier";
/** What came of a run, for people: the approval's fate, or what it did. */
export type RunOutcome = S["AIRunOutcome"];
/** A job: an automation, a desk planner, or a reader. */
export type RunJob = AutomationKey | `${DeskKey}_desk`;

export interface RunSubject {
  type: string;
  id: string;
  ref: string | null;
}

/** A run in the list (`AIRunSummaryRead`, with the string enums narrowed). */
export interface AiRun extends Omit<S["AIRunSummaryRead"], "job" | "desk" | "status" | "tier" | "subject"> {
  job: RunJob;
  desk: DeskKey | null;
  status: AiRunStatus;
  tier: ModelTier;
  subject: RunSubject | null;
}

/** One provider call (`LLMCallSummaryRead`). `cost_usd` is null when costs are hidden. */
export interface LlmCall extends Omit<S["LLMCallSummaryRead"], "purpose" | "status"> {
  purpose: "primary" | "fallback" | "second_opinion" | "repair" | "judge";
  status: "succeeded" | "failed" | "refused" | "invalid";
}

/** Where a run leads: its approval, desk case and documents, and how many audit entries it wrote. */
export type RunLinks = S["AIRunLinks"];

export interface AiRunDetail extends AiRun {
  calls: LlmCall[];
  links: RunLinks;
}

export interface AiRunPage {
  items: AiRun[];
  next_cursor: string | null;
}

export interface RunFilters {
  desk?: DeskKey | null;
  job?: RunJob | null;
  outcome?: RunOutcome | null;
  status?: AiRunStatus | null;
  mode?: "on" | "shadow" | null;
  subject_type?: string | null;
  subject_id?: string | null;
}

/** One line of a record's AI activity feed: what AI read, decided or proposed, and what happened. */
export interface ActivityEntry {
  id: string;
  at: string;
  kind: "read" | "checked" | "decided" | "proposed" | "drafted" | "acted";
  /** "Logistics desk", "Document check". */
  source: string;
  desk: DeskKey | null;
  job: RunJob;
  text: string;
  outcome: "pending" | "approved" | "edited" | "rejected" | "sent" | "undone" | null;
  run_id: string | null;
  approval_id: string | null;
}

export interface ActivityPage {
  items: ActivityEntry[];
  next_cursor: string | null;
}
