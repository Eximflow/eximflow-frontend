"use client";

/**
 * Tasks on any record: owner, due date, checklist. `GET /tasks?subject_type=&subject_id=`, `POST /tasks`,
 * `PATCH /tasks/{id}` (If-Match), `DELETE /tasks/{id}` (archive), `POST /tasks/{id}/restore`, checklist items.
 */
import { DAY, HOUR, defineMockOp, fromNow, hasMockOp, mockError, mockPage, mockResponse } from "@/lib/api/core";
import { useInfiniteOp, useOpMutation } from "@/lib/api/core/hooks";
import type { Subject } from "@/lib/api/core/keys";
import type { Schema } from "@/lib/api/core/typed";
import { versionOf } from "@/lib/api/core/etag";
import { demoPerson } from "@/lib/auth/demo-person";

export type Task = Schema<"app__schemas__records__TaskRead">;
export type TaskStatus = Schema<"TaskStatus">;
export type TaskPriority = Schema<"TaskPriority">;

const STATUS_LABEL: Record<TaskStatus, string> = { open: "Open", in_progress: "In progress", waiting_external: "Waiting on someone outside", blocked: "Blocked", done: "Done", cancelled: "Cancelled" };

const store = new Map<string, Task[]>();
let seq = 0;

function task(subject: Subject, title: string, o: Partial<Task> = {}): Task {
  seq += 1;
  const checklist = o.checklist ?? [];
  const due = o.due_at ?? null;
  const status = o.status ?? "open";
  return {
    id: `tsk_mock_${seq}`,
    subject_type: subject.type,
    subject_id: subject.id,
    subject: null,
    about_id: null,
    about_type: null,
    title,
    detail: null,
    status,
    status_label: STATUS_LABEL[status],
    priority: "normal",
    source: "manual",
    assignee_type: "human",
    assignee_user_id: demoPerson().id,
    due_at: due,
    remind_at: null,
    overdue: !!due && Date.parse(due) < Date.now() && status !== "done",
    completed_at: null,
    created_at: fromNow(-2 * DAY),
    created_by: demoPerson().id,
    archived_at: null,
    version: 1,
    ...o,
    checklist,
    checklist_total: checklist.length,
    checklist_done: checklist.filter((i) => i.done).length,
  };
}

function tasksOf(subject: Subject): Task[] {
  const k = `${subject.type}:${subject.id}`;
  if (!store.has(k))
    store.set(k, [
      task(subject, "Raise proforma invoice", { due_at: fromNow(5 * HOUR), assignee_user_id: "usr_demo_kwame", priority: "high" }),
      task(subject, "Confirm LC terms with the buyer's bank", {
        due_at: fromNow(2 * DAY),
        status: "waiting_external",
        checklist: [
          { id: "chk_1", label: "Latest shipment date matches the booking", done: true, done_at: fromNow(-HOUR), done_by: demoPerson().id, position: 0 },
          { id: "chk_2", label: "Partial shipments allowed", done: false, done_at: null, done_by: null, position: 1 },
          { id: "chk_3", label: "Documents required list agreed", done: false, done_at: null, done_by: null, position: 2 },
        ],
      }),
      task(subject, "Book container", { due_at: fromNow(-DAY), status: "done", completed_at: fromNow(-DAY), assignee_user_id: "usr_demo_sofia" }),
    ]);
  return store.get(k)!;
}

function find(id: string): [Task[], number] {
  for (const list of store.values()) {
    const i = list.findIndex((x) => x.id === id);
    if (i >= 0) return [list, i];
  }
  throw mockError(404, "Task not found");
}

function save(list: Task[], i: number, next: Task, ifMatch?: string) {
  if (ifMatch && versionOf(ifMatch) !== list[i].version) throw mockError(412, "Someone changed this task after you loaded it.", { current_version: list[i].version });
  const checklist = next.checklist;
  list[i] = {
    ...next,
    status_label: STATUS_LABEL[next.status],
    version: list[i].version + 1,
    checklist_total: checklist.length,
    checklist_done: checklist.filter((x) => x.done).length,
    overdue: !!next.due_at && Date.parse(next.due_at) < Date.now() && next.status !== "done",
    completed_at: next.status === "done" ? (list[i].completed_at ?? new Date().toISOString()) : null,
  };
  return list[i];
}

if (!hasMockOp("list_tasks"))
  defineMockOp("list_tasks", ({ query }) => {
    const subject = query?.subject_type && query.subject_id ? { type: query.subject_type, id: query.subject_id } : null;
    let rows = subject ? tasksOf(subject) : [...store.values()].flat();
    if (!query?.include_archived) rows = rows.filter((x) => !x.archived_at);
    return mockResponse(mockPage(rows, { cursor: query?.cursor, limit: query?.limit ?? 50 }));
  });
if (!hasMockOp("create_task"))
  defineMockOp("create_task", ({ body }) => {
    if (!body?.title.trim()) throw mockError(422, "Name the task", undefined, "Validation failed");
    const subject = { type: body.subject_type, id: body.subject_id };
    const item = task(subject, body.title.trim(), {
      due_at: body.due_at ?? null,
      assignee_user_id: body.assignee_user_id ?? demoPerson().id,
      priority: body.priority ?? "normal",
      detail: body.detail ?? null,
      created_at: new Date().toISOString(),
      checklist: (body.checklist ?? []).map((label, i) => ({ id: `chk_new_${seq}_${i}`, label, done: false, done_at: null, done_by: null, position: i })),
    });
    store.set(`${subject.type}:${subject.id}`, [item, ...tasksOf(subject)]);
    return mockResponse(item);
  });
if (!hasMockOp("update_task"))
  defineMockOp("update_task", ({ path, body, ifMatch }) => {
    const [list, i] = find(path!.task_id);
    const patch = Object.fromEntries(Object.entries(body ?? {}).filter(([, v]) => v !== undefined)) as Partial<Task>;
    return mockResponse(save(list, i, { ...list[i], ...patch }, ifMatch));
  });
if (!hasMockOp("archive_task"))
  defineMockOp("archive_task", ({ path }) => {
    const [list, i] = find(path!.task_id);
    list[i] = { ...list[i], archived_at: new Date().toISOString() };
    return mockResponse(undefined);
  });
if (!hasMockOp("restore_task"))
  defineMockOp("restore_task", ({ path }) => {
    const [list, i] = find(path!.task_id);
    list[i] = { ...list[i], archived_at: null };
    return mockResponse(list[i]);
  });
if (!hasMockOp("add_checklist_item"))
  defineMockOp("add_checklist_item", ({ path, body, ifMatch }) => {
    const [list, i] = find(path!.task_id);
    const cur = list[i];
    return mockResponse(save(list, i, { ...cur, checklist: [...cur.checklist, { id: `chk_${Date.now()}`, label: body!.label, done: false, done_at: null, done_by: null, position: cur.checklist.length }] }, ifMatch));
  });
if (!hasMockOp("update_checklist_item"))
  defineMockOp("update_checklist_item", ({ path, body, ifMatch }) => {
    const [list, i] = find(path!.task_id);
    const cur = list[i];
    return mockResponse(
      save(
        list,
        i,
        {
          ...cur,
          checklist: cur.checklist.map((x) =>
            x.id === path!.checklist_item_id ? { ...x, label: body?.label ?? x.label, done: body?.done ?? x.done, done_at: body?.done ? new Date().toISOString() : body?.done === false ? null : x.done_at, done_by: body?.done ? demoPerson().id : x.done_by } : x,
          ),
        },
        ifMatch,
      ),
    );
  });

export function resetTasksMock() {
  store.clear();
}

export function useTasks(subject: Subject, opts: { enabled?: boolean; includeArchived?: boolean } = {}) {
  return useInfiniteOp("list_tasks", { query: { subject_type: subject.type, subject_id: subject.id, include_archived: opts.includeArchived ?? false } }, { enabled: opts.enabled, limit: 50 });
}
export const useCreateTask = () => useOpMutation("create_task", { invalidate: ["tasks"] });
export const useUpdateTask = () => useOpMutation("update_task", { invalidate: ["tasks"] });
export const useArchiveTask = () => useOpMutation("archive_task", { invalidate: ["tasks"] });
export const useRestoreTask = () => useOpMutation("restore_task", { invalidate: ["tasks"] });
export const useAddChecklistItem = () => useOpMutation("add_checklist_item", { invalidate: ["tasks"] });
export const useUpdateChecklistItem = () => useOpMutation("update_checklist_item", { invalidate: ["tasks"] });
