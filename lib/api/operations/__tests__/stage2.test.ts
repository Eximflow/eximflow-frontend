import { beforeEach, describe, expect, it } from "vitest";
import { callOp } from "@/lib/api/core";
import { mockSession, operationsApi, planPlaybook, resetOperationsMock, tasksApi } from "..";
import { SHIPMENT } from "../seed";
import { messagesApi, resetMessagesMock } from "@/lib/api/messages";
import { PARTY, SUBJECT } from "@/lib/api/messages/seed";
// F0's record-level tasks module registers its own demo handlers only when none exist; ours must win either way.
import "@/lib/api/tasks";

beforeEach(() => {
  resetOperationsMock();
  resetMessagesMock();
  mockSession.reset();
});

describe("one tasks store for My tasks and a record's TasksPanel", () => {
  it("serves F0's /tasks operations from the Home and work store", async () => {
    const created = await tasksApi.create({ title: "Book survey", subject_type: "shipment", subject_id: SHIPMENT.exp0418, priority: "normal" });
    // What a record's TasksPanel calls (callOp → the registered mock handler) sees the same task…
    const onRecord = await callOp("list_tasks", { query: { subject_type: "shipment", subject_id: SHIPMENT.exp0418 } });
    expect(onRecord.items.map((t) => t.id)).toContain(created.id);
    // …and a change there shows in My tasks.
    await callOp("update_task", { path: { task_id: created.id }, body: { status: "done" }, ifMatch: `W/"${created.version}"` });
    const mine = await tasksApi.list({ assignee: "me", open: true });
    expect(mine.items.map((t) => t.id)).not.toContain(created.id);
  });
});

describe("TSK-04 shipment plan", () => {
  it("gives the dates a playbook counts from and the owner", async () => {
    const plan = await operationsApi.shipmentPlan(SHIPMENT.exp0418);
    expect(plan.ref).toBe("EXP-0418");
    expect(plan.dates.etd).toBeTruthy();
    const { items } = await operationsApi.listPlaybooks();
    const preview = planPlaybook(items[0].steps, plan.dates, { timeZone: "Asia/Kolkata", ownerId: plan.owner_user_id });
    expect(preview.every((p) => p.due_at || p.unresolved_anchor)).toBe(true);
  });

  it("refuses an unknown shipment", async () => {
    await expect(operationsApi.shipmentPlan("nope")).rejects.toMatchObject({ status: 404 });
  });
});

describe("messages: party and record party", () => {
  it("names the party and finds a record's party", async () => {
    const p = await messagesApi.party(PARTY.rhein);
    expect(p).toMatchObject({ name: "Demo Chemie Handel GmbH", country: "DE" });
    expect(await messagesApi.recordParty({ type: "party", id: PARTY.porto })).toBe(PARTY.porto);
    expect(await messagesApi.recordParty({ type: "shipment", id: SUBJECT.exp0418 })).toBeTruthy();
    expect(await messagesApi.recordParty({ type: "shipment", id: "unknown" })).toBeNull();
  });
});
