import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { setApiMode } from "@/lib/api/core/config";
import { resetSalesMock } from "@/lib/api/sales/mock/db";
import { useSendQuotation } from "../hooks";
import { quotationsMock } from "../mock";
import type { WriteOptions } from "../api";

beforeEach(() => {
  setApiMode("mock");
  resetSalesMock();
});
afterEach(() => {
  vi.restoreAllMocks();
  setApiMode(null);
});

describe("useSendQuotation idempotency", () => {
  it("releases the key when the adapter reports the message was called back", async () => {
    const keys: (string | undefined)[] = [];
    let release: (() => void) | undefined;
    vi.spyOn(quotationsMock, "send").mockImplementation(async (_id, _v, _m, opts?: WriteOptions) => {
      keys.push(opts?.idempotencyKey);
      release = opts?.onMessageCalledBack;
      throw new Error("refused");
    });
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useSendQuotation(), { wrapper });
    const go = () => act(async () => void (await result.current.mutateAsync({ id: "q", version: 1, message: null }).catch(() => undefined)));
    await go();
    await go();
    expect(keys[1]).toBe(keys[0]); // kept after an ordinary failure
    act(() => release!());
    await go();
    expect(keys[2]).not.toBe(keys[0]); // released once the message was called back
  });
});
