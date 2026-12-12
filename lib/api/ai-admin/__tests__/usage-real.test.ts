/** AI usage, allowances and the workspace AI switch on the contract's operations (ticket #45, AIA-06). */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { resetMockGates, useAiFeatures } from "@/lib/api/me";
import { setCurrentDemo } from "@/lib/auth/demo";
import { setTokenSource } from "@/lib/auth/token";
import { aiAdminApi, downloadUsageCsv, resetAiAdminMock, useAiUsage, useSetWorkspaceAi, useUpdateUsageSettings } from "@/lib/api/ai-admin";
import { usageFixture } from "../fixtures";

function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return function W({ children }: { children: ReactNode }) {
    return createElement(QueryClientProvider, { client: qc }, children);
  };
}

type Call = { url: string; method: string; body: unknown };

/** Stubs fetch: records every call and answers with the body `respond` returns for it. */
function stubFetch(respond: (c: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const call: Call = { url, method: (init?.method ?? "GET").toUpperCase(), body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      return new Response(JSON.stringify(respond(call)), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

beforeEach(() => {
  setApiMode("http");
  resetAiAdminMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("AI usage on the contract (#45)", () => {
  it("ac1_usage_loads_via_get_ai_usage_for_the_chosen_month", async () => {
    const calls = stubFetch(() => usageFixture(new Date(Date.UTC(2026, 10, 15)), {}, false));
    const { result } = renderHook(() => useAiUsage("2026-11"), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.meters).toHaveLength(9));
    expect(calls[0]).toMatchObject({ method: "GET" });
    expect(calls[0].url).toMatch(/\/api\/v1\/ai\/usage\?period=2026-11$/);
  });

  it("ac1_export_link_uses_export_ai_usage", () => {
    expect(aiAdminApi.usageExportUrl("2026-11")).toMatch(/\/api\/v1\/ai\/usage\/export\?period=2026-11$/);
    expect(aiAdminApi.usageExportUrl("2026-11", "voice_minutes")).toMatch(/\/api\/v1\/ai\/usage\/export\?period=2026-11&meter=voice_minutes$/);
  });

  it("ac2_changing_a_meters_behaviour_calls_set_ai_usage_behaviour_for_that_meter_only", async () => {
    // The first GET answers the defaults; only the PUT (and the refetch after it) carry the change.
    let changed = false;
    const calls = stubFetch((c) => {
      if (c.method === "PUT") changed = true;
      return usageFixture(new Date(), changed ? { voice_minutes: { behaviour: "continue" } } : {});
    });
    const { result } = renderHook(() => ({ usage: useAiUsage(), update: useUpdateUsageSettings() }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.usage.meters).toHaveLength(9));
    expect(result.current.usage.meters.filter((m) => m.behaviour === "continue")).toHaveLength(0);
    act(() => result.current.update.mutate({ meter: "voice_minutes", behaviour: "continue" }));
    // The cache moves at once for that meter only.
    await waitFor(() => expect(result.current.usage.meters.find((m) => m.meter === "voice_minutes")?.behaviour).toBe("continue"));
    expect(result.current.usage.meters.filter((m) => m.behaviour === "continue")).toHaveLength(1);
    await waitFor(() => expect(result.current.update.isSuccess).toBe(true));
    const puts = calls.filter((c) => c.method === "PUT");
    expect(puts).toHaveLength(1);
    expect(puts[0].url).toMatch(/\/api\/v1\/ai\/usage\/allowances\/voice_minutes$/);
    expect(puts[0].body).toEqual({ behaviour: "continue" });
  });

  it("ac1_export_in_http_mode_fetches_with_the_bearer_token_and_saves_a_blob", async () => {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string, init?: RequestInit) => {
        calls.push({ url: u, headers: (init?.headers ?? {}) as Record<string, string> });
        return new Response("month,meter\n", { status: 200, headers: { "content-type": "text/csv" } });
      }),
    );
    const restore = setTokenSource(async () => "tok-123");
    const create = vi.fn(() => "blob:csv");
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    let clicked = 0;
    try {
      await downloadUsageCsv("2026-11");
      clicked = click.mock.calls.length;
    } finally {
      restore();
      click.mockRestore();
    }
    expect(calls[0].url).toMatch(/\/api\/v1\/ai\/usage\/export\?period=2026-11$/);
    expect(calls[0].headers.Authorization).toBe("Bearer tok-123");
    expect(create).toHaveBeenCalled();
    expect(clicked).toBe(1);
  });

  it("ac2_a_refused_change_rolls_back", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: RequestInit) =>
        init?.method === "PUT"
          ? new Response(JSON.stringify({ title: "Forbidden", status: 403 }), { status: 403, headers: { "content-type": "application/problem+json" } })
          : new Response(JSON.stringify(usageFixture()), { status: 200, headers: { "content-type": "application/json" } }),
      ),
    );
    const { result } = renderHook(() => ({ usage: useAiUsage(), update: useUpdateUsageSettings() }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.usage.meters).toHaveLength(9));
    act(() => result.current.update.mutate({ meter: "ai_drafts", behaviour: "continue" }));
    await waitFor(() => expect(result.current.update.isError).toBe(true));
    await waitFor(() => expect(result.current.usage.meters.find((m) => m.meter === "ai_drafts")?.behaviour).toBe("pause"));
  });

  it("ac3_workspace_switch_calls_set_ai_feature_with_key_all_and_refreshes_the_features_list", async () => {
    const calls = stubFetch((c) => (c.url.endsWith("/ai/features") ? { enabled: true, features: [] } : {}));
    const { result } = renderHook(() => ({ features: useAiFeatures(), set: useSetWorkspaceAi() }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.features.isSuccess).toBe(true));
    const listCalls = () => calls.filter((c) => c.method === "GET" && c.url.endsWith("/ai/features")).length;
    expect(listCalls()).toBe(1);
    act(() => result.current.set.mutate(false));
    await waitFor(() => expect(listCalls()).toBe(2));
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.url).toMatch(/\/api\/v1\/ai\/features\/all$/);
    expect(put.body).toEqual({ enabled: false });
  });

  it("ac4_the_invented_paths_and_their_markers_are_gone_and_the_extended_marker_stays", () => {
    const dir = join(process.cwd(), "lib/api/ai-admin");
    const src = ["api.ts", "types.ts", "hooks.ts", "mock.ts"].map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    expect(src).not.toMatch(/MOCK: (GET|PUT) \/ai\/(usage|workspace)/);
    expect(src).not.toMatch(/"\/ai\/(workspace|usage\/settings)"/);
    expect(src).toMatch(/MOCK: PUT \/ai\/features\/\{key\} for voice_notes, external_agents, translation/);
  });

  it("ac5_mock_mode_serves_usage_and_the_workspace_switch", async () => {
    setApiMode("mock");
    const u = await aiAdminApi.usage();
    expect(u.meters).toHaveLength(9);
    await aiAdminApi.setWorkspaceAi(false);
    const { result } = renderHook(() => useAiFeatures(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.data?.enabled).toBe(false));
    expect(aiAdminApi.usageExportUrl("2026-11")).toMatch(/^data:text\/csv/);
  });
});
