import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApiError, setApiMode } from "@/lib/api/core";
import { callOp } from "@/lib/api/core/ops";
import { setCurrentDemo } from "@/lib/auth/demo";
import { MEMORY_IDS, httpMemoryApi, memoryApi, resetMemoryMock, useConfirmMemory, useMemory, useMemoryReview, useRejectMemory } from "../index";
import { canDecide, confidencePercent, conflictsOf, decided, expiresSoon, groupForReview, hasConflict, isExpired, isLowConfidence, provenanceOf, reviewOrder, stillMatches } from "../logic";
import { memoryFixtures } from "../mock/fixtures";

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

beforeEach(() => {
  resetMemoryMock();
  setApiMode("mock");
  setCurrentDemo(null);
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

const all = memoryFixtures();
const byId = (id: string) => all.find((m) => m.id === id)!;

describe("memory logic", () => {
  it("lets only master:write decide, only proposed facts", () => {
    expect(canDecide(byId(MEMORY_IDS.alNoorSortex), ["master:write"])).toBe(true);
    expect(canDecide(byId(MEMORY_IDS.alNoorSortex), ["master:read"])).toBe(false);
    expect(canDecide(byId(MEMORY_IDS.rheinEnglish), ["master:write"])).toBe(false);
  });
  it("reads confidence, provenance, expiry and conflicts", () => {
    const m = byId(MEMORY_IDS.alNoorSortex);
    expect(confidencePercent(m)).toBe(88);
    expect(isLowConfidence(m)).toBe(false);
    expect(isLowConfidence({ confidence: "0.6400" })).toBe(true);
    expect(provenanceOf(m)).toHaveLength(2);
    expect(provenanceOf({ provenance: [{ kind: "x" }, { kind: "a", ref: "b", summary: "c" }] })).toEqual([{ kind: "a", ref: "b", summary: "c", at: null }]);
    expect(isExpired(byId(MEMORY_IDS.cashewExpired))).toBe(true);
    const tet = all.find((x) => x.text.includes("Tết"))!;
    expect(expiresSoon(tet, Date.now(), 90)).toBe(true);
    expect(expiresSoon(tet, Date.now(), 14)).toBe(false);
    const german = byId(MEMORY_IDS.rheinGerman);
    expect(hasConflict(german)).toBe(true);
    expect(conflictsOf(german, all).map((x) => x.id)).toEqual([MEMORY_IDS.rheinEnglish]);
  });
  it("groups by what facts are about, waiting first inside", () => {
    const groups = groupForReview(all);
    expect(groups[0].scope).toBe("party");
    expect(groups.map((g) => g.scope).filter((s, i, a) => a.indexOf(s) === i)).toEqual(["party", "product", "lane", "tenant", "user"]);
    const rhein = groups.find((g) => g.label === "Demo Chemie Handel GmbH")!;
    expect(rhein.items[0].id).toBe(MEMORY_IDS.rheinGerman);
    expect(rhein.waiting).toBe(1);
    expect([...all].sort(reviewOrder)[0].needs_review).toBe(true);
  });
  it("knows whether a decided fact still belongs in a list", () => {
    const d = decided(byId(MEMORY_IDS.alNoorSortex), true, "ok");
    expect(d).toMatchObject({ status: "confirmed", needs_review: false, decision_note: "ok" });
    expect(stillMatches(d, { status: "proposed" })).toBe(false);
    expect(stillMatches(d, { needs_review: true })).toBe(false);
    expect(stillMatches(d, { scope: "party" })).toBe(true);
  });
});

describe("memory mock", () => {
  it("lists with the API's filters, newest first", async () => {
    const proposed = await memoryApi.list({ status: "proposed" });
    expect(proposed.items.every((m) => m.status === "proposed")).toBe(true);
    expect((await memoryApi.list({ scope: "lane" })).items.every((m) => m.scope === "lane")).toBe(true);
    const review = await memoryApi.list({ needs_review: true });
    expect(review.items.every((m) => m.needs_review)).toBe(true);
    expect((await callOp("list_memory", { query: { scope: "product" } })).items.length).toBe(3);
  });
  it("confirms and rejects proposed facts only", async () => {
    const m = await memoryApi.confirm(MEMORY_IDS.alNoorSortex, " Checked with Omar ");
    expect(m).toMatchObject({ status: "confirmed", decision_note: "Checked with Omar", needs_review: false, version: 2 });
    expect((await refusal(memoryApi.confirm(MEMORY_IDS.alNoorSortex))).code).toBe("not_proposed");
    expect((await memoryApi.reject(MEMORY_IDS.paulistaDraftBl)).status).toBe("rejected");
    expect((await refusal(memoryApi.reject(MEMORY_IDS.rheinGerman, "x".repeat(1001)))).kind).toBe("validation");
    setCurrentDemo("demo_finance");
    expect((await refusal(memoryApi.confirm(MEMORY_IDS.rheinGerman))).kind).toBe("forbidden");
  });
  it("http adapter sends the note only when there is one", async () => {
    setApiMode("http");
    const bodies: unknown[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      bodies.push(init.body ? JSON.parse(String(init.body)) : undefined);
      return new Response(JSON.stringify({}), { status: 200 });
    });
    await httpMemoryApi.confirm("m1", "  ");
    await httpMemoryApi.reject("m1", " no ");
    expect(bodies).toEqual([{}, { note: "no" }]);
  });
});

describe("memory hooks", () => {
  it("confirming takes the fact out of the review list at once, rejecting too", async () => {
    const { wrapper } = setup();
    const { result } = renderHook(() => ({ review: useMemoryReview(), confirm: useConfirmMemory(), reject: useRejectMemory(), one: useMemory(MEMORY_IDS.alNoorSortex) }), { wrapper });
    await waitFor(() => expect(result.current.review.items.length).toBeGreaterThan(0));
    const n = result.current.review.items.length;
    await act(() => result.current.confirm.mutateAsync({ id: MEMORY_IDS.alNoorSortex }));
    await waitFor(() => expect(result.current.review.items).toHaveLength(n - 1));
    await waitFor(() => expect(result.current.one.data?.status).toBe("confirmed"));
    await act(() => result.current.reject.mutateAsync({ id: MEMORY_IDS.rheinGerman, note: "English only" }));
    await waitFor(() => expect(result.current.review.items).toHaveLength(n - 2));
  });
  it("a refused decision puts the fact back", async () => {
    setCurrentDemo("demo_viewer");
    const { wrapper } = setup();
    const { result } = renderHook(() => ({ review: useMemoryReview(), confirm: useConfirmMemory() }), { wrapper });
    await waitFor(() => expect(result.current.review.items.length).toBeGreaterThan(0));
    const n = result.current.review.items.length;
    await act(async () => {
      await expect(result.current.confirm.mutateAsync({ id: MEMORY_IDS.alNoorSortex })).rejects.toBeInstanceOf(ApiError);
    });
    await waitFor(() => expect(result.current.review.items).toHaveLength(n));
  });
});
