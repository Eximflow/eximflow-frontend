/** Contact support and Ask for access on the contract's operations (ticket #31). */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { accessPath, accessWhat, errorReference, resetSupportMock, supportPage, useCreateAccessRequest, useCreateSupportRequest } from "@/lib/api/support";
import { ApiError } from "@/lib/api/core";

function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return function W({ children }: { children: ReactNode }) {
    return createElement(QueryClientProvider, { client: qc }, children);
  };
}

type Call = { url: string; method: string; body: unknown };

function stubFetch(respond: (c: Call) => unknown, status = 200) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      calls.push({ url, method: (init?.method ?? "GET").toUpperCase(), body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(respond(calls[calls.length - 1])), { status, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

beforeEach(() => {
  resetSupportMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("support and access requests (#31)", () => {
  it("ac3_path_helpers_fit_the_contract_patterns", () => {
    expect(accessPath("/documents/report.pdf")).toBe("/documents/reportpdf");
    expect(accessPath("/purchasing/new")).toBe("/purchasing/new");
    expect(accessPath("/a/[id]")).toBe("/a/[id]");
    expect(accessPath("")).toBe("/");
    expect(accessPath(null)).toBe("/");
    expect(accessPath("/" + "a".repeat(400))).toHaveLength(201);
    expect(accessPath("/x y?z=1")).toMatch(/^\/[A-Za-z0-9/_\-[\]]{0,200}$/);
    expect(accessWhat("x".repeat(100))).toHaveLength(80);
    expect(supportPage("/payments")).toBe("/payments");
    expect(supportPage("/")).toBe("/");
    expect(supportPage("//x")).toBeNull();
    expect(supportPage("/a b")).toBeNull();
    expect(supportPage("nope")).toBeNull();
    expect(supportPage("/" + "a".repeat(300))).toBeNull();
    expect(supportPage(null)).toBeNull();
  });

  it("errorReference prefers traceId, then digest, then null", () => {
    const api = new ApiError({ title: "x", status: 500, traceId: "abc123" });
    expect(errorReference(api)).toBe("abc123");
    expect(errorReference(Object.assign(new Error("x"), { digest: "4021" }))).toBe("4021");
    const badTrace = new ApiError({ title: "x", status: 500, traceId: "bad trace!" });
    expect(errorReference(Object.assign(badTrace, { digest: "4021" }))).toBe("4021");
    expect(errorReference(new Error("x"))).toBeNull();
    expect(errorReference(Object.assign(new Error("x"), { digest: "bad value!" }))).toBeNull();
  });

  it("ac5_mock_mode_returns_contract_shapes", async () => {
    setApiMode("mock");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const support = renderHook(() => useCreateSupportRequest(), { wrapper: wrapper() });
    let res!: Awaited<ReturnType<typeof support.result.current.mutateAsync>>;
    await act(async () => {
      res = await support.result.current.mutateAsync({ kind: "question", message: "Hi" });
    });
    expect(res.reference).toMatch(/^SUP-[A-Z0-9]{8}$/);
    expect(res.kind).toBe("question");

    const access = renderHook(() => useCreateAccessRequest(), { wrapper: wrapper() });
    let first!: Awaited<ReturnType<typeof access.result.current.mutateAsync>>;
    let second!: typeof first;
    await act(async () => {
      first = await access.result.current.mutateAsync({ path: "/payments/margin", what: "Margins" });
    });
    await act(async () => {
      second = await access.result.current.mutateAsync({ path: "/payments/margin", what: "Margins" });
    });
    expect(first).toMatchObject({ notified: 2, already_requested: false });
    expect(second).toMatchObject({ notified: 0, already_requested: true });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("ac5_http_mode_calls_the_two_operations", async () => {
    setApiMode("http");
    const calls = stubFetch((c) =>
      c.url.endsWith("/support/requests")
        ? { id: "0193a1b2-0000-7000-8000-000000000001", kind: "question", created_at: "2026-12-08T09:14:00Z", reference: "SUP-7Q2K9M1A" }
        : { requested_at: "2026-12-08T09:15:00Z", notified: 3, already_requested: false },
    );
    const support = renderHook(() => useCreateSupportRequest(), { wrapper: wrapper() });
    await act(async () => {
      await support.result.current.mutateAsync({ kind: "question", message: "Hi", page: "/payments" });
    });
    await waitFor(() => expect(support.result.current.data?.reference).toBe("SUP-7Q2K9M1A"));
    const access = renderHook(() => useCreateAccessRequest(), { wrapper: wrapper() });
    await act(async () => {
      await access.result.current.mutateAsync({ path: "/purchasing/new", what: "New purchase order" });
    });
    expect(calls[0]).toMatchObject({ method: "POST", body: { kind: "question", message: "Hi", page: "/payments" } });
    expect(calls[0].url).toMatch(/\/api\/v1\/support\/requests$/);
    expect(calls[1]).toMatchObject({ method: "POST", body: { path: "/purchasing/new", what: "New purchase order" } });
    expect(calls[1].url).toMatch(/\/api\/v1\/access-requests$/);
  });
});
