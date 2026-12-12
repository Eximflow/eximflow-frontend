/** ST-04 Workspace on hold from the real API: sign-up under review, paused, declined (#268). */
import "@/components/ui/__tests__/helpers";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calls, clerk, nav, resetFakes, session, stubFetch, type Call, type Reply } from "@/components/shell/access/__tests__/clerk-mock";
import { ToastProvider } from "@/components/ui/toast";
import { callOp } from "@/lib/api/core/ops";
import { setApiMode } from "@/lib/api/core/config";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { mockMe } from "@/lib/api/me/mock";
import { SessionContext, type SessionValue } from "@/lib/auth/session-context";
import { setCurrentDemo } from "@/lib/auth/demo";

let pathname = "/shipments";
vi.mock("next/navigation", async () => {
  const fakes = await import("@/components/shell/access/__tests__/fakes");
  return { ...fakes.navigationModule, usePathname: () => pathname };
});
vi.mock("@clerk/nextjs", async () => (await import("@/components/shell/access/__tests__/fakes")).clerkModule);

import PrintLayout from "@/app/(print)/layout";
import { AppShell, Guard } from "../app-shell";
import { FocusShell } from "../focus-shell";
import { demoHold } from "../session";
import { ShellContextProvider } from "../shell-context";

const PAGE = "Shipments list page";
const ACCESS = {
  pending_approval: { hold: "pending_approval", title: "We’re reviewing your sign-up", message: "Thanks for signing up. We'll email you as soon as your workspace is ready, usually within one working day.", since: "2027-02-05T09:10:00Z", contact_email: "hello@eximflow.online" },
  suspended: { hold: "suspended", title: "This workspace is paused", message: "Your workspace was paused on 5 Feb. Write to accounts to reopen it.", since: "2027-02-05T09:10:00Z", contact_email: "accounts@eximflow.example" },
  declined: { hold: "declined", title: "We couldn't approve this sign-up", message: "We couldn't verify the company details you gave.", since: "2027-02-05T09:10:00Z", contact_email: "review@eximflow.example" },
} as const;
type Hold = keyof typeof ACCESS;

const heldForbidden = (h: string): Reply => ({ status: 403, body: { title: "Workspace on hold", status: 403, detail: "This workspace is on hold.", details: { code: `workspace_${h}` } } });
/** Straight or curly apostrophes: the API and the catalogue may differ. */
const REVIEWING = /We[’']re reviewing your sign-up/;
const DECLINED = /We couldn[’']t approve this sign-up/;
const path = (c: Call) => new URL(c.url, "http://x").pathname.replace(/^\/api\/v1/, "");
const count = (p: string) => calls.filter((c) => path(c) === p).length;

/** `/me` with the given hold, `/me/workspaces`, `/workspace/access`; `extra` answers anything else first. */
function backend(hold: () => string | null, opts: { access?: (h: string) => Reply; extra?: (c: Call) => Reply | undefined; others?: number; workspacesWhileHeld?: "403" | "ok" } = {}) {
  const me = mockMe();
  const current = { tenant_id: me.tenant.id, name: me.tenant.name, slug: "current", external_org_id: "org_current", country: me.tenant.country, role: "owner", is_current: true };
  const others = Array.from({ length: opts.others ?? 0 }, (_, i) => ({ ...current, tenant_id: `0193f0c2-7d1e-7c55-9a10-2b7e5d4f8a${30 + i}`, name: `Other ${i}`, is_current: false }));
  stubFetch((c) => {
    const p = path(c);
    const extra = opts.extra?.(c);
    if (extra) return extra;
    if (p === "/me") return { status: 200, body: { ...me, workspace_hold: hold() } };
    // Today the backend answers /me/workspaces 403 while held (not in HOLD_ALLOWED_ROUTES); a follow-up allows it.
    if (p === "/me/workspaces") return hold() && opts.workspacesWhileHeld !== "ok" ? heldForbidden(hold()!) : { status: 200, body: [current, ...others] };
    if (p === "/workspace/access") {
      const h = hold();
      if (!h) return { status: 200, body: { hold: null, title: "", message: "", since: null, contact_email: "hello@eximflow.online" } };
      return opts.access ? opts.access(h) : { status: 200, body: ACCESS[h as Hold] ?? { ...ACCESS.suspended, hold: h } };
    }
    return { status: 404, body: { title: "Not found", status: 404, detail: "Not found" } };
  });
}

function renderShell(value: SessionValue, ui: ReactNode = <p>{PAGE}</p>, frame: (children: ReactNode) => ReactNode = (c) => (<ShellContextProvider><Guard>{c}</Guard></ShellContextProvider>)) {
  const client = makeQueryClient();
  const tree = (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <SessionContext.Provider value={value}>{frame(ui)}</SessionContext.Provider>
      </ToastProvider>
    </QueryClientProvider>
  );
  return { client, ...render(tree) };
}

const heading = (name: string | RegExp) => screen.findByRole("heading", { level: 1, name });

beforeEach(() => {
  resetFakes();
  clerk.orgId = "org_current";
  pathname = "/shipments";
  demoHold.set(null);
  setCurrentDemo("demo_owner");
  setApiMode("http");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  demoHold.set(null);
  vi.unstubAllGlobals();
});

describe("ST-04 workspace on hold (#268)", () => {
  it("ac1 pending screen on every route", async () => {
    backend(() => "pending_approval");
    for (const route of ["/shipments", "/settings/billing", "/settings/profile", "/"]) {
      pathname = route;
      const view = renderShell(session("clerk"));
      expect(await heading(REVIEWING)).toBeInTheDocument();
      expect(await screen.findByText(ACCESS.pending_approval.message)).toBeInTheDocument();
      const mail = screen.getByRole("link", { name: /hello@eximflow\.online/ });
      expect(mail).toHaveAttribute("href", "mailto:hello@eximflow.online");
      expect(screen.queryByText(PAGE)).toBeNull();
      view.unmount();
    }
    // Sign out works from the hold screen.
    const value = session("clerk");
    renderShell(value);
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(value.signOut).toHaveBeenCalledTimes(1);
    expect(nav.router.push).toHaveBeenCalledWith("/sign-in?signedOut=1");
    // /me/workspaces answers 403 while held: the screen still renders, without Switch workspace and without an error.
    await waitFor(() => expect(count("/me/workspaces")).toBeGreaterThan(0));
    expect(screen.queryByRole("button", { name: "Switch workspace" })).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: REVIEWING })).toBeInTheDocument();
  });

  it("ac2 suspended and declined screens", async () => {
    for (const hold of ["suspended", "declined"] as const) {
      backend(() => hold, { others: 1 });
      const view = renderShell(session("clerk"));
      expect(await heading(ACCESS[hold].title)).toBeInTheDocument();
      expect(await screen.findByText(ACCESS[hold].message)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: new RegExp(ACCESS[hold].contact_email.replace(/\./g, "\\.")) })).toHaveAttribute("href", `mailto:${ACCESS[hold].contact_email}`);
      expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
      // /me/workspaces 403 while held (today's backend): no switch button.
      await waitFor(() => expect(count("/me/workspaces")).toBeGreaterThan(0));
      expect(screen.queryByRole("button", { name: "Switch workspace" })).toBeNull();
      expect(screen.queryByText(PAGE)).toBeNull();
      // No billing link: the demo's billing hold is the only one that offers it.
      expect(screen.queryByRole("link", { name: "Update billing" })).toBeNull();
      view.unmount();
    }
  });

  it("ac3 403 hold code refetches me", async () => {
    let held = false;
    const forbidden = { status: 403, body: { title: "Workspace on hold", status: 403, detail: "This workspace is paused.", details: { code: "workspace_suspended" } } };
    backend(() => (held ? "suspended" : null), {
      extra: (c) => {
        if (path(c) !== "/shipments") return undefined;
        held = true; // EximFlow paused the workspace while the page was open.
        return forbidden;
      },
    });
    function ShipmentsPage() {
      const q = useQuery({ queryKey: ["shipments", "list_shipments"], queryFn: () => callOp("list_shipments", { query: {} } as never) });
      return <p>{q.isError ? "load failed" : PAGE}</p>;
    }
    renderShell(session("clerk"), <ShipmentsPage />);
    await waitFor(() => expect(count("/me")).toBeGreaterThanOrEqual(1));
    expect(await heading("This workspace is paused")).toBeInTheDocument();
    expect(count("/me")).toBeGreaterThanOrEqual(2);
    expect(count("/shipments")).toBe(1);
    expect(screen.queryByText(PAGE)).toBeNull();
    expect(screen.queryByText("load failed")).toBeNull();
  });

  it("ac3 a 403 without a hold code or from /me itself does not refetch me", async () => {
    const plain = { status: 403, body: { title: "Forbidden", status: 403, detail: "Your role doesn't allow this." } };
    backend(() => null, { extra: (c) => (path(c) === "/shipments" ? plain : undefined) });
    function ShipmentsPage() {
      const q = useQuery({ queryKey: ["shipments", "list_shipments"], queryFn: () => callOp("list_shipments", { query: {} } as never) });
      return <p>{q.isError ? "load failed" : PAGE}</p>;
    }
    renderShell(session("clerk"), <ShipmentsPage />);
    expect(await screen.findByText("load failed")).toBeInTheDocument();
    expect(count("/me")).toBe(1);

    // Backend contract broken (/me itself 403 workspace_*): no refetch loop.
    resetFakes();
    const held = { status: 403, body: { title: "Workspace on hold", status: 403, details: { code: "workspace_suspended" } } };
    backend(() => null, { extra: (c) => (path(c) === "/me" ? held : undefined) });
    renderShell(session("clerk"));
    await waitFor(() => expect(count("/me")).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(count("/me")).toBe(1);
  });

  it("ac4 demo hold still works", async () => {
    setApiMode("mock");
    demoHold.set("billing");
    const view = renderShell(session("demo"));
    expect(await heading(/is on hold/)).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Update billing" })).toHaveAttribute("href", "/settings/billing");
    view.unmount();
    // The billing hold still lets the owner open billing to fix it.
    pathname = "/settings/billing";
    renderShell(session("demo"));
    expect(await screen.findByText(PAGE)).toBeInTheDocument();
  });

  it("ac4 demo pending hold reads the mock workspace access", async () => {
    setApiMode("mock");
    demoHold.set("pending_approval");
    pathname = "/settings/billing";
    renderShell(session("demo"));
    expect(await heading(REVIEWING)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /hello@eximflow\.online/ })).toHaveAttribute("href", "mailto:hello@eximflow.online");
    expect(screen.queryByText(PAGE)).toBeNull();
  });

  it("ac5 access read failure fallback", async () => {
    backend(() => "declined", { access: () => ({ status: 500, body: { title: "Server error", status: 500 } }) });
    renderShell(session("clerk"));
    expect(await heading(DECLINED)).toBeInTheDocument();
    await waitFor(() => expect(count("/workspace/access")).toBe(1));
    expect(screen.getByText(/If you think this is a mistake, write to us/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /hello@eximflow\.online/ })).toHaveAttribute("href", "mailto:hello@eximflow.online");
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
    expect(screen.queryByText(PAGE)).toBeNull();
  });
  it("switch workspace shows once /me/workspaces answers while held (backend follow-up)", async () => {
    backend(() => "suspended", { others: 1, workspacesWhileHeld: "ok" });
    renderShell(session("clerk"));
    expect(await heading(ACCESS.suspended.title)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Switch workspace" })).toBeInTheDocument();
  });

  it("hold screen on the focus and print layouts (onboarding)", async () => {
    backend(() => "pending_approval");
    pathname = "/onboarding";
    const focus = renderShell(session("clerk"), <p>{PAGE}</p>, (c) => <FocusShell>{c}</FocusShell>);
    expect(await heading(REVIEWING)).toBeInTheDocument();
    expect(screen.queryByText(PAGE)).toBeNull();
    focus.unmount();
    pathname = "/print/gallery";
    renderShell(session("clerk"), <p>{PAGE}</p>, (c) => <PrintLayout params={Promise.resolve({})}>{c}</PrintLayout>);
    expect(await heading(REVIEWING)).toBeInTheDocument();
    expect(screen.queryByText(PAGE)).toBeNull();
  });

  it("held app shell unmounts the chrome and stops its reads", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }));
    backend(() => "pending_approval");
    renderShell(session("clerk"), <p>{PAGE}</p>, (c) => <AppShell>{c}</AppShell>);
    expect(await heading(REVIEWING)).toBeInTheDocument();
    // Before /me answers the chrome may start its reads; once the hold is known, only the hold screen's reads run.
    const from = calls.length;
    await new Promise((r) => setTimeout(r, 100));
    const later = [...new Set(calls.slice(from).map(path))].filter((p) => !["/me", "/me/workspaces", "/workspace/access"].includes(p));
    expect(later).toEqual([]);
    expect(screen.queryByRole("navigation", { name: "Primary" })).toBeNull();
    expect(screen.queryByText(PAGE)).toBeNull();
  });

  it("an unknown hold value shows the platform screen, never the billing hold", async () => {
    backend(() => "under_investigation", { access: () => ({ status: 500, body: { title: "Server error", status: 500 } }) });
    renderShell(session("clerk"));
    expect(await heading("This workspace is paused")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Update billing" })).toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  });

  it("an unsafe contact_email falls back to the support address", async () => {
    backend(() => "suspended", { access: () => ({ status: 200, body: { ...ACCESS.suspended, contact_email: "x@evil.example?bcc=all@corp.example" } }) });
    renderShell(session("clerk"));
    expect(await screen.findByText(ACCESS.suspended.message)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /hello@eximflow\.online/ })).toHaveAttribute("href", "mailto:hello@eximflow.online");
    expect(screen.queryByRole("link", { name: /evil/ })).toBeNull();
  });

  it("the screen clears itself when the hold is lifted, and Check again rechecks", async () => {
    let held = true;
    backend(() => (held ? "pending_approval" : null));
    renderShell(session("clerk"));
    expect(await heading(REVIEWING)).toBeInTheDocument();
    expect(await screen.findByText(ACCESS.pending_approval.message)).toBeInTheDocument();
    const meBefore = count("/me");
    const accessBefore = count("/workspace/access");
    held = false; // EximFlow approved the sign-up.
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(PAGE)).toBeInTheDocument();
    expect(count("/workspace/access")).toBeGreaterThan(accessBefore);
    expect(count("/me")).toBeGreaterThan(meBefore);
    expect(screen.queryByRole("heading", { level: 1, name: REVIEWING })).toBeNull();
  });

  it("an access read answering no hold refetches /me", async () => {
    // /me still says held once, then the access read (hold null) makes the shell recheck /me.
    let meCalls = 0;
    backend(() => null, {
      extra: (c) => {
        if (path(c) !== "/me") return undefined;
        meCalls += 1;
        return { status: 200, body: { ...mockMe(), workspace_hold: meCalls === 1 ? "pending_approval" : null } };
      },
    });
    renderShell(session("clerk"));
    expect(await screen.findByText(PAGE)).toBeInTheDocument();
    expect(meCalls).toBeGreaterThanOrEqual(2);
  });

  it("ac3 workspace_refused is not a hold code: no refetch", async () => {
    const refused = { status: 403, body: { title: "Forbidden", status: 403, detail: "Refused.", details: { code: "workspace_refused" } } };
    backend(() => null, { extra: (c) => (path(c) === "/shipments" ? refused : undefined) });
    function ShipmentsPage() {
      const q = useQuery({ queryKey: ["shipments", "list_shipments"], queryFn: () => callOp("list_shipments", { query: {} } as never) });
      return <p>{q.isError ? "load failed" : PAGE}</p>;
    }
    renderShell(session("clerk"), <ShipmentsPage />);
    expect(await screen.findByText("load failed")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(count("/me")).toBe(1);
  });
});
