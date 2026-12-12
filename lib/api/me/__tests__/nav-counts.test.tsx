import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { setApiMode } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { APPROVAL_IDS as A, approvalsApi, resetApprovalsMockV2, useApprove } from "@/lib/api/approvals";
import { meKeys, useNavCounts, type NavCounts } from "../index";

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}

beforeEach(() => {
  resetApprovalsMockV2();
  setCurrentDemo(null);
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("useNavCounts", () => {
  it("ac1_http_calls_get_my_nav_counts", async () => {
    setApiMode("http");
    const body: NavCounts = { approvals: 3, inbox: 2, tasks: 4 };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const { wrapper } = setup();
    const { result } = renderHook(() => useNavCounts(), { wrapper });
    await waitFl(result);
    expect(result.current.data).toEqual(body);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string | Request, RequestInit | undefined];
    const u = typeof url === "string" ? url : url.url;
    expect(u).toMatch(/\/me\/nav-counts$/);
    expect((init?.method ?? "GET").toUpperCase()).toBe("GET");
  });

  it("ac2_mock_returns_pending_approvals", async () => {
    setApiMode("mock");
    const pending = (await approvalsApi.list({ status: "pending" })).counts.all;
    const { wrapper } = setup();
    const { result } = renderHook(() => useNavCounts(), { wrapper });
    await waitFl(result);
    expect(Object.keys(result.current.data!).sort()).toEqual(["approvals", "inbox", "tasks"]);
    expect(result.current.data!.approvals).toBe(pending);
    expect(pending).toBeGreaterThan(0);
  });

  it("ac4_approval_decision_refreshes_count", async () => {
    setApiMode("mock");
    const { client, wrapper } = setup();
    expect(meKeys.navCounts).toEqual(["me", "nav-counts"]);
    const counts = renderHook(() => useNavCounts(), { wrapper });
    await waitFl(counts.result);
    const before = counts.result.current.data!.approvals;
    const approve = renderHook(() => useApprove(), { wrapper });
    const approval = await approvalsApi.get(A.phyto);
    approve.result.current.mutate({ approval });
    await waitFor(() => expect(counts.result.current.data!.approvals).toBe(before - 1));
    expect(client.getQueryState(["me", "nav-counts"])).toBeTruthy();
  });
});

async function waitFl(result: { current: { isSuccess: boolean } }) {
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
}
