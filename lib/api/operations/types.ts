/**
 * Home and work (group C) types: operations home (HOM-01/02), activity (HOM-03), my tasks (TSK-01/02),
 * notifications page, deadlines calendar (CAL-01) and playbooks (TSK-03/04).
 * From the generated contract where the endpoint exists; hand-written only for `// MOCK:` endpoints.
 */
import type { QueryOf, Schema, Tone } from "@/lib/api/core";

/* ------------------------------------------------------------------ operations home (operations_summary) */
export type OperationsSummary = Schema<"OperationsSummary">;
export type CutoffClock = Schema<"CutoffClock">;
export type CutoffKind = Schema<"CutoffKind">;
export type AtRiskShipment = Schema<"AtRiskShipment">;
export type RiskLevel = Schema<"RiskLevel">;
export type PhaseCount = Schema<"PhaseCount">;
export type ShipmentPhase = Schema<"ShipmentPhase">;
export type ReceivablesSummary = Schema<"ReceivablesSummary">;
export type CurrencyAmount = Schema<"app__schemas__payments__CurrencyAmount">;
export type BucketTotal = Schema<"BucketTotal">;
export type AgeingBucket = Schema<"AgeingBucket">;
export type DocumentsSummary = Schema<"app__schemas__operations__DocumentsSummary">;
export type AutomationActivity = Schema<"AutomationActivity">;
export type ShipmentTracks = Schema<"ShipmentTracks">;
export type OperationsSummaryQuery = QueryOf<"/operations/summary">;

/* ------------------------------------------------------------------ activity (activity_feed) */
export type ActivityEvent = Schema<"EventRead">;
export type ActivityPage = Schema<"Page_EventRead_">;
export type ActivityQuery = QueryOf<"/activity">;
export type ActorType = Schema<"ActorType">;

/* ------------------------------------------------------------------ tasks (F0 tasks API; see api.ts) */
export type Task = Schema<"app__schemas__records__TaskRead">;
export type TaskPage = Schema<"Page_TaskRead_">;
export type TaskCreate = Schema<"TaskCreate">;
export type TaskUpdate = Schema<"TaskUpdate">;
export type TaskStatus = Schema<"TaskStatus">;
export type TaskPriority = Schema<"TaskPriority">;
export type TaskSource = Schema<"TaskSource">;
export type ChecklistItem = Schema<"app__schemas__records__ChecklistItemRead">;
export type ChecklistItemCreate = Schema<"ChecklistItemCreate">;
export type ChecklistItemUpdate = Schema<"ChecklistItemUpdate">;
export type TaskListQuery = QueryOf<"/tasks">;

/* ------------------------------------------------------------------ notifications (F0 notifications API) */
export type Notification = Schema<"NotificationRead">;
export type NotificationPage = Schema<"NotificationPage">;
export type NotificationKind = Schema<"NotificationKind">;
export type ReadAllResult = Schema<"ReadAllResult">;
export type NotificationListQuery = QueryOf<"/notifications">;

/* ------------------------------------------------------------------ deadlines calendar (CAL-01) */
export type CalendarEventKind = Schema<"CalendarEventKind">;
export type CalendarEvent = Schema<"CalendarEvent">;
export type CalendarRange = Schema<"CalendarRange">;

export interface CalendarQuery {
  /** Inclusive, ISO date-time. */
  from: string;
  /** Exclusive, ISO date-time. */
  to: string;
  kinds?: CalendarEventKind[];
}

/* ------------------------------------------------------------------ playbooks (TSK-03/04) */
/** The shipment date a playbook step counts from. */
export type PlaybookAnchor = Schema<"PlaybookAnchor">;
/** Step: `offset_days` is relative to the anchor (-7 = a week before); `at_hour` is the workspace-zone hour; `assignee` null = unassigned, "owner" = the shipment's owner, or a member id. */
export type PlaybookStep = Schema<"PlaybookStepRead">;
export type Playbook = Schema<"PlaybookRead">;
export type PlaybookCreate = Schema<"PlaybookCreate">;
export type PlaybookUpdate = Schema<"PlaybookUpdate">;
export type PlaybookApplyResult = Schema<"PlaybookApplyResult">;

/** Shipment dates a playbook resolves against (null = not known yet). */
export type ShipmentDates = Partial<Record<PlaybookAnchor, string | null>>;

/** What TSK-04 needs from a shipment to preview a playbook. */
export interface ShipmentPlan {
  id: string;
  ref: string;
  owner_user_id: string | null;
  dates: ShipmentDates;
}

/** One task a playbook would create, before it is applied (TSK-04 preview). */
export interface PlannedTask {
  step_id: string;
  title: string;
  due_at: string | null;
  /** Why no due date: the anchor date isn't known yet. */
  unresolved_anchor: PlaybookAnchor | null;
  /** The due date is already past. */
  in_past: boolean;
  priority: TaskPriority;
  assignee_user_id: string | null;
  checklist: string[];
}

/* ------------------------------------------------------------------ view models (./logic.ts) */

export type DueBucket = "overdue" | "today" | "tomorrow" | "this_week" | "later" | "no_date";

export interface TaskGroup<K extends string = string> {
  key: K;
  tasks: Task[];
}

export interface NotificationDay {
  /** YYYY-MM-DD in the workspace time zone. */
  day: string;
  items: Notification[];
}

export interface CutoffView extends CutoffClock {
  /** Live, from `at` and the clock (the server's `seconds_left` is as of `generated_at`). */
  msLeft: number;
  tone: Tone;
  passed: boolean;
}

export interface MoneyLine {
  currency: string;
  /** Decimal string, or null when the role can't see amounts (`amounts_visible: false`). */
  amount: string | null;
  count: number;
}
