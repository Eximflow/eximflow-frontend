import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core/ops";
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

const renderScreen = () =>
  render(
    <Providers>
      <FxRatesScreen />
    </Providers>,
  );

beforeEach(() => {
  resetSetupMocks();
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
    const { container, unmount } = renderScreen();
    expect(await screen.findByRole("tab", { name: "Realised gain/loss" })).toBeTruthy();
    expect(container.querySelector("[aria-busy='true']")).toBeTruthy();
    const list = await screen.findByLabelText("Totals for the period");
    const net = within(list).getByText(/18,300\.00/);
    expect(net.getAttribute("data-tone")).toBe("ok");
    expect(within(list).getByText(/19,500\.00/)).toBeTruthy();
    expect(within(list).getByText(/1,200\.00/).getAttribute("data-tone")).toBe("block");
    expect(within(list).getByText("4 receipts")).toBeTruthy();
    // grouped by month: this month's row, with the server's figures
    const month = realisedFxMock({ group_by: "month" }).groups[0]!;
    expect(await screen.findByText(month.label)).toBeTruthy();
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
    renderScreen();
    expect(await screen.findByText("1 receipt can't be valued yet")).toBeTruthy();
    expect(screen.getByText(/Rate missing for EUR on/)).toBeTruthy();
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
