/** Reset with Clerk's sign-in, and the sign-in continuation that picks a workspace (FE #10: AC6). */
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { calls, clerk, clerkMemberships, clerkSetActive, nav, order, renderIn, resetFakes, session, stubFetch } from "./clerk-mock";

vi.mock("next/navigation", async () => (await import("./fakes")).navigationModule);
vi.mock("@clerk/nextjs", async () => (await import("./fakes")).clerkModule);

import { ResetScreen } from "../reset-screen";
import { SignInScreen, safeNext } from "../sign-in-screen";

beforeEach(() => {
  resetFakes();
  setApiMode("http");
  stubFetch(() => undefined);
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

const membership = (id: string, created: string) => ({ createdAt: new Date(created), organization: { id }, publicMetadata: {} });

describe("reset and sign-in continuation with Clerk (#10)", () => {
  it("ac6_reset_uses_clerk_widget", async () => {
    clerk.isSignedIn = false;
    renderIn(session("clerk", { status: "signed-out" }), <ResetScreen />);
    expect(screen.getByRole("heading", { level: 1, name: "Reset your password" })).toBeInTheDocument();
    expect(screen.getByText("Enter your email, then choose “Forgot password?” to get a code.")).toBeInTheDocument();
    expect(await screen.findByTestId("clerk-sign-in")).toHaveAttribute("data-redirect", "/");
    expect(screen.queryByLabelText("Email")).toBeNull();
    expect(screen.queryByRole("button", { name: "Send reset link" })).toBeNull();
    expect(calls.some((c) => c.url.includes("/auth/password-resets"))).toBe(false);

    // ?token= is demo-only: Clerk mode still shows Clerk's flow.
    nav.params = new URLSearchParams("token=abc123");
    renderIn(session("clerk", { status: "signed-out" }), <ResetScreen />);
    expect(screen.queryByLabelText("New password")).toBeNull();
  });

  it("ac6_reset_demo_form_unchanged_and_makes_no_request", async () => {
    renderIn(session("demo", { status: "signed-out", subject: null }), <ResetScreen />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "asha@meridian-exports.example" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByRole("heading", { name: "Check your inbox" }, { timeout: 3000 })).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes("/auth/password-resets"))).toBe(false);
    expect(screen.queryByTestId("clerk-sign-in")).toBeNull();
  });

  it("ac6_sign_in_continue_routes", async () => {
    // Memberships, no active org → the most recent one, then next.
    nav.params = new URLSearchParams("continue=1&next=/shipments");
    clerk.memberships = [membership("org_B", "2026-11-01T00:00:00Z"), membership("org_A", "2026-12-01T00:00:00Z")];
    const a = renderIn(session("clerk"), <SignInScreen />);
    expect(screen.getByText("Opening your workspace…")).toBeInTheDocument();
    await waitFor(() => expect(order).toContain("replace:/shipments"));
    expect(order).toEqual(["setActive:org_A", "clear", "replace:/shipments"]);
    a.unmount();

    // No memberships → step 2 of sign-up.
    resetFakes();
    nav.params = new URLSearchParams("continue=1&next=/shipments");
    const b = renderIn(session("clerk"), <SignInScreen />);
    await waitFor(() => expect(order).toEqual(["replace:/sign-up?new=1"]));
    expect(clerkSetActive).not.toHaveBeenCalled();
    b.unmount();

    // Already an active org → straight to next.
    resetFakes();
    nav.params = new URLSearchParams("continue=1&next=/shipments");
    clerk.orgId = "org_A";
    clerk.memberships = [membership("org_A", "2026-12-01T00:00:00Z")];
    renderIn(session("clerk"), <SignInScreen />);
    await waitFor(() => expect(order).toEqual(["replace:/shipments"]));
    expect(clerkSetActive).not.toHaveBeenCalled();
  });

  it("ac6_sign_in_continue_signed_out_shows_widget", async () => {
    nav.params = new URLSearchParams("continue=1&next=/shipments");
    clerk.isSignedIn = false;
    renderIn(session("clerk", { status: "signed-out" }), <SignInScreen />);
    expect(await screen.findByTestId("clerk-sign-in")).toBeInTheDocument();
    expect(nav.router.replace).not.toHaveBeenCalled();
  });

  it("ac6_safe_next_rejects_other_origins", async () => {
    for (const bad of ["/\\evil.com", "/%5Cevil.com", "/%5cevil.com", "//evil.com", "https://evil.com", "/\\t/evil.com", "/\t/evil.com", "/%2F%2Fevil.com", "javascript:alert(1)", null, ""]) {
      expect(safeNext(bad)).toBe("/");
    }
    expect(safeNext("/orders?x=1")).toBe("/orders?x=1");
    expect(safeNext("/shipments/42#docs")).toBe("/shipments/42#docs");

    // The continuation never follows an unsafe next.
    nav.params = new URLSearchParams([["continue", "1"], ["next", "/\\evil.com"]]);
    clerk.orgId = "org_A";
    renderIn(session("clerk"), <SignInScreen />);
    await waitFor(() => expect(order).toEqual(["replace:/"]));
  });

  it("ac6_member_org_ids_page_through_all_memberships", async () => {
    nav.params = new URLSearchParams("continue=1&next=/shipments");
    clerk.memberships = Array.from({ length: 150 }, (_, i) => membership(`org_${i}`, new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString()));
    renderIn(session("clerk"), <SignInScreen />);
    await waitFor(() => expect(order).toContain("replace:/shipments"));
    // The newest is on the second page of Clerk's results.
    expect(order[0]).toBe("setActive:org_149");
  });
});

it("resumes a delayed membership after signup without offering a second company", async () => {
  nav.params = new URLSearchParams("continue=1&next=%2Fonboarding");
  clerk.memberships = [membership("org_first", "2026-12-01T00:00:00Z")];
  clerkMemberships.mockResolvedValueOnce({ data: [], total_count: 0 });
  renderIn(session("clerk"), <SignInScreen />);
  await waitFor(() => expect(order).toEqual(["setActive:org_first", "clear", "replace:/onboarding"]));
  expect(calls.every((call) => call.method === "GET")).toBe(true);
});

it("retries signup activation without navigating into a different workspace", async () => {
  nav.params = new URLSearchParams("continue=1&next=%2Fonboarding");
  clerk.memberships = [membership("org_first", "2026-12-01T00:00:00Z")];
  clerk.setActiveFailures = 1;
  renderIn(session("clerk"), <SignInScreen />);
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(nav.router.replace).not.toHaveBeenCalled();
  fireEvent.click(retry);
  await waitFor(() => expect(order).toEqual(["setActive:org_first", "setActive:org_first", "clear", "replace:/onboarding"]));
});
