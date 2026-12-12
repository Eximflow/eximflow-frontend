/**
 * Desks (plan §6.5, ADR 0210 §4): role-shaped AI workers that plan over a record and its linked records for weeks.
 * Every operation is on the contract and mapped in `http.ts`, except desk planner accuracy (mock-only, no endpoint):
 *
 *   GET  /desks · GET /desks/{desk}/turns                    list_desks · list_desk_turns
 *   PUT  /ai/features/{desk}_desk  {mode}                    set_ai_feature (off | shadow | on)
 *   GET  /desk-cases … pause · resume · wake                 the case operations
 *   GET  /shipments/{id}/next-steps · /invoices/{id}/next-steps · /orders/requirements/{id}/next-steps
 */
import type { ActionType, AutomationKey, DeskKey, FeatureMode } from "@/lib/api/autonomy/catalogue";
import type { MeasuredRate } from "@/lib/api/autonomy/types";

export type { DeskKey, FeatureMode };

/** A plan step's state, as the desk page shows it: done · waiting for you · scheduled · in progress · blocked · open. */
export type OpenItemState = "done" | "waiting_for_you" | "scheduled" | "in_progress" | "blocked" | "open";

/** What the desk can do about an item (ADR 0210 §4.2 candidates). */
export type CandidateKind = "start_job" | "submit_command" | "propose_approval" | "ask_person" | "wait";

export interface OpenItem {
  id: string;
  /** Stable rule code: "bl_draft_missing", "invoice_overdue". */
  code: string;
  /** "BL draft not received; docs cut-off in 30 h". */
  title: string;
  state: OpenItemState;
  due_at: string | null;
  /** Item ids that must be done first. */
  depends_on: string[];
  /** Set while the item waits on a person's approval. */
  approval_id: string | null;
  task_id: string | null;
  /** When the desk will act next on it (scheduled items). */
  scheduled_for: string | null;
  done_at: string | null;
  /** The next thing the desk would do. */
  next_action: { kind: CandidateKind; label: string } | null;
  /** Attribution once done: "Proposed by Logistics desk · approved by Priya". */
  proposed_by_desk: boolean;
  decided_by_name: string | null;
  // --- #367 waiting on the bank
  /** Who the item waits on, as the server names it ("bank"); absent on most items. */
  waiting_on?: string | null;
  // --- end #367
}

export type DeskCaseStatus = "active" | "paused" | "closed";

export interface CaseLink {
  subject_type: string;
  subject_id: string;
  /** Null when the caller can't read that kind of record (the link is still listed). */
  ref: string | null;
  label?: string | null;
  /** "sales_order", "letter_of_credit", "booking". */
  role: string;
}

export interface DeskCase {
  id: string;
  desk: DeskKey;
  subject_type: string;
  subject_id: string;
  /** "EXP-0418" */
  subject_ref: string;
  /** "Cumin seeds to Demo Noor Foodstuff Trading, Jebel Ali" */
  subject_label: string;
  status: DeskCaseStatus;
  open_items: OpenItem[];
  links: CaseLink[];
  next_wake_at: string | null;
  /** Per case per month, USD, decimal strings. */
  budget_usd_month: string;
  spent_usd_month: string;
  /** At most 12 per case per day. */
  turns_today: number;
  /** The daily cap (12 today); absent in mock data. */
  turns_per_day?: number;
  last_turn_at: string | null;
  paused_at: string | null;
  paused_by_name: string | null;
  created_at: string;
  updated_at: string;
  version: number;
}

export interface DeskCasePage {
  items: DeskCase[];
  next_cursor: string | null;
}

export type TurnStatus = "completed" | "stale" | "deferred" | "failed" | "skipped" | "needs_review";
export type TurnResult = "proposed" | "submitted" | "started" | "asked" | "waited" | "refused" | "dry_run";

export interface TurnSelection {
  candidate_id: string;
  kind: CandidateKind;
  label: string;
  reason_code: string;
  defer_until: string | null;
  result: TurnResult;
  approval_id: string | null;
}

export interface DeskTurn {
  id: string;
  case_id: string;
  desk: DeskKey;
  subject_ref: string;
  trigger: { kind: "event" | "timer" | "person"; label: string };
  status: TurnStatus;
  mode: Exclude<FeatureMode, "off">;
  started_at: string;
  finished_at: string | null;
  items_count: number;
  selections: TurnSelection[];
  /** The selector's note (≤ 500 chars), when a model chose. */
  note: string | null;
  /** False when each item had one candidate (no model call) or the case was over budget. */
  used_model: boolean;
  ai_run_id: string | null;
  cost_usd: string;
}

export interface DeskTurnPage {
  items: DeskTurn[];
  next_cursor: string | null;
}

export interface DeskRead {
  key: DeskKey;
  name: string;
  feature_key: `${DeskKey}_desk`;
  /** False while the desk isn't built: it reads "off" whatever its switch says, so it can't be switched. */
  available: boolean;
  mode: FeatureMode;
  /** Why it's in this mode ("Off for this workspace"). */
  mode_label: string;
  open_cases: number;
  paused_cases: number;
  waiting_for_you: number;
  scheduled: number;
  in_progress: number;
  done_7d: number;
  cases_over_budget: number;
  spent_usd_month: string;
  last_turn_at: string | null;
  /** From shadow mode and approvals. */
  accuracy: MeasuredRate | null;
  jobs: AutomationKey[];
  action_types: ActionType[];
}

export interface DeskCaseFilters {
  desk?: DeskKey | null;
  status?: DeskCaseStatus | null;
  subject_type?: string | null;
  subject_id?: string | null;
}

/** The deterministic "Next steps" on a record (AI-10): also the manual twin with the desk off. */
export interface NextSteps {
  subject_type: string;
  subject_id: string;
  items: (OpenItem & { desk: DeskKey })[];
  /** Whether a desk is planning over it (false: the list is the manual checklist). */
  ai_planning: boolean;
  generated_at: string;
}

/* ------------------------------------------------------------------ desk accuracy (mock-only) */

/**
 * The backend measures 7 shadow-mode jobs (`GET /ai/accuracy`, generated types in `lib/api/autonomy`); it has no
 * numbers for desk planners. The desk page's accuracy card keeps this mock-only shape until it has.
 */
export type DeskVerdict = "match" | "partial" | "miss" | "false_positive" | "no_human_action";
export type DeskAccuracyMetric = "approve_as_is" | "shadow_match" | "precision_blocking" | "field_accuracy" | "coverage";
/** A desk's job is an automation or the desk planner. */
export type DeskJobKey = Exclude<AutomationKey, "external_agents"> | `${DeskKey}_desk`;

export interface JobAccuracy {
  job: DeskJobKey;
  job_label: string;
  mode: FeatureMode;
  metrics: Partial<Record<DeskAccuracyMetric, MeasuredRate>>;
  verdicts: Partial<Record<DeskVerdict, number>>;
  critical_errors: number;
  last_critical_at: string | null;
  shadow_started_at: string | null;
  shadow_ends_at: string | null;
  /** Points for the trend line: one per day, oldest first. */
  trend: { day: string; value: string | null; n: number }[];
}

export interface DeskAccuracyOverview {
  window_days: number;
  as_of: string;
  jobs: JobAccuracy[];
}
