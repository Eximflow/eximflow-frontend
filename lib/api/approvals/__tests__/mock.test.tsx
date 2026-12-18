import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApiError, setApiMode } from "@/lib/api/core";
import { callOp } from "@/lib/api/core/ops";
import { setCurrentDemo } from "@/lib/auth/demo";
import { subscribeMockStream, type StreamEvent } from "@/lib/api/stream";
import { resetAutonomyMock } from "@/lib/api/autonomy/mock/state";
import { POLICY_IDS } from "@/lib/api/autonomy/mock/fixtures";
import { getPolicyRow } from "@/lib/api/autonomy/mock/state";
import { resetMemoryMock, MEMORY_IDS, memoryApi } from "@/lib/api/memory";
import { APPROVAL_IDS as A, approvalsApi, approvalsKeys, httpApprovalsApi, resetApprovalsMockV2, useApproval, useApprovalLimits, useApprovalQueue, useApprove, useBatchApprove, useReject, useUndoApproval } from "../index";
import { partitionBatch } from "../logic";

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}

async function refusal(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error("expected a refusal");
}

const AS_IS = { allow_similar: false };

beforeEach(() => {
  resetAutonomyMock();
  resetMemoryMock();
  resetApprovalsMockV2();
  setApiMode("mock");
  setCurrentDemo(null);
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("approvals mock: reads", () => {
  it("lists pending with counts for every tab, newest first, paged", async () => {
    const page = await approvalsApi.list();
    expect(page.items.every((a) => a.status === "pending")).toBe(true);
    expect(page.counts.all).toBe(page.items.length);
    expect(page.counts.money).toBe(page.items.filter((a) => a.money).length);
    expect(page.items.map((a) => a.created_at)).toEqual([...page.items.map((a) => a.created_at)].sort().reverse());
    const money = await approvalsApi.list({ tab: "money" });
    expect(money.items.every((a) => a.money)).toBe(true);
    expect(money.counts).toEqual(page.counts);
    const small = await approvalsApi.list({}, { limit: 5 });
    expect(small.items).toHaveLength(5);
    expect(small.next_cursor).toBe("5");
    expect((await approvalsApi.list({ automation: "follow_ups" })).items.every((a) => a.automation === "follow_ups")).toBe(true);
    expect((await approvalsApi.list({ status: "all" })).items.length).toBeGreaterThan(page.items.length);
  });
  it("is reachable through the typed operations too", async () => {
    const page = await callOp("list_approvals", { query: { tab: "decisions" } });
    expect(page.items.length).toBeGreaterThan(0);
    expect((await callOp("get_approval", { path: { approval_id: A.blCorrection } })).id).toBe(A.blCorrection);
  });
  it("404s an unknown approval", async () => {
    expect((await refusal(approvalsApi.get("00000000-0000-4000-8000-000000000000"))).kind).toBe("not_found");
  });
});

describe("approvals mock: approve", () => {
  it("approves as is, queues an outbox item held for undo, and counts the streak", async () => {
    const before = getPolicyRow(POLICY_IDS.remindersOther).stats.consecutive_approved_as_is;
    const a = await approvalsApi.approve(A.phyto, AS_IS);
    expect(a.status).toBe("approved");
    expect(a.decided_by).toBeTruthy();
    expect(a.outbox_item_id).toBeTruthy();
    expect(Date.parse(a.outbox_not_before!)).toBeGreaterThan(Date.now());
    expect(getPolicyRow(POLICY_IDS.remindersOther).stats.consecutive_approved_as_is).toBe(before + 1);
    expect((await approvalsApi.list()).items.find((x) => x.id === A.phyto)).toBeUndefined();
  });
  it("approves with edits as edited-and-approved and resets the streak", async () => {
    const a = await approvalsApi.approve(A.cargoReady, { allow_similar: false, edits: { body: "Dear Ms Lan, the cargo-ready date please." } });
    expect(a.status).toBe("edited_and_approved");
    expect(a.final_payload?.body).toBe("Dear Ms Lan, the cargo-ready date please.");
    expect(a.edit_diff).toHaveProperty("body");
    expect(getPolicyRow(POLICY_IDS.remindersSuppliers).stats.consecutive_approved_as_is).toBe(0);
  });
  it("refuses a decided, expired or stale approval", async () => {
    await approvalsApi.approve(A.phyto, AS_IS);
    expect((await refusal(approvalsApi.approve(A.phyto, AS_IS))).code).toBe("already_decided");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 6 * 3_600_000);
    expect((await refusal(approvalsApi.approve(A.blCorrection, AS_IS))).code).toBe("expired");
    expect((await approvalsApi.get(A.blCorrection)).status).toBe("expired");
    vi.useRealTimers();
    expect((await refusal(approvalsApi.approve(A.cargoReady, AS_IS, { ifMatch: 'W/"9"' }))).kind).toBe("precondition_failed");
  });
  it("blocks a message the outbound check flags until it is edited clean", async () => {
    const e = await refusal(approvalsApi.approve(A.osakaLink, AS_IS));
    expect(e.code).toBe("scan_blocked");
    const ok = await approvalsApi.approve(A.osakaLink, { allow_similar: false, edits: { body: "Dear Mr Sato, the samples left today; we will confirm arrival." } });
    expect(ok.status).toBe("edited_and_approved");
    expect(ok.scan_findings).toEqual([]);
  });
  it("edits only messages", async () => {
    expect((await refusal(approvalsApi.approve(A.freightQuote, { allow_similar: false, edits: { body: "x" } }))).code).toBe("edit_not_allowed");
    expect((await refusal(approvalsApi.approve(A.cargoReady, { allow_similar: false, edits: { body: " " } }))).kind).toBe("validation");
  });
  it("checks approval limits and the role", async () => {
    setCurrentDemo("demo_ops");
    expect((await refusal(approvalsApi.approve(A.lcAmendment, AS_IS))).code).toBe("over_limit");
    expect((await approvalsApi.approve(A.freightQuote, AS_IS)).status).toBe("approved");
    setCurrentDemo("demo_finance");
    expect((await approvalsApi.approve(A.lcAmendment, AS_IS)).status).toBe("approved");
    setCurrentDemo("demo_viewer");
    expect((await refusal(approvalsApi.approve(A.phyto, AS_IS))).kind).toBe("forbidden");
  });
  it("allow similar: owners and admins only, never for never-automatic, raises the exact policy", async () => {
    setCurrentDemo("demo_ops");
    expect((await refusal(approvalsApi.approve(A.phyto, { allow_similar: true }))).code).toBe("allow_similar_role");
    setCurrentDemo("demo_owner");
    expect((await refusal(approvalsApi.approve(A.payFreight, { allow_similar: true }))).code).toBe("allow_similar_never");
    await approvalsApi.approve(A.phyto, { allow_similar: true });
    const p = getPolicyRow(POLICY_IDS.remindersOther);
    expect(p.level).toBe("ask_if_unsure");
    expect(p.conditions.party_ids).toEqual([(await approvalsApi.get(A.phyto)).recipient.party_id]);
  });
  it("applies internal decisions at once: confirming a fact, with no undo", async () => {
    const a = await approvalsApi.approve(A.memorySortex, AS_IS);
    expect(a.outbox_item_id).toBeNull();
    expect((await memoryApi.get(MEMORY_IDS.alNoorSortex)).status).toBe("confirmed");
  });
  it("settles a fact's approval when the fact is decided on its own screen", async () => {
    await memoryApi.reject(MEMORY_IDS.alNoorSortex, "Only for the EU orders");
    const a = await approvalsApi.get(A.memorySortex);
    expect(a.status).toBe("rejected");
    expect(a.reject_reason).toBe("Only for the EU orders");
  });
  it("emits approval events for live updates", async () => {
    const events: StreamEvent[] = [];
    const off = subscribeMockStream((e) => events.push(e));
    await approvalsApi.approve(A.phyto, AS_IS);
    off();
    expect(events.map((e) => e.type)).toContain("approval.approved");
  });
});

describe("approvals mock: reject, undo, report wrong", () => {
  it("needs a reason and learns from it; critical codes demote the policy", async () => {
    expect((await refusal(approvalsApi.reject(A.siGulf, { reason: "  " }))).kind).toBe("validation");
    const a = await approvalsApi.reject(A.vgmWhatsapp, { reason: "Wrong container number", reason_code: "wrong_fact" });
    expect(a).toMatchObject({ status: "rejected", reject_reason: "Wrong container number", reject_reason_code: "wrong_fact" });
    const p = getPolicyRow(POLICY_IDS.remindersForwarders);
    expect(p.level).toBe("always_ask");
    expect(p.demoted_reason).toBe("critical_error");
    await approvalsApi.reject(A.cargoReady, { reason: "Not needed", reason_code: "not_needed" });
    expect(getPolicyRow(POLICY_IDS.remindersSuppliers).level).toBe("ask_if_unsure");
  });
  it("undoes inside the window, refuses after", async () => {
    const a = await approvalsApi.approve(A.phyto, AS_IS);
    const r = await approvalsApi.undo(a.outbox_item_id!);
    expect(r.approval_status).toBe("cancelled");
    expect(r.outbox_item.status).toBe("cancelled");
    expect((await approvalsApi.get(A.phyto)).reject_reason).toBe("undone");
    expect((await refusal(approvalsApi.undo(a.outbox_item_id!))).code).toBe("undo_closed");
    const sent = await approvalsApi.get(A.autoSent);
    expect((await refusal(approvalsApi.undo(sent.outbox_item_id!))).code).toBe("undo_closed");
    const open = await approvalsApi.get(A.autoOpen);
    expect((await approvalsApi.undo(open.outbox_item_id!)).approval_status).toBe("cancelled");
  });
  it("reports an automatic action as wrong and demotes its policy", async () => {
    const auto = await approvalsApi.get(A.autoSent);
    const r = await approvalsApi.reportWrong(auto.outbox_item_id!, "wrong_recipient", "Minh left the company");
    expect(r).toMatchObject({ demoted: true, policy_id: POLICY_IDS.remindersForwarders });
    const person = await approvalsApi.get(A.approvedPriya);
    expect((await refusal(approvalsApi.reportWrong(person.outbox_item_id!, "tone"))).code).toBe("not_automatic");
  });
});

describe("approvals http adapter", () => {
  it("calls the contract's paths with If-Match and only the allowed reject fields", async () => {
    setApiMode("http");
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ items: [], counts: { all: 0, deadline_risk: 0, money: 0, decisions: 0 }, next_cursor: null }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    await httpApprovalsApi.list({ tab: "money" }, { limit: 20 });
    await httpApprovalsApi.approve(A.phyto, { allow_similar: false }, { ifMatch: 'W/"1"' });
    await httpApprovalsApi.reject(A.phyto, { reason: "No", reason_code: "tone" });
    await httpApprovalsApi.undo("ob-1");
    await httpApprovalsApi.limits();
    expect(calls[0].url).toContain("/api/v1/approvals?status=pending&tab=money&limit=20");
    expect(calls[1].url).toContain(`/api/v1/approvals/${A.phyto}/approve`);
    expect((calls[1].init.headers as Record<string, string>)["If-Match"]).toBe('W/"1"');
    expect(JSON.parse(String(calls[2].init.body))).toEqual({ reason: "No", reason_code: "tone" });
    expect(calls[3].url).toContain("/api/v1/outbox/ob-1/undo");
    expect(calls[4].url).toContain("/api/v1/settings/approval-limits");
  });
});

describe("approvals hooks", () => {
  it("approve takes the item out of the queue and the counts at once", async () => {
    const { client, wrapper } = setup();
    const { result } = renderHook(() => ({ q: useApprovalQueue(), approve: useApprove() }), { wrapper });
    await waitFor(() => expect(result.current.q.items.length).toBeGreaterThan(0));
    const total = result.current.q.counts!.all;
    const target = result.current.q.items.find((a) => a.id === A.phyto)!;
    let pendingPromise: Promise<unknown>;
    act(() => {
      pendingPromise = result.current.approve.mutateAsync({ approval: target });
    });
    await waitFor(() => expect(result.current.q.items.find((a) => a.id === A.phyto)).toBeUndefined());
    await act(() => pendingPromise);
    await waitFor(() => expect(result.current.q.counts!.all).toBe(total - 1));
    expect(client.getQueryData<{ status: string }>(approvalsKeys.detail(A.phyto))?.status).toBe("approved");
  });
  it("a refused approve puts the item back", async () => {
    setCurrentDemo("demo_ops");
    const { wrapper } = setup();
    const { result } = renderHook(() => ({ q: useApprovalQueue(), approve: useApprove(), limits: useApprovalLimits() }), { wrapper });
    await waitFor(() => expect(result.current.q.items.length).toBeGreaterThan(0));
    const lc = result.current.q.items.find((a) => a.id === A.lcAmendment)!;
    await act(async () => {
      await expect(result.current.approve.mutateAsync({ approval: lc })).rejects.toBeInstanceOf(ApiError);
    });
    await waitFor(() => expect(result.current.q.items.find((a) => a.id === A.lcAmendment)).toBeDefined());
    expect(result.current.limits.data?.role_limits.length).toBeGreaterThan(0);
  });
  it("reject, batch approve and undo", async () => {
    const { wrapper } = setup();
    const { result } = renderHook(() => ({ q: useApprovalQueue(), reject: useReject(), batch: useBatchApprove(), undo: useUndoApproval(), one: useApproval(A.cargoReady) }), { wrapper });
    await waitFor(() => expect(result.current.q.items.length).toBeGreaterThan(0));
    await act(() => result.current.reject.mutateAsync({ approval: result.current.q.items.find((a) => a.id === A.siGulf)!, reason: "Booking moved", reasonCode: "not_needed" }));
    await waitFor(() => expect(result.current.q.items.find((a) => a.id === A.siGulf)).toBeUndefined());
    const { eligible } = partitionBatch(result.current.q.items, Date.now());
    let results: Awaited<ReturnType<typeof result.current.batch.mutateAsync>> = [];
    await act(async () => {
      results = await result.current.batch.mutateAsync(eligible);
    });
    expect(results.filter((r) => !r.ok).map((r) => [r.id, String(r.error)])).toEqual([]);
    await waitFor(() => expect(result.current.q.items.find((a) => eligible.some((e) => e.id === a.id))).toBeUndefined());
    const cargo = results.find((r) => r.id === A.cargoReady)!.approval!;
    const undone = await act(() => result.current.undo.mutateAsync(cargo.outbox_item_id!));
    expect(undone.approval_status).toBe("cancelled");
    await waitFor(() => expect(result.current.one.data?.status).toBe("cancelled"));
  });
});
