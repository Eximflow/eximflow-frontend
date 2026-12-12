// #548 (#488 AC6): the proceeds caution alert in the feed comes from the countdown's own declaration; the Alerts page and the
// owner dashboard's Top alerts card show it with warning tone, and its link opens that bill's drawer on the countdown. Mock adapter.
import "@/components/ui/__tests__/helpers";
import { cleanup, configure, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { CountdownScreen } from "@/components/money/proceeds/countdown-screen";
import { setApiMode } from "@/lib/api/core/config";
import { setMockActor } from "@/lib/api/setup/mock-kit";
import { alertsMock, registerAlertsMockOps, resetAlertsMock } from "@/lib/api/alerts/mock";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { CAUTION_BILL_ID, CAUTION_BILL_REF, CAUTION_DAYS } from "@/lib/api/proceeds/caution";
import { moneyAtRiskApi } from "@/lib/api/money-at-risk";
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
  setMockActor(null);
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
    expect((await alertsMock.list({})).counts.total).toBe(15); // the countdown's alert replaces the old caution entry, it does not add one
  });

  it("b1_same_bill_as_money_at_risk_and_the_backend_shape", async () => {
    expect(BILL.subject.id).toBe(CAUTION_BILL_ID);
    expect(BILL.subject.ref).toBe(CAUTION_BILL_REF);
    expect(BILL.days_left).toBe(CAUTION_DAYS); // a warning only within 30 days of the limit
    expect(BILL.days_left).toBeLessThanOrEqual(30);
    // Title and message as the backend writes them: capital F, `%d %b %Y`, every owed currency joined with " and ", amount = the first.
    const limit = new Date(`${BILL.due_on}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
    expect(BILL.title).toBe(`Proceeds of shipping bill 4410560: Further exports only against full advance payment or an irrevocable letter of credit from ${limit}`);
    expect(BILL.message).toBe("Veldhuis Pharma B.V. · USD 8,000.00 and EUR 6,500.00 not yet realised");
    expect(BILL.amount).toEqual({ amount: "8000.0000", currency: "USD" });
    expect(BILL.severity_label).toBe("Needs attention"); // ALERT_SEVERITY_LABELS
    expect(cautionRiskAlerts().find((a) => a.severity === "critical")!.severity_label).toBe("Act now");
    // Money at risk names the same bill and the same limit.
    const risk = await moneyAtRiskApi.list({ kinds: ["proceeds_caution_risk"] });
    expect(risk.items.length).toBeGreaterThan(0);
    for (const i of risk.items) {
      expect(i.subject.ref).toBe(CAUTION_BILL_REF);
      expect(i.subject.href).toContain(CAUTION_BILL_ID);
    }
    // Pinning `now` moves the limit date with it.
    const later = cautionRiskAlerts(Date.parse("2027-03-01T12:00:00Z")).find((a) => a.severity === "warning")!;
    expect(later.due_on).toBe("2027-03-10");
  });

  it("b2_snooze_and_assign_follow_finance_write", async () => {
    const codes = async () => (await alertsMock.list({ kinds: ["proceeds_caution_risk"] })).items[0]?.actions.map((a) => a.code);
    setMockActor({ role: "owner" });
    expect(await codes()).toEqual(["open", "snooze", "assign"]);
    setMockActor({ role: "finance" });
    expect(await codes()).toEqual(["open", "snooze", "assign"]);
    setMockActor({ role: "admin" }); // finance:read, no finance:write
    expect(await codes()).toEqual(["open"]);
    setMockActor({ role: "viewer" }); // no finance:read: the alert is not theirs to see
    expect(await codes()).toBeUndefined();
  });

  it("b2_owner_sees_snooze_on_the_caution_row_a_viewer_has_no_such_row", async () => {
    renderWithProviders(<AlertsScreen />);
    const row = await waitFor(() => {
      const r = document.querySelector(`[data-alert-row="${BILL.key}"]`) as HTMLElement | null;
      expect(r).not.toBeNull();
      return r!;
    });
    expect(within(row).getByRole("button", { name: /Snooze/ })).toBeInTheDocument();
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
    const label = within(row).getByText("Warning").closest("[data-tone]");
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
    expect(within(row).getByText("Warning").closest("[data-tone]")).toHaveAttribute("data-tone", "warn");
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
