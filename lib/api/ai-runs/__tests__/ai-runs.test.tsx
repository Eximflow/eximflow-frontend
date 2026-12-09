import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApiError, setApiMode } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetAutonomyMock } from "@/lib/api/autonomy/mock/state";
import { APPROVAL_IDS, approvalsApi, resetApprovalsMockV2, useApprove } from "@/lib/api/approvals";
import { SHIPMENT_IDS } from "@/lib/api/approvals/mock/fixtures";
import { aiRunsApi, httpAiRunsApi, jobOptions, needsAttention, outcomeFromApproval, outcomeTone, resetAiRunsMock, runTotals, timeline, toActivityItem, useAiActivity, useAiRun, useAiRuns } from "../index";

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}

beforeEach(() => {
  resetAutonomyMock();
  resetApprovalsMockV2();
  resetAiRunsMock();
  setApiMode("mock");
  setCurrentDemo(null);
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("runs mock", () => {
  it("lists runs newest first with filters", async () => {
    const page = await aiRunsApi.list({}, { limit: 200 });
    expect(page.items.length).toBeGreaterThan(25);
    expect(page.items.map((r) => r.created_at)).toEqual([...page.items.map((r) => r.created_at)].sort().reverse());
    expect(page.items[0]).not.toHaveProperty("calls");
    expect(page.items[0]).not.toHaveProperty("confidence");
    const logistics = await aiRunsApi.list({ desk: "logistics" }, { limit: 200 });
    expect(logistics.items.every((r) => r.desk === "logistics")).toBe(true);
    expect((await aiRunsApi.list({ mode: "shadow" })).items.every((r) => r.mode === "shadow")).toBe(true);
    expect((await aiRunsApi.list({ job: "document_reading" })).items.every((r) => r.job === "document_reading")).toBe(true);
    expect((await aiRunsApi.list({ outcome: "needs_review" })).items).toHaveLength(1);
  });
  it("follows the approval behind a run", async () => {
    const a = await approvalsApi.get(APPROVAL_IDS.phyto);
    expect((await aiRunsApi.get(a.ai_run_id!)).outcome).toBe("waiting");
    await approvalsApi.approve(a.id, { allow_similar: false });
    expect((await aiRunsApi.get(a.ai_run_id!)).outcome).toBe("approved");
    const auto = await approvalsApi.get(APPROVAL_IDS.autoSent);
    expect((await aiRunsApi.get(auto.ai_run_id!)).outcome).toBe("wrote_data");
  });
  it("returns run detail with calls, links and exact cost", async () => {
    const a = await approvalsApi.get(APPROVAL_IDS.blCorrection);
    const r = await aiRunsApi.get(a.ai_run_id!);
    expect(r.calls.length).toBeGreaterThan(0);
    expect(r.links).toMatchObject({ approval_id: a.id, documents: expect.any(Array), audit_count: expect.any(Number) });
    expect(r.cost_usd).toMatch(/^\d+\.\d{6}$/);
    expect(r).not.toHaveProperty("steps");
    expect(r).not.toHaveProperty("evidence");
    await expect(aiRunsApi.get("nope")).rejects.toBeInstanceOf(ApiError);
  });
  it("hides costs from roles that cannot see them", async () => {
    setCurrentDemo("demo_viewer");
    const page = await aiRunsApi.list({}, { limit: 200 });
    expect(page.items.every((r) => r.cost_usd === null)).toBe(true);
    const a = await approvalsApi.get(APPROVAL_IDS.blCorrection);
    const r = await aiRunsApi.get(a.ai_run_id!);
    expect(r.cost_usd).toBeNull();
    expect(r.calls.every((c) => c.cost_usd === null)).toBe(true);
    expect(runTotals(page.items).costUsd).toBeNull();
  });
  it("builds a record's activity feed from its runs", async () => {
    const feed = await aiRunsApi.activity("shipment", SHIPMENT_IDS["EXP-0418"]);
    expect(feed.items.length).toBeGreaterThan(0);
    expect(feed.items.some((e) => e.kind === "proposed" && e.outcome === "pending")).toBe(true);
    expect(feed.items.map((e) => e.at)).toEqual([...feed.items.map((e) => e.at)].sort().reverse());
  });
  it("http adapter calls list_ai_runs, get_ai_run and list_ai_activity with every filter and the cursor", async () => {
    setApiMode("http");
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      const run = { id: "r1", job: "smart_inbox", job_label: "Smart inbox", desk: null, summary: "s", created_at: "2026-12-02T10:00:00Z", outcome: "waiting", approval_id: "a1" };
      return new Response(JSON.stringify(url.includes("/ai/runs/") ? { ...run, calls: [], links: { documents: [], audit_count: 0 } } : { items: [run], next_cursor: "c2" }), { status: 200, headers: { "content-type": "application/json" } });
    });
    const page = await httpAiRunsApi.list({ desk: "sales", job: "smart_inbox", outcome: "shadow", status: "failed", mode: "shadow" }, { cursor: "c1", limit: 20 });
    expect(page.next_cursor).toBe("c2");
    await httpAiRunsApi.get("r1");
    const feed = await httpAiRunsApi.activity("invoice", "i1", { cursor: "c1" });
    expect(feed.items[0]).toMatchObject({ run_id: "r1", approval_id: "a1", outcome: "pending", source: "Smart inbox" });
    expect(feed.next_cursor).toBe("c2");
    const q = new URL(urls[0], "http://x").searchParams;
    expect(Object.fromEntries(q)).toMatchObject({ desk: "sales", job: "smart_inbox", outcome: "shadow", status: "failed", mode: "shadow", cursor: "c1", limit: "20" });
    expect(urls[0]).toContain("/api/v1/ai/runs?");
    expect(urls[1]).toContain("/api/v1/ai/runs/r1");
    expect(urls[2]).toContain("/api/v1/ai/activity?subject_type=invoice&subject_id=i1&cursor=c1");
  });
  it("an unknown run id is a not-found error over http", async () => {
    setApiMode("http");
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ code: "not_found", title: "Not found", detail: "AI run not found", status: 404 }), { status: 404, headers: { "content-type": "application/problem+json" } }));
    await expect(httpAiRunsApi.get("nope")).rejects.toBeInstanceOf(ApiError);
  });
});

describe("runs logic", () => {
  it("maps approval statuses to outcomes and tones", () => {
    expect(outcomeFromApproval({ status: "approved", decided_by_policy: true })).toBe("wrote_data");
    expect(outcomeFromApproval({ status: "approved", decided_by_policy: false })).toBe("approved");
    expect(outcomeFromApproval({ status: "cancelled", decided_by_policy: true })).toBe("undone");
    expect(outcomeTone("failed")).toBe("block");
    expect(outcomeTone("shadow")).toBe("ai");
    expect(needsAttention({ outcome: "no_action", status: "deferred" })).toBe(true);
    expect(needsAttention({ outcome: "approved", status: "succeeded" })).toBe(false);
  });
  it("lays provider calls out as a waterfall", () => {
    const call = (id: string, at: string, latency_ms: number) => ({ id, created_at: at, attempt: 1, purpose: "primary", status: "succeeded", model: "m", provider: "p", input_tokens: 1, output_tokens: 1, cost_usd: null, latency_ms });
    const run = { created_at: "2026-12-02T10:00:00.000Z", finished_at: "2026-12-02T10:00:10.000Z", latency_ms: 10_000, calls: [call("a", "2026-12-02T10:00:00.000Z", 2000), call("b", "2026-12-02T10:00:05.000Z", 5000)] } as never;
    const bars = timeline(run);
    expect(bars[0]).toMatchObject({ start: 0, width: 0.2, durationMs: 2000 });
    expect(bars[1]).toMatchObject({ start: 0.5, width: 0.5, durationMs: 5000 });
  });
  it("totals cost exactly and counts outcomes", async () => {
    const runs = (await aiRunsApi.list({}, { limit: 200 })).items;
    const t = runTotals(runs);
    expect(t.count).toBe(runs.length);
    expect(t.costUsd).toMatch(/^\d+\.\d{6}$/);
    expect(t.byOutcome.waiting).toBeGreaterThan(0);
    expect(t.cacheShare).toBeGreaterThan(0.5);
    expect(runTotals([]).costUsd).toBe("0.000000");
  });
  it("maps activity to the AiActivityItem props", async () => {
    const feed = await aiRunsApi.activity("shipment", SHIPMENT_IDS["EXP-0418"]);
    const pending = feed.items.find((e) => e.outcome === "pending")!;
    const m = toActivityItem(pending);
    expect(m.href).toBe(`/approvals?id=${pending.approval_id}`);
    expect(m).not.toHaveProperty("confidence");
    expect(jobOptions("logistics")).toEqual(["logistics_desk", "follow_ups", "freight_quotes", "live_tracking"]);
    expect(jobOptions()).toContain("purser");
  });
});

describe("runs hooks", () => {
  it("activity refreshes when an approval is decided", async () => {
    const { wrapper } = setup();
    const { result } = renderHook(() => ({ feed: useAiActivity("shipment", SHIPMENT_IDS["EXP-0419"]), approve: useApprove(), runs: useAiRuns({ desk: "documentation" }) }), { wrapper });
    await waitFor(() => expect(result.current.feed.items.length && result.current.runs.items.length).toBeTruthy());
    const approval = await approvalsApi.get(APPROVAL_IDS.phyto);
    await act(() => result.current.approve.mutateAsync({ approval }));
    const { result: run } = renderHook(() => useAiRun(approval.ai_run_id), { wrapper });
    await waitFor(() => expect(run.current.data?.outcome).toBe("approved"));
  });
});
