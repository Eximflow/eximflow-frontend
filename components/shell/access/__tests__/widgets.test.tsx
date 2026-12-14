/** Clerk's widgets render inside the app's single ClerkProvider, with our redirects (FE #10: AC3). */
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { clerk, clerkModule, nav, renderIn, resetFakes, session, stubFetch } from "./clerk-mock";

vi.mock("next/navigation", async () => (await import("./fakes")).navigationModule);
vi.mock("@clerk/nextjs", async () => (await import("./fakes")).clerkModule);
vi.mock("@/components/ui/pickers", async () => (await import("./fakes")).pickersModule);

import ClerkWidget from "../clerk-widgets";
import { SignInScreen } from "../sign-in-screen";
import { SignUpScreen } from "../sign-up-screen";

beforeEach(() => {
  resetFakes();
  clerk.isSignedIn = false;
  setApiMode("mock");
  stubFetch(() => undefined);
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("Clerk widgets (#10)", () => {
  it("ac3_widgets_have_no_nested_provider_and_redirects", async () => {
    nav.params = new URLSearchParams("next=/shipments?tab=open");
    const signIn = renderIn(session("clerk", { status: "signed-out" }), <SignInScreen />);
    const widget = await screen.findByTestId("clerk-sign-in");
    expect(widget).toHaveAttribute("data-redirect", `/sign-in?continue=1&next=${encodeURIComponent("/shipments?tab=open")}`);
    expect(clerkModule.SignIn.mock.calls[0][0]).toMatchObject({ routing: "hash", signUpUrl: "/sign-up", appearance: expect.objectContaining({ variables: expect.any(Object) }) });
    // No demo picker in Clerk mode.
    expect(screen.queryByText("Explore the demo workspace")).toBeNull();
    signIn.unmount();

    // An unsafe next falls back to "/".
    nav.params = new URLSearchParams("next=//evil.example");
    const unsafe = renderIn(session("clerk", { status: "signed-out" }), <SignInScreen />);
    expect(await screen.findByTestId("clerk-sign-in")).toHaveAttribute("data-redirect", `/sign-in?continue=1&next=${encodeURIComponent("/")}`);
    unsafe.unmount();

    nav.params = new URLSearchParams();
    renderIn(session("clerk", { status: "signed-out" }), <SignUpScreen />);
    expect(await screen.findByTestId("clerk-sign-up")).toHaveAttribute("data-redirect", "/sign-in?continue=1&next=%2Fonboarding");
    expect(clerkModule.SignUp.mock.calls[0][0]).toMatchObject({ routing: "hash", signInUrl: "/sign-in", forceRedirectUrl: "/sign-in?continue=1&next=%2Fonboarding" });

    expect(screen.getAllByRole("heading", { name: "Create your account" })).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Sign in" })).toHaveLength(1);
    expect(clerkModule.ClerkProvider).not.toHaveBeenCalled();
  });

  it("ac3_widget_component_passes_redirect_and_appearance_without_provider", () => {
    const { unmount } = renderIn(session("clerk"), <ClerkWidget kind="sign-in" redirectUrl="/x" />);
    expect(screen.getByTestId("clerk-sign-in")).toHaveAttribute("data-redirect", "/x");
    unmount();
    renderIn(session("clerk"), <ClerkWidget kind="sign-up" redirectUrl="/y" />);
    expect(screen.getByTestId("clerk-sign-up")).toHaveAttribute("data-redirect", "/y");
    expect(clerkModule.SignUp.mock.calls[0][0].appearance).toBeDefined();
    expect(clerkModule.ClerkProvider).not.toHaveBeenCalled();
  });
});
