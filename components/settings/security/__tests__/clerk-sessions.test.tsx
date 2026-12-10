/** SET-15 "Where you're signed in" on Clerk's client SDK (#11: AC1-AC3). */
import "@/components/ui/__tests__/helpers";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calls, clerk, clerkModule, renderIn, resetFakes, session, stubFetch, type Call } from "@/components/shell/access/__tests__/clerk-mock";
import { setApiMode } from "@/lib/api/core/config";
import { mockMe } from "@/lib/api/me/mock";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { tenantFixture } from "@/lib/api/workspace/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";

vi.mock("next/navigation", async () => (await import("@/components/shell/access/__tests__/fakes")).navigationModule);
vi.mock("@clerk/nextjs", async () => (await import("@/components/shell/access/__tests__/fakes")).clerkModule);

import { SecurityScreen } from "../security-screen";

interface FakeSession {
  id: string;
  status: string;
  lastActiveAt: Date;
  latestActivity: Record<string, unknown> | null;
  revoke: ReturnType<typeof vi.fn>;
}

/** Clerk's object from the shared fake, extended here (not in fakes.tsx) with the session APIs this screen reads. */
const clerkObject = clerkModule.useClerk() as unknown as { session?: { id: string } | null; user: { getSessions?: ReturnType<typeof vi.fn> } };

let sessions: FakeSession[] = [];
let revokeFailures = 0;

function fakeSession(id: string, minutesAgo: number, latestActivity: FakeSession["latestActivity"]): FakeSession {
  const s: FakeSession = {
    id,
    status: "active",
    lastActiveAt: new Date(Date.now() - minutesAgo * 60_000),
    latestActivity,
    revoke: vi.fn(async () => {
      if (revokeFailures > 0) {
        revokeFailures -= 1;
        throw new Error("Clerk revoke failed");
      }
      sessions = sessions.filter((x) => x.id !== id);
      return s;
    }),
  };
  return s;
}

const thisDevice = () => fakeSession("sess_1", 1, { deviceType: "MacBook Pro", browserName: "Chrome", browserVersion: "142.0.7444.59", city: "Mumbai", country: "IN", ipAddress: "103.21.4.5" });
const iphone = () => fakeSession("sess_2", 180, { deviceType: "iPhone", browserName: "Safari", browserVersion: "18.1", isMobile: true, city: "Mumbai", country: "IN", ipAddress: "49.36.12.7" });

/** The backend the screen also reads (`/me`, `/workspace`, `/workspace/security`); never `/me/sessions`. */
function backend() {
  const me = mockMe();
  stubFetch((c: Call) => {
    const path = new URL(c.url, "http://x").pathname.replace(/^\/api\/v1/, "");
    if (path === "/me") return { status: 200, body: me };
    if (path === "/workspace") return { status: 200, body: tenantFixture() };
    if (path === "/workspace/security") return { status: 200, body: { require_two_factor: false, session_two_factor: true, sso: "Set up by support." } };
    return { status: 404, body: { title: "Not found", status: 404, detail: "Not found" } };
  });
}

const sessionsPanel = async () => within((await screen.findByText("Where you're signed in")).closest("section") as HTMLElement);
const row = (panel: ReturnType<typeof within>, text: RegExp) => panel.getByText(text).closest("li") as HTMLElement;
const noSessionsRequest = () => expect(calls.some((c) => c.url.includes("/me/sessions"))).toBe(false);

beforeEach(() => {
  resetFakes();
  resetSetupMocks();
  setCurrentDemo("demo_owner");
  setApiMode("http");
  revokeFailures = 0;
  sessions = [iphone(), thisDevice()];
  clerkObject.session = { id: "sess_1" };
  clerkObject.user.getSessions = vi.fn(async () => sessions.slice());
  backend();
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
  delete clerkObject.user.getSessions;
  delete clerkObject.session;
});

describe("SET-15 sessions from Clerk (#11)", () => {
  it("ac1 lists Clerk sessions", async () => {
    renderIn(session("clerk"), <SecurityScreen />);
    const panel = await sessionsPanel();
    const mac = await waitFor(() => row(panel, /MacBook Pro · Chrome 142/));
    const phone = row(panel, /iPhone · Safari 18/);
    // The current session first, then the most recent.
    expect(panel.getAllByRole("listitem")).toEqual([mac, phone]);
    expect(within(mac).getByText("This device")).toBeTruthy();
    expect(within(mac).getByText("103.21.•••.•••")).toBeTruthy();
    expect(mac.textContent).toContain("Mumbai, IN");
    expect(mac.textContent).toContain("active now");
    expect(within(mac).queryByRole("button", { name: "Sign out" })).toBeNull();
    expect(within(phone).getByText("49.36.•••.•••")).toBeTruthy();
    expect(phone.textContent).toMatch(/last active 3 (hr|hours) ago/);
    expect(within(phone).getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(phone.textContent).not.toContain("This device");
    noSessionsRequest();
  });

  it("ac2 revokes another session", async () => {
    const phone = sessions[0];
    renderIn(session("clerk"), <SecurityScreen />);
    const panel = await sessionsPanel();
    // Only one other session: no "Sign out everywhere else".
    await waitFor(() => row(panel, /iPhone · Safari 18/));
    expect(panel.queryByRole("button", { name: "Sign out everywhere else" })).toBeNull();

    // A rejected revoke shows the error and keeps the row.
    revokeFailures = 1;
    fireEvent.click(within(row(panel, /iPhone · Safari 18/)).getByRole("button", { name: "Sign out" }));
    const failed = await screen.findByText("Something went wrong. Try again.");
    expect(failed.closest("[role='alert']")).toBeTruthy();
    expect(screen.queryByText("Signed out of iPhone")).toBeNull();
    await waitFor(() => expect(row(panel, /iPhone · Safari 18/)).toBeTruthy());
    expect(phone.revoke).toHaveBeenCalledTimes(1);

    fireEvent.click(within(row(panel, /iPhone · Safari 18/)).getByRole("button", { name: "Sign out" }));
    expect(await screen.findByText("Signed out of iPhone")).toBeTruthy();
    await waitFor(() => expect(panel.queryByText(/iPhone · Safari 18/)).toBeNull());
    expect(phone.revoke).toHaveBeenCalledTimes(2);
    expect(panel.getAllByRole("listitem")).toHaveLength(1);
    noSessionsRequest();
  });

  it("ac2 signs out everywhere else", async () => {
    const others = [iphone(), fakeSession("sess_3", 60 * 24 * 6, { deviceType: "Windows PC", browserName: "Edge", browserVersion: "141.0", city: "Dubai", country: "AE", ipAddress: "94.200.1.2" })];
    sessions = [...others, thisDevice()];
    renderIn(session("clerk"), <SecurityScreen />);
    const panel = await sessionsPanel();
    fireEvent.click(await panel.findByRole("button", { name: "Sign out everywhere else" }));
    expect(await screen.findByText("Signed out of your other devices")).toBeTruthy();
    for (const s of others) expect(s.revoke).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(panel.getAllByRole("listitem")).toHaveLength(1));
    expect(panel.getByText("This device")).toBeTruthy();
  });

  it("ac3 states per mode", async () => {
    // Clerk not loaded yet: loading, never an empty list.
    clerk.isLoaded = false;
    const first = renderIn(session("clerk"), <SecurityScreen />);
    let panel = await sessionsPanel();
    await waitFor(() => expect(first.container.querySelector("section [aria-busy='true']")).toBeTruthy());
    expect(panel.queryAllByRole("listitem")).toHaveLength(0);
    expect(clerkObject.user.getSessions).not.toHaveBeenCalled();
    first.unmount();

    // getSessions() rejects: loadFailed with Try again, which recovers.
    clerk.isLoaded = true;
    clerkObject.user.getSessions = vi.fn().mockRejectedValueOnce(new Error("Clerk down")).mockImplementation(async () => sessions.slice());
    const second = renderIn(session("clerk"), <SecurityScreen />);
    panel = await sessionsPanel();
    expect(await panel.findByText("Couldn't load where you're signed in. Try again.")).toBeTruthy();
    fireEvent.click(panel.getByRole("button", { name: "Try again" }));
    await waitFor(() => row(panel, /iPhone · Safari 18/));
    second.unmount();

    // A session without activity: "Unknown device", "Unknown location", no IP.
    sessions = [thisDevice(), fakeSession("sess_9", 30, null)];
    const third = renderIn(session("clerk"), <SecurityScreen />);
    panel = await sessionsPanel();
    const unknown = await waitFor(() => row(panel, /^Unknown device$/));
    expect(unknown.textContent).toContain("Unknown location");
    expect(unknown.textContent).not.toContain("•••");
    // Long rows wrap instead of scrolling sideways at 390 px.
    expect(unknown.className).toContain("flex-wrap");
    expect((unknown.firstElementChild as HTMLElement).className).toContain("min-w-0");
    third.unmount();

    // http mode without Clerk: managed elsewhere, no request.
    const fourth = renderIn(session("demo"), <SecurityScreen />);
    expect(await screen.findByText("Your devices and sign-ins are managed in your account settings.")).toBeTruthy();
    fourth.unmount();

    // Mock mode: the mock list as today.
    setApiMode("mock");
    renderIn(session("demo"), <SecurityScreen />);
    panel = await sessionsPanel();
    expect(await panel.findByText(/Windows PC · Edge 141/)).toBeTruthy();
    expect(panel.getByText("This device")).toBeTruthy();
    noSessionsRequest();
  });
});
