import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { useInfiniteOp, useOp, useOpMutation } from "@/lib/api/core/hooks";
import { mockError, mockPage } from "@/lib/api/core/mock";
import { defineMockOp } from "@/lib/api/core/ops";

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const offs: (() => void)[] = [];
beforeEach(() => setApiMode("mock"));
afterEach(() => {
  offs.splice(0).forEach((f) => f());
  setApiMode(null);
});

describe("operation hooks", () => {
  it("useOp loads an operation by id", async () => {
    offs.push(defineMockOp("get_memory", ({ path }) => ({ id: path?.memory_id }) as never));
    const { result } = renderHook(() => useOp("get_memory", { path: { memory_id: "mem_7" } }), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual({ id: "mem_7" }));
  });

  it("useInfiniteOp follows cursors and flattens items", async () => {
    const all = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}` }));
    offs.push(defineMockOp("list_parties", ({ query }) => mockPage(all, { cursor: query?.cursor as string | undefined, limit: 2 }) as never));
    const { result } = renderHook(() => useInfiniteOp("list_parties", { query: {} }), { wrapper });
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(result.current.hasMore).toBe(true);
    await act(async () => {
      await result.current.loadMore();
    });
    await waitFor(() => expect(result.current.items).toHaveLength(4));
  });

  it("useOpMutation reuses the Idempotency-Key when a create is retried, and makes a new one after success", async () => {
    const keys: (string | false | undefined)[] = [];
    let fail = true;
    offs.push(
      defineMockOp("create_party", (init) => {
        keys.push(init.idempotencyKey);
        if (fail) throw mockError(0, "network");
        return { id: "p_new" } as never;
      }),
    );
    const { result } = renderHook(() => useOpMutation("create_party"), { wrapper });
    const body = { legal_name: "Demo Pharma BV" } as never;
    await act(async () => {
      await result.current.mutateAsync({ body }).catch(() => {});
    });
    fail = false;
    await act(async () => {
      await result.current.mutateAsync({ body });
    });
    await act(async () => {
      await result.current.mutateAsync({ body });
    });
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
  });
});
