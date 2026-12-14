import { cleanup, configure, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { defineMockOp } from "@/lib/api/core/ops";
import type { AlertPage } from "@/lib/api/alerts";
import { alertFixtures } from "@/lib/api/alerts/fixtures";
import { alertsMock, registerAlertsMockOps, resetAlertsMock } from "@/lib/api/alerts/mock";
import { problem } from "@/lib/api/setup/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { OwnerDashboardScreen } from "@/components/dashboard/owner/owner-dashboard-screen";
import { TopAlertsCard } from "../top-alerts-card";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/dashboards/owner" }));
const gate = vi.hoisted(() => ({ deny: false }));
vi.mock("@/lib/permissions", async (orig) => {
  const m = await orig<typeof import("@/lib/permissions")>();
  return {
    ...m,
    usePermission: (p: Parameters<typeof m.usePermission>[0]) => (gate.deny ? false : m.usePermission(p)),
    usePermissions: () => {
      const r = m.usePermissions();
      return gate.deny ? { ...r, permissions: [] } : r;
    },
  };
});
vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 6_000 });

const queries: (Record<string, unknown> | undefined)[] = [];
let answer: ((q: Record<string, unknown> | undefined) => AlertPage | Promise<AlertPage>) | null = null;

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  queries.length = 0;
  answer = null;
  gate.deny = false;
  defineMockOp("list_alerts", ({ query }) => {
    queries.push(query);
    return answer ? answer(query) : alertsMock.list({}, { limit: query?.limit ?? undefined });
  });
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  resetAlertsMock();
  registerAlertsMockOps();
});

describe("TopAlertsCard", () => {
  it("ac7_top_five_and_view_all", async () => {
    renderWithProviders(<TopAlertsCard />);
    const card = (await screen.findByRole("heading", { name: "Top alerts" })).closest("section") as HTMLElement;
    await waitFor(() => expect(card.querySelectorAll("[data-top-alert]")).toHaveLength(5));
    // One list call, five rows, the server's order.
    expect(queries[0]).toEqual({ limit: 5 });
    const want = alertFixtures().slice(0, 5);
    expect([...card.querySelectorAll("[data-top-alert]")].map((r) => (r as HTMLElement).dataset.topAlert)).toEqual(want.map((a) => a.key));
    const first = card.querySelector("[data-top-alert]") as HTMLElement;
    expect(within(first).getByText("Critical")).toBeInTheDocument();
    expect(within(first).getByRole("link", { name: want[0].title })).toHaveAttribute("href", want[0].subject.href);
    expect(within(first).getByText("40 days overdue")).toBeInTheDocument();
    expect(within(first).getByText("USD 52,400.00")).toBeInTheDocument();
    // "View all {total}" goes to the page; total is the server's count, not the five.
    expect(within(card).getByRole("link", { name: /View all 15/ })).toHaveAttribute("href", "/alerts");
  });

  it("ac7_has_its_own_loading_and_error_state, and a failing card never breaks the dashboard", async () => {
    let release: (p: AlertPage) => void = () => {};
    answer = () => new Promise<AlertPage>((res) => (release = res));
    renderWithProviders(<TopAlertsCard />);
    expect(await screen.findByRole("status", { name: "Loading top alerts" })).toBeInTheDocument();
    await waitFor(() => expect(queries.length).toBeGreaterThan(0));
    release({ items: [], next_cursor: null, counts: { total: 0, critical: 0, warning: 0, info: 0, assigned_to_me: 0, snoozed: 0 } });
    expect(await screen.findByText("Nothing needs attention right now")).toBeInTheDocument();
    cleanup();

    answer = () => {
      throw problem(500, "Boom", { code: "server_error" });
    };
    renderWithProviders(<OwnerDashboardScreen />);
    await screen.findByRole("heading", { name: "Top alerts" });
    expect(await screen.findByRole("button", { name: /Try again|Retry/ })).toBeInTheDocument();
    // The rest of the dashboard is there.
    expect(screen.getByRole("heading", { name: "Export turnover" })).toBeInTheDocument();
  });

  it("is hidden without trade:read, and asks for nothing", async () => {
    gate.deny = true;
    const { container } = renderWithProviders(<TopAlertsCard />);
    await new Promise((r) => setTimeout(r, 300));
    expect(container.querySelector('[data-block="top-alerts"]')).toBeNull();
    expect(screen.queryByRole("heading", { name: "Top alerts" })).toBeNull();
    expect(queries).toEqual([]);
  });
});
