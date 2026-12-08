/** Shared helpers for the access-screen tests (FE #10): session, render, API fetch stub. Fakes live in ./fakes. */
import type { ReactNode } from "react";
import { vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { SessionContext, type SessionValue } from "@/lib/auth/session-context";
import { clerk, clerkMemberships, clerkModule, clerkSetActive, clerkSignOut, nav, order } from "./fakes";

export { clerk, clerkMemberships, clerkModule, clerkSetActive, clerkSignOut, nav, order };

export function session(kind: "clerk" | "demo", over: Partial<SessionValue> = {}): SessionValue {
  return { kind, status: "signed-in", subject: kind === "demo" ? "demo_owner" : null, signInDemo: vi.fn(), signOut: vi.fn(async () => {}), expire: vi.fn(), ...over };
}

/** Render a screen inside a session, with the query client's `clear()` recorded in `order`. */
export function renderIn(value: SessionValue, ui: ReactNode) {
  const r = renderWithProviders(<SessionContext.Provider value={value}>{ui}</SessionContext.Provider>);
  const clear = r.client.clear.bind(r.client);
  vi.spyOn(r.client, "clear").mockImplementation(() => {
    order.push("clear");
    clear();
  });
  return r;
}

export type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
export const calls: Call[] = [];
export type Reply = { status: number; body?: unknown } | "network";

/** Stub fetch: `route(call)` answers; returning undefined answers 403 "Choose a workspace" (org-less Clerk session). */
export function stubFetch(route: (c: Call) => Reply | undefined) {
  calls.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const call: Call = { url, method: (init?.method ?? "GET").toUpperCase(), headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      const r = route(call) ?? { status: 403, body: { title: "Forbidden", status: 403, detail: "Choose a workspace to continue." } };
      if (r === "network") throw new TypeError("Failed to fetch");
      return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status, headers: { "content-type": r.status >= 400 ? "application/problem+json" : "application/json" } });
    }),
  );
}

export function resetFakes() {
  order.length = 0;
  calls.length = 0;
  nav.params = new URLSearchParams();
  nav.router.push.mockClear();
  nav.router.replace.mockClear();
  clerk.isLoaded = true;
  clerk.isSignedIn = true;
  clerk.orgId = null;
  clerk.memberships = [];
  clerk.email = "tomas@lisboa.example";
  clerk.setActiveFailures = 0;
  clerkSetActive.mockClear();
  clerkSignOut.mockClear();
  clerkMemberships.mockClear();
  clerkModule.ClerkProvider.mockClear();
  clerkModule.SignIn.mockClear();
  clerkModule.SignUp.mockClear();
}
