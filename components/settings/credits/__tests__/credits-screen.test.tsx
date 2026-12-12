import "@/components/ui/__tests__/helpers";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { registerCreditMockOps, setCreditsScenario, type CreditsScenario } from "@/lib/api/credits/mock";
import { mockMe } from "@/lib/api/me/mock";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { CreditsScreen } from "../credits-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/settings/billing", useSearchParams: () => new URLSearchParams() }));

function renderScreen() {
  const client = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return render(<CreditsScreen />, { wrapper: Wrapper });
}
const ledger = () => screen.findByRole("table", { name: "Credit history" });

beforeEach(() => {
  resetSetupMocks();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setCurrentDemo(null);
  setCreditsScenario("ok");
  defineMockOp("me", () => mockMe());
  registerCreditMockOps(true);
  vi.restoreAllMocks();
});

function scenario(s: CreditsScenario) {
  setCreditsScenario(s);
}

describe("SET-16 Usage & credits (#262)", () => {
  it("renders balance usage rates and ledger", async () => {
    renderScreen();
    expect(await screen.findByText("1,240 credits left")).toBeInTheDocument();
    expect(screen.getByText(/of 1,500 credits this month · resets \d+ \w+/)).toBeInTheDocument();
    expect(screen.getByText("Plenty left")).toBeInTheDocument();
    expect(screen.getByText("Usage this month")).toBeInTheDocument();
    expect(screen.getByText("By feature")).toBeInTheDocument();
    expect(screen.getAllByText("Document reading").length).toBeGreaterThan(0);
    expect(within(screen.getByRole("table", { name: "By meter" })).getByText("Document pages read")).toBeInTheDocument();
    expect(screen.getByText("How credits are counted")).toBeInTheDocument();
    expect(screen.getByText("1 credit per page")).toBeInTheDocument();
    const t = await ledger();
    expect(within(t).getAllByRole("row").length).toBe(51);
    expect(within(t).getAllByText(/^AI usage · Smart inbox · 52 messages$/).length).toBeGreaterThan(0);
    expect(within(t).getAllByText("−5.2").length).toBeGreaterThan(0);
  });

  it("loads more ledger entries", async () => {
    renderScreen();
    const t = await ledger();
    expect(within(t).getAllByRole("row").length).toBe(51);
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(within(t).getAllByRole("row").length).toBe(57));
    expect(within(t).getByText("Unused credits expired")).toBeInTheDocument();
    expect(within(t).getByText("Credits added · Onboarding month")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("sends a credit request", async () => {
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: "Request more credits" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/What do you need the credits for/), { target: { value: "Onboarding a second team" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Send request" }));
    expect(await screen.findByText("Request sent. The EximFlow team will review it and email you.")).toBeInTheDocument();
    expect(await screen.findByText(/Request CR-[0-9A-F]{8} waiting for review/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Request more credits" })).not.toBeInTheDocument();
  });

  it("shows open-request conflict inline", async () => {
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: "Request more credits" }));
    // Another member's request lands while the dialog is open: the second send is refused.
    await callOp("request_credits", { body: { reason: "First" } });
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/What do you need the credits for/), { target: { value: "Second" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Send request" }));
    expect(await within(dialog).findByText("You already have a request waiting for review.")).toBeInTheDocument();
  });

  it("requires a reason", async () => {
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: "Request more credits" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Send request" }));
    expect(await within(dialog).findByText("Tell us what you need the credits for.")).toBeInTheDocument();
    expect(screen.queryByText(/Request sent/)).not.toBeInTheDocument();
    expect(await callOp("get_credit_status")).toMatchObject({ open_request: null });
  });

  it("shows loading error and empty states", async () => {
    defineMockOp("get_credits", () => Promise.reject(new Error("boom")));
    const first = renderScreen();
    expect(first.container.querySelector('[aria-busy="true"]')).toBeTruthy();
    expect(await screen.findByRole("button", { name: /try again|retry/i })).toBeInTheDocument();
    first.unmount();
    // Reset the handler, then an empty month and an empty ledger.
    defineMockOp("get_credits", () => ({ state: "ok", balance: "1500.0000", cycle_started_at: new Date().toISOString(), cycle_credited: "1500.0000", open_request: null, pauses_at_zero: true, used_this_cycle: "0.0000", unfunded_this_cycle: "0.0000", by_meter: [], by_feature: [], rates: [] }));
    defineMockOp("list_credit_ledger", () => ({ items: [], next_cursor: null }));
    renderScreen();
    expect(await screen.findByText("No AI use yet this month.")).toBeInTheDocument();
    expect(await screen.findByText("No credit changes yet.")).toBeInTheDocument();
  });

  it("shows exhausted and not-metered states", async () => {
    scenario("exhausted");
    const a = renderScreen();
    expect(await screen.findByText("Used up: AI is paused until more credits are added. You can keep working by hand.")).toBeInTheDocument();
    expect(screen.getByText("0 credits left")).toBeInTheDocument();
    a.unmount();
    scenario("not_metered");
    renderScreen();
    expect(await screen.findByText("Credits aren't switched on for this workspace yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Request more credits" })).not.toBeInTheDocument();
  });

  it("shows the keeps-running text when the workspace is used up but not paused", async () => {
    scenario("exhausted_continues");
    renderScreen();
    expect(await screen.findByText(/Used up: AI keeps running, but the extra use is not covered/)).toBeInTheDocument();
    expect(screen.queryByText(/AI is paused/)).not.toBeInTheDocument();
  });

  it("viewer sees no access", async () => {
    setCurrentDemo("demo_viewer");
    renderScreen();
    expect(await screen.findByRole("alert")).toHaveTextContent(/settings:manage|manage|permission|access/i);
    expect(screen.queryByText(/credits left/)).not.toBeInTheDocument();
  });

  it("shows early access tag", async () => {
    defineMockOp("me", () => ({ ...mockMe(), early_access: true }));
    renderScreen();
    expect(await screen.findByText("Free during early access")).toBeInTheDocument();
  });
});
