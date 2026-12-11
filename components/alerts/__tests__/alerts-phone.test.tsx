import { cleanup, configure, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { registerAlertsMockOps, resetAlertsMock } from "@/lib/api/alerts/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { AlertsScreen } from "../alerts-screen";

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => nav.params, useRouter: () => ({ replace: nav.replace, push: vi.fn() }), usePathname: () => "/alerts" }));
vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 6_000 });

/** A 390 px screen: `(max-width: 767px)` matches. */
function phone(on: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: on && query.includes("max-width: 767px"), media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false }));
}

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  nav.params = new URLSearchParams();
  nav.replace.mockReset();
  phone(true);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setApiMode(null);
  setCurrentDemo(null);
  resetAlertsMock();
  registerAlertsMockOps();
});

describe("AlertsScreen on a phone", () => {
  it("ac8_cards_overflow_menu_and_filter_sheet", async () => {
    renderWithProviders(<AlertsScreen />);
    await waitFor(() => expect(document.querySelectorAll("[data-alert-row]")).toHaveLength(14));
    const row = document.querySelector("[data-alert-row]") as HTMLElement;
    // A card: severity, title, days text and amount stay; Snooze and Assign move into one overflow menu.
    expect(within(row).getByText("Critical")).toBeInTheDocument();
    expect(within(row).getByText("9 days overdue")).toBeInTheDocument();
    expect(within(row).getByText("USD 12,400.00")).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "Open" })).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: "Snooze" })).toBeNull();
    expect(within(row).queryByRole("button", { name: "Assign" })).toBeNull();
    await userEvent.click(within(row).getByRole("button", { name: "More actions" }));
    expect(await screen.findByRole("menuitem", { name: "3 days" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Assign" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    // The filters collapse into a sheet: one "Filters" button, the controls once, inside the sheet.
    expect(document.querySelectorAll('[data-filter="kind"]')).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Filters" }));
    const sheet = await screen.findByRole("dialog", { name: "Filter alerts" });
    expect(document.querySelectorAll('[data-filter="kind"]')).toHaveLength(1);
    await userEvent.click(within(sheet).getByRole("switch", { name: "Show snoozed" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/alerts?include_snoozed=true", { scroll: false });
  });

  it("shows the filter count on the button, and clears from it", async () => {
    nav.params = new URLSearchParams("severity=critical&assignee=me");
    renderWithProviders(<AlertsScreen />);
    await screen.findByRole("button", { name: "Filters (2)" });
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/alerts", { scroll: false });
  });
});
