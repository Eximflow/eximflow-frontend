import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me";
import { setCurrentDemo } from "@/lib/auth/demo";
import { subscribeMockStream } from "@/lib/api/stream/mock";
import type { StreamEvent } from "@/lib/api/stream/types";
import { resetAiAdminMock } from "@/lib/api/ai-admin";
import { SKILL_IDS } from "@/lib/api/ai-admin/fixtures";
import { applyStreamEvent, draftsOf, emptyLiveAnswer, purserApi, resetPurserMock, toToolCalls } from "@/lib/api/purser";

async function failure(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected the call to fail");
}

beforeEach(() => {
  setApiMode("mock");
  resetPurserMock();
  resetAiAdminMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("conversations", () => {
  it("lists the person's conversations, newest first, in pages", async () => {
    const page = await purserApi.conversations({ limit: 3 });
    expect(page.items).toHaveLength(3);
    expect(page.next_cursor).toBe("3");
    const times = page.items.map((c) => Date.parse(c.last_message_at ?? c.created_at));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    const rest = await purserApi.conversations({ cursor: page.next_cursor, limit: 50, include_archived: true });
    expect(rest.items.some((c) => c.status === "archived")).toBe(true);
  });

  it("creates a conversation, with a skill only when it has an active version", async () => {
    const c = await purserApi.create({ title: "Freight check" });
    expect(c).toMatchObject({ title: "Freight check", status: "active", message_count: 0, skill_id: null });
    const s = await purserApi.create({ skill: "owner brief" });
    expect(s.skill_id).toBe(SKILL_IDS.ownerBrief);
    const err = await failure(purserApi.create({ skill: "Freight comparison" }));
    expect(err.status).toBe(400);
    expect(err.code).toBe("skill_not_active");
  });

  it("archives and restores; both are idempotent and the list hides archived unless asked (AC1, AC2)", async () => {
    const [first] = (await purserApi.conversations()).items;
    expect((await purserApi.archive(first.id)).status).toBe("archived");
    expect((await purserApi.archive(first.id)).status).toBe("archived");
    expect((await purserApi.conversations({ limit: 50 })).items.some((c) => c.id === first.id)).toBe(false);
    expect((await purserApi.conversations({ limit: 50, include_archived: true })).items.some((c) => c.id === first.id)).toBe(true);
    expect((await purserApi.restore(first.id)).status).toBe("active");
    expect((await purserApi.restore(first.id)).status).toBe("active");
    expect((await purserApi.conversations({ limit: 50 })).items.some((c) => c.id === first.id)).toBe(true);
    expect((await failure(purserApi.archive("nope"))).kind).toBe("not_found");
  });

  it("keeps the list readable and archive/restore working with Purser off (AC4)", async () => {
    const [first] = (await purserApi.conversations()).items;
    setMockWorkspaceAi(false);
    expect((await purserApi.conversations({ limit: 5 })).items.length).toBeGreaterThan(0);
    expect((await purserApi.archive(first.id)).status).toBe("archived");
    expect((await purserApi.restore(first.id)).status).toBe("active");
  });
});

describe("asking", () => {
  it("streams tool and text frames, then stores the answer with citations", async () => {
    const c = await purserApi.create({});
    const frames: StreamEvent[] = [];
    const off = subscribeMockStream((e) => frames.push(e));
    const answer = await purserApi.ask(c.id, "What could miss the vessel this week?");
    off();
    const types = frames.map((f) => f.type);
    expect(types[0]).toBe("purser.tool");
    expect(types).toContain("purser.delta");
    expect(types.at(-1)).toBe("purser.message.completed");
    // the live reducer rebuilds exactly the stored text
    const live = frames.reduce(applyStreamEvent, emptyLiveAnswer(c.id));
    expect(live.text).toBe(answer.content);
    expect(live.done).toBe(true);
    expect(answer.citations.map((x) => x.label)).toEqual(expect.arrayContaining(["EXP-0421", "EXP-0418"]));
    expect(answer.approval_ids).toEqual([]);
    const detail = await purserApi.conversation(c.id);
    expect(detail.title).toBe("What could miss the vessel this week?");
    expect(detail.messages.map((m) => [m.seq, m.role])).toEqual([[1, "user"], [2, "assistant"]]);
    expect(detail.message_count).toBe(2);
  });

  it("drafts into Approvals and never sends", async () => {
    const c = await purserApi.create({});
    const answer = await purserApi.ask(c.id, "Remind Demo Noor about EXP-0421");
    expect(answer.approval_ids).toHaveLength(1);
    expect(draftsOf(answer)[0]).toMatchObject({ kind: "message", opens: "approval", approvalId: answer.approval_ids[0] });
    expect(answer.content).toMatch(/waiting in Approvals/);
  });

  it("denies tools the role can't use", async () => {
    setCurrentDemo("demo_viewer");
    const c = await purserApi.create({});
    const answer = await purserApi.ask(c.id, "Which invoices are overdue?");
    expect(toToolCalls(answer.tool_calls)[0]).toMatchObject({ name: "get_receivables", status: "denied" });
    expect(answer.citations).toEqual([]);
    const draft = await purserApi.ask(c.id, "Draft an update for Demo Noor");
    expect(draft.approval_ids).toEqual([]);
  });

  it("takes no further step after reading outside content", async () => {
    const c = await purserApi.create({});
    const answer = await purserApi.ask(c.id, "Draft a reply to the latest email from Demo Noor");
    const calls = toToolCalls(answer.tool_calls);
    expect(calls.map((x) => [x.name, x.status])).toEqual([
      ["search_messages", "ok"],
      ["draft_message", "blocked_untrusted"],
    ]);
    expect(answer.read_untrusted).toBe(true);
    expect(answer.approval_ids).toEqual([]);
  });

  it("limits tools to a skill's allow-list", async () => {
    const c = await purserApi.create({ skill: "Owner brief" });
    const answer = await purserApi.ask(c.id, "Remind Demo Noor about EXP-0421");
    expect(toToolCalls(answer.tool_calls).find((x) => x.name === "draft_message")?.status).toBe("denied");
  });

  it("stops at the step limit with a reason", async () => {
    const c = await purserApi.create({});
    const answer = await purserApi.ask(c.id, "Summarise everything since we started");
    expect(answer).toMatchObject({ status: "stopped", stop_reason: "step_limit" });
  });

  it("refuses empty questions, archived conversations and AI off", async () => {
    const c = await purserApi.create({});
    const empty = await failure(purserApi.ask(c.id, "   "));
    expect(empty.kind).toBe("validation");
    expect(empty.fieldErrors).toEqual({ content: "Ask a question." });
    const archived = (await purserApi.conversations({ limit: 50, include_archived: true })).items.find((x) => x.status === "archived")!;
    expect((await failure(purserApi.ask(archived.id, "Hello"))).code).toBe("conversation_archived");
    expect((await failure(purserApi.ask("nope", "Hello"))).kind).toBe("not_found");
    setMockWorkspaceAi(false);
    expect((await failure(purserApi.ask(c.id, "Hello"))).kind).toBe("ai_disabled");
  });
});

describe("http adapter", () => {
  it("calls the contract's paths with an Idempotency-Key on ask", async () => {
    setApiMode("http");
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ items: [], next_cursor: null }), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    await purserApi.conversations({ limit: 10 });
    await purserApi.ask("c-1", "Hello", { idempotencyKey: "k-1" });
    await purserApi.archive("c-1");
    await purserApi.conversations({ include_archived: true });
    expect(calls[0].url).toMatch(/\/api\/v1\/purser\/conversations\?limit=10$/);
    expect(calls[1].url).toMatch(/\/purser\/conversations\/c-1\/messages$/);
    expect(calls[1].init.method).toBe("POST");
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ content: "Hello" });
    expect((calls[1].init.headers as Record<string, string>)["Idempotency-Key"]).toBe("k-1");
    expect(calls[2].url).toMatch(/\/purser\/conversations\/c-1\/archive$/);
    expect(calls[2].init.method).toBe("POST");
    expect(calls[3].url).toMatch(/\/purser\/conversations\?include_archived=true$/);
  });
});
