import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError, ConflictError, etagFor } from "@/lib/api/core";
import { MOCK_MEMBERS, mockSession, notificationsApi, operationsApi, resetOperationsMock, tasksApi } from "..";
import { uid } from "../mock-kit";
import { SHIPMENT } from "../seed";
import type { TaskCreate } from "../types";

const me = MOCK_MEMBERS[0];
const newTask = (o: Omit<TaskCreate, "priority"> & Partial<Pick<TaskCreate, "priority">>): TaskCreate => ({ priority: "normal", ...o });
const finance = MOCK_MEMBERS.find((m) => m.role === "finance")!;

async function rejects(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected a rejection");
}

beforeEach(() => {
  resetOperationsMock();
  mockSession.reset();
});
afterEach(() => mockSession.reset());

describe("tasks (mock adapter)", () => {
  it("lists my open tasks, the team's, unassigned and overdue, without archived ones", async () => {
    const mine = await tasksApi.list({ assignee: "me", open: true });
    expect(mine.items.length).toBeGreaterThan(0);
    expect(mine.items.every((t) => t.assignee_user_id === me.id && t.status !== "done" && t.status !== "cancelled" && !t.archived_at)).toBe(true);
    const unassigned = await tasksApi.list({ assignee: "none", open: true });
    expect(unassigned.items.every((t) => t.assignee_user_id === null)).toBe(true);
    const overdue = await tasksApi.list({ open: true, due_before: new Date().toISOString() });
    expect(overdue.items.length).toBeGreaterThan(0);
    expect(overdue.items.every((t) => t.overdue)).toBe(true);
    const page = await tasksApi.list({ limit: 5 });
    expect(page.items).toHaveLength(5);
    expect(page.next_cursor).toBe("5");
  });

  it("needs records:archived to include archived tasks", async () => {
    mockSession.configure({ permissions: ["trade:read", "trade:write"] });
    expect((await rejects(tasksApi.list({ include_archived: true }))).kind).toBe("forbidden");
  });

  it("creates a task with a checklist, refusing a reminder in the past, a non-member and tasks on tasks", async () => {
    const t = await tasksApi.create(newTask({ subject_type: "shipment", subject_id: SHIPMENT.exp0418, title: "Book survey", checklist: ["Call surveyor", "Send photos"], priority: "high" }));
    expect(t).toMatchObject({ status: "open", version: 1, checklist_total: 2, checklist_done: 0, subject: { label: "EXP-0418" } });
    expect((await tasksApi.get(t.id)).title).toBe("Book survey");
    expect((await rejects(tasksApi.create(newTask({ subject_type: "shipment", subject_id: SHIPMENT.exp0418, title: "x", remind_at: new Date(Date.now() - 1000).toISOString() })))).status).toBe(400);
    expect((await rejects(tasksApi.create(newTask({ subject_type: "shipment", subject_id: SHIPMENT.exp0418, title: "x", assignee_user_id: uid("usr", 99) })))).status).toBe(400);
    expect((await rejects(tasksApi.create(newTask({ subject_type: "task", subject_id: t.id, title: "x" })))).status).toBe(400);
    expect((await rejects(tasksApi.create(newTask({ subject_type: "shipment", subject_id: SHIPMENT.exp0418, title: " " })))).kind).toBe("validation");
  });

  it("updates with If-Match: 428 without it, 412 when stale, version bump on change only", async () => {
    const [t] = (await tasksApi.list({ assignee: "me", open: true })).items;
    expect((await rejects(tasksApi.update(t.id, { status: "done" }, ""))).kind).toBe("precondition_required");
    const stale = await rejects(tasksApi.update(t.id, { status: "done" }, etagFor(t.version + 3)));
    expect(stale).toBeInstanceOf(ConflictError);
    expect((stale as ConflictError).serverVersion).toBe(t.version);
    const same = await tasksApi.update(t.id, { title: t.title }, etagFor(t.version));
    expect(same.version).toBe(t.version);
    const done = await tasksApi.update(t.id, { status: "done" }, etagFor(t.version));
    expect(done).toMatchObject({ status: "done", status_label: "Done", version: t.version + 1, remind_at: null, overdue: false });
    expect(done.completed_at).not.toBeNull();
    const reopened = await tasksApi.update(t.id, { status: "open" }, etagFor(done.version));
    expect(reopened.completed_at).toBeNull();
  });

  it("archives (409 on later writes), restores, and refuses restoring what isn't archived", async () => {
    const [t] = (await tasksApi.list({ assignee: "me", open: true })).items;
    await tasksApi.archive(t.id, etagFor(t.version));
    expect((await tasksApi.list({ assignee: "me", open: true })).items.some((x) => x.id === t.id)).toBe(false);
    const blocked = await rejects(tasksApi.update(t.id, { title: "x" }, etagFor(t.version + 1)));
    expect(blocked.kind).toBe("archived");
    const back = await tasksApi.restore(t.id);
    expect(back.archived_at).toBeNull();
    expect(back.version).toBe(t.version + 2);
    expect((await rejects(tasksApi.restore(t.id))).status).toBe(400);
  });

  it("keeps the checklist: add, tick, reorder, remove, each a new version", async () => {
    const t = await tasksApi.create(newTask({ subject_type: "shipment", subject_id: SHIPMENT.exp0418, title: "Checklist", checklist: ["One"] }));
    const added = await tasksApi.addItem(t.id, { label: "Two" }, etagFor(t.version));
    expect(added.checklist.map((c) => c.label)).toEqual(["One", "Two"]);
    const ticked = await tasksApi.updateItem(t.id, added.checklist[0].id, { done: true }, etagFor(added.version));
    expect(ticked.checklist_done).toBe(1);
    expect(ticked.checklist[0].done_by).toBe(me.id);
    const moved = await tasksApi.updateItem(t.id, added.checklist[1].id, { position: 0 + 1 }, etagFor(ticked.version));
    expect(moved.version).toBe(ticked.version + 1);
    const removed = await tasksApi.removeItem(t.id, added.checklist[0].id, etagFor(moved.version));
    expect(removed.checklist_total).toBe(1);
    expect((await rejects(tasksApi.removeItem(t.id, "nope", etagFor(removed.version)))).kind).toBe("not_found");
  });

  it("refuses a stale If-Match on every checklist write (412) and bumps once per change", async () => {
    const t = await tasksApi.create(newTask({ subject_type: "shipment", subject_id: SHIPMENT.exp0418, title: "Stale", checklist: ["One", "Two"] }));
    const first = await tasksApi.updateItem(t.id, t.checklist[0].id, { done: true }, etagFor(t.version));
    expect(first.version).toBe(t.version + 1);
    expect(await rejects(tasksApi.updateItem(t.id, t.checklist[1].id, { done: true }, etagFor(t.version)))).toBeInstanceOf(ConflictError);
    expect(await rejects(tasksApi.addItem(t.id, { label: "Three" }, etagFor(t.version)))).toBeInstanceOf(ConflictError);
    expect(await rejects(tasksApi.removeItem(t.id, t.checklist[1].id, etagFor(t.version)))).toBeInstanceOf(ConflictError);
    const second = await tasksApi.updateItem(t.id, t.checklist[1].id, { done: true }, etagFor(first.version));
    expect(second.version).toBe(t.version + 2);
  });

  it("needs trade:write to change tasks", async () => {
    const [t] = (await tasksApi.list({ assignee: "me", open: true })).items;
    mockSession.configure({ permissions: ["trade:read"] });
    expect((await rejects(tasksApi.update(t.id, { status: "done" }, etagFor(t.version)))).kind).toBe("forbidden");
  });
});

describe("notifications (mock adapter)", () => {
  it("lists with the unread count, marks one and then all read", async () => {
    const all = await notificationsApi.list();
    const unread = await notificationsApi.list({ unread: true });
    expect(unread.items.every((n) => !n.read_at)).toBe(true);
    expect(all.unread_count).toBe(unread.items.length);
    const first = unread.items[0];
    expect((await notificationsApi.markRead(first.id)).read_at).not.toBeNull();
    expect((await notificationsApi.list()).unread_count).toBe(all.unread_count - 1);
    expect((await notificationsApi.markAllRead()).marked).toBe(all.unread_count - 1);
    expect((await notificationsApi.list()).unread_count).toBe(0);
    expect((await rejects(notificationsApi.markRead("missing"))).kind).toBe("not_found");
  });

  it("tells the new assignee when a task is handed to someone else", async () => {
    const other = MOCK_MEMBERS[1];
    await tasksApi.create(newTask({ subject_type: "shipment", subject_id: SHIPMENT.exp0418, title: "Hand over", assignee_user_id: other.id }));
    const n = (await notificationsApi.list()).items[0];
    expect(n).toMatchObject({ kind: "task_assigned", subject_type: "task" });
  });
});

describe("operations home, activity, calendar, playbooks (mock adapter)", () => {
  it("serves the summary with live countdowns; amounts only with finance access", async () => {
    const s = await operationsApi.summary();
    expect(s.receivables.amounts_visible).toBe(true);
    expect(s.next_cutoffs[0].seconds_left).toBeGreaterThan(0);
    expect(s.ai_feed.every((e) => e.actor_type === "ai")).toBe(true);
    mockSession.configure({ permissions: ["trade:read"] });
    const hidden = await operationsApi.summary();
    expect(hidden.receivables.amounts_visible).toBe(false);
    expect(hidden.receivables.outstanding?.every((x) => x.amount === null)).toBe(true);
    mockSession.configure({ meId: finance.id, permissions: [] });
    expect((await rejects(operationsApi.summary())).kind).toBe("forbidden");
  });

  it("filters activity by record and pages it", async () => {
    const page = await operationsApi.activity({ subject_type: "shipment", subject_id: SHIPMENT.exp0418 });
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.items.every((e) => e.subject_id === SHIPMENT.exp0418)).toBe(true);
    const first = await operationsApi.activity({ limit: 3 });
    const second = await operationsApi.activity({ limit: 3, cursor: first.next_cursor });
    expect(second.items[0].id).not.toBe(first.items[0].id);
  });

  it("returns deadlines inside a range, optionally by kind", async () => {
    const from = new Date(Date.now() - 86_400_000).toISOString();
    const to = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const r = await operationsApi.calendar({ from, to });
    expect(r.items.length).toBeGreaterThan(3);
    expect(r.items.every((e) => e.at >= from && e.at < to)).toBe(true);
    const cutoffs = await operationsApi.calendar({ from, to, kinds: ["cutoff"] });
    expect(cutoffs.items.every((e) => e.kind === "cutoff")).toBe(true);
    expect((await rejects(operationsApi.calendar({ from: to, to: from }))).kind).toBe("validation");
  });

  it("manages playbooks and applies one to a shipment once", async () => {
    const list = await operationsApi.listPlaybooks();
    expect(list.items.every((p) => !p.archived_at)).toBe(true);
    const fcl = list.items.find((p) => p.name === "FCL export, sea")!;
    const result = await operationsApi.applyPlaybook(SHIPMENT.exp0418, fcl.id);
    expect(result.created.length).toBe(fcl.steps.length);
    expect(result.created.every((t) => t.subject_id === SHIPMENT.exp0418 && t.due_at)).toBe(true);
    const again = await operationsApi.applyPlaybook(SHIPMENT.exp0418, fcl.id);
    expect(again.created).toHaveLength(0);
    expect(again.skipped.every((s) => s.reason === "already_applied")).toBe(true);
    const partial = await operationsApi.applyPlaybook(SHIPMENT.exp0421, fcl.id);
    expect(partial.skipped.some((s) => s.reason === "anchor_unknown")).toBe(true);

    const created = await operationsApi.createPlaybook({ name: "LCL export", description: null, applies_to: "LCL", steps: [{ title: "Book CFS slot", anchor: "etd", offset_days: -4, at_hour: 11, priority: "normal", assignee: null, checklist: [] }] });
    expect((await rejects(operationsApi.createPlaybook({ name: "lcl export", description: null, applies_to: null, steps: created.steps }))).code).toBe("playbook_name_taken");
    expect((await rejects(operationsApi.createPlaybook({ name: "Bad", description: null, applies_to: null, steps: [] }))).kind).toBe("validation");
    const renamed = await operationsApi.updatePlaybook(created.id, { name: "LCL export, sea" }, etagFor(created.version));
    expect(renamed.version).toBe(2);
    expect((await rejects(operationsApi.updatePlaybook(created.id, { name: "x" }, etagFor(1)))).kind).toBe("precondition_failed");
    await operationsApi.archivePlaybook(created.id, etagFor(renamed.version));
    expect((await rejects(operationsApi.applyPlaybook(SHIPMENT.exp0418, created.id))).kind).toBe("not_found");
  });
});
