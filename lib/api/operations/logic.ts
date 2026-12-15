/**
 * Pure Home and work logic: operations home tiles, my-tasks grouping and transitions (mirroring
 * app/services/task_service.py), notifications by day, activity filters, the deadlines calendar and playbook
 * due-date planning. Labels are message keys or server copy; nothing here formats for display.
 */
import type { SubjectType, Tone } from "@/lib/api/core";
import { decAdd, decCmp } from "./decimal";
import type {
  ActivityEvent,
  AtRiskShipment,
  CalendarEvent,
  CalendarEventKind,
  CutoffClock,
  CutoffView,
  DueBucket,
  MoneyLine,
  Notification,
  NotificationDay,
  PlannedTask,
  PlaybookStep,
  ReceivablesSummary,
  ShipmentDates,
  Task,
  TaskGroup,
  TaskListQuery,
  TaskPriority,
  TaskStatus,
  TaskUpdate,
} from "./types";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/* ------------------------------------------------------------------ dates in a time zone */

/** YYYY-MM-DD of an instant in a time zone. */
export function dayIn(at: string | number | Date, timeZone: string): string {
  const d = new Date(at);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Whole days from `fromDay` to `toDay` (both YYYY-MM-DD). */
export function daysBetween(fromDay: string, toDay: string): number {
  return Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / DAY);
}

/** Monday-based ISO weekday (1 = Monday … 7 = Sunday) of a YYYY-MM-DD. */
function isoWeekday(day: string): number {
  const w = new Date(`${day}T00:00:00Z`).getUTCDay();
  return w === 0 ? 7 : w;
}

/** The UTC instant of a wall-clock time (`day` at `hour`:00) in a time zone. */
export function zonedInstant(day: string, hour: number, timeZone: string): string {
  // Start from the UTC guess and correct by the zone's offset at that moment (two passes cover DST edges).
  let guess = Date.parse(`${day}T${String(hour).padStart(2, "0")}:00:00Z`);
  for (let i = 0; i < 2; i++) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(guess));
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    const shown = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
    const wanted = Date.parse(`${day}T${String(hour).padStart(2, "0")}:00:00Z`);
    guess += wanted - shown;
  }
  return new Date(guess).toISOString();
}

/* ------------------------------------------------------------------ operations home (HOM-01/02) */

/** A cut-off's tone by time left: < 24 h block, < 72 h warn, else neutral; passed = block. */
export function cutoffTone(msLeft: number): Tone {
  if (msLeft < DAY) return "block";
  if (msLeft < 3 * DAY) return "warn";
  return "neutral";
}

/** Cut-offs with a live countdown (from `at`, not the server's `seconds_left`), soonest first. */
export function cutoffViews(list: readonly CutoffClock[], now = Date.now()): CutoffView[] {
  return [...list]
    .map((c) => {
      const msLeft = Date.parse(c.at) - now;
      return { ...c, msLeft, passed: msLeft <= 0, tone: msLeft <= 0 ? ("block" as Tone) : cutoffTone(msLeft) };
    })
    .sort((a, b) => a.at.localeCompare(b.at));
}

/** The next hard cut-off still ahead (the hero countdown), or null. */
export function nextCutoff(list: readonly CutoffClock[], now = Date.now()): CutoffView | null {
  return cutoffViews(list, now).find((c) => !c.passed) ?? null;
}

const RISK_RANK: Record<AtRiskShipment["risk_level"], number> = { blocking: 0, watch: 1, on_track: 2 };

export const RISK_TONE: Record<AtRiskShipment["risk_level"], Tone> = { blocking: "block", watch: "warn", on_track: "ok" };

/** Blocking first, then watch; within a level the earliest ETD first (no ETD last). */
export function sortAtRisk(list: readonly AtRiskShipment[]): AtRiskShipment[] {
  return [...list].sort((a, b) => RISK_RANK[a.risk_level] - RISK_RANK[b.risk_level] || (a.etd ?? "9999").localeCompare(b.etd ?? "9999") || a.ref.localeCompare(b.ref));
}

/** Documents tile: share ready of everything tracked, as a whole percent (0 when nothing is tracked). */
export function documentsReadyPct(d: { ready: number; in_review: number; awaited: number; mismatches: number }): number {
  const total = d.ready + d.in_review + d.awaited + d.mismatches;
  return total ? Math.round((d.ready / total) * 100) : 0;
}

/**
 * Receivables per currency, largest first. Never converts currencies (no FX on the client); a role without
 * finance access gets `amount: null` lines and only counts (backend ADR 0044).
 */
export function moneyLines(list: readonly { currency: string; amount: string | null; count: number }[] | undefined): MoneyLine[] {
  const by = new Map<string, MoneyLine>();
  for (const x of list ?? []) {
    const prev = by.get(x.currency);
    const amount = prev ? (prev.amount === null || x.amount === null ? null : decAdd(prev.amount, x.amount)) : x.amount;
    by.set(x.currency, { currency: x.currency, amount, count: (prev?.count ?? 0) + x.count });
  }
  return [...by.values()].sort((a, b) => (a.amount && b.amount ? decCmp(b.amount, a.amount) : b.count - a.count) || a.currency.localeCompare(b.currency));
}

/** Ageing buckets summed per bucket for one currency (or all currencies' counts when amounts are hidden). */
export function ageingFor(r: ReceivablesSummary, currency: string): { bucket: string; label: string; amount: string | null; count: number }[] {
  return (r.ageing ?? []).filter((b) => b.currency === currency).map((b) => ({ bucket: b.bucket, label: b.label, amount: b.amount, count: b.count }));
}

/** The receivables tile state: not available (module off), hidden amounts, or amounts. */
export function receivablesState(r: ReceivablesSummary): "unavailable" | "counts_only" | "amounts" {
  if (!r.available) return "unavailable";
  return r.amounts_visible ? "amounts" : "counts_only";
}

/* ------------------------------------------------------------------ record links */

const RECORD_ROUTE: Partial<Record<SubjectType, (id: string) => string>> = {
  party: (id) => `/parties/${id}`,
  product: (id) => `/products/${id}`,
  requirement: (id) => `/sales/enquiries/${id}`,
  quotation: (id) => `/sales/quotations/${id}`,
  sales_order: (id) => `/sales/orders/${id}`,
  purchase_order: (id) => `/purchasing/orders/${id}`,
  shipment: (id) => `/shipments/${id}`,
  document: (id) => `/documents/${id}`,
  bank_submission: (id) => `/bank-submissions/${id}`,
  bank_guarantee: (id) => `/guarantees/${id}`,
  letter_of_credit: (id) => `/letters-of-credit/${id}`,
  invoice: (id) => `/payments/invoices/${id}`,
  price_list: (id) => `/price-lists/${id}`,
  message_thread: (id) => `/inbox?thread=${id}`,
  task: (id) => `/tasks?task=${id}`,
};

/** Where a record opens (SCREEN_INVENTORY routes), or null for kinds without a page. */
export function recordHref(type: string | null | undefined, id: string | null | undefined): string | null {
  if (!type || !id) return null;
  return RECORD_ROUTE[type as SubjectType]?.(encodeURIComponent(id)) ?? null;
}

/* ------------------------------------------------------------------ tasks (TSK-01/02) */

export const CLOSED_STATUSES: readonly TaskStatus[] = ["done", "cancelled"];
export const OPEN_STATUSES: readonly TaskStatus[] = ["open", "in_progress", "waiting_external", "blocked"];
/** Board columns in work order (TSK-01 board by status). */
export const TASK_BOARD: readonly TaskStatus[] = ["open", "in_progress", "waiting_external", "blocked", "done"];
export const PRIORITY_RANK: Record<TaskPriority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
export const PRIORITY_TONE: Record<TaskPriority, Tone> = { urgent: "block", high: "warn", normal: "neutral", low: "neutral" };
export const DUE_BUCKETS: readonly DueBucket[] = ["overdue", "today", "tomorrow", "this_week", "later", "no_date"];

export function isClosed(status: TaskStatus): boolean {
  return CLOSED_STATUSES.includes(status);
}

/** Overdue = open with a due date in the past (the API sends `overdue`; this keeps it live between fetches). */
export function isOverdue(t: Pick<Task, "status" | "due_at">, now = Date.now()): boolean {
  return !isClosed(t.status) && !!t.due_at && Date.parse(t.due_at) < now;
}

/** Which due-date group a task falls in, by calendar day in the workspace time zone (weeks start Monday). */
export function dueBucket(t: Pick<Task, "status" | "due_at">, now = Date.now(), timeZone = "UTC"): DueBucket {
  if (!t.due_at) return "no_date";
  if (isOverdue(t, now)) return "overdue";
  const today = dayIn(now, timeZone);
  const due = dayIn(t.due_at, timeZone);
  const diff = daysBetween(today, due);
  if (diff <= 0) return "today";
  if (diff === 1) return "tomorrow";
  if (diff <= 7 - isoWeekday(today)) return "this_week";
  return "later";
}

/** Order inside a group: overdue/soonest due first, then priority, then title. */
export function compareTasks(a: Task, b: Task): number {
  return (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999") || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.title.localeCompare(b.title);
}

/** TSK-01 list grouped by due date (empty groups left out; closed tasks excluded). */
export function groupByDue(tasks: readonly Task[], now = Date.now(), timeZone = "UTC"): TaskGroup<DueBucket>[] {
  const groups = new Map<DueBucket, Task[]>(DUE_BUCKETS.map((b) => [b, []]));
  for (const t of tasks) if (!isClosed(t.status)) groups.get(dueBucket(t, now, timeZone))!.push(t);
  return DUE_BUCKETS.map((key) => ({ key, tasks: groups.get(key)!.sort(compareTasks) })).filter((g) => g.tasks.length);
}

/** TSK-01 board: one column per status (all columns kept, even empty). Cancelled tasks are left off the board. */
export function groupByStatus(tasks: readonly Task[]): TaskGroup<TaskStatus>[] {
  return TASK_BOARD.map((key) => ({ key, tasks: tasks.filter((t) => t.status === key).sort(compareTasks) }));
}

/** Tasks grouped by the record they belong to ("EXP-0418", "SO-26-0231"), records with the earliest due first. */
export function groupByRecord(tasks: readonly Task[]): TaskGroup[] {
  const by = new Map<string, Task[]>();
  for (const t of tasks) {
    const key = `${t.subject_type}:${t.subject_id}`;
    by.set(key, [...(by.get(key) ?? []), t]);
  }
  return [...by.entries()].map(([key, list]) => ({ key, tasks: list.sort(compareTasks) })).sort((a, b) => compareTasks(a.tasks[0], b.tasks[0]));
}

/** What a status change does to the rest of the task (task_service.update): closing stamps completed_at and clears the reminder. */
export function applyTaskUpdate(t: Task, patch: TaskUpdate, now = new Date().toISOString(), nowMs = Date.parse(now)): Task {
  const next: Task = { ...t };
  for (const [k, v] of Object.entries(patch) as [keyof TaskUpdate, unknown][]) {
    if (v === undefined) continue;
    (next as Record<string, unknown>)[k] = v;
  }
  if (patch.status && patch.status !== t.status) next.completed_at = isClosed(patch.status) ? now : null;
  if (isClosed(next.status)) next.remind_at = null;
  next.overdue = isOverdue(next, nowMs);
  return next;
}

/** Why a task change would be refused before calling the server, or null (task_service checks). */
export function taskUpdateRefusal(t: Pick<Task, "archived_at">, patch: TaskUpdate, now = Date.now()): "archived" | "remind_in_past" | "title_required" | null {
  if (t.archived_at) return "archived";
  if (patch.remind_at && Date.parse(patch.remind_at) <= now) return "remind_in_past";
  if (patch.title !== undefined && (patch.title === null || !patch.title.trim())) return "title_required";
  return null;
}

/** "Complete" toggles: done ↔ open (reopen). */
export function toggleDone(t: Pick<Task, "status">): TaskStatus {
  return t.status === "done" ? "open" : "done";
}

/** Checklist progress as 0..1 (null when there is no checklist). */
export function checklistProgress(t: Pick<Task, "checklist_done" | "checklist_total">): number | null {
  return t.checklist_total ? t.checklist_done / t.checklist_total : null;
}

/** The TSK-01 tabs as `GET /tasks` queries. "Team" is everyone's open tasks; "Overdue" is open and due before now. */
export type TaskScope = "mine" | "team" | "unassigned" | "overdue" | "done";

export function taskQuery(scope: TaskScope, now = new Date().toISOString(), completedScope: "mine" | "team" = "team"): TaskListQuery {
  switch (scope) {
    case "mine":
      return { assignee: "me", open: true };
    case "team":
      return { open: true };
    case "unassigned":
      return { assignee: "none", open: true };
    case "overdue":
      return { open: true, due_before: now };
    case "done":
      return completedScope === "mine" ? { assignee: "me", status: ["done"] } : { status: ["done"] };
  }
}

/** Whether a task belongs in a list made with `q` (for optimistic list updates and the mock adapter). */
export function matchesTaskQuery(t: Task, q: TaskListQuery, meId: string): boolean {
  if (!q.include_archived && t.archived_at) return false;
  if (q.assignee === "me" && t.assignee_user_id !== meId) return false;
  if (q.assignee === "none" && t.assignee_user_id) return false;
  if (q.assignee && q.assignee !== "me" && q.assignee !== "none" && t.assignee_user_id !== q.assignee) return false;
  if (q.status?.length && !q.status.includes(t.status)) return false;
  if (q.open && isClosed(t.status)) return false;
  if (q.due_before && (!t.due_at || t.due_at >= q.due_before)) return false;
  if (q.subject_type && t.subject_type !== q.subject_type) return false;
  if (q.subject_id && t.subject_id !== q.subject_id) return false;
  return true;
}

export interface BulkOutcome {
  ok: string[];
  failed: { id: string; error: unknown }[];
}

/** Split a bulk action's per-task results (TSK-01 bulk complete / reassign) for the "3 done, 1 failed" toast. */
export function bulkOutcome(results: readonly PromiseSettledResult<{ id: string }>[], ids: readonly string[]): BulkOutcome {
  const out: BulkOutcome = { ok: [], failed: [] };
  results.forEach((r, i) => (r.status === "fulfilled" ? out.ok.push(r.value.id) : out.failed.push({ id: ids[i], error: r.reason })));
  return out;
}

/* ------------------------------------------------------------------ notifications page */

/** Newest first, grouped by day in the workspace time zone. */
export function notificationsByDay(list: readonly Notification[], timeZone = "UTC"): NotificationDay[] {
  const by = new Map<string, Notification[]>();
  for (const n of [...list].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const d = dayIn(n.created_at, timeZone);
    by.set(d, [...(by.get(d) ?? []), n]);
  }
  return [...by.entries()].map(([day, items]) => ({ day, items }));
}

/** Partial: kinds the backend added later have no tone yet (their chip stays plain). */
export const NOTIFICATION_TONE: Partial<Record<Notification["kind"], Tone>> = {
  task_assigned: "info",
  task_reminder: "warn",
  mention: "info",
  approval_waiting: "warn",
  cutoff_near: "block",
  payment_overdue: "block",
  shipment_alert: "warn",
  export_ready: "ok",
};

export function notificationHref(n: Pick<Notification, "kind" | "subject_type" | "subject_id">): string | null {
  if (n.kind === "approval_waiting") return n.subject_id ? `/approvals?id=${encodeURIComponent(n.subject_id)}` : "/approvals";
  return recordHref(n.subject_type, n.subject_id);
}

/** After "mark read" on one: the page's unread count and the item, as the server will answer. */
export function markReadLocally<T extends { items: Notification[]; unread_count: number }>(page: T, id: string, now = new Date().toISOString()): T {
  let changed = 0;
  const items = page.items.map((n) => {
    if (n.id !== id || n.read_at) return n;
    changed += 1;
    return { ...n, read_at: now };
  });
  return { ...page, items, unread_count: Math.max(0, page.unread_count - changed) };
}

export function markAllReadLocally<T extends { items: Notification[]; unread_count: number }>(page: T, now = new Date().toISOString()): T {
  return { ...page, items: page.items.map((n) => (n.read_at ? n : { ...n, read_at: now })), unread_count: 0 };
}

/* ------------------------------------------------------------------ activity (HOM-03) */

export interface ActivityFilter {
  /** Record kinds (`subject_type`). */
  types?: string[];
  /** Actor ids; "ai" and "system" match by actor type. */
  people?: string[];
  /** Inclusive YYYY-MM-DD bounds in the workspace time zone. */
  from?: string | null;
  to?: string | null;
}

/**
 * HOM-03 filters. `GET /activity` filters by one record only, so the page filters loaded events by kind, person
 * and date on the client (documented gap: API_PLAN has no server-side person/date filter).
 */
export function filterActivity(list: readonly ActivityEvent[], f: ActivityFilter, timeZone = "UTC"): ActivityEvent[] {
  return list.filter((e) => {
    if (f.types?.length && !f.types.includes(e.subject_type)) return false;
    if (f.people?.length) {
      const who = e.actor_type === "human" ? e.actor_id : e.actor_type;
      if (!who || !f.people.includes(who)) return false;
    }
    if (f.from || f.to) {
      const d = dayIn(e.created_at, timeZone);
      if (f.from && d < f.from) return false;
      if (f.to && d > f.to) return false;
    }
    return true;
  });
}

/** Events by day (newest first) for the feed's day headers. */
export function activityByDay(list: readonly ActivityEvent[], timeZone = "UTC"): { day: string; items: ActivityEvent[] }[] {
  const by = new Map<string, ActivityEvent[]>();
  for (const e of [...list].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const d = dayIn(e.created_at, timeZone);
    by.set(d, [...(by.get(d) ?? []), e]);
  }
  return [...by.entries()].map(([day, items]) => ({ day, items }));
}

/** AI work in the feed carries the AI mark (plan §6.1). */
export function isAiEvent(e: Pick<ActivityEvent, "actor_type">): boolean {
  return e.actor_type === "ai";
}

/* ------------------------------------------------------------------ deadlines calendar (CAL-01) */

export const CALENDAR_TONE: Record<CalendarEventKind, Tone> = {
  cutoff: "block",
  etd: "info",
  eta: "info",
  guarantee_expiry: "warn",
  bank_maturity: "warn",
  lc_expiry: "block",
  lc_presentation: "warn",
  realisation_due: "warn",
  payment_due: "warn",
  licence_expiry: "warn",
  certificate_expiry: "warn",
  task_due: "neutral",
};

/** Month grid range for a day: Monday of the first week to the Sunday after the last, as [from, to) instants. */
export function monthRange(day: string, timeZone = "UTC", firstDay = 1): { from: string; to: string; days: string[] } {
  const first = `${day.slice(0, 7)}-01`;
  const start = addDaysTo(first, -((isoWeekday(first) - firstDay + 7) % 7));
  const [y, m] = first.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const end = addDaysTo(last, 7 - ((isoWeekday(last) - firstDay + 7) % 7));
  const days: string[] = [];
  for (let d = start; d < end; d = addDaysTo(d, 1)) days.push(d);
  return { from: zonedInstant(start, 0, timeZone), to: zonedInstant(end, 0, timeZone), days };
}

export function addDaysTo(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
}

/** Events by day; date-only events land on their own date, timed ones on the day in the shown time zone. */
export function eventsByDay(list: readonly CalendarEvent[], timeZone = "UTC"): Map<string, CalendarEvent[]> {
  const by = new Map<string, CalendarEvent[]>();
  for (const e of [...list].sort((a, b) => a.at.localeCompare(b.at))) {
    const d = e.all_day ? e.at.slice(0, 10) : dayIn(e.at, timeZone);
    by.set(d, [...(by.get(d) ?? []), e]);
  }
  return by;
}

/* ------------------------------------------------------------------ playbooks (TSK-03/04) */

/**
 * The tasks a playbook would create on a shipment (TSK-04 preview): each step's due date is its anchor date plus
 * `offset_days`, at `at_hour` in the workspace time zone. Steps whose anchor isn't known yet get no date.
 */
export function planPlaybook(
  steps: readonly PlaybookStep[],
  dates: ShipmentDates,
  ctx: { timeZone: string; ownerId: string | null; now?: number },
): PlannedTask[] {
  const now = ctx.now ?? Date.now();
  return steps.map((s) => {
    const anchor = dates[s.anchor];
    const assignee = s.assignee === "owner" ? ctx.ownerId : (s.assignee ?? null);
    const checklist = s.checklist ?? [];
    if (!anchor) return { step_id: s.id, title: s.title, due_at: null, unresolved_anchor: s.anchor, in_past: false, priority: s.priority, assignee_user_id: assignee, checklist };
    const day = addDaysTo(dayIn(anchor, ctx.timeZone), s.offset_days);
    const due = zonedInstant(day, s.at_hour, ctx.timeZone);
    return { step_id: s.id, title: s.title, due_at: due, unresolved_anchor: null, in_past: Date.parse(due) < now, priority: s.priority, assignee_user_id: assignee, checklist };
  });
}

/** Steps in time order around the anchors (for the playbook editor's timeline). */
const ANCHOR_ORDER: Record<PlaybookStep["anchor"], number> = { booking_confirmed: 0, si_cutoff: 1, vgm_cutoff: 2, cy_cutoff: 3, etd: 4, eta: 5, delivered: 6 };

export function sortSteps(steps: readonly PlaybookStep[]): PlaybookStep[] {
  return [...steps].sort((a, b) => ANCHOR_ORDER[a.anchor] - ANCHOR_ORDER[b.anchor] || a.offset_days - b.offset_days || a.at_hour - b.at_hour);
}

/** What makes a playbook step invalid before saving. */
export function stepIssues(s: Omit<PlaybookStep, "id">): ("title_required" | "offset_range" | "hour_range" | "checklist_too_long")[] {
  const out: ("title_required" | "offset_range" | "hour_range" | "checklist_too_long")[] = [];
  if (!s.title.trim()) out.push("title_required");
  if (!Number.isInteger(s.offset_days) || Math.abs(s.offset_days) > 365) out.push("offset_range");
  if (!Number.isInteger(s.at_hour) || s.at_hour < 0 || s.at_hour > 23) out.push("hour_range");
  if ((s.checklist?.length ?? 0) > 100) out.push("checklist_too_long");
  return out;
}

/** Hours until an instant (negative when past), for "in 3 h" style chips. */
export function hoursUntil(at: string, now = Date.now()): number {
  return (Date.parse(at) - now) / HOUR;
}

/**
 * The highest task version this tab's own successful writes produced, per task id (never reads: a version that only a refetch showed us may hold another user's change, and the write must still 412 on it). Writes are
 * sent with it so an older click-time version, or a rolled-back snapshot, can never lower the If-Match (#321).
 */
const seenVersions = new Map<string, number>();
export function noteTaskVersion(id: string, version: number): void {
  if (version > (seenVersions.get(id) ?? 0)) seenVersions.set(id, version);
}
export function highestTaskVersion(id: string, clicked = 0): number {
  return Math.max(clicked, seenVersions.get(id) ?? 0);
}
export function resetTaskVersions(): void {
  seenVersions.clear();
}
