import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { mockMe } from "@/lib/api/me/mock";
import { tenantFixture } from "@/lib/api/workspace/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { SecurityScreen } from "../security-screen";

type Policy = { require_two_factor: boolean; session_two_factor: boolean; sso: string };
const SSO = "Single sign-on (SAML or OIDC) is set up for your company's email domain by support.";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });

/** A fake backend: `/me`, `/workspace`, `/workspace/security` (GET + PUT); everything else 404. */
function backend(start: Partial<Policy> = {}, opts: { readStatus?: number; put409?: boolean } = {}) {
  let policy: Policy = { require_two_factor: false, session_two_factor: true, sso: SSO, ...start };
  const calls: { url: string; method: string; body?: unknown; headers: Headers }[] = [];
  const me = mockMe();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      const path = new URL(url, "http://x").pathname.replace(/^\/api\/v1/, "");
      calls.push({ url: path, method, body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) });
      if (path === "/me") return json(me);
      if (path === "/workspace") return json(tenantFixture());
      if (path === "/workspace/residency") return json({ home_cell: "in-west-1", entities: [] });
      if (path === "/workspace/security" && method === "GET") return opts.readStatus ? json({ title: "Forbidden", status: opts.readStatus, detail: "You can't see this.", details: { code: "permission_denied" } }, opts.readStatus) : json(policy);
      if (path === "/workspace/security" && method === "PUT") {
        if (opts.put409) return json({ title: "Conflict", status: 409, detail: "Enable it for yourself first.", details: { code: "two_factor_enable_first" } }, 409);
        policy = { ...policy, ...(JSON.parse(String(init.body)) as Partial<Policy>) };
        return json(policy);
      }
      return json({ title: "Not found", status: 404, detail: "Not found" }, 404);
    }),
  );
  return { calls, puts: () => calls.filter((c) => c.method === "PUT") };
}

function renderScreen() {
  return render(
    <Providers>
      <SecurityScreen />
    </Providers>,
  );
}

/** The switch's name is its label plus the help line. */
const SWITCH = /^Require two-step sign-in/;
const twoStep = () => screen.findByRole("switch", { name: SWITCH });

beforeEach(() => {
  resetSetupMocks();
  setCurrentDemo("demo_owner");
  setApiMode("http");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("SET-15 sign-in policy on the real API (#24)", () => {
  it("ac1_http_mode_reads_the_policy_and_makes_no_sessions_call", async () => {
    const b = backend({ require_two_factor: true });
    renderScreen();
    const sw = await twoStep();
    await waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("true"));
    expect(screen.getByText(SSO)).toBeTruthy();
    expect(await screen.findByText("India (Mumbai)")).toBeTruthy();
    expect(screen.getByText("Your devices and sign-ins are managed in your account settings.")).toBeTruthy();
    expect(b.calls.some((c) => c.url === "/workspace/security" && c.method === "GET")).toBe(true);
    expect(b.calls.some((c) => c.url === "/workspace" && c.method === "GET")).toBe(true);
    expect(b.calls.some((c) => c.url.startsWith("/me/sessions"))).toBe(false);
  });

  it("ac2_enabling_asks_first_and_puts_only_the_flag", async () => {
    const b = backend();
    renderScreen();
    const sw = await twoStep();
    await waitFor(() => expect((sw as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(sw);
    let dialog = await screen.findByRole("dialog", { name: "Require two-step sign-in for everyone?" });
    expect(within(dialog).getByText(/signed out on their next action/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(b.puts()).toHaveLength(0);
    expect(sw.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(sw);
    dialog = await screen.findByRole("dialog", { name: "Require two-step sign-in for everyone?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Require it" }));
    await waitFor(() => expect(b.puts()).toHaveLength(1));
    expect(b.puts()[0].body).toEqual({ require_two_factor: true });
    expect(b.puts()[0].headers.has("If-Match")).toBe(false);
    await waitFor(() => expect(screen.getByRole("switch", { name: SWITCH }).getAttribute("aria-checked")).toBe("true"));
  });

  it("ac2_disabling_saves_without_a_dialog", async () => {
    const b = backend({ require_two_factor: true, session_two_factor: false });
    renderScreen();
    const sw = await twoStep();
    await waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("true"));
    expect((sw as HTMLButtonElement).disabled).toBe(false); // already on: turning off is allowed without your own second factor
    fireEvent.click(sw);
    await waitFor(() => expect(b.puts()).toHaveLength(1));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(b.puts()[0].body).toEqual({ require_two_factor: false });
    await waitFor(() => expect(screen.getByRole("switch", { name: SWITCH }).getAttribute("aria-checked")).toBe("false"));
  });

  it("ac3_switch_disabled_without_own_second_factor", async () => {
    backend({ session_two_factor: false });
    renderScreen();
    expect(await screen.findByText(/Set up two-step sign-in on your own account first/)).toBeTruthy();
    expect(((await twoStep()) as HTMLButtonElement).disabled).toBe(true);
  });

  it("ac3_409_two_factor_enable_first_shows_the_note", async () => {
    const b = backend({}, { put409: true });
    renderScreen();
    const sw = await twoStep();
    await waitFor(() => expect((sw as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(sw);
    const dialog = await screen.findByRole("dialog", { name: "Require two-step sign-in for everyone?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Require it" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Set up two-step sign-in on your own account first/);
    expect(b.puts()).toHaveLength(1);
    await waitFor(() => expect(screen.getByRole("switch", { name: SWITCH }).getAttribute("aria-checked")).toBe("false"));
  });

  it("ac4_viewer_sees_read_only", async () => {
    setCurrentDemo("demo_viewer");
    backend({ require_two_factor: true });
    renderScreen();
    expect(await screen.findByText("Owners and admins change the sign-in policy.")).toBeTruthy();
    const sw = await twoStep();
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect((sw as HTMLButtonElement).disabled).toBe(true);
  });

  it("ac4_403_on_read_shows_no_access", async () => {
    backend({}, { readStatus: 403 });
    renderScreen();
    await waitFor(() => expect(screen.queryByRole("switch", { name: SWITCH })).toBeNull());
    expect(await screen.findByText("You don't have access to this")).toBeTruthy();
  });
});
