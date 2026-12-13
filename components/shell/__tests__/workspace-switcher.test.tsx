/** ACC-05 workspace switcher in Clerk mode: activate the workspace's Clerk organisation, then reload (#11: AC4). */
import "@/components/ui/__tests__/helpers";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calls as fetchCalls, clerk, clerkSetActive, nav, order, renderIn, resetFakes, session, stubFetch } from "@/components/shell/access/__tests__/clerk-mock";
import { setApiMode } from "@/lib/api/core/config";
import { mockMe } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";

vi.mock("next/navigation", async () => (await import("@/components/shell/access/__tests__/fakes")).navigationModule);
vi.mock("@clerk/nextjs", async () => (await import("@/components/shell/access/__tests__/fakes")).clerkModule);

import { WorkspaceList } from "../workspace-switcher";

const GULF = { tenant_id: "0193f0c2-7d1e-7c55-9a10-2b7e5d4f8a22", name: "Gulf Trading FZE", slug: "gulf-trading-fze", external_org_id: "org_gulf", country: "AE", role: "owner", is_current: false };
const NO_ORG = { ...GULF, tenant_id: "0193f0c2-7d1e-7c55-9a10-2b7e5d4f8a33", name: "Orphan Exports", slug: "orphan-exports", external_org_id: null };

/** `GET /me` and `GET /me/workspaces` (the current workspace plus the given others). */
function backend(others: unknown[] = [GULF]) {
  const me = mockMe();
  const current = { tenant_id: me.tenant.id, name: me.tenant.name, slug: "current", external_org_id: "org_current", country: me.tenant.country, role: "owner", is_current: true };
  stubFetch((c) => {
    const path = new URL(c.url, "http://x").pathname.replace(/^\/api\/v1/, "");
    if (path === "/me") return { status: 200, body: me };
    if (path === "/me/workspaces") return { status: 200, body: [current, ...others] };
    return { status: 404, body: { title: "Not found", status: 404, detail: "Not found" } };
  });
}

const item = (name: string) => screen.findByRole("menuitemradio", { name: new RegExp(name) });

beforeEach(() => {
  resetFakes();
  setCurrentDemo("demo_owner");
  setApiMode("http");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("ACC-05 workspace switcher (#11)", () => {
  it("ac4 switches the Clerk organisation", async () => {
    backend();
    const done = vi.fn(() => void order.push("done"));
    const r = renderIn(session("clerk"), <WorkspaceList onDone={done} />);
    const gulf = await item("Gulf Trading FZE");
    await waitFor(() => expect(gulf.getAttribute("aria-disabled")).toBeNull());
    const removeQueries = vi.spyOn(r.client, "removeQueries");
    const reset = r.client.resetQueries.bind(r.client);
    vi.spyOn(r.client, "resetQueries").mockImplementation((...args) => {
      order.push("reset");
      return reset(...args);
    });
    const meBefore = fetchCalls.filter((c) => c.url.endsWith("/me/workspaces")).length;
    fireEvent.click(gulf);
    expect(await screen.findByText("Switched to Gulf Trading FZE")).toBeTruthy();
    expect(clerkSetActive).toHaveBeenCalledWith({ organization: "org_gulf" });
    // The menu closes only after the switch settled; every cached query is reset, and mounted ones refetch.
    expect(order).toEqual(["setActive:org_gulf", "reset", "push:/", "done"]);
    expect(removeQueries).not.toHaveBeenCalled();
    await waitFor(() => expect(fetchCalls.filter((c) => c.url.endsWith("/me/workspaces")).length).toBeGreaterThan(meBefore));
  });

  it("ac4 a rejected setActive or a workspace without an organisation stays put", async () => {
    backend([GULF, NO_ORG]);
    clerk.setActiveFailures = 1;
    const done = vi.fn(() => void order.push("done"));
    renderIn(session("clerk"), <WorkspaceList onDone={done} />);
    const gulf = await item("Gulf Trading FZE");
    await waitFor(() => expect(gulf.getAttribute("aria-disabled")).toBeNull());
    fireEvent.click(gulf);
    expect(await screen.findByText("Couldn't switch to Gulf Trading FZE. Try again.")).toBeTruthy();
    expect(order).toEqual(["setActive:org_gulf", "done"]);
    expect(nav.router.push).not.toHaveBeenCalled();

    fireEvent.click(await item("Orphan Exports"));
    expect(await screen.findByText("Couldn't switch to Orphan Exports. Try again.")).toBeTruthy();
    expect(clerkSetActive).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["setActive:org_gulf", "done", "done"]);
    expect(nav.router.push).not.toHaveBeenCalled();
    expect(screen.queryByText(/Switched to/)).toBeNull();
  });

  it("ac4 items stay disabled until Clerk is ready", async () => {
    backend();
    clerk.isLoaded = false;
    renderIn(session("clerk"), <WorkspaceList />);
    const gulf = await item("Gulf Trading FZE");
    await waitFor(() => expect(gulf.getAttribute("aria-disabled")).toBe("true"));
    fireEvent.click(gulf);
    await Promise.resolve();
    expect(clerkSetActive).not.toHaveBeenCalled();
    expect(order).toEqual([]);
  });

  it("ac4 demo mode re-signs into the demo org as today", async () => {
    backend();
    const value = session("demo");
    renderIn(value, <WorkspaceList />);
    fireEvent.click(await item("Gulf Trading FZE"));
    expect(await screen.findByText("Switched to Gulf Trading FZE")).toBeTruthy();
    expect(value.signInDemo).toHaveBeenCalledWith("demo_owner", "org_gulf");
    expect(clerkSetActive).not.toHaveBeenCalled();
    expect(order).toEqual(["push:/"]);
  });

  it("ac2 demo mode: a person absent from the workspace signs in as its owner, with a toast (#60)", async () => {
    const LAKE = { ...GULF, name: "Lakeshore Industrial Supply", slug: "lakeshore", external_org_id: "org_demo_lakeshore", country: "US" };
    backend([LAKE]);
    const value = session("demo", { subject: "demo_sales" });
    renderIn(value, <WorkspaceList />);
    fireEvent.click(await item("Lakeshore Industrial Supply"));
    expect(await screen.findByText("Signed in as the owner: Sales isn't in this demo workspace")).toBeTruthy();
    expect(value.signInDemo).toHaveBeenCalledWith("demo_sales", "org_demo_lakeshore");
  });
});

it("hides an unknown workspace region and displays a configured origin", async () => {
  backend([{ ...GULF, country: "ZZ" }, { ...NO_ORG, country: "IN" }]);
  renderIn(session("clerk"), <WorkspaceList onDone={vi.fn()} />);
  expect(await item("Gulf Trading FZE")).not.toHaveTextContent(/ZZ|Unknown Region/);
  expect(await item("Orphan Exports")).toHaveTextContent("India");
});
