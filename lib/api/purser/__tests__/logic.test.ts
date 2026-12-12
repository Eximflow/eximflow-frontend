import { describe, expect, it } from "vitest";
import en from "@/messages/en/purser.json";
import {
  allPromptKeys,
  applyStreamEvent,
  draftsOf,
  emptyLiveAnswer,
  filterConversations,
  groupByRecency,
  liveStepLabel,
  mergeMessages,
  parseContent,
  plainText,
  stopKey,
  suggestedPrompts,
  titleFromQuestion,
  toMessageView,
  toToolCalls,
  validateQuestion,
} from "@/lib/api/purser/logic";
import type { PurserMessageRead } from "@/lib/api/purser/types";
import type { StreamEvent } from "@/lib/api/stream/types";

const SHIP = "5a000000-0000-4000-8000-0000000001a5";
const DOC = "d0000000-0000-4000-8000-000000000001";
const FAKE = "99999999-0000-4000-8000-000000000000";
const cites = [
  { type: "shipment", id: SHIP, label: "EXP-0421" },
  { type: "document", id: DOC, label: "BL draft v3" },
];

function msg(p: Partial<PurserMessageRead>): PurserMessageRead {
  return {
    id: "m1",
    conversation_id: "c1",
    seq: 2,
    role: "assistant",
    content: "",
    status: "complete",
    stop_reason: null,
    tool_calls: [],
    citations: [],
    read_untrusted: false,
    approval_ids: [],
    memory_ids: [],
    created_at: "2026-12-02T10:00:00Z",
    ...p,
  };
}

describe("citations", () => {
  it("turns known markers into record chips with routes and drops unknown ones", () => {
    const segs = parseContent(`See [[shipment:${SHIP}]] and [[ document : ${DOC} ]] but not [[shipment:${FAKE}]].`, cites);
    expect(segs).toEqual([
      { kind: "text", text: "See " },
      { kind: "citation", type: "shipment", id: SHIP, label: "EXP-0421", href: `/shipments/${SHIP}` },
      { kind: "text", text: " and " },
      { kind: "citation", type: "document", id: DOC, label: "BL draft v3", href: `/documents/${DOC}` },
      { kind: "text", text: " but not ." },
    ]);
  });

  it("keeps the backend's unverified note as its own segment", () => {
    const segs = parseContent("Booked on (unverified reference) yesterday.", []);
    expect(segs.map((s) => s.kind)).toEqual(["text", "unverified", "text"]);
  });

  it("gives plain text with labels in place of markers", () => {
    expect(plainText(`Next: [[shipment:${SHIP}]].`, cites)).toBe("Next: EXP-0421.");
  });

  it("routes memories and conversations that aren't records", () => {
    const segs = parseContent(`[[memory:${FAKE}]]`, [{ type: "memory", id: FAKE, label: "Sortex report" }]);
    expect(segs[0]).toMatchObject({ kind: "citation", href: `/automations?memory=${FAKE}` });
  });
});

describe("tool calls and drafts", () => {
  it("reads loosely typed tool calls defensively", () => {
    const calls = toToolCalls([{ id: "t1", name: "list_cutoffs", status: "ok", arguments: { window_days: 7 }, records: [{ type: "shipment", id: SHIP, label: "EXP-0421" }, { junk: 1 }], message: null }, { status: "weird" }]);
    expect(calls[0]).toMatchObject({ id: "t1", name: "list_cutoffs", status: "ok", records: [{ type: "shipment", id: SHIP, label: "EXP-0421" }] });
    expect(calls[1]).toMatchObject({ id: "call_1", name: "unknown", status: "error", records: [] });
  });

  it("pairs each successful draft with the next approval id, in order", () => {
    const m = msg({
      approval_ids: ["ap1", "ap2"],
      tool_calls: [
        { id: "t1", name: "get_party", status: "ok", arguments: {}, records: [], message: null },
        { id: "t2", name: "draft_message", status: "ok", arguments: {}, records: [], message: "Drafted and waiting in Approvals: Buyer update to Demo Noor" },
        { id: "t3", name: "draft_message", status: "denied", arguments: { subject: "Second" }, records: [], message: "This isn't available to you in Purser." },
        { id: "t4", name: "propose_rule", status: "ok", arguments: {}, records: [], message: "Suggested rule waiting in Approvals: Sortex report" },
      ],
    });
    const d = draftsOf(m);
    expect(d).toHaveLength(3);
    expect(d[0]).toMatchObject({ approvalId: "ap1", kind: "message", summary: "Buyer update to Demo Noor", opens: "approval", href: "/approvals?id=ap1", failed: false });
    expect(d[1]).toMatchObject({ approvalId: null, failed: true });
    expect(d[2]).toMatchObject({ approvalId: "ap2", kind: "rule", summary: "Sortex report" });
  });

  it("opens a drafted quotation as its form", () => {
    const q = "40000000-0000-4000-8000-000000000075";
    const d = draftsOf(msg({ approval_ids: ["ap9"], tool_calls: [{ id: "t1", name: "draft_quotation", status: "ok", arguments: {}, records: [{ type: "quotation", id: q, label: "QT-26-117" }], message: null }] }));
    expect(d[0]).toMatchObject({ opens: "form", href: `/sales/quotations/${q}`, approvalId: "ap9" });
  });
});

describe("messages", () => {
  it("maps stop reasons to catalogue keys that exist", () => {
    expect(stopKey(msg({}))).toBeNull();
    expect(stopKey(msg({ status: "stopped", stop_reason: "turn_budget" }))).toBe("stopped.turn_budget");
    expect(stopKey(msg({ status: "failed" }))).toBe("stopped.failed");
    for (const r of ["step_limit", "turn_budget", "tenant_budget", "rate_limited", "providers_unavailable", "no_answer", "failed", "byYou"]) {
      expect(en.stopped[r as keyof typeof en.stopped]).toBeTruthy();
    }
  });

  it("builds view models: users stay plain, answers get chips and drafts", () => {
    const user = toMessageView(msg({ role: "user", content: `[[shipment:${SHIP}]] literally` }));
    expect(user.segments).toEqual([{ kind: "text", text: `[[shipment:${SHIP}]] literally` }]);
    const a = toMessageView(msg({ content: `On [[shipment:${SHIP}]]`, citations: cites, read_untrusted: true }));
    expect(a.segments[1]).toMatchObject({ kind: "citation" });
    expect(a.citations[0].href).toBe(`/shipments/${SHIP}`);
    expect(a.readUntrusted).toBe(true);
  });

  it("merges pages and optimistic rows by id, in seq order", () => {
    const out = mergeMessages([msg({ id: "b", seq: 2 }), msg({ id: "a", seq: 1 })], [msg({ id: "b", seq: 2, content: "new" }), msg({ id: "c", seq: 3 })]);
    expect(out.map((m) => m.id)).toEqual(["a", "b", "c"]);
    expect(out[1].content).toBe("new");
  });
});

describe("live answer reducer", () => {
  const ev = (type: string, payload: Record<string, unknown>, subject = "c1"): StreamEvent => ({ id: Math.random().toString(), type, subject_type: "purser_conversation", subject_id: subject, payload });

  it("folds deltas in seq order, ignores repeats and other conversations", () => {
    let s = emptyLiveAnswer("c1");
    s = applyStreamEvent(s, ev("purser.delta", { message_id: "m1", seq: 2, text: "world" }));
    s = applyStreamEvent(s, ev("purser.delta", { message_id: "m1", seq: 1, text: "Hello " }));
    s = applyStreamEvent(s, ev("purser.delta", { message_id: "m1", seq: 1, text: "Hello " }));
    s = applyStreamEvent(s, ev("purser.delta", { message_id: "m9", seq: 3, text: "other answer" }));
    s = applyStreamEvent(s, ev("purser.delta", { message_id: "m1", seq: 3, text: "!" }, "c2"));
    expect(s.text).toBe("Hello world");
    expect(s.messageId).toBe("m1");
  });

  it("tracks tools from running to done and shows the running step", () => {
    let s = emptyLiveAnswer("c1");
    s = applyStreamEvent(s, ev("purser.tool", { message_id: "m1", call_id: "t1", name: "list_cutoffs", status: "running", label: "Looking up cut-offs" }));
    expect(liveStepLabel(s)).toBe("Looking up cut-offs");
    s = applyStreamEvent(s, ev("purser.tool", { message_id: "m1", call_id: "t1", name: "list_cutoffs", status: "ok" }));
    expect(s.tools).toEqual([{ callId: "t1", name: "list_cutoffs", status: "ok", label: "Looking up cut-offs" }]);
    expect(liveStepLabel(s)).toBeNull();
    s = applyStreamEvent(s, ev("purser.message.completed", { message_id: "m1", status: "complete", approval_ids: [] }));
    expect(s.done).toBe(true);
  });
});

describe("questions and history", () => {
  it("validates questions like the API (1–4000 characters)", () => {
    expect(validateQuestion("   ")).toBe("empty");
    expect(validateQuestion("x".repeat(4001))).toBe("tooLong");
    expect(validateQuestion("What could miss the vessel?")).toBeNull();
  });

  it("titles a conversation from the first question", () => {
    expect(titleFromQuestion("  What   could\nmiss ")).toBe("What could miss");
    expect(titleFromQuestion("a ".repeat(300)).length).toBe(200);
  });

  it("filters titles by every word", () => {
    const list = [{ title: "Remind Demo Noor about EXP-0421" }, { title: "Overdue invoices" }, { title: null }];
    expect(filterConversations(list, "noor exp")).toHaveLength(1);
    expect(filterConversations(list, "")).toHaveLength(3);
  });

  it("groups history by recency", () => {
    const now = new Date(2026, 11, 2, 15, 0);
    const at = (d: number) => new Date(2026, 11, 2 - d, 10, 0).toISOString();
    const g = groupByRecency([{ last_message_at: at(0), created_at: at(0) }, { last_message_at: null, created_at: at(1) }, { last_message_at: at(4), created_at: at(9) }, { last_message_at: at(30), created_at: at(30) }], now);
    expect(g.map((x) => x.group)).toEqual(["today", "yesterday", "week", "older"]);
  });
});

describe("suggested prompts", () => {
  const owner = ["trade:read", "trade:write", "finance:read"];

  it("picks prompts for the page, record prompts with the reference", () => {
    expect(suggestedPrompts({ pathname: "/shipments", permissions: owner }).map((p) => p.key)).toEqual(["missVessel", "docsPending", "etaSlips"]);
    expect(suggestedPrompts({ pathname: "/shipments/abc", permissions: owner, recordRef: "EXP-0418" })).toEqual([
      { key: "shipmentStatus", values: { ref: "EXP-0418" } },
      { key: "shipmentBlockers", values: { ref: "EXP-0418" } },
      { key: "draftBuyerUpdate", values: { ref: "EXP-0418" } },
    ]);
    expect(suggestedPrompts({ pathname: "/", permissions: owner }).map((p) => p.key)).toContain("missVessel");
    expect(suggestedPrompts({ pathname: "/settings/company", permissions: owner }).map((p) => p.key)).toEqual(["waitingOnUs", "thisWeek"]);
  });

  it("leaves out prompts the role can't use", () => {
    expect(suggestedPrompts({ pathname: "/payments", permissions: ["trade:read"] })).toEqual([]);
    expect(suggestedPrompts({ pathname: "/shipments/x", permissions: ["trade:read"], recordRef: "EXP-1" }).map((p) => p.key)).toEqual(["shipmentStatus", "shipmentBlockers"]);
  });

  it("has English copy for every prompt", () => {
    for (const k of allPromptKeys()) expect(en.prompts[k as keyof typeof en.prompts], k).toBeTruthy();
  });
});
