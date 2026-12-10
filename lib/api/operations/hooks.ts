"use client";

/**
 * TanStack Query hooks for Home and work: operations home (HOM-01/02), activity (HOM-03), my tasks (TSK-01/02),
 * the notifications page, the deadlines calendar (CAL-01) and playbooks (TSK-03/04). Keys follow F0's `opKey`
 * convention so live updates refetch by domain (`["operations"]`, `["tasks"]`, `["notifications"]`, `["activity"]`).
 */
import { useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { callOp, etagFor, getApiMode, opKey } from "@/lib/api/core";
import { useMe } from "@/lib/api/me";
import { initialsOf } from "@/components/ui/primitives";
import { useCursorList } from "@/lib/api/core/pagination";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { MOCK_MEMBERS, mockSession } from "./mock-kit";
import { notificationsApi, operationsApi, tasksApi } from "./index";
import { applyTaskUpdate, bulkOutcome, highestTaskVersion, markAllReadLocally, markReadLocally, matchesTaskQuery, noteTaskVersion, toggleDone } from "./logic";
import type {
  ActivityEvent,
  ActivityPage,
  ActivityQuery,
  CalendarQuery,
  ChecklistItemUpdate,
  Notification,
  NotificationPage,
  OperationsSummaryQuery,
  PlaybookCreate,
  PlaybookUpdate,
  Task,
  TaskCreate,
  TaskListQuery,
  TaskPage,
  TaskUpdate,
} from "./types";

export const homeKeys = {
  summary: (q?: OperationsSummaryQuery) => opKey("operations_summary", { query: q }),
  activity: (q?: ActivityQuery) => [...opKey("activity_feed", { query: q }), "infinite"] as const,
  calendar: (q: CalendarQuery) => ["calendar", q.from, q.to, q.kinds ?? []] as const,
  playbooks: (includeArchived = false) => ["playbooks", "list", includeArchived] as const,
  tasks: (q?: TaskListQuery) => [...opKey("list_tasks", { query: q }), "infinite"] as const,
  taskLists: () => ["tasks", "list_tasks"] as const,
  task: (id: string) => opKey("get_task", { path: { task_id: id } }),
  notifications: (unread = false) => [...opKey("list_notifications", { query: { unread: unread || undefined } }), "infinite"] as const,
  notificationLists: () => ["notifications", "list_notifications"] as const,
};

/* ------------------------------------------------------------------ operations home and activity */

/** HOM-01/02. Live updates keep it fresh; it also refetches every minute so countdown tiles never drift. */
export function useOperationsSummary(q?: OperationsSummaryQuery) {
  return useQuery({ queryKey: homeKeys.summary(q), queryFn: ({ signal }) => operationsApi.summary(q, signal), refetchInterval: 60_000 });
}

/** HOM-03 (and the home "recent activity" block): newest first, more on scroll. */
export function useActivity(q: Omit<ActivityQuery, "cursor"> = {}, limit = 50) {
  return useCursorList<ActivityEvent, ActivityPage>({
    queryKey: homeKeys.activity(q),
    fetchPage: (cursor, signal) => operationsApi.activity({ ...q, cursor, limit }, signal),
  });
}

/** CAL-01: deadlines in a range (MOCK endpoint until the backend adds `GET /calendar`). */
export function useCalendar(q: CalendarQuery | null) {
  return useQuery({ queryKey: homeKeys.calendar(q ?? { from: "", to: "" }), queryFn: ({ signal }) => operationsApi.calendar(q!, signal), enabled: !!q, placeholderData: (prev) => prev });
}

/* ------------------------------------------------------------------ playbooks (TSK-03/04) */

export function usePlaybooks(includeArchived = false) {
  return useQuery({ queryKey: homeKeys.playbooks(includeArchived), queryFn: ({ signal }) => operationsApi.listPlaybooks({ include_archived: includeArchived }, signal) });
}

export function useCreatePlaybook() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: PlaybookCreate) => operationsApi.createPlaybook(body, { idempotencyKey: idem.key() }),
    onSuccess: () => {
      idem.reset();
      return qc.invalidateQueries({ queryKey: ["playbooks"] });
    },
  });
}

export function useUpdatePlaybook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version, body }: { id: string; version: number; body: PlaybookUpdate }) => operationsApi.updatePlaybook(id, body, etagFor(version)),
    onSettled: () => qc.invalidateQueries({ queryKey: ["playbooks"] }),
  });
}

export function useArchivePlaybook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) => operationsApi.archivePlaybook(id, etagFor(version)),
    onSettled: () => qc.invalidateQueries({ queryKey: ["playbooks"] }),
  });
}

/** TSK-04: the shipment's dates and owner, for the preview. */
export function useShipmentPlan(shipmentId: string | null) {
  return useQuery({ queryKey: ["operations", "shipment-plan", shipmentId ?? ""], queryFn: ({ signal }) => operationsApi.shipmentPlan(shipmentId!, signal), enabled: !!shipmentId, retry: false });
}

/** TSK-04: create the playbook's tasks on a shipment. */
export function useApplyPlaybook() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ shipmentId, playbookId }: { shipmentId: string; playbookId: string }) => operationsApi.applyPlaybook(shipmentId, playbookId, { idempotencyKey: idem.key() }),
    onSuccess: () => {
      idem.reset();
      return Promise.all([qc.invalidateQueries({ queryKey: ["tasks"] }), qc.invalidateQueries({ queryKey: ["calendar"] }), qc.invalidateQueries({ queryKey: ["operations"] })]);
    },
  });
}

/* ------------------------------------------------------------------ tasks (TSK-01/02) */

type TaskLists = InfiniteData<TaskPage, string | null>;
type Snapshot = [QueryKey, unknown][];

function queryOfKey(key: QueryKey): TaskListQuery {
  return ((key[2] as { query?: TaskListQuery } | undefined)?.query ?? {}) as TaskListQuery;
}

/**
 * Apply `fn` to a task in every cached task list and its detail; a task that no longer fits a list (completed in
 * "open" lists, reassigned out of "mine") leaves it. `fn` returning null removes it everywhere (archive).
 */
export function patchTaskEverywhere(qc: QueryClient, id: string, fn: (t: Task) => Task | null, meId = mockSession.meId): Snapshot {
  const snapshot: Snapshot = [...qc.getQueriesData({ queryKey: homeKeys.taskLists() }), [homeKeys.task(id), qc.getQueryData(homeKeys.task(id))]];
  for (const [key, data] of qc.getQueriesData<TaskLists>({ queryKey: homeKeys.taskLists() })) {
    if (!data?.pages) continue;
    const q = queryOfKey(key);
    qc.setQueryData<TaskLists>(key, {
      ...data,
      pages: data.pages.map((p) => ({
        ...p,
        items: p.items.flatMap((t) => {
          if (t.id !== id) return [t];
          const next = fn(t);
          return next && matchesTaskQuery(next, q, meId) ? [next] : [];
        }),
      })),
    });
  }
  const detail = qc.getQueryData<Task>(homeKeys.task(id));
  if (detail) {
    const next = fn(detail);
    if (next) qc.setQueryData(homeKeys.task(id), next);
  }
  return snapshot;
}

function restore(qc: QueryClient, snapshot: Snapshot | undefined) {
  snapshot?.forEach(([key, data]) => qc.setQueryData(key, data));
}

const refetchTaskViews = (qc: QueryClient) =>
  Promise.all([qc.invalidateQueries({ queryKey: ["tasks"] }), qc.invalidateQueries({ queryKey: ["operations"] }), qc.invalidateQueries({ queryKey: ["calendar"] }), qc.invalidateQueries({ queryKey: ["me", "nav-counts"] })]);

/* Checklist writes and task updates on one task run one after another (`scope`; the id is fixed per hook, so it is
 * shared by all tasks). Every write is sent with the highest version this tab has seen, and while other writes on the
 * task are still queued, a response only moves `version`: the optimistic ticks of the queued writes stay on screen. */
const CHECKLIST_SCOPE = { id: "task-writes" };
const CHECKLIST_KEY = ["task-writes"] as const;
const noted = (t: Task): Task => (noteTaskVersion(t.id, t.version), t);
const sendVersion = (id: string, clicked: number): string => etagFor(highestTaskVersion(id, clicked));
/** Other writes on this task are queued or running (the current one still counts while its callbacks run). */
function othersPending(qc: QueryClient, id: string): boolean {
  return qc.isMutating({ mutationKey: CHECKLIST_KEY, predicate: (m) => (m.state.variables as { id?: string } | undefined)?.id === id }) > 1;
}
function settleDetail(qc: QueryClient, t: Task): void {
  noteTaskVersion(t.id, t.version);
  const cached = qc.getQueryData<Task>(homeKeys.task(t.id));
  if (cached && othersPending(qc, t.id)) qc.setQueryData(homeKeys.task(t.id), { ...t, checklist: cached.checklist, checklist_done: cached.checklist_done, checklist_total: cached.checklist_total });
  else qc.setQueryData(homeKeys.task(t.id), t);
}

/** TSK-01 lists: `useTasks(taskQuery("mine"))`. */
export function useTasks(q: TaskListQuery = {}, limit = 100) {
  return useCursorList<Task, TaskPage>({
    queryKey: homeKeys.tasks(q),
    fetchPage: (cursor, signal) => tasksApi.list({ ...q, cursor, limit }, signal),
  });
}

/** TSK-02 drawer. */
export function useTask(id: string | null) {
  return useQuery({ queryKey: homeKeys.task(id ?? ""), queryFn: async ({ signal }) => noted(await tasksApi.get(id!, signal)), enabled: !!id });
}

export function useCreateTask() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: TaskCreate) => tasksApi.create(body, { idempotencyKey: idem.key() }),
    onSuccess: (t) => {
      idem.reset();
      qc.setQueryData(homeKeys.task(t.id), t);
      return refetchTaskViews(qc);
    },
  });
}

export interface TaskPatchVars {
  id: string;
  version: number;
  patch: TaskUpdate;
}

/** Change a task (If-Match). Lists and the drawer update at once; a refusal puts them back. */
export function useUpdateTask() {
  const qc = useQueryClient();
  return useMutation({
    // Same scope as the checklist writes: "Complete task" waits for queued ticks and goes out with the newest version (#321).
    scope: CHECKLIST_SCOPE,
    mutationKey: CHECKLIST_KEY,
    mutationFn: ({ id, version, patch }: TaskPatchVars) => tasksApi.update(id, patch, sendVersion(id, version)),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: ["tasks"] });
      return { snapshot: patchTaskEverywhere(qc, id, (t) => applyTaskUpdate(t, patch)) };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.snapshot),
    onSuccess: (t) => settleDetail(qc, t),
    onSettled: (_t, _e, v) => (othersPending(qc, v.id) ? undefined : refetchTaskViews(qc)),
  });
}

/** Complete or reopen (the row checkbox, `X` on the keyboard). */
export function useToggleTaskDone() {
  const update = useUpdateTask();
  return {
    ...update,
    toggle: (t: Pick<Task, "id" | "version" | "status">) => update.mutate({ id: t.id, version: t.version, patch: { status: toggleDone(t) } }),
  };
}

/**
 * TSK-01 bulk complete / reassign / reschedule: one PATCH per task (each with its own If-Match), all at once;
 * returns which succeeded and which failed (412, 409 archived…) for the "3 done · 1 couldn't" toast.
 */
export function useBulkUpdateTasks() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ tasks, patch }: { tasks: Pick<Task, "id" | "version">[]; patch: TaskUpdate }) => {
      const results = await Promise.allSettled(tasks.map((t) => tasksApi.update(t.id, patch, etagFor(t.version))));
      return bulkOutcome(results, tasks.map((t) => t.id));
    },
    onMutate: async ({ tasks, patch }) => {
      await qc.cancelQueries({ queryKey: ["tasks"] });
      const snapshots = tasks.map((t) => patchTaskEverywhere(qc, t.id, (x) => applyTaskUpdate(x, patch)));
      return { snapshots };
    },
    onError: (_e, _v, ctx) => ctx?.snapshots.slice().reverse().forEach((s) => restore(qc, s)),
    onSettled: () => refetchTaskViews(qc),
  });
}

export function useArchiveTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) => tasksApi.archive(id, etagFor(version)),
    onMutate: async ({ id }) => {
      await qc.cancelQueries({ queryKey: ["tasks"] });
      return { snapshot: patchTaskEverywhere(qc, id, (t) => ({ ...t, archived_at: new Date().toISOString() })) };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.snapshot),
    onSettled: () => refetchTaskViews(qc),
  });
}

export function useRestoreTask() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => tasksApi.restore(id), onSettled: () => refetchTaskViews(qc) });
}

export function useAddChecklistItem() {
  const qc = useQueryClient();
  return useMutation({
    scope: CHECKLIST_SCOPE,
    mutationKey: CHECKLIST_KEY,
    mutationFn: ({ id, version, label }: { id: string; version: number; label: string }) => tasksApi.addItem(id, { label }, sendVersion(id, version)),
    onSuccess: (t) => settleDetail(qc, t),
    onSettled: (_t, _e, v) => (othersPending(qc, v.id) ? undefined : qc.invalidateQueries({ queryKey: ["tasks"] })),
  });
}

function withItem(t: Task, itemId: string, change: Partial<Pick<Task["checklist"][number], "label" | "done">>): Task {
  const checklist = t.checklist.map((c) => (c.id === itemId ? { ...c, ...change } : c));
  return { ...t, checklist, checklist_done: checklist.filter((c) => c.done).length };
}

/** Tick a checklist item (optimistic: the box and the "2/3" counter change at once). */
export function useUpdateChecklistItem() {
  const qc = useQueryClient();
  return useMutation({
    scope: CHECKLIST_SCOPE,
    mutationKey: CHECKLIST_KEY,
    mutationFn: ({ id, version, itemId, patch }: { id: string; version: number; itemId: string; patch: ChecklistItemUpdate }) => tasksApi.updateItem(id, itemId, patch, sendVersion(id, version)),
    onMutate: async ({ id, itemId, patch }) => {
      await qc.cancelQueries({ queryKey: ["tasks"] });
      let before: Task["checklist"][number] | undefined;
      patchTaskEverywhere(qc, id, (t) => {
        before ??= t.checklist.find((c) => c.id === itemId);
        return withItem(t, itemId, { ...(patch.label != null ? { label: patch.label } : {}), ...(patch.done != null ? { done: patch.done } : {}) });
      });
      return { before };
    },
    // Undo only this tick (never a whole snapshot: that would also undo queued ticks and could lower `version`).
    onError: (_e, { id, itemId }, ctx) => {
      if (ctx?.before) patchTaskEverywhere(qc, id, (t) => withItem(t, itemId, { label: ctx.before!.label, done: ctx.before!.done }));
    },
    onSuccess: (t) => settleDetail(qc, t),
    onSettled: (_t, _e, v) => (othersPending(qc, v.id) ? undefined : qc.invalidateQueries({ queryKey: ["tasks"] })),
  });
}

export function useRemoveChecklistItem() {
  const qc = useQueryClient();
  return useMutation({
    scope: CHECKLIST_SCOPE,
    mutationKey: CHECKLIST_KEY,
    mutationFn: ({ id, version, itemId }: { id: string; version: number; itemId: string }) => tasksApi.removeItem(id, itemId, sendVersion(id, version)),
    onSuccess: (t) => settleDetail(qc, t),
    onSettled: (_t, _e, v) => (othersPending(qc, v.id) ? undefined : qc.invalidateQueries({ queryKey: ["tasks"] })),
  });
}

/* ------------------------------------------------------------------ notifications page */

type NotificationLists = InfiniteData<NotificationPage, string | null>;

/** The notifications page: everything or unread only; `first.unread_count` is the total unread. */
export function useNotificationsPage(unreadOnly = false, limit = 50) {
  return useCursorList<Notification, NotificationPage>({
    queryKey: homeKeys.notifications(unreadOnly),
    fetchPage: (cursor, signal) => notificationsApi.list({ unread: unreadOnly || undefined, cursor, limit }, signal),
  });
}

function patchNotificationLists(qc: QueryClient, fn: (p: NotificationPage, unreadOnly: boolean) => NotificationPage): Snapshot {
  const snapshot: Snapshot = qc.getQueriesData({ queryKey: ["notifications"] });
  for (const [key, data] of qc.getQueriesData<NotificationLists | NotificationPage>({ queryKey: homeKeys.notificationLists() })) {
    if (!data) continue;
    const unreadOnly = !!(key[2] as { query?: { unread?: boolean } } | undefined)?.query?.unread;
    // The page's infinite lists, and the bell's flat first page (F0 shell), change together.
    if ("pages" in data) qc.setQueryData<NotificationLists>(key, { ...data, pages: data.pages.map((p) => fn(p, unreadOnly)) });
    else if ("items" in data) qc.setQueryData<NotificationPage>(key, fn(data, unreadOnly));
  }
  return snapshot;
}

export function useMarkNotificationRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => notificationsApi.markRead(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ["notifications"] });
      return {
        snapshot: patchNotificationLists(qc, (p, unreadOnly) => {
          const next = markReadLocally(p, id);
          return unreadOnly ? { ...next, items: next.items.filter((n) => !n.read_at) } : next;
        }),
      };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.snapshot),
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: ["notifications"] }), qc.invalidateQueries({ queryKey: ["me", "nav-counts"] })]),
  });
}

export function useMarkAllNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: ["notifications"] });
      return { snapshot: patchNotificationLists(qc, (p, unreadOnly) => (unreadOnly ? { ...p, items: [], unread_count: 0 } : markAllReadLocally(p))) };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.snapshot),
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: ["notifications"] }), qc.invalidateQueries({ queryKey: ["me", "nav-counts"] })]),
  });
}

/* ------------------------------------------------------------------ people (assignees, actors) */

export interface WorkspacePerson {
  id: string;
  name: string;
  initials: string;
  email: string;
  /** Tasks and conversations can only go to people who can read trade records. */
  canTrade: boolean;
}

const TRADE_ROLES = new Set(["owner", "admin", "operations", "sales", "purchasing", "finance", "viewer"]);

/**
 * The workspace's people for assignee pickers, avatars and the activity filter. Mock mode: F0's demo identities (the
 * same people the mock enforces assignee rules against). Http: `GET /workspace/members` (list_members).
 */
export function useWorkspacePeople() {
  return useQuery({
    queryKey: ["home", "people", getApiMode()],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<WorkspacePerson[]> => {
      if (getApiMode() !== "http") return MOCK_MEMBERS.map((m) => ({ id: m.id, name: m.name, initials: m.initials, email: m.email, canTrade: m.can_trade }));
      const rows = await callOp("list_members");
      return rows
        .filter((m) => m.status !== "disabled")
        .map((m) => ({ id: m.user_id, name: m.full_name, initials: initialsOf(m.full_name), email: m.email, canTrade: TRADE_ROLES.has(m.role) }));
    },
  });
}

/** Who "I" am: `/me` in http mode, the demo identity in mock mode. */
export function useMeId(): string {
  const me = useMe();
  return getApiMode() === "http" ? (me.data?.user_id ?? "") : mockSession.meId;
}

export function personName(people: readonly WorkspacePerson[] | undefined, id: string | null | undefined): string | null {
  if (!id) return null;
  return people?.find((p) => p.id === id)?.name ?? null;
}
