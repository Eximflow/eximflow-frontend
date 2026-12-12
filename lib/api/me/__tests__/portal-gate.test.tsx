import "@/components/ui/__tests__/helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setApiMode } from "@/lib/api/core";
import { apiUrl } from "@/lib/api/core/config";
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
import { StreamProvider, useStreamState } from "@/lib/api/stream/provider";

const session: SessionValue = { kind: "clerk", status: "signed-in", subject: null, signInDemo: () => {}, signOut: async () => {}, expire: () => {} };

interface Call {
  url: string;
  signal: AbortSignal | null;
}

/** A probe that shows the stream's connection state. */
function StateProbe() {
  return <span data-testid="state">{useStreamState()}</span>;
}

/** A component (not a fixed element) so `rerender` re-reads the mocked pathname, as a client navigation would. */
function Tree() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return (
    <QueryClientProvider client={client}>
      <SessionContext.Provider value={session}>
        <MeSync />
        <ToastProvider>
          <StreamProvider>
            <StateProbe />
          </StreamProvider>
        </ToastProvider>
      </SessionContext.Provider>
    </QueryClientProvider>
  );
}

/** The real provider pair from app/providers.tsx, signed in, over a fetch that records every call. */
function mount() {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request | URL, init?: RequestInit) => {
      calls.push({ url: typeof input === "string" ? input : input instanceof URL ? input.href : input.url, signal: init?.signal ?? null });
      return new Response(new ReadableStream({ start() {} }), { status: 200, headers: { "content-type": "text/event-stream" } });
    }),
  );
  const view = render(<Tree />);
  return { calls, view };
}

beforeEach(() => {
  setApiMode("http");
  setTokenSource(async () => "test-token");
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

const isMe = (c: Call) => c.url.startsWith(apiUrl("/me")) && !c.url.startsWith(apiUrl("/me/"));
const isStream = (c: Call) => c.url.startsWith(apiUrl("/stream"));

describe("portal paths", () => {
  it("ac3_isPortalPath_matches_only_portal_paths", () => {
    expect(isPortalPath("/portal")).toBe(true);
    expect(isPortalPath("/portal/shipments/1")).toBe(true);
    expect(isPortalPath("/portals")).toBe(false);
    expect(isPortalPath("/shipments")).toBe(false);
    expect(isPortalPath(null)).toBe(false);
  });

  it("ac1_portal_never_calls_member_me_nor_opens_the_member_stream_until_a_member_page", async () => {
    nav.path = "/portal/shipments";
    const { calls, view } = mount();
    await act(async () => {});
    const before = calls.length;
    // Positive control: the same session on a member path does both, so the portal-phase absence is not vacuous.
    nav.path = "/shipments";
    view.rerender(<Tree />);
    await waitFor(() => {
      expect(calls.some(isMe)).toBe(true);
      expect(calls.some(isStream)).toBe(true);
    });
    expect(calls.slice(0, before)).toEqual([]);
    expect(before).toBe(0);
  });

  it("ac2_member_paths_still_call_me_and_open_the_stream", async () => {
    nav.path = "/shipments";
    const { calls } = mount();
    await waitFor(() => {
      expect(calls.some(isMe)).toBe(true);
      expect(calls.some(isStream)).toBe(true);
    });
  });

  it("member_to_portal_closes_the_open_stream", async () => {
    nav.path = "/shipments";
    const { calls, view } = mount();
    await waitFor(() => expect(calls.some(isStream)).toBe(true));
    const stream = calls.find(isStream)!;
    expect(stream.signal?.aborted).toBe(false);
    nav.path = "/portal";
    view.rerender(<Tree />);
    await waitFor(() => expect(stream.signal?.aborted).toBe(true));
    expect(screen.getByTestId("state").textContent).toBe("idle");
  });

  it("mock_mode_portal_stays_idle_and_a_member_page_opens", async () => {
    setApiMode("mock");
    nav.path = "/portal";
    const { view } = mount();
    await act(async () => {});
    expect(screen.getByTestId("state").textContent).toBe("idle");
    nav.path = "/shipments";
    view.rerender(<Tree />);
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("open"));
    nav.path = "/portal";
    view.rerender(<Tree />);
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("idle"));
  });
});
