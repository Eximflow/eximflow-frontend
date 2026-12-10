import type {
  ActivityPage,
  ActivityQuery,
  CalendarQuery,
  CalendarRange,
  ChecklistItemCreate,
  ChecklistItemUpdate,
  NotificationListQuery,
  NotificationPage,
  Notification,
  OperationsSummary,
  OperationsSummaryQuery,
  Playbook,
  PlaybookApplyResult,
  PlaybookCreate,
  PlaybookUpdate,
  ReadAllResult,
  ShipmentPlan,
  Task,
  TaskCreate,
  TaskListQuery,
  TaskPage,
  TaskUpdate,
} from "./types";

export interface CreateOpts {
  idempotencyKey?: string;
}

/** Operations home, activity, deadlines calendar and playbooks (group C). Screens use ./hooks.ts. */
export interface OperationsApi {
  /** `GET /operations/summary` (operations_summary): HOM-01/02. */
  summary(q?: OperationsSummaryQuery, signal?: AbortSignal): Promise<OperationsSummary>;
  /** `GET /activity` (activity_feed): HOM-01 recent activity, HOM-03 activity page. */
  activity(q?: ActivityQuery, signal?: AbortSignal): Promise<ActivityPage>;
  /** CAL-01: `list_calendar_events` (`GET /calendar`). */
  calendar(q: CalendarQuery, signal?: AbortSignal): Promise<CalendarRange>;
  /** TSK-03. MOCK: `GET /playbooks`. */
  listPlaybooks(q?: { include_archived?: boolean }, signal?: AbortSignal): Promise<{ items: Playbook[] }>;
  /** TSK-03. MOCK: `POST /playbooks`. */
  createPlaybook(body: PlaybookCreate, opts?: CreateOpts): Promise<Playbook>;
  /** TSK-03. MOCK: `PATCH /playbooks/{id}` with If-Match. */
  updatePlaybook(id: string, body: PlaybookUpdate, ifMatch: string): Promise<Playbook>;
  /** TSK-03. MOCK: `DELETE /playbooks/{id}` with If-Match (archive). */
  archivePlaybook(id: string, ifMatch: string): Promise<void>;
  /** TSK-04 preview: a shipment's reference, owner and the dates playbook steps count from (`GET /shipments/{id}`). */
  shipmentPlan(shipmentId: string, signal?: AbortSignal): Promise<ShipmentPlan>;
  /** TSK-04. MOCK: `POST /shipments/{id}/playbooks/{pid}/apply`. */
  applyPlaybook(shipmentId: string, playbookId: string, opts?: CreateOpts): Promise<PlaybookApplyResult>;
}

// The `/tasks` contract F0's lib/api/tasks also calls (record TasksPanel); this interface adds TSK-01's cross-record lists.
/** Tasks on any record (TSK-01, TSK-02; SHP-03k uses the same endpoints). */
export interface TasksApi {
  /** `GET /tasks` (list_tasks). */
  list(q?: TaskListQuery, signal?: AbortSignal): Promise<TaskPage>;
  /** `GET /tasks/{id}` (get_task). */
  get(id: string, signal?: AbortSignal): Promise<Task>;
  /** `POST /tasks` (create_task). */
  create(body: TaskCreate, opts?: CreateOpts): Promise<Task>;
  /** `PATCH /tasks/{id}` (update_task) with If-Match. */
  update(id: string, body: TaskUpdate, ifMatch: string): Promise<Task>;
  /** `DELETE /tasks/{id}` (archive_task) with If-Match. */
  archive(id: string, ifMatch: string): Promise<void>;
  /** `POST /tasks/{id}/restore` (restore_task). */
  restore(id: string): Promise<Task>;
  /** `POST /tasks/{id}/checklist-items` (add_checklist_item) with If-Match. */
  addItem(id: string, body: ChecklistItemCreate, ifMatch: string): Promise<Task>;
  /** `PATCH /tasks/{id}/checklist-items/{item}` (update_checklist_item) with If-Match. */
  updateItem(id: string, itemId: string, body: ChecklistItemUpdate, ifMatch: string): Promise<Task>;
  /** `DELETE /tasks/{id}/checklist-items/{item}` (remove_checklist_item) with If-Match. */
  removeItem(id: string, itemId: string, ifMatch: string): Promise<Task>;
}

// F0 shell's lib/api/notifications serves the bell (flat first page, useOp); this interface adds the page's infinite list.
/** Notifications for me (the Home › Notifications page; the bell drawer SH-05 is F0 shell's). */
export interface NotificationsApi {
  /** `GET /notifications?unread=` (list_notifications). */
  list(q?: NotificationListQuery, signal?: AbortSignal): Promise<NotificationPage>;
  /** `POST /notifications/{id}/read` (mark_notification_read). */
  markRead(id: string): Promise<Notification>;
  /** `POST /notifications/read-all` (mark_all_notifications_read). */
  markAllRead(): Promise<ReadAllResult>;
}
