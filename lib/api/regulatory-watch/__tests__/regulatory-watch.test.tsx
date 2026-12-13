import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { etagFor } from "@/lib/api/core/etag";
import type { ApiError } from "@/lib/api/core/errors";
import { setCurrentDemo } from "@/lib/auth/demo";
import { fixtureUuid } from "@/lib/api/ai-admin/ids";
import {
  approveBlocker,
  countByStatus,
  daysUntilEffective,
  diffValue,
  diffWords,
  effectiveState,
  groupByPack,
  regulatoryWatchApi,
  rejectProblem,
  resetRegulatoryWatchMock,
  statusAfterApproval,
  useApprovePackUpdate,
  usePackProposal,
  usePackProposals,
  useRegSources,
} from "@/lib/api/regulatory-watch";

async function failure(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected the call to fail");
}

it("keeps both watch tabs idle while paused, then retains prior data across a pause", async () => {
  const { result, rerender } = renderHook((enabled: boolean) => ({
    proposals: usePackProposals({}, enabled),
    sources: useRegSources(null, enabled),
  }), { wrapper: makeWrapper(), initialProps: false });
  expect(result.current.proposals.query.fetchStatus).toBe("idle");
  expect(result.current.sources.fetchStatus).toBe("idle");
  rerender(true);
  await waitFor(() => expect(result.current.sources.data?.length).toBeGreaterThan(0));
  await waitFor(() => expect(result.current.proposals.items.length).toBeGreaterThan(0));
  const prior = result.current;
  rerender(false);
  expect(result.current.sources.data).toEqual(prior.sources.data);
  expect(result.current.proposals.items).toEqual(prior.proposals.items);
});

function makeWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
}

const P = (n: number) => fixtureUuid("9e", n);

beforeEach(() => {
  setApiMode("mock");
  resetRegulatoryWatchMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("diffs", () => {
  it("compares numbers exactly with delta and percentage", () => {
    expect(diffValue({ value_type: "percent", current_value: "1.20", proposed_value: "1.50" })).toEqual({ kind: "numeric", from: "1.20", to: "1.50", delta: "0.30", pct: "25.0", direction: "up" });
    expect(diffValue({ value_type: "percent", current_value: "3.5", proposed_value: "2.0" })).toMatchObject({ delta: "-1.5", pct: "-42.9", direction: "down" });
    expect(diffValue({ value_type: "money", current_value: null, proposed_value: "3000" })).toMatchObject({ direction: "new", delta: null });
    expect(diffValue({ value_type: "percent", current_value: "0", proposed_value: "5" })).toMatchObject({ pct: null, direction: "up" });
  });

  it("diffs lists and text", () => {
    expect(diffValue({ value_type: "list", current_value: "A\nB\nC", proposed_value: "A\nC\nD" })).toEqual({ kind: "list", added: ["D"], removed: ["B"], kept: ["A", "C"] });
    expect(diffWords("the office of exit", "the office of exit and box 29")).toEqual([
      { kind: "same", text: "the office of exit" },
      { kind: "added", text: " and box 29" },
    ]);
    expect(diffValue({ value_type: "text", current_value: "a b", proposed_value: "a c" })).toEqual({ kind: "text", parts: [{ kind: "same", text: "a " }, { kind: "removed", text: "b" }, { kind: "added", text: "c" }] });
  });
});

describe("guards and dates", () => {
  const ok = { status: "proposed" as const, citations: [{ quote_verified: true }] as never, second_opinion: { agrees: true, proposed_value: null, note: null } };

  it("blocks approval for the right reasons, in order", () => {
    expect(approveBlocker(ok, false)).toBe("no_permission");
    expect(approveBlocker({ ...ok, status: "superseded" }, true)).toBe("superseded");
    expect(approveBlocker({ ...ok, status: "applied" }, true)).toBe("decided");
    expect(approveBlocker({ ...ok, citations: [] }, true)).toBe("no_sources");
    expect(approveBlocker({ ...ok, citations: [{ quote_verified: false }] as never }, true)).toBe("quote_unverified");
    expect(approveBlocker({ ...ok, second_opinion: { agrees: false, proposed_value: "12", note: "x" } }, true)).toBe("override_note");
    expect(approveBlocker({ ...ok, second_opinion: { agrees: false, proposed_value: "12", note: "x" } }, true, "Checked para 3(b)")).toBeNull();
    expect(rejectProblem(" ")).toBe("empty");
    expect(rejectProblem("x".repeat(501))).toBe("tooLong");
  });

  it("knows when a change is in force", () => {
    expect(effectiveState({ effective_from: "2026-12-10", effective_to: null }, "2026-12-02")).toBe("future");
    expect(effectiveState({ effective_from: "2026-11-10", effective_to: null }, "2026-12-02")).toBe("in_force");
    expect(effectiveState({ effective_from: "2026-01-01", effective_to: "2026-06-30" }, "2026-12-02")).toBe("ended");
    expect(daysUntilEffective({ effective_from: "2026-12-12" }, "2026-12-02")).toBe(10);
    expect(statusAfterApproval({ effective_from: "2026-12-02" }, "2026-12-02")).toBe("applied");
    expect(statusAfterApproval({ effective_from: "2026-12-03" }, "2026-12-02")).toBe("approved");
  });

  it("groups by pack and counts by status", () => {
    const g = groupByPack([{ pack: "IN", pack_name: "India", detected_at: "2026-12-01T00:00:00Z" }, { pack: "BR", pack_name: "Brazil", detected_at: "2026-12-01T00:00:00Z" }, { pack: "IN", pack_name: "India", detected_at: "2026-12-02T00:00:00Z" }]);
    expect(g.map((x) => [x.pack, x.items.length])).toEqual([["BR", 1], ["IN", 2]]);
    expect(g[1].items[0].detected_at).toBe("2026-12-02T00:00:00Z");
    expect(countByStatus([{ status: "proposed" }, { status: "proposed" }, { status: "applied" }])).toMatchObject({ proposed: 2, applied: 1, rejected: 0 });
  });
});

describe("regulatory watch mock", () => {
  it("lists proposals first with counts, by pack and status", async () => {
    const page = await regulatoryWatchApi.list();
    expect(page.items[0].status).toBe("proposed");
    expect(page.counts).toEqual({ proposed: 5, approved: 1, applied: 1, rejected: 1, superseded: 1 });
    const ke = await regulatoryWatchApi.list({ pack: "ke" });
    expect(ke.items.map((p) => p.status)).toEqual(["proposed", "superseded"]);
    expect((await regulatoryWatchApi.list({ status: "applied" })).items[0].pack).toBe("AE");
    expect((await regulatoryWatchApi.sources("IN")).length).toBe(2);
  });

  it("approves to apply: applied when in force, approved until a future date", async () => {
    const future = await regulatoryWatchApi.approve(P(1), {}, etagFor(1));
    expect(future).toMatchObject({ status: "approved", version: 2 });
    expect(future.decided_by?.name).toBeTruthy();
    const now = await regulatoryWatchApi.approve(P(2), { override_note: "Para 3(b) covers all exporters; checked with our bank." });
    expect(now).toMatchObject({ status: "applied", decision_note: "Para 3(b) covers all exporters; checked with our bank." });
    expect((await failure(regulatoryWatchApi.approve(P(1)))).code).toBe("already_decided");
  });

  it("refuses unverified quotes, a missing override note, superseded proposals and stale versions", async () => {
    expect((await failure(regulatoryWatchApi.approve(P(3)))).code).toBe("quote_unverified");
    expect((await failure(regulatoryWatchApi.approve(P(2)))).fieldErrors).toHaveProperty("override_note");
    expect((await failure(regulatoryWatchApi.approve(P(8)))).code).toBe("superseded");
    expect((await failure(regulatoryWatchApi.approve(P(6), {}, etagFor(9)))).kind).toBe("precondition_failed");
  });

  it("rejects with a reason, and only people with settings access decide", async () => {
    expect((await failure(regulatoryWatchApi.reject(P(6), " "))).kind).toBe("validation");
    expect((await regulatoryWatchApi.reject(P(6), "Applies to plant products only; ours are processed.")).status).toBe("rejected");
    setCurrentDemo("demo_ops");
    expect((await regulatoryWatchApi.list()).items.length).toBeGreaterThan(0);
    expect((await failure(regulatoryWatchApi.approve(P(1)))).kind).toBe("forbidden");
  });

  it("approves optimistically through the hook and refreshes the list", async () => {
    const { result } = renderHook(() => ({ one: usePackProposal(P(6)), list: usePackProposals({ status: "proposed" }), approve: useApprovePackUpdate(P(6)) }), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.one.data).toBeTruthy());
    expect(result.current.one.diff).toMatchObject({ kind: "list", added: ["Phytosanitary certificate (plant products)"] });
    await waitFor(() => expect(result.current.list.counts?.proposed).toBe(5));
    act(() => result.current.approve.mutate({}));
    await waitFor(() => expect(result.current.one.data?.status).toBe("approved"));
    await waitFor(() => expect(result.current.list.counts?.proposed).toBe(4));
  });

  it("http adapter calls the expected paths with If-Match", async () => {
    setApiMode("http");
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => (calls.push({ url, init }), new Response("{}", { status: 200 }))));
    await regulatoryWatchApi.approve("p1", { override_note: "ok" }, etagFor(4));
    await regulatoryWatchApi.list({ pack: "IN", status: "proposed" });
    expect(calls[0].url).toMatch(/\/regulatory-watch\/proposals\/p1\/approve$/);
    expect((calls[0].init.headers as Record<string, string>)["If-Match"]).toBe('W/"4"');
    expect(calls[1].url).toMatch(/\/regulatory-watch\/proposals\?pack=IN&status=proposed$/);
  });
});
