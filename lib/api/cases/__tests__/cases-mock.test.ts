import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError, etagFor } from "@/lib/api/core";
import { MOCK_MEMBERS, mockSession } from "@/lib/api/operations/mock-kit";
import { resetInboxMock } from "@/lib/api/inbox";
import { threadsSeed } from "@/lib/api/inbox/seed";
import { casesApi, caseDue, caseForThread, caseMoves, hoursProblem, resetCasesMock, transitionAllowed } from "..";
import { SEED_THREAD } from "../seed";

async function rejects(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected a rejection");
}

const threadWithParty = () => threadsSeed()[0].detail; // PO 4500-2231, Rhein Chemie: a party, no case
const threadNoParty = () => threadsSeed().find((t) => !t.detail.party_id)!.detail;

beforeEach(() => {
  resetCasesMock();
  resetInboxMock();
  mockSession.reset();
});
afterEach(() => mockSession.reset());

describe("list", () => {
  it("filters by status, owner, priority and overdue", async () => {
    const all = await casesApi.list();
    expect(all.items.length).toBe(6);
    expect((await casesApi.list({ overdue: true })).items.map((c) => c.priority)).toEqual(["urgent"]);
    expect((await casesApi.list({ status: ["resolved", "closed"] })).items.every((c) => ["resolved", "closed"].includes(c.status))).toBe(true);
    expect((await casesApi.list({ owner_id: MOCK_MEMBERS[1].id })).items.every((c) => c.owner_id === MOCK_MEMBERS[1].id)).toBe(true);
    expect((await casesApi.list({ priority: "low" })).items).toHaveLength(2);
    expect((await casesApi.list({ q: "bl draft" })).items).toHaveLength(1);
  });
});

describe("open from a conversation (AC1)", () => {
  it("creates the case linked to the conversation, with the party, a due time and the conversation's subject", async () => {
    const t = threadWithParty();
    const made = await casesApi.createFromThread(t.id, { category: "documents", priority: "high" });
    expect(made).toMatchObject({ source: "inbox", message_thread_id: t.id, party_id: t.party_id, subject: t.subject, status: "open", priority: "high", version: 1 });
    expect(made.ref).toMatch(/^CASE-26-\d{4}$/);
    expect(made.owner_id).toBe(mockSession.meId);
    expect(Date.parse(made.due_at!)).toBeGreaterThan(Date.now() + 23 * 3_600_000);
    expect(made.links.some((l) => l.subject_type === "message_thread" && l.subject_id === t.id)).toBe(true);
    expect(caseForThread((await casesApi.list()).items, t.id)?.id).toBe(made.id);
  });

  it("answers 409 thread_already_has_case the second time", async () => {
    const t = threadWithParty();
    await casesApi.createFromThread(t.id, { category: "documents", priority: "normal" });
    const err = await rejects(casesApi.createFromThread(t.id, { category: "quality", priority: "normal" }));
    expect(err.status).toBe(409);
    expect(err.code).toBe("thread_already_has_case");
    const seeded = await rejects(casesApi.createFromThread(SEED_THREAD.bl, { category: "other", priority: "normal" }));
    expect(seeded.code).toBe("thread_already_has_case");
  });

  it("needs a party and trade:write", async () => {
    expect((await rejects(casesApi.createFromThread(threadNoParty().id, { category: "other", priority: "normal" }))).code).toBe("no_party");
    mockSession.configure({ permissions: ["trade:read"] });
    expect((await rejects(casesApi.createFromThread(threadWithParty().id, { category: "other", priority: "normal" }))).status).toBe(403);
  });
});

describe("record writes (AC3)", () => {
  it("update needs If-Match: 428 without, 412 when stale, then the version moves on", async () => {
    const [c] = (await casesApi.list({ q: "Revised ETA" })).items;
    expect((await rejects(casesApi.update(c.id, { priority: "urgent" }, ""))).status).toBe(428);
    const saved = await casesApi.update(c.id, { priority: "urgent", owner_id: MOCK_MEMBERS[3].id }, etagFor(c.version));
    expect(saved).toMatchObject({ priority: "urgent", owner_id: MOCK_MEMBERS[3].id, owner_name: MOCK_MEMBERS[3].name, version: c.version + 1 });
    expect(Date.parse(saved.due_at!)).toBeLessThan(Date.now() + 5 * 3_600_000);
    const stale = await rejects(casesApi.update(c.id, { priority: "low" }, etagFor(c.version)));
    expect(stale.status).toBe(412);
  });

  it("links and unlinks records; the conversation link stays", async () => {
    const [c] = (await casesApi.list({ q: "BL draft" })).items;
    const [target] = await casesApi.linkTargets("EXP-0418");
    const linked = await casesApi.addLink(c.id, { subject_type: target.type, subject_id: target.id });
    expect(linked.links.some((l) => l.subject_id === target.id && l.ref === "EXP-0418")).toBe(true);
    expect((await casesApi.addLink(c.id, { subject_type: target.type, subject_id: target.id })).links.length).toBe(linked.links.length);
    const link = linked.links.find((l) => l.subject_id === target.id)!;
    const removed = await casesApi.removeLink(c.id, link.id);
    expect(removed.links.some((l) => l.id === link.id)).toBe(false);
    const thread = removed.links.find((l) => l.subject_type === "message_thread")!;
    expect((await rejects(casesApi.removeLink(c.id, thread.id))).status).toBe(409);
    expect((await rejects(casesApi.addLink(c.id, { subject_type: "invoice", subject_id: "00000000-0000-4000-8000-000000000000" }))).status).toBe(422);
  });

  it("resolving needs a note; only listed moves are allowed", async () => {
    const [c] = (await casesApi.list({ q: "Revised ETA" })).items;
    expect(transitionAllowed("open", "closed")).toBe(false);
    expect((await rejects(casesApi.transition(c.id, { to: "closed" }, etagFor(c.version)))).code).toBe("transition_not_allowed");
    const noNote = await rejects(casesApi.transition(c.id, { to: "resolved", resolution_note: "  " }, etagFor(c.version)));
    expect(noNote.status).toBe(422);
    expect(noNote.code).toBe("resolution_note_required");
    const resolved = await casesApi.transition(c.id, { to: "resolved", resolution_note: "Corrected BL draft v2 sent" }, etagFor(c.version));
    expect(resolved).toMatchObject({ status: "resolved", resolution_note: "Corrected BL draft v2 sent", overdue: false });
    const closed = await casesApi.transition(c.id, { to: "closed" }, etagFor(resolved.version));
    expect((await rejects(casesApi.update(c.id, { priority: "low" }, etagFor(closed.version)))).code).toBe("case_closed");
    const reopened = await casesApi.transition(c.id, { to: "reopened" }, etagFor(closed.version));
    expect(reopened).toMatchObject({ status: "reopened", closed_at: null, resolved_at: null });
  });
});

describe("response targets (AC4)", () => {
  it("manage settings to change them; due times follow the new hours", async () => {
    const s = await casesApi.getSettings();
    expect(s.response_hours).toEqual({ urgent: 4, high: 24, normal: 48, low: 120 });
    mockSession.configure({ permissions: ["trade:read", "trade:write"] });
    expect((await rejects(casesApi.updateSettings({ response_hours: { urgent: 2 } }, etagFor(s.version)))).status).toBe(403);
    mockSession.reset();
    expect((await rejects(casesApi.updateSettings({ response_hours: { urgent: 0 } }, etagFor(s.version)))).status).toBe(422);
    const next = await casesApi.updateSettings({ response_hours: { urgent: 2, high: 8 } }, etagFor(s.version));
    expect(next).toMatchObject({ version: s.version + 1, response_hours: { urgent: 2, high: 8, normal: 48, low: 120 } });
    expect((await rejects(casesApi.updateSettings({ response_hours: { low: 5 } }, etagFor(s.version)))).status).toBe(412);
    const made = await casesApi.createFromThread(threadWithParty().id, { category: "payment", priority: "urgent" });
    expect(Date.parse(made.due_at!) - Date.now()).toBeLessThan(2.1 * 3_600_000);
  });
});

describe("logic", () => {
  it("moves in work order and marks resolve as the one that needs a note", () => {
    expect(caseMoves("open").map((m) => [m.to, m.needsNote])).toEqual([["waiting_on_party", false], ["waiting_on_us", false], ["resolved", true]]);
    expect(caseMoves("resolved").map((m) => m.to)).toEqual(["closed", "reopened"]);
    expect(caseMoves("closed").map((m) => m.to)).toEqual(["reopened"]);
  });

  it("due: overdue is block tone and only for unresolved cases", () => {
    const now = Date.now();
    const at = (h: number) => new Date(now + h * 3_600_000).toISOString();
    expect(caseDue({ status: "open", due_at: at(-1), overdue: true }, now)).toEqual({ kind: "overdue", tone: "block" });
    expect(caseDue({ status: "open", due_at: at(-1), overdue: false }, now).kind).toBe("overdue");
    expect(caseDue({ status: "waiting_on_us", due_at: at(5), overdue: false }, now)).toEqual({ kind: "today", tone: "warn" });
    expect(caseDue({ status: "open", due_at: at(48), overdue: false }, now).kind).toBe("soon");
    expect(caseDue({ status: "resolved", due_at: at(-9), overdue: false }, now).kind).toBe("none");
  });

  it("response hours: whole hours from 1 to 1,440", () => {
    expect([hoursProblem(""), hoursProblem("0"), hoursProblem("1.5"), hoursProblem("1441"), hoursProblem("24")]).toEqual(["required", "range", "range", "range", null]);
  });
});
