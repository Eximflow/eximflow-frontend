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

import { Guard } from "../app-shell";
import { demoHold } from "../session";
import { ShellContextProvider } from "../shell-context";

const PAGE = "Shipments list page";
const ACCESS = {
  pending_approval: { hold: "pending_approval", title: "We're reviewing your sign-up", message: "Thanks for signing up. We'll email you as soon as your workspace is ready, usually within one working day.", since: "2027-02-05T09:10:00Z", contact_email: "hello@eximflow.online" },
  suspended: { hold: "suspended", title: "This workspace is paused", message: "Your workspace was paused on 5 Feb. Write to accounts to reopen it.", since: "2027-02-05T09:10:00Z", contact_email: "accounts@eximflow.example" },
  declined: { hold: "declined", title: "We couldn't approve this sign-up", message: "We couldn't verify the company details you gave.", since: "2027-02-05T09:10:00Z", contact_email: "review@eximflow.example" },
} as const;
type Hold = keyof typeof ACCESS;

const path = (c: Call) => new URL(c.url, "http://x").pathname.replace(/^\/api\/v1/, "");
const count = (p: string) => calls.filter((c) => path(c) === p).length;

/** `/me` with the given hold, `/me/workspaces`, `/workspace/access`; `extra` answers anything else first. */
function backend(hold: () => Hold | null, opts: { access?: (h: Hold) => Reply; extra?: (c: Call) => Reply | undefined; others?: number } = {}) {
  const me = mockMe();
  const current = { tenant_id: me.tenant.id, name: me.tenant.name, slug: "current", external_org_id: "org_current", country: me.tenant.country, role: "owner", is_current: true };
  const others = Array.from({ length: opts.others ?? 0 }, (_, i) => ({ ...current, tenant_id: `0193f0c2-7d1e-7c55-9a10-2b7e5d4f8a${30 + i}`, name: `Other ${i}`, is_current: false }));
  stubFetch((c) => {
    const p = path(c);
    const extra = opts.extra?.(c);
    if (extra) return extra;
    if (p === "/me") return { status: 200, body: { ...me, workspace_hold: hold() } };
    if (p === "/me/workspaces") return { status: 200, body: [current, ...others] };
    if (p === "/workspace/access") {
      const h = hold();
      if (!h) return { status: 200, body: { hold: null, title: "", message: "", since: null, contact_email: "hello@eximflow.online" } };
      return opts.access ? opts.access(h) : { status: 200, body: ACCESS[h] };
    }
    return { status: 404, body: { title: "Not found", status: 404, detail: "Not found" } };
  });
}

function renderShell(value: SessionValue, ui: ReactNode = <p>{PAGE}</p>) {
  const client = makeQueryClient();
  const tree = (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <SessionContext.Provider value={value}>
          <ShellContextProvider>
            <Guard>{ui}</Guard>
          </ShellContextProvider>
        </SessionContext.Provider>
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
      expect(await heading("We're reviewing your sign-up")).toBeInTheDocument();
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
    // Only one workspace: no switch button.
    expect(screen.queryByRole("button", { name: "Switch workspace" })).toBeNull();
  });

  it("ac2 suspended and declined screens", async () => {
    for (const hold of ["suspended", "declined"] as const) {
      backend(() => hold, { others: 1 });
      const view = renderShell(session("clerk"));
      expect(await heading(ACCESS[hold].title)).toBeInTheDocument();
      expect(await screen.findByText(ACCESS[hold].message)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: new RegExp(ACCESS[hold].contact_email.replace(/\./g, "\\.")) })).toHaveAttribute("href", `mailto:${ACCESS[hold].contact_email}`);
      expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
      expect(await screen.findByRole("button", { name: "Switch workspace" })).toBeInTheDocument();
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
    expect(await heading("We're reviewing your sign-up")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /hello@eximflow\.online/ })).toHaveAttribute("href", "mailto:hello@eximflow.online");
    expect(screen.queryByText(PAGE)).toBeNull();
  });

  it("ac5 access read failure fallback", async () => {
    backend(() => "declined", { access: () => ({ status: 500, body: { title: "Server error", status: 500 } }) });
    renderShell(session("clerk"));
    expect(await heading("We couldn’t approve this sign-up")).toBeInTheDocument();
    await waitFor(() => expect(count("/workspace/access")).toBe(1));
    expect(screen.getByText(/If you think this is a mistake, write to us/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /hello@eximflow\.online/ })).toHaveAttribute("href", "mailto:hello@eximflow.online");
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
    expect(screen.queryByText(PAGE)).toBeNull();
  });
});
