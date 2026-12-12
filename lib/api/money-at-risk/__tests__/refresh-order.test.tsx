import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setMockActor } from "@/lib/api/setup/mock-kit";
import { useRefreshMoneyAtRisk } from "../hooks";
import { moneyAtRiskFixture } from "../fixtures";
import { moneyAtRiskKeys } from "../keys";
import { resetMoneyAtRiskMock } from "../mock";

beforeEach(() => {
  setApiMode("mock");
  setMockActor({ role: "owner" });
});
afterEach(() => {
  setApiMode(null);
  setMockActor(null);
  resetMoneyAtRiskMock();
});

describe("Check again while the AI order is open (#248)", () => {
  it("writes the default-order answer only under the default key; the order=ai list is invalidated, never overwritten", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const aiKey = moneyAtRiskKeys.list({ order: "ai" });
    const defaultKey = moneyAtRiskKeys.list({});
    const aiList = moneyAtRiskFixture([], undefined, "ai");
    client.setQueryData(aiKey, aiList);
    client.setQueryData(defaultKey, moneyAtRiskFixture([], "2020-01-01T00:00:00.000Z"));
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useRefreshMoneyAtRisk(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ query: {}, idempotencyKey: false });
    });
    await waitFor(() => expect(client.getQueryState(defaultKey)?.dataUpdatedAt).toBeGreaterThan(0));
    // The default key got the refreshed answer (a newer generated_at than the seed).
    expect((client.getQueryData(defaultKey) as { generated_at: string }).generated_at > "2020-01-01T00:00:00.000Z").toBe(true);
    // The AI list was not written: same data object, and marked stale so the next read refetches it.
    expect(client.getQueryData(aiKey)).toBe(aiList);
    expect(client.getQueryState(aiKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(defaultKey)?.isInvalidated).toBe(false);
  });
});
