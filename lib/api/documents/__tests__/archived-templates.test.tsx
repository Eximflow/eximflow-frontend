import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core";
import { useArchivedTemplates } from "../records-hooks";

const tpl = (id: string, archived: boolean) => ({ id, name: id, document_type_code: "CI", locale: "en", archived_at: archived ? "2026-01-01T00:00:00Z" : null });

beforeEach(() => setApiMode("http"));
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("useArchivedTemplates (http)", () => {
  it("asks for include_archived with limit 200 and follows next_cursor", async () => {
    const urls: URL[] = [];
    const pages = [
      { items: [tpl("a", true), tpl("live", false)], next_cursor: "c2" },
      { items: [tpl("b", true)], next_cursor: null },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(new URL(url));
        return new Response(JSON.stringify(pages[urls.length - 1]), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useArchivedTemplates(true), { wrapper });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data?.map((t) => t.id)).toEqual(["a", "b"]);
    expect(urls).toHaveLength(2);
    expect(urls[0].pathname).toBe("/api/v1/document-templates");
    expect(Object.fromEntries(urls[0].searchParams)).toEqual({ include_archived: "true", limit: "200" });
    expect(urls[1].searchParams.get("cursor")).toBe("c2");
  });
});
