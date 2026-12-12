import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { casesMock } from "@/lib/api/cases/mock";
import { useCaseForThread } from "@/lib/api/cases/hooks";
import { mockOriginApi } from "@/lib/api/origin";
import { useOriginWorksheets } from "@/lib/api/origin/hooks";

// FE #432: `include_archived=true` is for owners and admins (`records:archived`); anyone else gets a 403, so the
// reads that every role reaches must not send it.
const who = vi.hoisted(() => ({ canSeeArchived: false }));
vi.mock("@/lib/permissions", async (orig) => {
  const m = await orig<typeof import("@/lib/permissions")>();
  return { ...m, useCanSeeArchived: () => who.canSeeArchived };
});

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;

afterEach(() => {
  setApiMode(null);
  vi.restoreAllMocks();
});

describe("reads that every role reaches only ask for archived records when the role may", () => {
  it.each([
    [false, false],
    [true, true],
  ])("cases for a conversation (can see archived: %s)", async (can, sent) => {
    setApiMode("mock");
    who.canSeeArchived = can;
    const list = vi.spyOn(casesMock, "list");
    renderHook(() => useCaseForThread("thread-1", "party-1"), { wrapper });
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(!!list.mock.calls[0][0]?.include_archived).toBe(sent);
  });

  it.each([
    [false, false],
    [true, true],
  ])("a product's origin worksheets (can see archived: %s)", async (can, sent) => {
    setApiMode("mock");
    who.canSeeArchived = can;
    const list = vi.spyOn(mockOriginApi, "list");
    renderHook(() => useOriginWorksheets("prod-1"), { wrapper });
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(!!list.mock.calls[0][1]?.include_archived).toBe(sent);
  });
});
