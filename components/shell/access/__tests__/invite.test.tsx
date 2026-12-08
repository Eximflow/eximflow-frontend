/** ACC-03 invitations on the real preview_invitation, joined through Clerk's ticket (FE #10: AC4, AC5, AC7). */
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { calls, clerk, clerkModule, clerkSetActive, clerkSignOut, nav, order, renderIn, resetFakes, session, stubFetch, type Reply } from "./clerk-mock";

vi.mock("next/navigation", async () => (await import("./fakes")).navigationModule);
vi.mock("@clerk/nextjs", async () => (await import("./fakes")).clerkModule);

import { InviteScreen } from "../invite-screen";

const ID = "0193f0c2-7d1e-7c55-9a10-2b7e5d4f8a11";
const preview = (over: Record<string, unknown> = {}) => ({
  workspace_name: "Meridian Exports",
  workspace_initial: "M",
  workspace_country: "IN",
  role: "operations",
  role_label: "Operations",
  invited_by: "Asha",
  email_masked: "t***@l***.example",
  status: "pending",
  expires_at: "2026-12-15T10:00:00Z",
  ...over,
});
const notFound: Reply = { status: 404, body: { title: "Not found", status: 404, details: { code: "invitation_not_found" } } };

function answer(reply: Reply) {
  stubFetch((c) => (/\/invitations\/[^/]+\/preview$/.test(c.url) ? reply : undefined));
}

beforeEach(() => {
  resetFakes();
  clerk.isSignedIn = false;
  setApiMode("http");
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

const signedOut = () => session("clerk", { status: "signed-out" });

describe("invitation with Clerk (#10)", () => {
  it("ac4_invite_states", async () => {
    nav.params = new URLSearchParams("__clerk_ticket=t&__clerk_status=sign_up");

    // pending
    answer({ status: 200, body: preview() });
    let r = renderIn(signedOut(), <InviteScreen token={ID} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Join Meridian Exports" })).toBeInTheDocument();
    expect(screen.getByText("As Operations · t***@l***.example")).toBeInTheDocument();
    expect(screen.getByText("Invited by Asha")).toBeInTheDocument();
    expect(screen.getByText(/^Expires /)).toBeInTheDocument();
    const widget = await screen.findByTestId("clerk-sign-up");
    expect(widget).toHaveAttribute("data-redirect", `/invite/${ID}?joined=1`);
    expect(widget.getAttribute("data-redirect")).not.toContain("__clerk_ticket");
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(calls[0].url).toMatch(new RegExp(`/api/v1/invitations/${ID}/preview$`));
    expect(calls[0].url).not.toContain("__clerk");
    r.unmount();

    // pending without an inviter: no "Invited by" line
    answer({ status: 200, body: preview({ invited_by: null }) });
    r = renderIn(signedOut(), <InviteScreen token={ID} />);
    expect(await screen.findByTestId("clerk-sign-up")).toBeInTheDocument();
    expect(screen.queryByText(/Invited by/)).toBeNull();
    r.unmount();

    const noWidget = () => {
      expect(screen.queryByTestId("clerk-sign-up")).toBeNull();
      expect(screen.queryByTestId("clerk-sign-in")).toBeNull();
    };

    answer({ status: 200, body: preview({ status: "expired", expires_at: "2026-12-01T10:00:00Z" }) });
    r = renderIn(signedOut(), <InviteScreen token={ID} />);
    expect(await screen.findByText("This invitation has expired. Ask Asha to send a new one.")).toBeInTheDocument();
    noWidget();
    r.unmount();

    answer({ status: 200, body: preview({ status: "accepted" }) });
    r = renderIn(signedOut(), <InviteScreen token={ID} />);
    expect(await screen.findByText("This invitation has already been used. Sign in to open the workspace.")).toBeInTheDocument();
    noWidget();
    r.unmount();

    answer({ status: 200, body: preview({ status: "revoked" }) });
    r = renderIn(signedOut(), <InviteScreen token={ID} />);
    expect(await screen.findByText("This invitation was withdrawn. Ask Asha for a new one.")).toBeInTheDocument();
    noWidget();
    r.unmount();

    answer({ status: 200, body: preview({ status: "revoked", invited_by: null }) });
    r = renderIn(signedOut(), <InviteScreen token={ID} />);
    expect(await screen.findByText("This invitation was withdrawn. Ask the person who invited you for a new one.")).toBeInTheDocument();
    noWidget();
    r.unmount();

    answer(notFound);
    renderIn(signedOut(), <InviteScreen token={ID} />);
    expect(await screen.findByRole("heading", { level: 1, name: "This invitation link doesn’t work" })).toBeInTheDocument();
    noWidget();
  });

  it("ac4_widget_by_clerk_status", async () => {
    answer({ status: 200, body: preview() });
    nav.params = new URLSearchParams("__clerk_ticket=t&__clerk_status=sign_in");
    let r = renderIn(signedOut(), <InviteScreen token={ID} />);
    expect(await screen.findByTestId("clerk-sign-in")).toHaveAttribute("data-redirect", `/invite/${ID}?joined=1`);
    expect(screen.queryByTestId("clerk-sign-up")).toBeNull();
    r.unmount();

    nav.params = new URLSearchParams("__clerk_ticket=t");
    r = renderIn(signedOut(), <InviteScreen token={ID} />);
    expect(await screen.findByTestId("clerk-sign-up")).toHaveAttribute("data-redirect", `/invite/${ID}?joined=1`);
    r.unmount();

    // Signed in already and Clerk asks for a sign-in: the sign-in widget, not the finish.
    clerk.isSignedIn = true;
    nav.params = new URLSearchParams("__clerk_ticket=t&__clerk_status=sign_in");
    renderIn(session("clerk"), <InviteScreen token={ID} />);
    expect(await screen.findByTestId("clerk-sign-in")).toBeInTheDocument();
    expect(nav.router.replace).not.toHaveBeenCalled();
    for (const call of [...clerkModule.SignIn.mock.calls, ...clerkModule.SignUp.mock.calls]) expect(String(call[0].forceRedirectUrl)).not.toContain("__clerk_ticket");
  });

  it("ac5_join_sets_active_invited_org", async () => {
    answer({ status: 200, body: preview({ status: "accepted" }) });
    clerk.isSignedIn = true;
    clerk.memberships = [
      { createdAt: new Date("2026-12-08T10:00:00Z"), organization: { id: "org_other" }, publicMetadata: {} },
      { createdAt: new Date("2026-12-01T10:00:00Z"), organization: { id: "org_X" }, publicMetadata: { eximflow_invitation_id: ID } },
    ];
    nav.params = new URLSearchParams("joined=1");
    renderIn(session("clerk"), <InviteScreen token={ID} />);
    expect(screen.getByText("Joining…")).toBeInTheDocument();
    await waitFor(() => expect(order).toContain("replace:/"));
    expect(order).toEqual(["setActive:org_X", "clear", "replace:/"]);

    // __clerk_status=complete finishes the same way.
    resetFakes();
    clerk.memberships = [{ createdAt: new Date(), organization: { id: "org_X" }, publicMetadata: { eximflow_invitation_id: ID } }];
    nav.params = new URLSearchParams("__clerk_ticket=t&__clerk_status=complete");
    renderIn(session("clerk"), <InviteScreen token={ID} />);
    await waitFor(() => expect(order).toEqual(["setActive:org_X", "clear", "replace:/"]));
  });

  it("ac5_join_without_match_goes_home", async () => {
    answer({ status: 200, body: preview() });
    clerk.isSignedIn = true;
    clerk.orgId = "org_current";
    clerk.memberships = [{ createdAt: new Date(), organization: { id: "org_other" }, publicMetadata: { eximflow_invitation_id: "someone-else" } }];
    nav.params = new URLSearchParams("joined=1");
    renderIn(session("clerk"), <InviteScreen token={ID} />);
    await waitFor(() => expect(order).toEqual(["replace:/"]));
    expect(clerkSetActive).not.toHaveBeenCalled();
  });
});

describe("invitation when already signed in with Clerk (#10 review)", () => {
  const signedIn = () => session("clerk");

  it("ac4_signed_in_states_win_over_finishing", async () => {
    clerk.isSignedIn = true;
    nav.params = new URLSearchParams("__clerk_ticket=t&__clerk_status=sign_up");
    const cases: [Reply, RegExp | string][] = [
      [{ status: 200, body: preview({ status: "expired", expires_at: "2026-12-01T10:00:00Z" }) }, "This invitation has expired. Ask Asha to send a new one."],
      [{ status: 200, body: preview({ status: "revoked" }) }, "This invitation was withdrawn. Ask Asha for a new one."],
      [notFound, "It may have been withdrawn or mistyped. Ask the person who invited you for a new link."],
    ];
    for (const [reply, text] of cases) {
      answer(reply);
      const r = renderIn(signedIn(), <InviteScreen token={ID} />);
      expect(await screen.findByText(text)).toBeInTheDocument();
      await new Promise((ok) => setTimeout(ok, 20));
      expect(nav.router.replace).not.toHaveBeenCalled();
      expect(clerkSetActive).not.toHaveBeenCalled();
      r.unmount();
    }
  });

  it("ac5_signed_in_same_account_accepted_finishes", async () => {
    clerk.isSignedIn = true;
    clerk.memberships = [{ createdAt: new Date(), organization: { id: "org_X" }, publicMetadata: { eximflow_invitation_id: ID } }];
    answer({ status: 200, body: preview({ status: "accepted" }) });
    nav.params = new URLSearchParams();
    renderIn(signedIn(), <InviteScreen token={ID} />);
    await waitFor(() => expect(order).toEqual(["setActive:org_X", "clear", "replace:/"]));
  });

  it("ac4_signed_in_as_another_account_asks_to_sign_out", async () => {
    clerk.isSignedIn = true;
    clerk.email = "priya@meridian-exports.example";
    for (const status of ["pending", "accepted"]) {
      answer({ status: 200, body: preview({ status }) });
      nav.params = new URLSearchParams("__clerk_ticket=t&__clerk_status=sign_up");
      const r = renderIn(signedIn(), <InviteScreen token={ID} />);
      expect(await screen.findByText("You’re signed in as p***@m***.example. This invitation is for t***@l***.example. Sign out to accept it.")).toBeInTheDocument();
      expect(screen.queryByTestId("clerk-sign-up")).toBeNull();
      await new Promise((ok) => setTimeout(ok, 20));
      expect(nav.router.replace).not.toHaveBeenCalled();
      expect(clerkSetActive).not.toHaveBeenCalled();
      if (status === "pending") {
        fireEvent.click(screen.getByRole("button", { name: "Sign out to accept" }));
        await waitFor(() => expect(clerkSignOut).toHaveBeenCalledTimes(1));
      }
      r.unmount();
    }
  });
});

describe("invitation in demo (#10)", () => {
  it("ac7_http_demo_invite_404_shows_missing_state", async () => {
    answer(notFound);
    renderIn(session("demo", { status: "signed-out", subject: null }), <InviteScreen token="inv-demo-token" />);
    expect(await screen.findByRole("heading", { level: 1, name: "This invitation link doesn’t work" })).toBeInTheDocument();
    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual(["GET /api/v1/invitations/inv-demo-token/preview"]);
  });

  it("ac7_demo_invite_join_form_unchanged", async () => {
    setApiMode("mock");
    stubFetch(() => undefined);
    const demo = session("demo", { status: "signed-out", subject: null });
    renderIn(demo, <InviteScreen token="demo" />);
    expect(await screen.findByRole("heading", { level: 1, name: "Join Meridian Exports" })).toBeInTheDocument();
    expect(screen.getByText(/as Operations/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Tomás Ruiz" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "another long phrase" } });
    fireEvent.click(screen.getByRole("button", { name: "Join Meridian Exports" }));
    await waitFor(() => expect(nav.router.push).toHaveBeenCalledWith("/"), { timeout: 3000 });
    expect(demo.signInDemo).toHaveBeenCalledWith("demo_ops", "org_demo_meridian");
    expect(calls).toEqual([]);
    expect(screen.queryByTestId("clerk-sign-up")).toBeNull();
  });

  it("ac7_demo_invite_expired_and_missing_tokens", async () => {
    setApiMode("mock");
    const r = renderIn(session("demo", { status: "signed-out", subject: null }), <InviteScreen token="expired" />);
    expect(await screen.findByText(/This invitation has expired/)).toBeInTheDocument();
    r.unmount();
    renderIn(session("demo", { status: "signed-out", subject: null }), <InviteScreen token="missing" />);
    expect(await screen.findByRole("heading", { level: 1, name: "This invitation link doesn’t work" })).toBeInTheDocument();
  });
});
