import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core/ops";
import type { MoneyAtRisk } from "@/lib/api/money-at-risk";
import { moneyAtRiskBlockFixture, moneyAtRiskFixture } from "@/lib/api/money-at-risk/fixtures";
import { registerMoneyAtRiskMockOps } from "@/lib/api/money-at-risk/mock";
import { ownerDashboardFixture } from "@/lib/api/owner-dashboard";
import { problem } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { MoneyAtRiskCard } from "../money-at-risk-card";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/dashboards/owner" }));
vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 6_000 });

let calls = 0;
let answer: () => MoneyAtRisk | Promise<MoneyAtRisk> = () => moneyAtRiskFixture();

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  calls = 0;
  answer = () => moneyAtRiskFixture();
  defineMockOp("money_at_risk", () => {
    calls++;
    return answer();
  });
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  registerMoneyAtRiskMockOps();
});

describe("MoneyAtRiskCard (on the owner dashboard)", () => {
  it("ac5_card: total, recovered, count, the top three and See all", async () => {
    const block = moneyAtRiskBlockFixture();
    renderWithProviders(<MoneyAtRiskCard block={block} baseCurrency="INR" />);
    const card = document.querySelector('[data-block="money-at-risk"]') as HTMLElement;
    expect(within(card).getByRole("heading", { name: "Money at risk" })).toBeInTheDocument();
    expect(within(card).getByText("INR 4,69,500.00")).toBeInTheDocument();
    expect(card.querySelector("[data-recovered]")!.textContent).toBe("INR 50,000.00");
    expect(within(card).getByText("Recovered this year")).toBeInTheDocument();
    expect(card.querySelector("[data-count]")!.textContent).toBe("9 items");
    expect(within(card).getByRole("link", { name: /See all/ })).toHaveAttribute("href", "/money-at-risk");

    // Its own query: the three largest items, in the server's order, each a link to its record.
    await waitFor(() => expect(card.querySelectorAll("[data-risk-top]")).toHaveLength(3));
    const expected = moneyAtRiskFixture().items.filter((i) => i.kind !== "proceeds_caution_risk").slice(0, 3); // BE #998: counted above, not among the biggest
    expect([...card.querySelectorAll("[data-risk-top]")].map((n) => n.getAttribute("data-risk-top"))).toEqual(expected.map((i) => i.key));
    expect(within(card).getByRole("link", { name: expected[0].subject.ref! })).toHaveAttribute("href", expected[0].subject.href);

    // recovered null: the line is not shown.
    cleanup();
    renderWithProviders(<MoneyAtRiskCard block={{ ...block, recovered: null }} baseCurrency="INR" />);
    expect(screen.queryByText("Recovered this year")).toBeNull();
  });

  it("ac5_card: without finance:read the server sends no block, so the card is absent and the list is never asked for", async () => {
    setCurrentDemo("demo_sales");
    // What the owner dashboard hands the card for this person (mock mode serves null, as the server does).
    const block = ownerDashboardFixture("month", false).money_at_risk;
    expect(block).toBeNull();
    renderWithProviders(<MoneyAtRiskCard block={block} baseCurrency="INR" />);
    await new Promise((r) => setTimeout(r, 50));
    expect(document.querySelector('[data-block="money-at-risk"]')).toBeNull();
    expect(calls).toBe(0);
  });

  it("with nothing at risk the card says so, has no list and asks for none", async () => {
    const none = { total: { amounts: [], base: "0", missing_rates: [] }, recovered: null, count: 0, href: "/money-at-risk" };
    renderWithProviders(<MoneyAtRiskCard block={none} baseCurrency="INR" />);
    const card = document.querySelector('[data-block="money-at-risk"]') as HTMLElement;
    expect(within(card).getByText("Nothing at risk right now")).toBeInTheDocument();
    expect(card.querySelector("ul")).toBeNull();
    expect(card.querySelector("[data-top-items]")).toBeNull();
    await new Promise((r) => setTimeout(r, 50));
    expect(calls).toBe(0);
  });

  it("a top item without a due date shows no empty days line", async () => {
    renderWithProviders(<MoneyAtRiskCard block={moneyAtRiskBlockFixture()} baseCurrency="INR" />);
    await waitFor(() => expect(document.querySelectorAll("[data-risk-top]")).toHaveLength(3));
    for (const li of document.querySelectorAll("[data-risk-top]")) {
      for (const span of li.querySelectorAll("span")) expect(span.textContent).not.toBe("");
    }
  });

  it("ac5_card: the top items have their own loading and error state", async () => {
    answer = () => new Promise<MoneyAtRisk>(() => {});
    renderWithProviders(<MoneyAtRiskCard block={moneyAtRiskBlockFixture()} baseCurrency="INR" />);
    expect(await screen.findByRole("status", { name: "Loading money at risk" })).toHaveAttribute("aria-busy", "true");
    // The figures from the dashboard read are already there.
    expect(screen.getByText("INR 4,69,500.00")).toBeInTheDocument();
    cleanup();

    let fail = true;
    answer = () => {
      if (fail) throw problem(500, "The server had a problem.");
      return moneyAtRiskFixture();
    };
    renderWithProviders(<MoneyAtRiskCard block={moneyAtRiskBlockFixture()} baseCurrency="INR" />);
    expect(await screen.findByText("This didn't load")).toBeInTheDocument();
    expect(screen.getByText("INR 4,69,500.00")).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await waitFor(() => expect(document.querySelectorAll("[data-risk-top]")).toHaveLength(3));
  });

  it("renders nothing when the dashboard sent no block, and the fixture dashboard carries one", () => {
    renderWithProviders(<MoneyAtRiskCard block={null} baseCurrency="INR" />);
    expect(document.querySelector('[data-block="money-at-risk"]')).toBeNull();
    expect(ownerDashboardFixture("month").money_at_risk).toMatchObject({ count: 9, href: "/money-at-risk" });
  });
});
