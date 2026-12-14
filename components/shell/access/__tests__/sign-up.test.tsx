/** ACC-02 sign-up step 2 on the real create_workspace with Clerk; demo unchanged (FE #10: AC1, AC2, AC7). */
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { calls, clerk, clerkSetActive, nav, order, renderIn, resetFakes, session, stubFetch, type Call, type Reply } from "./clerk-mock";

vi.mock("next/navigation", async () => (await import("./fakes")).navigationModule);
vi.mock("@clerk/nextjs", async () => (await import("./fakes")).clerkModule);
vi.mock("@/components/ui/pickers", async () => (await import("./fakes")).pickersModule);

import { SignUpScreen } from "../sign-up-screen";

const created = (screening: "clear" | "review" = "clear") => ({
  status: 201,
  body: { tenant_id: "0193f0c2-7d1e-7c55-9a10-2b7e5d4f8a11", external_org_id: "org_2abc", name: "Lisboa Trade Lda", slug: "lisboa-trade-lda", country: "PT", base_currency: "EUR", trade_roles: ["exporter"], fiscal_year_start_month: 1, data_region: "eu", screening },
});
const problem = (status: number, code?: string, extra: Record<string, unknown> = {}): Reply => ({ status, body: { title: "Failed", status, detail: "Server detail.", ...(code ? { details: { code } } : {}), ...extra } });

const isCreate = (c: Call) => c.method === "POST" && /\/api\/v1\/workspaces$/.test(c.url);
const creates = () => calls.filter(isCreate);

/** Answer each POST /workspaces with the next reply in the list. */
function replies(...list: Reply[]) {
  stubFetch((c) => {
    if (isCreate(c)) return list.shift() ?? created();
    if (c.url.endsWith("/me")) return { status: 200, body: { tenant: { id: created().body.tenant_id } } };
  });
}

async function fillStep2() {
  fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "Lisboa Trade Lda" } });
  fireEvent.change(screen.getByLabelText("Country"), { target: { value: "PT" } });
}
async function submit() {
  const button = screen.getByRole("button", { name: /^Create / });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}

beforeEach(() => {
  resetFakes();
  setApiMode("http");
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

function renderClerkStep2() {
  nav.params = new URLSearchParams("new=1");
  return renderIn(session("clerk"), <SignUpScreen />);
}

describe("sign-up with Clerk (#10)", () => {
  it.each(["clear", "review"] as const)("ac1_create_workspace_activates_org_and_goes_to_onboarding (%s)", async (screening) => {
    replies(created(screening));
    renderClerkStep2();
    expect(screen.getByRole("heading", { level: 1, name: "Add another company" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    await fillStep2();
    await submit();
    await waitFor(() => expect(order).toContain("push:/onboarding"));
    expect(creates()).toHaveLength(1);
    expect(creates()[0].body).toEqual({ name: "Lisboa Trade Lda", country: "PT", base_currency: "EUR", trade_roles: ["exporter"] });
    expect(JSON.stringify(creates()[0].body)).toBe('{"name":"Lisboa Trade Lda","country":"PT","base_currency":"EUR","trade_roles":["exporter"]}');
    expect(creates()[0].headers["Idempotency-Key"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(order).toEqual(["setActive:org_2abc", "clear", "push:/onboarding"]);
  });

  const cases: [string, Reply, string][] = [
    ["401", problem(401), "Your session ended. Sign in again to create the workspace."],
    ["403 jurisdiction_restricted", problem(403, "jurisdiction_restricted"), "We can’t open a workspace for this country."],
    ["409 workspace_limit", problem(409, "workspace_limit"), "You’ve created 5 workspaces in the last 24 hours. Try again tomorrow."],
    ["409 workspace_creation_in_progress", problem(409, "workspace_creation_in_progress"), "Your workspace is still being created. Try again in a minute."],
    ["409 idempotency_key_reused", problem(409, "idempotency_key_reused"), "We couldn’t create the workspace. Try again."],
    ["422 field", problem(422, undefined, { errors: [{ loc: ["body", "name"], msg: "Use at least 2 characters." }, { loc: ["body", "trade_roles"], msg: "Choose a trade role." }] }), "Some details need fixing. Check the fields below."],
    ["422 auth_provider_refused", problem(422, "auth_provider_refused"), "The sign-in service refused this company name. Try a different name."],
    ["429", problem(429), "Too many attempts. Wait a few minutes and try again."],
    ["503", problem(503, "auth_provider_unavailable"), "The sign-in service isn’t responding. Try again."],
  ];
  it.each(cases)("ac2_create_workspace_errors (%s)", async (name, reply, text) => {
    replies(reply);
    renderClerkStep2();
    await fillStep2();
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(order.filter((s) => !s.startsWith("clear"))).toEqual([]);
    expect(nav.router.push).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Company name")).toHaveValue("Lisboa Trade Lda");
    if (name === "401") expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
    if (name === "422 field") {
      expect(screen.getByText("Use at least 2 characters.")).toBeInTheDocument();
      expect(screen.getByText("Choose a trade role.")).toBeInTheDocument();
    }
  });

  it("ac2_create_workspace_errors (422 field mapping covers country and currency)", async () => {
    replies(problem(422, undefined, { errors: [{ loc: ["body", "country"], msg: "Unknown country." }, { loc: ["body", "base_currency"], msg: "Unknown currency." }] }));
    renderClerkStep2();
    await fillStep2();
    await submit();
    await screen.findByRole("alert");
    expect(screen.getByLabelText(/^Country/).closest("label")).toHaveTextContent("Unknown country.");
    expect(screen.getByLabelText(/^Base currency/).closest("label")).toHaveTextContent("Unknown currency.");
  });

  it("ac2_retry_keeps_idempotency_key", async () => {
    replies(problem(503, "auth_provider_unavailable"), problem(409, "workspace_creation_in_progress"), problem(429), "network", problem(409, "idempotency_key_reused"), problem(503), problem(503), created());
    renderClerkStep2();
    await fillStep2();
    const key = (i: number) => creates()[i].headers["Idempotency-Key"];
    const attempt = async (n: number) => {
      await submit();
      await waitFor(() => expect(creates()).toHaveLength(n));
      await waitFor(() => expect(screen.getByRole("button", { name: /^Create / })).toBeEnabled());
    };
    for (let n = 1; n <= 5; n++) await attempt(n);
    // 503, in progress, 429 and a network error keep the key; the request after them still uses it.
    expect(new Set([0, 1, 2, 3, 4].map(key)).size).toBe(1);
    // After idempotency_key_reused: a new key.
    await attempt(6);
    expect(key(5)).not.toBe(key(4));
    // A changed field after a failure: a new key.
    fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "Lisboa Trade Lda." } });
    await attempt(7);
    expect(key(6)).not.toBe(key(5));
    await submit();
    await waitFor(() => expect(order).toContain("push:/onboarding"));
    expect(key(7)).toBe(key(6));
  });
});

describe("sign-up activation retry (#10 review)", () => {
  it("waits for the API to confirm the selected organisation before opening setup", async () => {
    let reads = 0;
    stubFetch((call) => {
      if (isCreate(call)) return created();
      if (call.url.endsWith("/me")) {
        reads++;
        return { status: 200, body: { tenant: { id: reads === 1 ? "old-tenant" : created().body.tenant_id } } };
      }
    });
    renderClerkStep2();
    await fillStep2();
    expect(reads).toBe(0);
    await submit();
    await waitFor(() => expect(reads).toBe(1));
    expect(nav.router.push).not.toHaveBeenCalled();
    await waitFor(() => expect(order).toContain("push:/onboarding"));
    expect(reads).toBe(2);
    expect(creates()).toHaveLength(1);
  });

  it("recovers an unresponsive Clerk activation with the same organisation", async () => {
    replies(created());
    clerkSetActive.mockImplementationOnce(() => new Promise<void>(() => {}));
    renderClerkStep2();
    await fillStep2();
    const button = screen.getByRole("button", { name: /^Create / });
    await waitFor(() => expect(button).toBeEnabled());
    vi.useFakeTimers();
    try {
      fireEvent.click(button);
      await act(async () => {
        await vi.waitFor(() => expect(clerkSetActive).toHaveBeenCalledTimes(1));
        await vi.advanceTimersByTimeAsync(15000);
      });
    } finally {
      vi.useRealTimers();
    }
    expect(await screen.findByRole("alert")).toHaveTextContent("Your workspace is ready");
    await submit();
    await waitFor(() => expect(order).toContain("push:/onboarding"));
    expect(creates()).toHaveLength(1);
    expect(clerkSetActive).toHaveBeenLastCalledWith({ organization: "org_2abc" });
  });

  it("ac1_activation_failure_retry_does_not_post_again", async () => {
    replies(created());
    clerk.setActiveFailures = 1;
    renderClerkStep2();
    await fillStep2();
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Your workspace is ready, but we couldn’t open it. Try again.");
    expect(screen.getByRole("alert")).not.toHaveTextContent("We couldn’t create the workspace");
    expect(nav.router.push).not.toHaveBeenCalled();
    // Even an edit after the failure doesn't make a second workspace.
    fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "Lisboa Trade Lda." } });
    await submit();
    await waitFor(() => expect(order).toContain("push:/onboarding"));
    expect(creates()).toHaveLength(1);
    expect(order).toEqual(["setActive:org_2abc", "setActive:org_2abc", "clear", "push:/onboarding"]);
  });
});

describe("sign-up in demo (#10)", () => {
  it("ac7_demo_signup_makes_no_request", async () => {
    stubFetch(() => undefined);
    const demo = session("demo", { status: "signed-out", subject: null });
    renderIn(demo, <SignUpScreen />);
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Ana Costa" } });
    fireEvent.change(screen.getByLabelText("Work email"), { target: { value: "ana@lisboa-trade.example" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "a long passphrase 42" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("heading", { level: 1, name: "Set up your company" })).toBeInTheDocument();
    await fillStep2();
    fireEvent.click(screen.getByRole("button", { name: "Create Lisboa Trade Lda" }));
    await waitFor(() => expect(nav.router.push).toHaveBeenCalledWith("/onboarding"), { timeout: 3000 });
    expect(demo.signInDemo).toHaveBeenCalledWith("demo_owner", "org_demo_meridian");
    // Only the shell's existing session reads; no create_workspace (or any other write) in demo.
    expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
    expect(calls.some((c) => /\/api\/v1\/workspaces$/.test(c.url))).toBe(false);
  });
});
