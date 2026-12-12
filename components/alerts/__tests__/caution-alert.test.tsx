// #548 (#488 AC6): the proceeds caution alert in the feed comes from the countdown's own declaration; the Alerts page and the
// owner dashboard's Top alerts card show it with warning tone, and its link opens that bill's drawer on the countdown. Mock adapter.
import "@/components/ui/__tests__/helpers";
import { cleanup, configure, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { CountdownScreen } from "@/components/money/proceeds/countdown-screen";
import { setApiMode } from "@/lib/api/core/config";
import { alertsMock, registerAlertsMockOps, resetAlertsMock } from "@/lib/api/alerts/mock";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { cautionRiskAlerts, resetBankConfirmations } from "@/lib/api/proceeds/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { AlertsScreen } from "../alerts-screen";
import { TopAlertsCard } from "../top-alerts-card";

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), path: "/alerts" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => nav.params,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => nav.path,
}));
vi.mock("@/components/money/shared", async (orig) => ({ ...(await orig<typeof import("@/components/money/shared")>()), useFittedColumns: <T,>(columns: T[]) => columns }));
vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 6_000 });

const BILL = cautionRiskAlerts().find((a) => a.severity === "warning")!;
const HREF = `/payments/realisation/countdown?declaration_id=${BILL.subject.id}`;

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  nav.params = new URLSearchParams();
  nav.path = "/alerts";
  resetAlertsMock();
  resetAllMoneyMocks();
  resetBankConfirmations();
  registerAlertsMockOps();
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
  resetAlertsMock();
});

describe("proceeds caution alert", () => {
  it("ac1_feed_alert_is_the_countdown_fixture: same key, bill, text and link as the countdown's own alert", async () => {
    const feed = await alertsMock.list({ kinds: ["proceeds_caution_risk"] });
    expect(feed.items).toEqual([BILL]);
    expect(BILL.key).toBe(`proceeds_caution_risk:customs_declaration:${BILL.subject.id}`);
    expect(BILL.subject.href).toBe(HREF);
    expect((await alertsMock.list({})).counts.total).toBe(15);
  });

  it("ac2_alerts_page_shows_it_with_warning_tone_and_the_link_opens_the_drawer", async () => {
    renderWithProviders(<AlertsScreen />);
    const row = await waitFor(() => {
      const r = document.querySelector(`[data-alert-row="${BILL.key}"]`) as HTMLElement | null;
      expect(r).not.toBeNull();
      return r!;
    });
    expect(row.dataset.kind).toBe("proceeds_caution_risk");
    expect(within(row).getByText("Unrealised proceeds near the regulator's limit")).toBeInTheDocument();
    expect(within(row).getByText(BILL.title)).toBeInTheDocument();
    const label = within(row).getByText("Warning");
    expect(label).toHaveAttribute("data-tone", "warn");
    const open = within(row).getByRole("link", { name: "Open" });
    expect(open).toHaveAttribute("href", HREF);
    await expectDrawerOpens(open.getAttribute("href")!);
  });

  it("ac2_top_alerts_card_shows_it_with_warning_tone_and_the_link_opens_the_drawer", async () => {
    // The card lists the five most urgent: snooze every critical and every other warning so the caution alert is in view.
    const feed = await alertsMock.list({});
    for (const a of feed.items.filter((x) => x.key !== BILL.key && x.severity !== "info")) await alertsMock.snooze(a.key, { days: 3 });
    nav.path = "/dashboards/owner";
    renderWithProviders(<TopAlertsCard />);
    const row = await waitFor(() => {
      const r = document.querySelector(`[data-top-alert="${BILL.key}"]`) as HTMLElement | null;
      expect(r).not.toBeNull();
      return r!;
    });
    expect(within(row).getByText("Warning")).toHaveAttribute("data-tone", "warn");
    const link = within(row).getByRole("link", { name: BILL.title });
    expect(link).toHaveAttribute("href", HREF);
    await expectDrawerOpens(link.getAttribute("href")!);
  });
});

/** Follow the link: the countdown reads declaration_id from the URL and opens that bill's drawer. */
async function expectDrawerOpens(href: string) {
  cleanup();
  nav.path = "/payments/realisation/countdown";
  nav.params = new URL(href, "http://x").searchParams;
  expect(new URL(href, "http://x").pathname).toBe("/payments/realisation/countdown");
  renderWithProviders(<CountdownScreen />);
  const drawer = await screen.findByRole("dialog");
  expect(await within(drawer).findByText(`Shipping bill ${BILL.subject.ref} details`)).toBeInTheDocument();
}
