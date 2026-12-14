/** #264 credits banners: early access, low credits, AI paused; live refetch on 409 credits_exhausted. */
import "@/components/ui/__tests__/helpers";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { ApiError } from "@/lib/api/core/errors";
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import { opKey } from "@/lib/api/core/ops";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { registerCreditMockOps, setCreditsScenario } from "@/lib/api/credits/mock";
import { mockMe } from "@/lib/api/me/mock";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";

type FakeSession = { signedIn: boolean; ready: boolean; workspace: { hold: string | undefined }; can: () => boolean };
const session = vi.hoisted(() => ({ value: { signedIn: true, ready: true, workspace: { hold: undefined }, can: () => true } as FakeSession }));
vi.mock("../session", () => ({ useShellSession: () => session.value }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/shipments", useSearchParams: () => new URLSearchParams() }));

import { CreditBanner, EARLY_ACCESS_KEY, LOW_KEY } from "../credit-banner";

const CYCLE = "2027-02-01T12:00:00Z";
type Over = Record<string, unknown>;
const status = (over: Over = {}) => ({ state: "ok", balance: "1240.0000", cycle_started_at: CYCLE, cycle_credited: "1500.0000", open_request: null, pauses_at_zero: true, ...over });
const useStatus = (over: Over = {}) => defineMockOp("get_credit_status", () => status(over) as never);
const useEarly = (early: boolean) => defineMockOp("me", () => ({ ...mockMe(), early_access: early }));

let client = makeQueryClient();
function renderBanner() {
  client = makeQueryClient();
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <CreditBanner />
        <main id="main" tabIndex={-1} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}
const banner = () => screen.findByTestId("credit-banner");
const none = async () => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 120));
  });
  expect(screen.queryByTestId("credit-banner")).toBeNull();
};

beforeEach(() => {
  resetSetupMocks();
  setCurrentDemo("demo_owner");
  window.localStorage.clear();
  session.value = { signedIn: true, ready: true, workspace: { hold: undefined }, can: () => true };
  useEarly(false);
  useStatus();
});
afterEach(() => {
  cleanup();
  setCurrentDemo(null);
  defineMockOp("me", () => mockMe());
  registerCreditMockOps(true);
  vi.restoreAllMocks();
});

// AC5 "(focus) route": only app/(app)/layout.tsx mounts AppShell, so the (focus) and (print) layouts never render this banner.
describe("credits banners", () => {
  it("early access banner dismisses and stays dismissed", async () => {
    useEarly(true);
    renderBanner();
    expect(await banner()).toHaveClass("text-ink-2");
    expect((await banner()).textContent).toContain("Free during early access. We’ll give at least 30 days’ notice before paid plans start.");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss this message" }));
    expect(screen.queryByTestId("credit-banner")).toBeNull();
    expect(window.localStorage.getItem(EARLY_ACCESS_KEY)).toBe("1");
    cleanup();
    renderBanner();
    await none();
  });

  it("low banner actions by permission", async () => {
    useStatus({ state: "low", balance: "212.5000" });
    renderBanner();
    expect((await banner()).textContent).toContain("AI credits are running low: 212.5 left this month.");
    expect(screen.getByRole("link", { name: "See usage" }).getAttribute("href")).toBe("/settings/billing");
    cleanup();
    session.value = { ...session.value, can: () => false };
    renderBanner();
    await banner();
    expect(screen.queryByRole("link", { name: "See usage" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Ask for more" }));
    expect(await screen.findByRole("dialog", { name: "Request more credits" })).toBeTruthy();
  });

  it("low dismissal resets next cycle", async () => {
    useStatus({ state: "low", balance: "212.5000" });
    renderBanner();
    await banner();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss this message" }));
    expect(window.localStorage.getItem(LOW_KEY)).toBe(CYCLE);
    cleanup();
    renderBanner();
    await none();
    cleanup();
    useStatus({ state: "low", balance: "100.0000", cycle_started_at: "2027-03-01T12:00:00Z" });
    renderBanner();
    expect((await banner()).textContent).toContain("100 left this month");
  });

  it("paused banner and open request", async () => {
    useStatus({ state: "exhausted", balance: "0.0000" });
    renderBanner();
    expect((await banner()).textContent).toContain("AI is paused: this month’s credits are used up. You can keep working by hand.");
    expect(screen.queryByRole("button", { name: "Dismiss this message" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Request more credits" }));
    expect(await screen.findByRole("dialog", { name: "Request more credits" })).toBeTruthy();
    cleanup();
    useStatus({ state: "exhausted", open_request: { id: "r1", reference: "CR-0193D4A1", status: "open", created_at: CYCLE } });
    renderBanner();
    expect((await banner()).textContent).toContain("Request sent, waiting for review");
    expect(screen.queryByRole("button", { name: "Request more credits" })).toBeNull();
  });

  // #529: one sentence per paused_reason (BE #1030); null, "on" and an unknown value keep the generic text.
  const REASON_TEXT: Record<string, string> = {
    allowance_exhausted: "Some AI features are paused: this month’s included allowance for them is used up. You can keep working by hand.",
    credits_exhausted: "AI is paused: this month’s credits are used up. You can keep working by hand.",
    credits_cap_reached: "AI is paused: your workspace has reached its monthly credit limit. You can keep working by hand.",
    ai_off_for_deployment: "AI is switched off for this EximFlow installation. You can keep working by hand.",
    feature_off_for_deployment: "This AI feature is switched off for this EximFlow installation. You can keep working by hand.",
    ai_off_for_workspace: "AI is switched off for this workspace. You can keep working by hand.",
    feature_off_for_workspace: "This AI feature is switched off for this workspace. You can keep working by hand.",
    shadow_for_deployment: "AI is running in the background only for now; its results aren’t shown yet. You can keep working by hand.",
    shadow_for_workspace: "AI is running in the background only for now; its results aren’t shown yet. You can keep working by hand.",
    shadow_unsupported: "AI is paused: this feature can’t run in watch-only mode yet. You can keep working by hand.",
    platform_override: "AI is paused for this workspace by the EximFlow team. You can keep working by hand.",
  };
  for (const [reason, text] of Object.entries(REASON_TEXT)) {
    it(`paused banner names the reason: ${reason}`, async () => {
      useStatus({ state: "exhausted", balance: "0.0000", paused_reason: reason });
      renderBanner();
      expect((await banner()).textContent).toContain(text);
      expect(screen.getByRole("button", { name: "Request more credits" })).toBeTruthy();
    });
  }
  it.each([["null", null], ["missing", undefined], ["on", "on"], ["an unknown value", "something_new"]])("paused banner falls back to the generic text for %s", async (_label, reason) => {
    useStatus({ state: "exhausted", balance: "0.0000", ...(reason === undefined ? {} : { paused_reason: reason }) });
    renderBanner();
    expect((await banner()).textContent).toContain(REASON_TEXT.credits_exhausted);
  });
  it("the runaway cap shows the banner even when the workspace keeps running at zero", async () => {
    useStatus({ state: "exhausted", pauses_at_zero: false, paused_reason: "credits_cap_reached" });
    renderBanner();
    expect((await banner()).textContent).toContain(REASON_TEXT.credits_cap_reached);
  });
  it("the runaway cap shows the banner while the balance is fine", async () => {
    useStatus({ state: "ok", paused_reason: "credits_cap_reached" });
    renderBanner();
    expect((await banner()).textContent).toContain(REASON_TEXT.credits_cap_reached);
  });
  it("used up but continuing with no paused reason still shows no banner", async () => {
    useStatus({ state: "exhausted", pauses_at_zero: false, paused_reason: null });
    renderBanner();
    await none();
  });
  it("the demo mock sends a reason on the paused state and none otherwise", async () => {
    registerCreditMockOps(true);
    setCreditsScenario("exhausted");
    renderBanner();
    expect((await banner()).textContent).toContain(REASON_TEXT.credits_exhausted);
    expect((await callOp("get_credit_status")).paused_reason).toBe("credits_exhausted");
  });

  it("paused outranks low and early access; used up but continuing shows no credit banner", async () => {
    useEarly(true);
    useStatus({ state: "exhausted" });
    renderBanner();
    expect((await banner()).textContent).toContain("AI is paused");
    cleanup();
    useEarly(false);
    useStatus({ state: "exhausted", pauses_at_zero: false });
    renderBanner();
    await none();
  });

  describe("409 credits_exhausted refetches status", () => {
    const paused = (reason: string, code = "ai_feature_disabled") => new ApiError({ title: "AI is off", status: 409, details: { code, reason } });
    const failMutation = (err: ApiError) =>
      act(async () => {
        await client.getMutationCache().build(client, { mutationFn: () => Promise.reject(err) }).execute(undefined).catch(() => undefined);
      });
    const failQuery = (err: ApiError) =>
      act(async () => {
        await client.fetchQuery({ queryKey: ["ai", "probe"], queryFn: () => Promise.reject(err), retry: false }).catch(() => undefined);
      });

    it("a failing AI mutation shows the paused banner without a reload", async () => {
      let current = status() as Over;
      defineMockOp("get_credit_status", () => current as never);
      renderBanner();
      await none();
      current = status({ state: "exhausted", balance: "0.0000" });
      await failMutation(paused("credits_exhausted"));
      await waitFor(() => expect(screen.getByTestId("credit-banner").textContent).toContain("AI is paused"));
    });

    it("a failing AI query does the same", async () => {
      let current = status() as Over;
      defineMockOp("get_credit_status", () => current as never);
      renderBanner();
      await none();
      current = status({ state: "exhausted", balance: "0.0000" });
      await failQuery(paused("credits_exhausted"));
      await waitFor(() => expect(screen.getByTestId("credit-banner").textContent).toContain("AI is paused"));
    });

    it.each(["credits_exhausted", "credits_cap_reached", "allowance_exhausted"])("invalidates the status for reason %s", async (reason) => {
      renderBanner();
      await none();
      const spy = vi.spyOn(client, "invalidateQueries");
      await failMutation(paused(reason));
      expect(spy).toHaveBeenCalledWith({ queryKey: opKey("get_credit_status") });
    });

    it.each([
      ["another reason", paused("ai_off_for_workspace")],
      ["another code with the same reason", paused("credits_exhausted", "something_else")],
      ["another status", new ApiError({ title: "x", status: 403, details: { code: "ai_feature_disabled", reason: "credits_exhausted" } })],
    ])("leaves the status alone for %s", async (_name, err) => {
      renderBanner();
      await none();
      const spy = vi.spyOn(client, "invalidateQueries");
      await failMutation(err);
      expect(spy).not.toHaveBeenCalledWith({ queryKey: opKey("get_credit_status") });
    });
  });

  it("a response without pauses_at_zero shows no credit banner", async () => {
    defineMockOp("get_credit_status", () => ({ state: "exhausted", balance: "0.0000", cycle_started_at: CYCLE, cycle_credited: "1500.0000", open_request: null }) as never);
    renderBanner();
    await none();
  });

  it("dismissing hands focus to the page", async () => {
    useEarly(true);
    renderBanner();
    await banner();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss this message" }));
    expect(document.activeElement).toBe(document.getElementById("main"));
  });

  it("no banner when not metered or held", async () => {
    useEarly(false);
    useStatus({ state: "not_metered", balance: null, cycle_started_at: null, pauses_at_zero: false });
    renderBanner();
    await none();
    cleanup();
    // not metered, but early access: only the early-access banner
    useEarly(true);
    renderBanner();
    expect((await banner()).textContent).toContain("Free during early access");
    cleanup();
    session.value = { ...session.value, workspace: { hold: "suspended" } };
    useStatus({ state: "exhausted" });
    renderBanner();
    await none();
  });

  it("storage errors are ignored", async () => {
    useEarly(true);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    renderBanner();
    await banner();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss this message" }));
    // dismissed for this page view even though it could not be stored
    expect(screen.queryByTestId("credit-banner")).toBeNull();
  });
});
