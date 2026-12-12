import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core/ops";
import { governmentOwedBlockFixture } from "@/lib/api/government-owed/fixtures";
import { registerGovernmentOwedMockOps } from "@/lib/api/government-owed/mock";
import { ownerDashboardFixture } from "@/lib/api/owner-dashboard";
import { setCurrentDemo } from "@/lib/auth/demo";
import { GovernmentOwedCard } from "../government-owed-card";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/dashboards/owner" }));
vi.setConfig({ testTimeout: 20_000 });

let calls = 0;
beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  calls = 0;
  defineMockOp("owed_by_government", () => {
    calls++;
    throw new Error("the card must not ask for the list");
  });
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  registerGovernmentOwedMockOps();
});

describe("GovernmentOwedCard (on the owner dashboard)", () => {
  it("ac4_card: total, count, the oldest item and See all, from the dashboard block only", async () => {
    const block = governmentOwedBlockFixture();
    renderWithProviders(<GovernmentOwedCard block={block} baseCurrency="INR" />);
    const card = document.querySelector('[data-block="owed-by-government"]') as HTMLElement;
    expect(within(card).getByRole("heading", { name: "Owed by the government" })).toBeInTheDocument();
    expect(within(card).getByText("INR 4,09,700.00")).toBeInTheDocument();
    expect(within(card).getByText("Not converted: no rate for AED")).toBeInTheDocument();
    expect(card.querySelector("[data-count]")!.textContent).toBe("7 items");
    // The oldest item: group label, ref linking to its record, days waiting.
    const oldest = card.querySelector("[data-oldest]") as HTMLElement;
    expect(oldest.textContent).toBe("Oldest: Unused duty-credit scrips · RODTEP-SCRIP-0042 · waiting 719 days");
    expect(within(oldest).getByRole("link", { name: "RODTEP-SCRIP-0042" })).toHaveAttribute("href", block.oldest!.subject.href);
    expect(within(card).getByRole("link", { name: /See all/ })).toHaveAttribute("href", "/money-at-risk?view=government");
    await new Promise((r) => setTimeout(r, 50));
    expect(calls).toBe(0);

    // No oldest: the line is not shown. Waiting 0 reads "waiting since today"; a ref-less record still links.
    cleanup();
    renderWithProviders(<GovernmentOwedCard block={{ ...block, oldest: null }} baseCurrency="INR" />);
    expect(document.querySelector("[data-oldest]")).toBeNull();
    cleanup();
    renderWithProviders(<GovernmentOwedCard block={{ ...block, oldest: { ...block.oldest!, days_waiting: 0, subject: { ...block.oldest!.subject, ref: null } } }} baseCurrency="INR" />);
    expect(document.querySelector("[data-oldest]")!.textContent).toBe("Oldest: Unused duty-credit scrips · Open record · waiting since today");
  });

  it("ac4_card: count 0 says nothing is owed; no block (no finance:read) renders no card and asks for nothing", async () => {
    const none = { total: { amounts: [], base: "0", missing_rates: [] }, count: 0, oldest: null, href: "/money-at-risk?view=government" };
    renderWithProviders(<GovernmentOwedCard block={none} baseCurrency="INR" />);
    const card = document.querySelector('[data-block="owed-by-government"]') as HTMLElement;
    expect(within(card).getByText("Nothing owed right now")).toBeInTheDocument();
    expect(card.querySelector("[data-oldest]")).toBeNull();
    cleanup();

    setCurrentDemo("demo_sales");
    const block = ownerDashboardFixture("month", false).owed_by_government;
    expect(block).toBeNull();
    renderWithProviders(<GovernmentOwedCard block={block} baseCurrency="INR" />);
    expect(document.querySelector('[data-block="owed-by-government"]')).toBeNull();
    renderWithProviders(<GovernmentOwedCard baseCurrency="INR" />);
    expect(screen.queryByText("Owed by the government")).toBeNull();
    await new Promise((r) => setTimeout(r, 50));
    expect(calls).toBe(0);
  });

  it("the fixture dashboard carries a matching block", () => {
    expect(ownerDashboardFixture("month").owed_by_government).toEqual(governmentOwedBlockFixture());
  });
});
