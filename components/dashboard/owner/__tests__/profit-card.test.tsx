import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core/ops";
import { ownerProfitFixture } from "@/lib/api/owner-dashboard";
import { registerOwnerProfitMockOps } from "@/lib/api/owner-dashboard/mock";
import type { DashboardPeriod, OwnerProfit, ShipmentProfitRow } from "@/lib/api/owner-dashboard/types";
import { problem } from "@/lib/api/setup/mock-kit";
import { ProfitCard } from "../profit-card";

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => nav.params,
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/dashboards/owner",
}));

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 6_000 });

const periods: (DashboardPeriod | undefined)[] = [];
let answer: (period: DashboardPeriod) => OwnerProfit | Promise<OwnerProfit> = (p) => ownerProfitFixture(p);

beforeEach(() => {
  setApiMode("mock");
  nav.params = new URLSearchParams();
  periods.length = 0;
  answer = (p) => ownerProfitFixture(p);
  defineMockOp("owner_profit", ({ query }) => {
    periods.push(query?.period);
    return answer(query?.period ?? "month");
  });
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  registerOwnerProfitMockOps();
});

const card = () => document.querySelector('[data-block="profit"]') as HTMLElement;
const row = (ref: string) => document.querySelector(`[data-profit-row="${ref}"]`) as HTMLElement;

const row5 = (i: number, margin: string | null, pct: string | null, provisional = false): ShipmentProfitRow => ({
  shipment_id: `d1000000-0000-4000-8000-00000000050${i}`,
  ref: `EXP-050${i}`,
  actual_margin: margin,
  actual_margin_pct: pct,
  provisional,
  href: `/shipments/d1000000-0000-4000-8000-00000000050${i}/money`,
});

describe("ProfitCard (HOM-04 shipment profit)", () => {
  it("ac1_totals_and_counts", async () => {
    nav.params = new URLSearchParams("period=quarter");
    renderWithProviders(<ProfitCard />);
    await screen.findByRole("heading", { name: "Shipment profit" });
    await waitFor(() => expect(within(card()).getByText("INR 29,05,200.00")).toBeInTheDocument());
    expect(periods).toEqual(["quarter"]);
    const c = within(card());
    expect(c.getByText("This quarter")).toBeInTheDocument();
    expect(c.getByText("INR 2,29,50,000.00")).toBeInTheDocument();
    expect(c.getByText("12.66%")).toBeInTheDocument();
    expect(c.getByText("9 shipments · 3 provisional")).toBeInTheDocument();
    expect(c.getByText("1 left out (no revenue yet or a missing rate)")).toBeInTheDocument();
    expect(c.queryByText("Showing the 200 most recent shipments")).not.toBeInTheDocument();
  });

  it("ac1_refetches_when_the_period_changes", async () => {
    const view = renderWithProviders(<ProfitCard />);
    await waitFor(() => expect(within(card()).getByText("INR 9,68,400.00")).toBeInTheDocument());
    expect(periods).toEqual(["month"]);
    nav.params = new URLSearchParams("period=year");
    view.rerender(<ProfitCard />);
    await waitFor(() => expect(periods).toContain("year"));
    await waitFor(() => expect(within(card()).getByText("This financial year")).toBeInTheDocument());
  });

  it("ac2_best_worst_and_notes", async () => {
    answer = (p) => ({
      ...ownerProfitFixture(p),
      truncated: true,
      excluded: 2,
      best: [row5(1, "512000.0000", "13.40"), row5(2, "40000.0000", null, true)],
      worst: [row5(3, "-45600.0000", "-2.10", true), row5(4, null, null)],
    });
    renderWithProviders(<ProfitCard />);
    await screen.findByText("EXP-0501");
    const best = within(document.querySelector('[data-profit-list="best"]') as HTMLElement);
    const worst = within(document.querySelector('[data-profit-list="worst"]') as HTMLElement);
    expect(best.getByRole("heading", { name: "Best shipments" })).toBeInTheDocument();
    expect(worst.getByRole("heading", { name: "Worst shipments" })).toBeInTheDocument();
    // Each ref links to its money tab, with margin and %.
    expect(within(row("EXP-0501")).getByRole("link", { name: /EXP-0501/ })).toHaveAttribute("href", "/shipments/d1000000-0000-4000-8000-000000000501/money");
    expect(within(row("EXP-0501")).getByText("INR 5,12,000.00")).toBeInTheDocument();
    expect(within(row("EXP-0501")).getByText("13.40%")).toBeInTheDocument();
    expect(within(row("EXP-0501")).queryByText("Provisional")).not.toBeInTheDocument();
    // Provisional tag; a missing % reads "Not stated".
    expect(within(row("EXP-0502")).getByText("Provisional")).toBeInTheDocument();
    expect(within(row("EXP-0502")).getByText("Not stated")).toBeInTheDocument();
    // A negative margin: minus sign and block tone, the % too.
    const neg = within(row("EXP-0503")).getByText("INR 45,600.00".replace("INR", "−INR"));
    expect(neg).toHaveClass("text-block-ink");
    expect(within(row("EXP-0503")).getByText("−2.10%")).toHaveClass("text-block-ink");
    expect(within(row("EXP-0501")).getByText("INR 5,12,000.00")).not.toHaveClass("text-block-ink");
    // Notes.
    expect(within(card()).getByText("2 left out (no revenue yet or a missing rate)")).toBeInTheDocument();
    expect(within(card()).getByText("Showing the 200 most recent shipments")).toBeInTheDocument();
  });

  it("shows at most five rows per list", async () => {
    answer = (p) => ({ ...ownerProfitFixture(p), best: Array.from({ length: 7 }, (_, i) => row5(i, "1000.0000", "1.00")), worst: [] });
    renderWithProviders(<ProfitCard />);
    await screen.findByText("EXP-0500");
    expect(within(document.querySelector('[data-profit-list="best"]') as HTMLElement).getAllByRole("link")).toHaveLength(5);
  });

  it("renders a backend-shaped body: 4-decimal percentages show to 2 places, null counts show the shipment count only", async () => {
    // What app/schemas/common.py sends: Decimal4 strings, and null provisional/excluded when the amounts are hidden.
    const wire = (visible: boolean): OwnerProfit => ({
      period: "month",
      period_label: "This month",
      date_from: "2026-12-01",
      date_to: "2026-12-09",
      currency: "INR",
      amounts_visible: visible,
      shipments: 3,
      provisional: visible ? 1 : null,
      excluded: visible ? 0 : null,
      truncated: false,
      revenue: visible ? "7650000.0000" : null,
      actual_margin: visible ? "968400.0000" : null,
      margin_pct: visible ? "12.6600" : null,
      best: visible ? [row5(1, "512000.0000", "13.4000")] : [],
      worst: visible ? [row5(2, "-45600.0000", "-2.1000", true)] : [],
    });
    answer = () => wire(true);
    renderWithProviders(<ProfitCard />);
    await screen.findByText("12.66%");
    expect(within(card()).getByText("13.40%")).toBeInTheDocument();
    expect(within(card()).getByText("−2.10%")).toBeInTheDocument();
    expect(within(card()).getByText("3 shipments · 1 provisional")).toBeInTheDocument();
    expect(within(card()).queryByText(/left out/)).not.toBeInTheDocument();
    cleanup();
    answer = () => wire(false);
    renderWithProviders(<ProfitCard />);
    await screen.findByText("3 shipments");
    expect(within(card()).queryByText(/provisional|left out|0 /)).not.toBeInTheDocument();
  });

  it("ac3_hidden_for_role", async () => {
    answer = (p) => ownerProfitFixture(p, false);
    renderWithProviders(<ProfitCard />);
    await screen.findByText("Shipment amounts are hidden for your role");
    const c = within(card());
    // Actual margin, revenue and margin %: three hidden figures; the counts stay.
    expect(c.getAllByText("Hidden for your role")).toHaveLength(3);
    // The backend sends null for the provisional and left-out counts without the amounts: only the shipment count stays.
    expect(c.getByText("3 shipments")).toBeInTheDocument();
    expect(c.queryByText(/provisional/i)).not.toBeInTheDocument();
    expect(c.queryByText(/left out/)).not.toBeInTheDocument();
    expect(c.queryByText(/INR/)).not.toBeInTheDocument();
    expect(card().querySelector("[data-profit-list]")).toBeNull();
  });

  it("ac4_card_states", async () => {
    // Loading: skeleton inside the card.
    let release: (d: OwnerProfit) => void = () => {};
    answer = () => new Promise<OwnerProfit>((r) => (release = r));
    renderWithProviders(<ProfitCard />);
    expect(await screen.findByRole("status", { name: "Loading shipment profit" })).toBeInTheDocument();
    release(ownerProfitFixture("month"));
    await waitFor(() => expect(within(card()).getByText("INR 9,68,400.00")).toBeInTheDocument());
    cleanup();

    // Error: inside the card, with Retry, which reads again.
    let fail = true;
    answer = (p) => {
      if (fail) throw problem(500, "Something broke");
      return ownerProfitFixture(p);
    };
    renderWithProviders(<ProfitCard />);
    const retry = await screen.findByRole("button", { name: /try again/i });
    expect(card()).toContainElement(retry);
    fail = false;
    fireEvent.click(retry);
    await waitFor(() => expect(within(card()).getByText("INR 9,68,400.00")).toBeInTheDocument());
    cleanup();

    // No shipments invoiced.
    answer = (p) => ({ ...ownerProfitFixture(p), shipments: 0, provisional: 0, excluded: 0, revenue: "0.0000", actual_margin: "0.0000", margin_pct: null, best: [], worst: [] });
    renderWithProviders(<ProfitCard />);
    expect(await screen.findByText("No shipments invoiced this month")).toBeInTheDocument();
    cleanup();

    // 403: the card is not rendered.
    answer = () => {
      throw problem(403, "no", { code: "permission_denied" });
    };
    const { container } = renderWithProviders(<ProfitCard />);
    await waitFor(() => expect(periods.length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 50));
    expect(card()).toBeNull();
    expect(container.querySelector("section")).toBeNull();
  });
});
