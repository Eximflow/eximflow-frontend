/** #264 credits banners: early access, low credits, AI paused; live refetch on 409 credits_exhausted. */
import "@/components/ui/__tests__/helpers";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { ApiError } from "@/lib/api/core/errors";
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { registerCreditMockOps } from "@/lib/api/credits/mock";
import { mockMe } from "@/lib/api/me/mock";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";

type FakeSession = { signedIn: boolean; ready: boolean; workspace: { hold: string | undefined }; can: () => boolean };
const session = vi.hoisted(() => ({ value: { signedIn: true, ready: true, workspace: { hold: undefined }, can: () => true } as FakeSession }));
vi.mock("../session", () => ({ useShellSession: () => session.value }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/shipments", useSearchParams: () => new URLSearchParams() }));

import { CreditBanner, EARLY_ACCESS_KEY, LOW_KEY } from "../credit-banner";

const CYCLE = "2027-02-01T12:00:00Z";
type Partial_ = Record<string, unknown>;
const status = (over: Partial_ = {}) => ({ state: "ok", balance: "1240.0000", cycle_started_at: CYCLE, cycle_credited: "1500.0000", open_request: null, pauses_at_zero: true, ...over });
const useStatus = (over: Partial_ = {}) => defineMockOp("get_credit_status", () => status(over) as never);
const useEarly = (early: boolean) => defineMockOp("me", () => ({ ...mockMe(), early_access: early }));

let client = makeQueryClient();
function renderBanner() {
  client = makeQueryClient();
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <CreditBanner />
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

describe("credits banners", () => {
  it("early access banner dismisses and stays dismissed", async () => {
    useEarly(true);
    renderBanner();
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

  it("409 credits_exhausted refetches status", async () => {
    let current = status() as Partial_;
    defineMockOp("get_credit_status", () => current as never);
    renderBanner();
    await none();
    current = status({ state: "exhausted", balance: "0.0000" });
    const err = new ApiError({ title: "AI is off", status: 409, details: { code: "ai_feature_disabled", reason: "credits_exhausted" } });
    await act(async () => {
      await client.getMutationCache().config.onError?.(err, undefined, undefined, undefined as never, undefined as never);
    });
    await waitFor(() => expect(screen.getByTestId("credit-banner").textContent).toContain("AI is paused"));
    // another 409 reason leaves the status alone
    const calls = vi.fn();
    defineMockOp("get_credit_status", () => (calls(), current as never));
    await act(async () => {
      await client.getMutationCache().config.onError?.(new ApiError({ title: "x", status: 409, details: { reason: "ai_off_for_workspace" } }), undefined, undefined, undefined as never, undefined as never);
    });
    expect(calls).not.toHaveBeenCalled();
    void callOp;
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
