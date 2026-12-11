/**
 * Home and work in mock mode. Tasks follow app/services/task_service.py (If-Match 428/412, archived 409, reminder
 * in the past 400, assignee must be a member, checklist ≤ 100, closing stamps completed_at and clears the reminder,
 * restore only what is archived); notifications follow notification_service.py; operations summary hides
 * receivable amounts without finance access (ADR 0044). Calendar and playbooks are MOCK endpoints (P1).
 */
import { callOp, mockResponse, type SubjectType } from "@/lib/api/core";
// F0 shell owns the notifications store (bell drawer SH-05); the notifications page reads the same one.
import { pushNotificationMock, resetNotificationsMock } from "@/lib/api/notifications";
import { badRequest, checkIfMatch, conflict, emitMock, invalid, memberById, mockSession, newUid, notFound, pageOf, requirePermission } from "./mock-kit";
import type { NotificationsApi, OperationsApi, TasksApi } from "./api";
import { applyTaskUpdate, isClosed, isOverdue, matchesTaskQuery, planPlaybook, resetTaskVersions, stepIssues } from "./logic";
import { activitySeed, calendarSeed, hideAmounts, playbooksSeed, shipmentDatesSeed, subjectLabel, summarySeed, tasksSeed } from "./seed";
import type { ActivityEvent, Notification, Playbook, PlaybookApplyResult, PlaybookStep, Task } from "./types";

export const MAX_CHECKLIST_ITEMS = 100;
const STATUS_LABEL: Record<Task["status"], string> = { open: "Open", in_progress: "In progress", waiting_external: "Waiting on someone else", blocked: "Blocked", done: "Done", cancelled: "Cancelled" };
const TYPE_LABEL: Partial<Record<SubjectType, string>> = { shipment: "Shipment", sales_order: "Sales order", quotation: "Quotation", invoice: "Invoice", party: "Party", letter_of_credit: "Letter of credit", purchase_order: "Purchase order", document: "Document" };

interface State {
  tasks: Task[];
  playbooks: Playbook[];
  applied: Set<string>;
  events: ActivityEvent[];
}

function seed(): State {
  return { tasks: tasksSeed(), playbooks: playbooksSeed(), applied: new Set(), events: activitySeed() };
}

let state: State = seed();

export function resetOperationsMock(): void {
  state = seed();
  resetTaskVersions();
  resetNotificationsMock();
}

/** Tests: add a notification as if the stream delivered one (into F0's notifications store). */
export function pushMockNotification(n: Notification): void {
  pushNotificationMock(n);
}

/** The server writes activity lines as whole sentences with the actor's name ("Rahul completed “…”"). */
function myName(): string {
  return memberById(mockSession.meId)?.name.split(/\s+/)[0] ?? "Someone";
}

function event(type: string, subject_type: string, subject_id: string, line: string): void {
  state.events = [{ id: newUid("evt"), type, subject_type, subject_id, line, created_at: new Date().toISOString(), actor_type: "human", actor_id: mockSession.meId, payload: {} }, ...state.events];
}

/* ------------------------------------------------------------------ tasks */

function live(t: Task): Task {
  return { ...t, overdue: isOverdue(t) };
}

function findTask(id: string): Task {
  const t = state.tasks.find((x) => x.id === id);
  if (!t) throw notFound("We couldn't find that task.");
  return t;
}

function putTask(t: Task): Task {
  state.tasks = state.tasks.map((x) => (x.id === t.id ? t : x));
  return live(t);
}

/** A task the caller may change: write access, not archived (409), then the If-Match version (412/428). */
function writable(id: string, ifMatch: string): Task {
  requirePermission("trade:write");
  const t = findTask(id);
  if (t.archived_at) throw conflict("This record is archived. Restore it to change it.", { code: "subject_archived" });
  checkIfMatch(ifMatch, t.version);
  return t;
}

function requireMember(userId: string): void {
  const m = memberById(userId);
  if (!m || !m.can_trade) throw badRequest("The assignee must be an active member of this workspace.");
}

function bump(t: Task): Task {
  return { ...t, version: t.version + 1, checklist_done: t.checklist.filter((c) => c.done).length, checklist_total: t.checklist.length };
}

function notifyAssignee(t: Task): void {
  if (!t.assignee_user_id || t.assignee_user_id === mockSession.meId) return;
  // The assignee is notified (shown only to them); kept so the page has realistic data when acting as them.
  pushNotificationMock({ id: newUid("ntf"), kind: "task_assigned", kind_label: "Task assigned to you", title: `${memberById(mockSession.meId)?.name ?? "Someone"} assigned you “${t.title}”`, body: null, created_at: new Date().toISOString(), read_at: null, subject_type: "task", subject_id: t.id, actor_id: mockSession.meId });
}

export const tasksMock: TasksApi = {
  list: async (q = {}) => {
    requirePermission("trade:read");
    if (q.include_archived) requirePermission("records:archived");
    const list = state.tasks
      .map(live)
      .filter((t) => matchesTaskQuery(t, q, mockSession.meId))
      .sort((a, b) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999") || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    return mockResponse(pageOf(list, q.cursor, q.limit));
  },
  get: async (id) => {
    requirePermission("trade:read");
    return mockResponse(live(findTask(id)));
  },
  create: async (body) => {
    requirePermission("trade:write");
    if (body.subject_type === "task") throw badRequest("Tasks can't be added to a task.");
    if (!body.title?.trim() || body.title.length > 300) throw invalid("Give the task a title (up to 300 characters).", { field: "title" });
    if (body.assignee_user_id) requireMember(body.assignee_user_id);
    if (body.remind_at && Date.parse(body.remind_at) <= Date.now()) throw badRequest("Pick a reminder time in the future.");
    const items = body.checklist ?? [];
    if (items.length > MAX_CHECKLIST_ITEMS) throw badRequest(`A checklist can have up to ${MAX_CHECKLIST_ITEMS} items.`);
    if (items.some((l) => !l.trim() || l.length > 300)) throw invalid("Checklist items need 1 to 300 characters.", { field: "checklist" });
    const now = new Date().toISOString();
    const id = newUid("tsk");
    const task: Task = {
      id,
      title: body.title,
      detail: body.detail ?? null,
      subject_type: body.subject_type,
      subject_id: body.subject_id,
      subject: { id: body.subject_id, type: body.subject_type, label: subjectLabel(body.subject_id), type_label: TYPE_LABEL[body.subject_type] ?? "Record" },
      about_type: body.about_type ?? null,
      about_id: body.about_id ?? null,
      assignee_type: "human",
      assignee_user_id: body.assignee_user_id ?? null,
      status: "open",
      status_label: STATUS_LABEL.open,
      priority: body.priority ?? "normal",
      source: "manual",
      due_at: body.due_at ?? null,
      remind_at: body.remind_at ?? null,
      overdue: false,
      completed_at: null,
      checklist: items.map((label, i) => ({ id: newUid("chk"), label, done: false, done_at: null, done_by: null, position: i + 1 })),
      checklist_done: 0,
      checklist_total: items.length,
      archived_at: null,
      created_at: now,
      created_by: mockSession.meId,
      version: 1,
    };
    state.tasks = [task, ...state.tasks];
    emitMock("task.created", "task", id, { record_type: task.subject_type, record_id: task.subject_id });
    notifyAssignee(task);
    event("task.created", "task", id, `${myName()} added “${task.title}”`);
    return mockResponse(live(task));
  },
  update: async (id, body, ifMatch) => {
    const t = writable(id, ifMatch);
    if (body.assignee_user_id) requireMember(body.assignee_user_id);
    if (body.remind_at && Date.parse(body.remind_at) <= Date.now()) throw badRequest("Pick a reminder time in the future.");
    if ("title" in body && (!body.title || !body.title.trim())) throw invalid("Give the task a title.", { field: "title" });
    const patch = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
    // Fields sent as null that can't be null are ignored by the API (status, priority, title).
    for (const k of ["status", "priority", "title"] as const) if (patch[k] === null) delete patch[k];
    const next = applyTaskUpdate(t, patch);
    next.status_label = STATUS_LABEL[next.status];
    const changed = (["title", "detail", "assignee_user_id", "due_at", "remind_at", "status", "priority"] as const).some((k) => next[k] !== t[k]);
    if (!changed) return mockResponse(live(t));
    const saved = putTask(bump(next));
    if (next.assignee_user_id !== t.assignee_user_id) notifyAssignee(saved);
    if (next.status !== t.status && isClosed(next.status)) event("task.updated", "task", id, `${myName()} completed “${t.title}”`);
    emitMock("task.updated", "task", id, { status: saved.status });
    return mockResponse(saved);
  },
  archive: async (id, ifMatch) => {
    const t = writable(id, ifMatch);
    putTask(bump({ ...t, archived_at: new Date().toISOString() }));
    emitMock("task.archived", "task", id);
    await mockResponse(null);
  },
  restore: async (id) => {
    requirePermission("records:archived");
    const t = findTask(id);
    if (!t.archived_at) throw badRequest("This record isn't archived.");
    const restored = putTask(bump({ ...t, archived_at: null }));
    emitMock("task.restored", "task", id);
    return mockResponse(restored);
  },
  addItem: async (id, body, ifMatch) => {
    const t = writable(id, ifMatch);
    if (t.checklist.length >= MAX_CHECKLIST_ITEMS) throw badRequest(`A checklist can have up to ${MAX_CHECKLIST_ITEMS} items.`);
    if (!body.label?.trim() || body.label.length > 300) throw invalid("Checklist items need 1 to 300 characters.", { field: "label" });
    const position = Math.max(0, ...t.checklist.map((c) => c.position)) + 1;
    const added = putTask(bump({ ...t, checklist: [...t.checklist, { id: newUid("chk"), label: body.label, done: false, done_at: null, done_by: null, position }] }));
    emitMock("task.updated", "task", id, { fields: ["checklist"] });
    return mockResponse(added);
  },
  updateItem: async (id, itemId, body, ifMatch) => {
    const t = writable(id, ifMatch);
    const item = t.checklist.find((c) => c.id === itemId);
    if (!item) throw notFound("We couldn't find that checklist item.");
    const next = { ...item };
    if (body.label != null) next.label = body.label;
    if (body.position != null) next.position = body.position;
    if (body.done != null && body.done !== item.done) {
      next.done = body.done;
      next.done_at = body.done ? new Date().toISOString() : null;
      next.done_by = body.done ? mockSession.meId : null;
    }
    if (next.label === item.label && next.position === item.position && next.done === item.done) return mockResponse(live(t));
    const checklist = t.checklist.map((c) => (c.id === itemId ? next : c)).sort((a, b) => a.position - b.position);
    const saved = putTask(bump({ ...t, checklist }));
    emitMock("task.updated", "task", id, { fields: ["checklist"] });
    return mockResponse(saved);
  },
  removeItem: async (id, itemId, ifMatch) => {
    const t = writable(id, ifMatch);
    if (!t.checklist.some((c) => c.id === itemId)) throw notFound("We couldn't find that checklist item.");
    const saved = putTask(bump({ ...t, checklist: t.checklist.filter((c) => c.id !== itemId) }));
    emitMock("task.updated", "task", id, { fields: ["checklist"] });
    return mockResponse(saved);
  },
};

/* ------------------------------------------------------------------ notifications */

/**
 * The notifications page in mock mode runs on F0 shell's mock operations (`lib/api/notifications`), so the bell and
 * the page share one list. `read-all` answers `{marked}` as the API does.
 */
export const notificationsMock: NotificationsApi = {
  list: (q = {}) => callOp("list_notifications", { query: q }),
  markRead: (id) => callOp("mark_notification_read", { path: { notification_id: id } }),
  markAllRead: async () => {
    const unread = await callOp("list_notifications", { query: { unread: true, limit: 200 } });
    const res = (await callOp("mark_all_notifications_read")) as { marked?: number } | undefined;
    return { marked: res?.marked ?? unread.items.length };
  },
};

/* ------------------------------------------------------------------ home, activity, calendar, playbooks */

function findPlaybook(id: string): Playbook {
  const p = state.playbooks.find((x) => x.id === id);
  if (!p) throw notFound("We couldn't find that playbook.");
  return p;
}

function checkSteps(steps: Omit<PlaybookStep, "id">[]): void {
  if (!steps.length) throw invalid("Add at least one step.", { field: "steps" });
  steps.forEach((s, i) => {
    const issues = stepIssues(s);
    if (issues.length) throw invalid(`Step ${i + 1} needs attention: ${issues.join(", ")}.`, { field: `steps.${i}`, codes: issues });
    if (s.assignee && s.assignee !== "owner") {
      const m = memberById(s.assignee);
      if (!m || !m.can_trade) throw invalid("The assignee must be an active member of this workspace.", { code: "assignee_not_member" });
    }
  });
}

export const operationsMock: OperationsApi = {
  summary: async (q = {}) => {
    requirePermission("trade:read");
    const s = summarySeed();
    const limit = q.limit ?? 10;
    const now = Date.now();
    return mockResponse({
      ...s,
      next_cutoffs: s.next_cutoffs.slice(0, limit).map((c) => ({ ...c, seconds_left: Math.max(0, Math.round((Date.parse(c.at) - now) / 1000)) })),
      at_risk: { ...s.at_risk, shipments: s.at_risk.shipments.slice(0, limit) },
      ai_feed: state.events.filter((e) => e.actor_type === "ai").slice(0, limit),
      receivables: mockSession.can("finance:read") ? s.receivables : hideAmounts(s.receivables),
    });
  },
  activity: async (q = {}) => {
    requirePermission("trade:read");
    const list = state.events
      .filter((e) => (!q.subject_type || e.subject_type === q.subject_type) && (!q.subject_id || e.subject_id === q.subject_id))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return mockResponse(pageOf(list, q.cursor, q.limit));
  },
  calendar: async (q) => {
    requirePermission("trade:read");
    if (!q.from || !q.to || q.from >= q.to) throw invalid("Choose a date range.", { field: "from" });
    const items = calendarSeed()
      .filter((e) => e.at >= q.from && e.at < q.to && (!q.kinds?.length || q.kinds.includes(e.kind)))
      .sort((a, b) => a.at.localeCompare(b.at));
    return mockResponse({ items });
  },
  listPlaybooks: async (q = {}) => {
    if (q.include_archived) requirePermission("records:archived");
    return mockResponse({ items: state.playbooks.filter((p) => q.include_archived || !p.archived_at).sort((a, b) => a.name.localeCompare(b.name)) });
  },
  createPlaybook: async (body) => {
    requirePermission("settings:manage");
    if (!body.name?.trim()) throw invalid("Give the playbook a name.", { field: "name" });
    if (state.playbooks.some((p) => !p.archived_at && p.name.trim().toLowerCase() === body.name.trim().toLowerCase())) throw conflict("Another playbook already has this name.", { code: "playbook_name_taken" });
    checkSteps(body.steps);
    const now = new Date().toISOString();
    const p: Playbook = { id: newUid("pbk"), name: body.name, description: body.description ?? null, applies_to: body.applies_to ?? null, steps: body.steps.map((s) => ({ ...s, id: newUid("pbs") })), version: 1, archived_at: null, created_at: now, updated_at: now };
    state.playbooks = [...state.playbooks, p];
    return mockResponse(p);
  },
  updatePlaybook: async (id, body, ifMatch) => {
    requirePermission("settings:manage");
    const p = findPlaybook(id);
    if (p.archived_at) throw conflict("This record is archived. Restore it to change it.", { code: "playbook_archived" });
    checkIfMatch(ifMatch, p.version);
    if (body.name != null && !body.name.trim()) throw invalid("Give the playbook a name.", { field: "name" });
    if (body.name && state.playbooks.some((x) => x.id !== id && !x.archived_at && x.name.trim().toLowerCase() === body.name!.trim().toLowerCase())) throw conflict("Another playbook already has this name.", { code: "playbook_name_taken" });
    if (body.steps) checkSteps(body.steps);
    const next: Playbook = {
      ...p,
      ...(body.name != null ? { name: body.name } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.applies_to !== undefined ? { applies_to: body.applies_to } : {}),
      ...(body.steps ? { steps: body.steps.map((s) => ({ ...s, id: (s as Partial<PlaybookStep>).id ?? newUid("pbs") })) } : {}),
      version: p.version + 1,
      updated_at: new Date().toISOString(),
    };
    state.playbooks = state.playbooks.map((x) => (x.id === id ? next : x));
    return mockResponse(next);
  },
  archivePlaybook: async (id, ifMatch) => {
    requirePermission("settings:manage");
    const p = findPlaybook(id);
    if (p.archived_at) throw notFound("We couldn't find that playbook.");
    checkIfMatch(ifMatch, p.version);
    state.playbooks = state.playbooks.map((x) => (x.id === id ? { ...x, archived_at: new Date().toISOString(), version: x.version + 1 } : x));
    await mockResponse(null);
  },
  shipmentPlan: async (shipmentId) => {
    const ship = shipmentDatesSeed()[shipmentId];
    if (!ship) throw notFound("We couldn't find that shipment.");
    return mockResponse({ id: shipmentId, ref: subjectLabel(shipmentId), owner_user_id: ship.owner, dates: ship.dates });
  },
  applyPlaybook: async (shipmentId, playbookId) => {
    requirePermission("trade:write");
    const ship = shipmentDatesSeed()[shipmentId];
    if (!ship) throw notFound("We couldn't find that shipment.");
    const p = findPlaybook(playbookId);
    if (p.archived_at) throw notFound("We couldn't find that playbook.");
    const plan = planPlaybook(p.steps, ship.dates, { timeZone: "Asia/Kolkata", ownerId: ship.owner });
    const created: Task[] = [];
    const skipped: PlaybookApplyResult["skipped"] = [];
    for (const step of plan) {
      const key = `${shipmentId}:${step.step_id}`;
      if (state.applied.has(key)) {
        skipped.push({ step_id: step.step_id, reason: "already_applied" });
        continue;
      }
      if (step.unresolved_anchor) {
        skipped.push({ step_id: step.step_id, reason: "anchor_unknown" });
        continue;
      }
      state.applied.add(key);
      const now = new Date().toISOString();
      const t: Task = {
        id: newUid("tsk"),
        title: step.title,
        detail: `From playbook “${p.name}”`,
        subject_type: "shipment",
        subject_id: shipmentId,
        subject: { id: shipmentId, type: "shipment", label: subjectLabel(shipmentId), type_label: "Shipment" },
        about_type: null,
        about_id: null,
        assignee_type: "human",
        assignee_user_id: step.assignee_user_id,
        status: "open",
        status_label: STATUS_LABEL.open,
        priority: step.priority,
        source: "manual",
        due_at: step.due_at,
        remind_at: null,
        overdue: step.in_past,
        completed_at: null,
        checklist: step.checklist.map((label, i) => ({ id: newUid("chk"), label, done: false, done_at: null, done_by: null, position: i + 1 })),
        checklist_done: 0,
        checklist_total: step.checklist.length,
        archived_at: null,
        created_at: now,
        created_by: mockSession.meId,
        version: 1,
      };
      state.tasks = [t, ...state.tasks];
      created.push(t);
    }
    if (created.length) emitMock("shipment.task_added", "shipment", shipmentId, { count: created.length });
    return mockResponse({ created, skipped });
  },
};
