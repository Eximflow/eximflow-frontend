import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { resetMockGates } from "@/lib/api/me";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetAiAdminMock } from "@/lib/api/ai-admin";
import { purserApi, resetPurserMock, useArchiveConversation, useAsk, useConversations, useSuggestedPrompts, useThread } from "@/lib/api/purser";

function makeWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
}

beforeEach(() => {
  // Fake only Date, pinned to midday local: the fixtures are relative to "now", so a real clock just after
  // midnight would put the newest conversation in "yesterday" (CI flake). Must run before resetPurserMock.
  vi.useFakeTimers({ toFake: ["Date"] });
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  vi.setSystemTime(noon);
  setApiMode("mock");
  resetPurserMock();
  resetAiAdminMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  vi.useRealTimers();
  setApiMode(null);
  setCurrentDemo(null);
});

describe("purser hooks", () => {
  it("lists history in recency groups and keeps archived apart", async () => {
    const hidden = renderHook(() => useConversations(), { wrapper: makeWrapper() });
    await waitFor(() => expect(hidden.result.current.items.length).toBeGreaterThan(0));
    expect(hidden.result.current.archived).toHaveLength(0);
    const { result } = renderHook(() => useConversations("", { includeArchived: true }), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.items.length).toBeGreaterThan(0));
    expect(result.current.archived).toHaveLength(1);
    expect(result.current.groups[0].group).toBe("today");
    const filtered = renderHook(() => useConversations("overdue"), { wrapper: makeWrapper() });
    await waitFor(() => expect(filtered.result.current.active.map((c) => c.title)).toEqual(["Which invoices are overdue?"]));
  });

  it("asks: the question shows at once, the answer replaces it when stored", async () => {
    const c = await purserApi.create({});
    const { result } = renderHook(() => ({ thread: useThread(c.id), ask: useAsk(c.id) }), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.thread.isSuccess).toBe(true));
    act(() => {
      expect(result.current.ask.send("What could miss the vessel?")).toBe(true);
    });
    await waitFor(() => expect(result.current.thread.messages.some((m) => m.role === "user")).toBe(true));
    await waitFor(() => expect(result.current.thread.messages.map((m) => m.role)).toEqual(["user", "assistant"]));
    expect(result.current.thread.messages[0].id.startsWith("pending-")).toBe(false);
    expect(result.current.thread.messages[1].segments.some((s) => s.kind === "citation")).toBe(true);
    expect(result.current.ask.live).toBeNull();
    expect(result.current.ask.pending).toBe(false);
  });

  it("doesn't send an empty question", async () => {
    const c = await purserApi.create({});
    const { result } = renderHook(() => useAsk(c.id), { wrapper: makeWrapper() });
    expect(result.current.send("  ")).toBe(false);
  });

  it("archives optimistically", async () => {
    const [first] = (await purserApi.conversations()).items;
    const { result } = renderHook(() => ({ thread: useThread(first.id), archive: useArchiveConversation() }), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.thread.conversation?.status).toBe("active"));
    act(() => result.current.archive.mutate({ id: first.id, archived: true }));
    await waitFor(() => expect(result.current.thread.conversation?.status).toBe("archived"));
  });

  it("suggests prompts for the page and role", async () => {
    const { result } = renderHook(() => useSuggestedPrompts("/payments"), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.map((p) => p.key)).toEqual(["overdue", "cashThisMonth", "draftReminder"]));
  });
});
