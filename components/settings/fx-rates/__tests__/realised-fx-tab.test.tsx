import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core/ops";
import { formatMoney } from "@/lib/format";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { registerRealisedFxMockOps, realisedFxMock } from "@/lib/api/fx-rates";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";

const nav = vi.hoisted(() => ({ search: "tab=realised", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => "/settings/fx-rates",
}));

const { FxRatesScreen } = await import("../fx-rates-screen");

const ALL = "2000-01-01";

const renderScreen = () =>
  render(
    <Providers>
      <FxRatesScreen />
    </Providers>,
  );

beforeEach(() => {
  resetSetupMocks();
  resetAllMoneyMocks();
  registerRealisedFxMockOps();
  nav.search = "tab=realised";
  nav.replace.mockReset();
  setApiMode("mock");
  setCurrentDemo("demo_finance");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
});

describe("FX-01 realised gain/loss (#169)", () => {
  it("ac1_totals_groups_states", async () => {
    // the demo's receipts can fall outside the current month: serve them for any range
    defineMockOp("payments_realised_fx", ({ query }) => realisedFxMock({ ...query, date_from: ALL, date_to: query?.date_to }));
    const expected = realisedFxMock({ date_from: ALL, group_by: "month" });
    const { container, unmount } = renderScreen();
    expect(await screen.findByRole("tab", { name: "Realised gain/loss" })).toBeTruthy();
    expect(container.querySelector("[aria-busy='true']")).toBeTruthy();
    const list = await screen.findByLabelText("Totals for the period");
    const money = (amount: string) => formatMoney({ amount, currency: "INR" });
    const netText = within(list).getByText((_, el) => el?.getAttribute("data-tone") != null && el.textContent!.includes(money(expected.totals.net).replace("−", "")));
    expect(netText.getAttribute("data-tone")).toBe(expected.totals.net.startsWith("-") ? "block" : "ok");
    expect(within(list).getByText((_, el) => el?.getAttribute("data-tone") === "ok" && el.textContent === `+${money(expected.totals.gains)}`)).toBeTruthy();
    // losses read as in the ticket: the server's figure without its minus, in the block tone
    const losses = within(list).getByText((_, el) => el?.textContent === money(expected.totals.losses.replace("-", "")) && el.getAttribute("data-tone") === "block");
    expect(losses).toBeTruthy();
    expect(within(list).getByText(`${expected.totals.count} receipts`)).toBeTruthy();
    // grouped by month: this month's row, with the server's figures
    for (const g of expected.groups) expect(await screen.findByText(g.label)).toBeTruthy();
    unmount();

    // empty
    defineMockOp("payments_realised_fx", () => ({ ...realisedFxMock({ date_from: "2020-01-01", date_to: "2020-01-31", group_by: "month" }) }));
    const empty = renderScreen();
    expect(await screen.findByText("No foreign-currency receipts in this period")).toBeTruthy();
    empty.unmount();

    // error
    defineMockOp("payments_realised_fx", () => {
      throw Object.assign(new Error("Something broke."), { status: 500 });
    });
    renderScreen();
    expect(await screen.findByRole("alert", undefined, { timeout: 8000 })).toBeTruthy();
  });

  it("ac2_missing_rates_link", async () => {
    defineMockOp("payments_realised_fx", ({ query }) => realisedFxMock({ ...query, date_from: ALL, date_to: query?.date_to }));
    renderScreen();
    expect(await screen.findByText("1 receipt can't be valued yet")).toBeTruthy();
    expect(screen.getByText(/Rate missing for [A-Z]{3} on/)).toBeTruthy();
    const add = screen.getByRole("link", { name: "Add rate" });
    expect(add.getAttribute("href")).toBe("/settings/fx-rates");
  });

  it("ac5_no_request_without_finance_read", async () => {
    setCurrentDemo("demo_viewer");
    const calls = vi.fn();
    defineMockOp("payments_realised_fx", (init) => {
      calls();
      return realisedFxMock(init.query ?? {});
    });
    renderScreen();
    await waitFor(() => expect(screen.getByRole("heading", { name: "Exchange rates" })).toBeTruthy());
    // the tab isn't offered, a link to it shows the rates, and nothing was fetched
    expect(screen.queryByRole("tab", { name: "Realised gain/loss" })).toBeNull();
    expect(screen.queryByTestId("realised-fx-tab")).toBeNull();
    await new Promise((r) => setTimeout(r, 400));
    expect(calls).not.toHaveBeenCalled();
  });
});
