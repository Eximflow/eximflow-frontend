import "@/components/ui/__tests__/helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiError, setApiMode } from "@/lib/api/core";
import { portalsKeys, resetPortalsMock, setPortalMockViewer } from "@/lib/api/portals";
import { PORTAL_MOCK_SCENARIOS } from "@/lib/api/portals/mock/state";
import { readPortalWorkspace, setPortalWorkspace } from "@/lib/api/portals/portal-workspace";
import type { PortalSession } from "@/lib/api/portals";
import { SessionContext, type SessionValue } from "@/lib/auth/session-context";
import type { ClerkOrgApi, ClerkOrgBridgeProps } from "@/components/shell/access/clerk-org-api";
import { Providers } from "@/components/ui/__tests__/helpers";

const nav = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => nav,
  usePathname: () => "/portal",
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

/** Stand-in for Clerk (never loaded in unit tests): the frame only asks whether Clerk is signed in and to sign out. */
const clerk = vi.hoisted(() => ({ isSignedIn: false, signOut: vi.fn(async (url: string) => void url) }));
vi.mock("@/components/shell/access/clerk", () => ({
  ClerkWidget: () => null,
  ClerkOrgBridge: ({ onReady }: ClerkOrgBridgeProps) => {
    useEffect(() => {
      onReady({ isSignedIn: clerk.isSignedIn, activeOrgId: null, email: null, signOut: clerk.signOut } as unknown as ClerkOrgApi);
    }, [onReady]);
    return null;
  },
}));

import { PortalScreen } from "../portal-screen";
import { PortalPoScreen } from "../portal-po-screen";
import { PortalShipmentScreen } from "../portal-shipment-screen";
import { PortalFrame, availableTabsFor } from "../portal-frame";
import { portalSignInUrl, safePortalNext } from "../portal-sign-in";

const WS_A = "0193a7c2-6f00-7000-8000-00000000a001";
const WS_B = "0193a7c2-6f00-7000-8000-00000000b002";

const ME: PortalSession = {
  user: { id: "0193a7c2-6f00-7000-8000-0000000000e1", name: "Test Outside Person", email: "outside.person@example.test", kind: "buyer", language: "en" },
  party: { id: "0193a7c2-6f00-7000-8000-0000000000f1", name: "Example Buyer Co (test)", country: "DE" },
  workspace: { name: "Example Exporter (test)", country: "IN", logo_url: null },
  capabilities: { shipments: true, orders: true, invoices: true, purchase_orders: false, upload_kinds: [], milestone_codes: [] },
};

function session(over: Partial<SessionValue> = {}): SessionValue {
  return { kind: "clerk", status: "signed-in", subject: null, signInDemo: () => {}, signOut: vi.fn(async () => {}), expire: () => {}, ...over };
}

type Call = { url: string; headers: Record<string, string> };
let calls: Call[];
let responses: Response[];
const problem = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ title: "Refused", status, details: { code, ...extra } }), { status, headers: { "Content-Type": "application/problem+json" } });
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

function renderFrame(value: SessionValue = session(), child: ReactNode = <p>Portal content</p>, client?: QueryClient) {
  const frame = (
    <SessionContext.Provider value={value}>
      <PortalFrame active="auto">{() => child}</PortalFrame>
    </SessionContext.Provider>
  );
  return render(client ? <QueryClientProvider client={client}>{frame}</QueryClientProvider> : <Providers>{frame}</Providers>);
}

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

beforeEach(() => {
  window.history.pushState({}, "", "/portal");
  calls = [];
  responses = [];
  clerk.isSignedIn = true;
  clerk.signOut.mockClear();
  nav.replace.mockClear();
  setApiMode("http");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), headers: { ...(init.headers as Record<string, string>) } });
      return responses.shift() ?? ok(ME);
    }),
  );
});
afterEach(() => {
  setPortalWorkspace(null);
  setApiMode(null);
  setPortalMockViewer(null);
  vi.unstubAllGlobals();
});

describe("portal frame on the real API (#95)", () => {
  it("ac2_shows_company_workspace_and_capability_tabs", async () => {
    renderFrame();
    expect(await screen.findByText("Portal content")).toBeTruthy();
    expect(new URL(calls[0]!.url).pathname).toBe("/api/v1/portal/me");
    expect(screen.getByText("Example Exporter (test)")).toBeTruthy();
    expect(screen.getByText(/Example Buyer Co \(test\)/)).toBeTruthy();
    expect(screen.queryAllByRole("navigation")).toHaveLength(0);
  });

  it("retains the buyer sections when the services exist", () => {
    setApiMode("mock");
    expect(availableTabsFor(ME)).toEqual(["orders", "shipments", "documents", "invoices"]);
    expect(availableTabsFor({ ...ME, capabilities: { ...ME.capabilities, orders: false } })).toEqual(["shipments", "invoices"]);
  });

  it("waits for the sign-in provider before asking who the person is", async () => {
    renderFrame(session({ status: "loading" }));
    await new Promise((r) => setTimeout(r, 30));
    expect(calls).toHaveLength(0);
  });

  it("ac1_signed_out_goes_to_portal_sign_in", async () => {
    clerk.isSignedIn = false;
    responses.push(problem(401, "portal_sign_in_required"));
    renderFrame(session({ status: "signed-out" }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/portal/sign-in"));
    expect(screen.queryByText("Portal content")).toBeNull();
  });

  it("ac1_a_refused_token_while_signed_in_offers_sign_in_again_instead_of_looping", async () => {
    responses.push(problem(401, "portal_sign_in_required"));
    renderFrame();
    expect(await screen.findByRole("heading", { name: "Sign in again" })).toBeTruthy();
    expect(nav.replace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(clerk.signOut).toHaveBeenCalledWith("/portal/sign-in"));
  });

  it("ac1_return_path_stays_in_the_portal", () => {
    expect(safePortalNext("/portal/shipments/abc?tab=docs")).toBe("/portal/shipments/abc?tab=docs");
    expect(safePortalNext("/portal?tab=invoices")).toBe("/portal?tab=invoices");
    for (const bad of [null, "", "//evil.example", "/\\evil.example", "https://evil.example/portal", "/shipments", "/portalx", "/portal/sign-in", "/portal/sign-in/factor-one", "/%2F%2Fevil.example", "/portal/%0aX"]) expect(safePortalNext(bad)).toBe("/portal");
    expect(portalSignInUrl("/portal")).toBe("/portal/sign-in");
    expect(portalSignInUrl("/portal/purchase-orders/p1")).toBe("/portal/sign-in?next=%2Fportal%2Fpurchase-orders%2Fp1");
  });

  it("ac3_chooser", async () => {
    responses.push(
      problem(409, "portal_workspace_required", {
        workspaces: [
          { id: WS_A, name: "Example Exporter (test)" },
          { id: WS_B, name: "Second Example Co (test)" },
        ],
      }),
    );
    renderFrame();
    expect(await screen.findByRole("heading", { name: "Which company's portal?" })).toBeTruthy();
    const list = screen.getByRole("list", { name: "Companies that invited you" });
    expect([...list.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["EEExample Exporter (test)", "SESecond Example Co (test)"]);
    expect(screen.queryByText("Portal content")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Second Example Co \(test\)/ }));
    expect(await screen.findByText("Portal content")).toBeTruthy();
    expect(readPortalWorkspace()).toBe(WS_B);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.headers["X-Portal-Workspace"]).toBeUndefined();
    expect(calls[1]!.headers["X-Portal-Workspace"]).toBe(WS_B);
  });

  it("ac4_not_invited_and_suspended_states", async () => {
    responses.push(problem(403, "portal_not_invited"));
    const first = renderFrame(session(), <p>Secret portal data</p>);
    expect(await screen.findByRole("heading", { name: "This account has no portal access" })).toBeTruthy();
    expect(screen.queryByText("Secret portal data")).toBeNull();
    expect(screen.queryAllByRole("navigation")).toHaveLength(0);
    setPortalWorkspace(WS_A);
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(clerk.signOut).toHaveBeenCalledWith("/portal/sign-in"));
    expect(readPortalWorkspace()).toBeNull();
    first.unmount();

    responses.push(problem(403, "portal_access_suspended"));
    renderFrame(session(), <p>Secret portal data</p>);
    expect(await screen.findByRole("heading", { name: "Access paused" })).toBeTruthy();
    expect(screen.getByText("Your access is paused. Contact the company that invited you.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(screen.queryByText("Secret portal data")).toBeNull();
    expect(screen.queryAllByRole("navigation")).toHaveLength(0);
  });

  it("ac4_demo_build_sign_out_ends_the_demo_session", async () => {
    responses.push(problem(403, "portal_not_invited"));
    const value = session({ kind: "demo" });
    renderFrame(value);
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(value.signOut).toHaveBeenCalled());
    expect(await screen.findByRole("heading", { name: "You're signed out" })).toBeTruthy();
  });

  it("ac5_view_as_only_in_mock", async () => {
    const http = renderFrame();
    expect(await screen.findByText("Portal content")).toBeTruthy();
    expect(screen.queryByText("View the portal as")).toBeNull();
    expect(screen.queryByText(/View as /)).toBeNull();
    http.unmount();

    setApiMode("mock");
    resetPortalsMock();
    setPortalMockViewer("forwarder");
    renderFrame(session({ kind: "demo" }));
    expect(await screen.findByText("Portal content")).toBeTruthy();
    expect(screen.getAllByText(/View the portal as|View as Forwarder/).length).toBeGreaterThan(0);
  });

  it("refusal_states_offer_switch_company_when_one_was_chosen", async () => {
    setPortalWorkspace(WS_A);
    responses.push(problem(403, "portal_access_suspended"));
    renderFrame();
    expect(await screen.findByRole("heading", { name: "Access paused" })).toBeTruthy();
    expect(calls[0]!.headers["X-Portal-Workspace"]).toBe(WS_A);
    fireEvent.click(screen.getByRole("button", { name: "Switch company" }));
    expect(await screen.findByText("Portal content")).toBeTruthy();
    expect(readPortalWorkspace()).toBeNull();
    expect(calls.at(-1)!.headers["X-Portal-Workspace"]).toBeUndefined();
  });

  it("refusal_states_without_a_choice_offer_only_sign_out", async () => {
    responses.push(problem(403, "portal_access_suspended"));
    renderFrame();
    expect(await screen.findByRole("heading", { name: "Access paused" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Switch company" })).toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });

  it("generic_error_offers_sign_out_and_switch_company", async () => {
    setPortalWorkspace(WS_A);
    responses.push(new Response(JSON.stringify({ title: "Server error", status: 500 }), { status: 500, headers: { "Content-Type": "application/problem+json" } }));
    renderFrame(session(), <p>Secret portal data</p>);
    expect(await screen.findByRole("button", { name: "Switch company" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(screen.queryByText("Secret portal data")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(clerk.signOut).toHaveBeenCalledWith("/portal/sign-in"));
    expect(readPortalWorkspace()).toBeNull();
  });

  it("sign_out_clears_the_whole_cache", async () => {
    const client = newClient();
    client.setQueryData(["shipments", "list"], [{ id: "member-only" }]);
    responses.push(problem(403, "portal_not_invited"));
    renderFrame(session(), undefined, client);
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(clerk.signOut).toHaveBeenCalledWith("/portal/sign-in"));
    expect(client.getQueryData(["shipments", "list"])).toBeUndefined();
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  it("ac1_redirect_forgets_the_refusal_so_the_return_does_not_flash_sign_in_again", async () => {
    clerk.isSignedIn = false;
    const client = newClient();
    responses.push(problem(401, "portal_sign_in_required"));
    const first = renderFrame(session({ status: "signed-out" }), undefined, client);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/portal/sign-in"));
    expect(client.getQueryState(portalsKeys.me())).toBeUndefined();
    first.unmount();
  });

  it("ac1_a_cached_refusal_being_fetched_again_shows_no_sign_in_again", async () => {
    // Signed in again, back on /portal with a 401 from before still cached (the session provider says "expired").
    const client = newClient();
    await client.prefetchQuery({
      queryKey: portalsKeys.me(),
      queryFn: () => {
        throw new ApiError({ title: "Signed out", status: 401, details: { code: "portal_sign_in_required" } });
      },
    });
    expect(client.getQueryState(portalsKeys.me())?.status).toBe("error");
    let answer: (r: Response) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init: RequestInit) => {
        calls.push({ url: String(url), headers: { ...(init.headers as Record<string, string>) } });
        return new Promise<Response>((resolve) => (answer = resolve));
      }),
    );
    renderFrame(session({ status: "expired" }), undefined, client);
    await waitFor(() => expect(calls).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 30)); // the Clerk bridge has reported "signed in" by now
    expect(screen.queryByRole("heading", { name: "Sign in again" })).toBeNull();
    expect(nav.replace).not.toHaveBeenCalled();
    answer(ok(ME));
    expect(await screen.findByText("Portal content")).toBeTruthy();
  });

  it("ac3_mock_chooser_scenario", async () => {
    setApiMode("mock");
    resetPortalsMock();
    setPortalMockViewer(PORTAL_MOCK_SCENARIOS.severalWorkspaces);
    renderFrame(session({ kind: "demo" }));
    expect(await screen.findByRole("heading", { name: "Which company's portal?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Nordhafen Handel \(demo\)/ }));
    expect(await screen.findByText("Portal content")).toBeTruthy();
    expect(screen.getByText("Nordhafen Handel (demo)")).toBeTruthy();
  });

  it("ac4_mock_not_invited_scenario", async () => {
    setApiMode("mock");
    resetPortalsMock();
    setPortalMockViewer(PORTAL_MOCK_SCENARIOS.notInvited);
    renderFrame(session({ kind: "demo" }));
    expect(await screen.findByRole("heading", { name: "This account has no portal access" })).toBeTruthy();
    expect(screen.queryAllByRole("navigation")).toHaveLength(0);
  });
});

describe("external portal record availability", () => {
  it.each(["orders", "shipments", "documents", "invoices", "purchase_orders", "shipment-detail", "po-detail"])(
    "shows an unavailable state without calling uncontracted %s routes",
    async (tab) => {
      window.history.replaceState({}, "", "/portal?tab=" + tab);
      const supplier = tab === "purchase_orders" || tab === "po-detail";
      responses.push(
        ok(supplier ? { ...ME, user: { ...ME.user, kind: "supplier" }, capabilities: { ...ME.capabilities, purchase_orders: true } } : ME),
        problem(404, "not_found"),
      );
      const page = tab === "shipment-detail" ? <PortalShipmentScreen id="shipment" /> : tab === "po-detail" ? <PortalPoScreen id="po" /> : <PortalScreen />;
      render(<Providers><SessionContext.Provider value={session()}>{page}</SessionContext.Provider></Providers>);
      expect(await screen.findByText("Not available in this workspace yet")).toBeTruthy();
      expect(calls.map((c) => new URL(c.url).pathname)).toEqual(["/api/v1/portal/me"]);
    },
  );
});
