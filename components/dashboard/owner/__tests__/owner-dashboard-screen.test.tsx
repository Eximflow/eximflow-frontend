import { readFileSync } from "node:fs";
import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core/ops";
import { ownerDashboardFixture } from "@/lib/api/owner-dashboard";
import { registerOwnerDashboardMockOps } from "@/lib/api/owner-dashboard/mock";
import type { DashboardPeriod, MoneyFigure, OwnerDashboard } from "@/lib/api/owner-dashboard/types";
import { problem } from "@/lib/api/setup/mock-kit";
import { OwnerDashboardScreen } from "../owner-dashboard-screen";

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => nav.params,
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/dashboards/owner",
}));

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 6_000 });

const periods: (DashboardPeriod | undefined)[] = [];
let answer: (period: DashboardPeriod) => OwnerDashboard | Promise<OwnerDashboard> = (p) => ownerDashboardFixture(p);

beforeEach(() => {
  setApiMode("mock");
  nav.params = new URLSearchParams();
  nav.replace.mockReset();
  periods.length = 0;
  answer = (p) => ownerDashboardFixture(p);
  defineMockOp("owner_dashboard", ({ query }) => {
    periods.push(query?.period);
    return answer(query?.period ?? "month");
  });
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  registerOwnerDashboardMockOps();
});

const block = (name: string) => document.querySelector(`[data-block="${name}"]`) as HTMLElement;

/** What a new workspace gets: every count 0, no amounts, base "0". */
function emptyDashboard(): OwnerDashboard {
  const d = ownerDashboardFixture("month");
  const none: MoneyFigure = { amounts: [], base: "0", missing_rates: [] };
  return {
    ...d,
    missing_rates: [],
    rates: [],
    order_book: { value: none, invoiced: none, balance: none, open_orders: 0, delayed: 0, unpriced: 0 },
    cash: { ...d.cash, received: none, expected_next_30_days: none, advances_held: none, unmatched_receipts: none },
    overdue: { count: 0, total: none, buckets: [] },
    proceeds: { ...d.proceeds, passed: 0, near: 0, items: [] },
    shipments_at_risk: { count: 0, blocking: 0, watch: 0, items: [] },
    approvals: { count: 0, waiting_over_a_day: 0, oldest_at: null },
    alerts: [],
    turnover: { ...d.turnover, period: none, fiscal_year: none },
    top_buyers: [],
    incentives_pending: { ...d.incentives_pending, total: none, programmes: [] },
    money_at_risk: { total: none, recovered: null, count: 0, href: "/money-at-risk" },
    owed_by_government: { total: none, count: 0, oldest: null, href: "/money-at-risk?view=government" }, // #354: an empty dashboard owes nothing
    pipeline: d.pipeline.map((p) => ({ ...p, count: 0 })),
    attention: { ...d.attention, total: 0, critical: 0, warning: 0, info: 0, assigned_to_me: 0, snoozed: 0 },
  };
}

describe("OwnerDashboardScreen (HOM-04)", () => {
  it("ac1_period_switch_updates_url_and_query", async () => {
    const view = renderWithProviders(<OwnerDashboardScreen />);
    await screen.findByRole("heading", { name: "Export turnover" });
    // The first read is for the default period.
    expect(periods[0]).toBe("month");
    expect(screen.getByRole("tab", { name: "Month" })).toHaveAttribute("aria-selected", "true");

    fireEvent.click(screen.getByRole("tab", { name: "Quarter" }));
    expect(nav.replace).toHaveBeenCalledWith("/dashboards/owner?period=quarter", { scroll: false });

    // The URL now says quarter: the screen reads it and calls the operation with it.
    nav.params = new URLSearchParams("period=quarter");
    view.rerender(<OwnerDashboardScreen />);
    await waitFor(() => expect(periods).toContain("quarter"));
    expect(screen.getByRole("tab", { name: "Quarter" })).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(within(block("turnover")).getByText("This quarter")).toBeInTheDocument());

    // Back to month drops the parameter (month is the default).
    fireEvent.click(screen.getByRole("tab", { name: "Month" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/dashboards/owner", { scroll: false });
  });

  it("ac3_new_blocks_render_from_api", async () => {
    renderWithProviders(<OwnerDashboardScreen />);
    const d = ownerDashboardFixture("month");
    await screen.findByRole("heading", { name: "Export turnover" });

    // Turnover: this month and the fiscal year from the date the API gives.
    const turnover = block("turnover");
    expect(within(turnover).getByText("This month")).toBeInTheDocument();
    expect(within(turnover).getByText("EUR 8,000.00")).toBeInTheDocument();
    expect(within(turnover).getByText("USD 24,000.00")).toBeInTheDocument();
    expect(within(turnover).getByText("≈ INR 27,84,000.00 at listed rates")).toBeInTheDocument();
    expect(within(turnover).getByText(/^Fiscal year from \d{1,2} Apr \d{4}$/)).toBeInTheDocument();
    expect(within(turnover).getByText("USD 182,000.00")).toBeInTheDocument();

    // Top buyers: names link to their party, share is shown as the API states it, null share is "Not stated".
    const buyers = block("top-buyers");
    expect(within(buyers).getByRole("link", { name: "Northwind Trading GmbH" })).toHaveAttribute("href", d.top_buyers[0].href);
    expect(within(buyers).getByText("26.51% of turnover")).toBeInTheDocument();
    expect(within(buyers).getByText("24.62% of turnover")).toBeInTheDocument();
    expect(within(buyers).getByText("Not stated")).toBeInTheDocument();
    // The buyer with no listed rate is not converted, and says so.
    expect(within(buyers).getByText("Not converted: no rate for AED")).toBeInTheDocument();

    // Incentives pending per programme.
    const inc = block("incentives");
    expect(within(inc).getByText("RoDTEP")).toBeInTheDocument();
    expect(within(inc).getByText("Duty drawback")).toBeInTheDocument();
    expect(within(inc).getByRole("link", { name: "View incentives" })).toHaveAttribute("href", "/payments/incentives");

    // Pipeline: five stages in order, each a link with its count.
    const pipe = within(block("pipeline")).getAllByRole("link");
    expect(pipe.map((a) => a.getAttribute("href"))).toEqual(d.pipeline.map((p) => p.stage === "quoted" ? "/sales/quotations?f=status:in:sent" : p.href));
    expect(pipe.map((a) => a.textContent)).toEqual(["Quoted12", "Ordered9", "In production5", "Ready to ship3", "On the water4"]);

    // Attention: counts by severity, "assigned to you", and the link to the alerts page.
    const att = block("attention");
    expect(within(att).getByText("2 critical")).toBeInTheDocument();
    expect(within(att).getByText("3 warning")).toBeInTheDocument();
    expect(within(att).getByText("1 info")).toBeInTheDocument();
    expect(within(att).getByText("1 assigned to you")).toBeInTheDocument();
    expect(within(att).getByRole("link", { name: "View alerts" })).toHaveAttribute("href", "/alerts");
  });

  it("the incentives block is absent when the scheme does not apply", async () => {
    answer = (p) => {
      const d = ownerDashboardFixture(p);
      return { ...d, incentives_pending: { ...d.incentives_pending, applies: false } };
    };
    renderWithProviders(<OwnerDashboardScreen />);
    await screen.findByRole("heading", { name: "Export turnover" });
    expect(block("incentives")).toBeNull();
    expect(screen.queryByText("Incentives pending")).toBeNull();
  });

  it("ac4_existing_blocks_render", async () => {
    renderWithProviders(<OwnerDashboardScreen />);
    const d = ownerDashboardFixture("month");
    await screen.findByRole("heading", { name: "Order book" });

    const ob = block("order-book");
    expect(within(ob).getByText("17 open orders")).toBeInTheDocument();
    expect(within(ob).getByText("2 delayed")).toBeInTheDocument();
    expect(within(ob).getByText("1 unpriced")).toBeInTheDocument();
    expect(within(ob).getByText("USD 410,000.00")).toBeInTheDocument();

    // Cash is named by the API's own period label.
    const cash = block("cash");
    expect(within(cash).getByText(d.cash.period_label)).toBeInTheDocument();
    expect(within(cash).getByText("Expected in the next 30 days")).toBeInTheDocument();

    // Overdue by bucket: only buckets with something in them.
    const overdue = block("overdue");
    expect(within(overdue).getByText("4 overdue invoices")).toBeInTheDocument();
    expect([...overdue.querySelectorAll("[data-bucket]")].map((n) => n.getAttribute("data-bucket"))).toEqual(["1_30", "31_60", "90_plus"]);
    expect(within(overdue).getByText("Over 90 days")).toBeInTheDocument();

    // Proceeds deadlines: each item links to its href, days left in words.
    const proceeds = block("proceeds");
    expect(within(proceeds).getByText("1 past the deadline")).toBeInTheDocument();
    expect(within(proceeds).getByText("1 due soon")).toBeInTheDocument();
    const links = within(proceeds).getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/payments/invoices/"));
    expect(links.map((a) => a.getAttribute("href"))).toEqual(d.proceeds.items.map((i) => i.href));
    expect(within(proceeds).getByText(/^9 days overdue · /)).toBeInTheDocument();
    expect(within(proceeds).getByText(/^in 5 days · /)).toBeInTheDocument();

    // Shipments at risk, approvals, alerts.
    const risk = block("at-risk");
    expect(within(risk).getByText("1 blocking")).toBeInTheDocument();
    expect(within(risk).getByRole("link", { name: /EXP-0409/ })).toHaveAttribute("href", `/shipments/${d.shipments_at_risk.items[0].id}`);
    expect(within(block("approvals")).getByText("3 approvals")).toBeInTheDocument();
    expect(within(block("approvals")).getByText("1 waiting over a day")).toBeInTheDocument();
    // The old Alerts card is retired: Top alerts (#244) is the only alerts block on the page.
    expect(document.querySelector('[data-block="alerts"]')).toBeNull();

    // Rates used footer.
    expect(within(block("rates")).getByText(/^USD 84\.0000 \(/)).toBeInTheDocument();
  });

  it("ac5_amounts_hidden_for_role", async () => {
    answer = (p) => ownerDashboardFixture(p, false);
    renderWithProviders(<OwnerDashboardScreen />);
    await screen.findByRole("heading", { name: "Export turnover" });
    // Every money block but the order book hides its amounts (the order book prices customers: ADR 0025, every reader sees it).
    expect(screen.getAllByText("Hidden for your role").length).toBeGreaterThan(8);
    for (const name of ["turnover", "top-buyers", "incentives", "cash", "overdue", "proceeds"]) {
      expect(block(name).textContent, name).not.toMatch(/(?:USD|EUR|INR|AED) \d/);
      expect(within(block(name)).getAllByText("Hidden for your role").length, name).toBeGreaterThan(0);
    }
    expect(within(block("order-book")).getByText("USD 410,000.00")).toBeInTheDocument();
    expect(within(block("order-book")).queryByText("Hidden for your role")).toBeNull();
    // Counts, names and the pipeline stay.
    expect(within(block("top-buyers")).getByRole("link", { name: "Northwind Trading GmbH" })).toBeInTheDocument();
    expect(within(block("pipeline")).getByText("12")).toBeInTheDocument();
    expect(within(block("order-book")).getByText("17 open orders")).toBeInTheDocument();
    expect(within(block("overdue")).getByText("4 overdue invoices")).toBeInTheDocument();
    expect(within(block("approvals")).getByText("3 approvals")).toBeInTheDocument();
  });

  it("ac6_loading_error_no_access_empty", async () => {
    // Loading: skeleton cards while the read is in flight.
    let release: (d: OwnerDashboard) => void = () => {};
    answer = () => new Promise<OwnerDashboard>((r) => (release = r));
    const loading = renderWithProviders(<OwnerDashboardScreen />);
    expect(screen.getByRole("status", { name: "Loading the owner dashboard" })).toBeInTheDocument();
    expect(document.querySelectorAll(".skeleton").length).toBeGreaterThan(3);
    release(ownerDashboardFixture("month"));
    await screen.findByRole("heading", { name: "Export turnover" });
    expect(screen.queryByRole("status", { name: "Loading the owner dashboard" })).toBeNull();
    loading.unmount();

    // Error: ErrorPanel with Retry, which reads again.
    let attempts = 0;
    answer = (p) => {
      attempts += 1;
      if (attempts === 1) throw problem(500, "Something broke on our side.");
      return ownerDashboardFixture(p);
    };
    const failing = renderWithProviders(<OwnerDashboardScreen />);
    expect(await screen.findByText("This didn't load")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("heading", { name: "Export turnover" });
    expect(attempts).toBe(2);
    failing.unmount();

    // 403: NoAccess naming both permissions.
    answer = () => {
      throw problem(403, "You need finance:read or trade:read to see the owner dashboard.", { code: "permission_denied", details: { permission: "finance:read" } });
    };
    const denied = renderWithProviders(<OwnerDashboardScreen />);
    expect(await screen.findByText("You need finance:read or trade:read to see this page.")).toBeInTheDocument();
    expect(screen.getByText("You don't have access to this")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Export turnover" })).toBeNull();
    denied.unmount();

    // A new workspace: each block says so quietly; no "0.00" anywhere.
    answer = () => emptyDashboard();
    renderWithProviders(<OwnerDashboardScreen />);
    await screen.findByRole("heading", { name: "Export turnover" });
    expect(within(block("turnover")).getByText("No export invoices this month")).toBeInTheDocument();
    expect(within(block("turnover")).getByText("No export invoices this fiscal year")).toBeInTheDocument();
    expect(within(block("top-buyers")).getByText("No export invoices this fiscal year")).toBeInTheDocument();
    expect(within(block("incentives")).getByText("No incentives pending")).toBeInTheDocument();
    expect(within(block("order-book")).getByText("No open orders")).toBeInTheDocument();
    expect(within(block("cash")).getByText("No cash movement in this period")).toBeInTheDocument();
    expect(within(block("overdue")).getByText("No overdue invoices")).toBeInTheDocument();
    expect(within(block("proceeds")).getByText("No proceeds deadlines in the next 30 days")).toBeInTheDocument();
    expect(within(block("at-risk")).getByText("No shipments at risk")).toBeInTheDocument();
    expect(within(block("approvals")).getByText("No approvals waiting")).toBeInTheDocument();
    expect(within(block("attention")).getByText("Nothing needs attention")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/0\.00/);
    expect(within(block("rates")).getByText("No conversion was needed; every amount is in INR.")).toBeInTheDocument();
  });

  it("sf5_slot_markers_in_order: the sibling tickets mount their cards on these lines", () => {
    const src = readFileSync("components/dashboard/owner/owner-dashboard-screen.tsx", "utf8");
    const markers = ["{/* slot:top-alerts #244 */}", "{/* slot:money-at-risk #237 */}", "{/* slot:owed-by-government #354 */}", "{/* slot:profit #246 */}"];
    const at = markers.map((m) => {
      expect(src.split(m).length - 1, m).toBe(1);
      return src.indexOf(m);
    });
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("sf2_sf4_turnover_label_comes_from_the_api; the overdue tile links to the ageing report", async () => {
    answer = (p) => ({ ...ownerDashboardFixture(p), cash: { ...ownerDashboardFixture(p).cash, period_label: "Label from the API" } });
    renderWithProviders(<OwnerDashboardScreen />);
    await screen.findByRole("heading", { name: "Export turnover" });
    expect(within(block("turnover")).getByText("Label from the API")).toBeInTheDocument();
    expect(within(block("overdue")).getByRole("link", { name: "Invoices" })).toHaveAttribute("href", "/payments/ageing");
    // The 90+ day bucket keeps the critical tone and deep link the old Alerts card gave it.
    const over90 = within(block("overdue")).getByRole("link", { name: "Over 90 days" });
    expect(over90).toHaveAttribute("href", "/payments/ageing?bucket=90_plus");
    expect(over90.querySelector(".text-block-ink")).not.toBeNull();
  });

  it("531_signals_the_old_alerts_card_showed_live_on_in_the_other_blocks", async () => {
    answer = (p) => {
      const d = ownerDashboardFixture(p);
      const adv = { code: "advance_on_closed_order" as const, severity: "warning" as const, severity_label: "Warning", title: "2 advances held on closed or cancelled orders", count: 2, link: { href: "/payments/receipts", subject_type: null, subject_id: null } };
      return { ...d, alerts: [...d.alerts, adv] };
    };
    renderWithProviders(<OwnerDashboardScreen />);
    await screen.findByRole("heading", { name: "Export turnover" });
    expect(within(block("at-risk")).getByText("1 blocking")).toBeInTheDocument();
    expect(within(block("approvals")).getByText("1 waiting over a day")).toBeInTheDocument();
    expect(within(block("rates")).getByText(/No listed rate for AED/)).toBeInTheDocument();
    const adv = within(block("cash")).getByRole("link", { name: "2 advances held on closed or cancelled orders" });
    expect(adv).toHaveAttribute("href", "/payments/receipts");
    expect(adv.querySelector(".text-warn-ink") ?? adv.closest(".text-warn-ink")).not.toBeNull();
  });

  it("531_no_closed_order_advance_line_without_the_alert", async () => {
    renderWithProviders(<OwnerDashboardScreen />);
    await screen.findByRole("heading", { name: "Export turnover" });
    expect(within(block("cash")).queryByText(/closed or cancelled orders/)).toBeNull();
  });

  it("sf6_no_access_names_both_permissions_in_normal_flow", async () => {
    answer = () => {
      throw problem(403, "no", { code: "permission_denied" });
    };
    renderWithProviders(<OwnerDashboardScreen />);
    const line = await screen.findByText("You need finance:read or trade:read to see this page.");
    expect(line.className).not.toMatch(/-mt-|mb-10/);
  });

  it("nits: accessible names have spaces, zero counts are not shown, share is formatted not recomputed", async () => {
    answer = (p) => {
      const d = ownerDashboardFixture(p);
      return { ...d, proceeds: { ...d.proceeds, passed: 0 }, shipments_at_risk: { ...d.shipments_at_risk, watch: 0 } };
    };
    renderWithProviders(<OwnerDashboardScreen />);
    await screen.findByRole("heading", { name: "Export turnover" });
    expect(within(block("pipeline")).getByRole("link", { name: "Quoted: 12" })).toBeInTheDocument();
    expect(within(block("proceeds")).queryByText(/past the deadline/)).toBeNull();
    expect(within(block("at-risk")).queryByText(/to watch/)).toBeNull();
    expect(within(block("top-buyers")).getByText("26.51% of turnover")).toBeInTheDocument();
  });
});
