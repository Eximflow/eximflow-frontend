import "@/components/ui/__tests__/helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setApiMode } from "@/lib/api/core";
import { setTokenSource } from "@/lib/auth/token";
import { SessionContext, type SessionValue } from "@/lib/auth/session-context";
import { ToastProvider } from "@/components/ui/toast";
import { isPortalPath } from "@/lib/auth/config";

const nav = vi.hoisted(() => ({ path: "/portal", router: { replace: vi.fn(), push: vi.fn(), refresh: vi.fn() } }));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  usePathname: () => nav.path,
  useSearchParams: () => new URLSearchParams(),
}));

import { MeSync } from "../sync";
import { StreamProvider } from "@/lib/api/stream/provider";

const session: SessionValue = { kind: "clerk", status: "signed-in", subject: null, signInDemo: () => {}, signOut: async () => {}, expire: () => {} };

/** The real provider pair from app/providers.tsx, signed in, over a fetch that records every call. */
function mount() {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request | URL) => {
      calls.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      return new Response(new ReadableStream({ start() {} }), { status: 200, headers: { "content-type": "text/event-stream" } });
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SessionContext.Provider value={session}>
        <MeSync />
        <ToastProvider>
          <StreamProvider>
            <div />
          </StreamProvider>
        </ToastProvider>
      </SessionContext.Provider>
    </QueryClientProvider>,
  );
  return calls;
}

beforeEach(() => {
  setApiMode("http");
  setTokenSource(async () => "test-token");
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

const isMe = (u: string) => /\/me(\?|$)/.test(u);
const isStream = (u: string) => /\/stream(\?|$)/.test(u);

describe("portal paths", () => {
  it("ac3_isPortalPath_matches_only_portal_paths", () => {
    expect(isPortalPath("/portal")).toBe(true);
    expect(isPortalPath("/portal/shipments/1")).toBe(true);
    expect(isPortalPath("/portals")).toBe(false);
    expect(isPortalPath("/shipments")).toBe(false);
    expect(isPortalPath(null)).toBe(false);
  });

  it("ac1_portal_never_calls_member_me_nor_opens_the_member_stream", async () => {
    nav.path = "/portal/shipments";
    const calls = mount();
    await new Promise((r) => setTimeout(r, 150));
    expect(calls.filter(isMe)).toEqual([]);
    expect(calls.filter(isStream)).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("ac2_member_paths_still_call_me_and_open_the_stream", async () => {
    nav.path = "/shipments";
    const calls = mount();
    await waitFor(() => {
      expect(calls.some(isMe)).toBe(true);
      expect(calls.some(isStream)).toBe(true);
    });
  });
});
