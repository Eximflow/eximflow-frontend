import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { OPS_WORKSPACES } from "@/lib/api/ops/fixtures";
import { insightsListMock, opsMockRefreshes, resetOpsMock, setOpsMock, workspaceInsightsMock } from "@/lib/api/ops/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { OpsConsole } from "../../console-shell";
import { InsightsScreen } from "../insights-screen";
import { WorkspaceInsightsScreen } from "../workspace-insights-screen";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@/components/ui/toast";
import { formatCredits, formatOpsDate, formatUsd, isRangeAllowed, presetRange, rangeFromParams } from "../shared";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/ops/insights",
}));

// Charts load lazily in the app; here a stand-in shows what each chart is given (title, days, series).
vi.mock("@/components/ui/chart", () => {
  const Stub = ({ title, categories, series }: { title: string; categories: string[]; series: { label: string; values: (number | null)[] }[] }) => (
    <div data-chart={title} data-points={categories.length}>
      {series.map((x) => `${x.label}: ${x.values.join(",")}`).join(" | ")}
    </div>
  );
  return { BarChart: Stub, LineChart: Stub, Sparkline: ({ label }: { label?: string }) => <span>{label}</span> };
});

// The custom range's calendar, reduced to two picks: one too long for the API, one that fits.
vi.mock("@/components/ui", async (orig) => {
  const ui = await orig<typeof import("@/components/ui")>();
  const DateRange = ({ onChange }: { onChange: (r: { from: string | null; to: string | null }) => void }) => (
    <>
      <button type="button" onClick={() => onChange({ from: "2025-01-01", to: "2026-03-01" })}>
        Pick 425 days
      </button>
      <button type="button" onClick={() => onChange({ from: "2026-01-01", to: "2026-03-01" })}>
        Pick 60 days
      </button>
    </>
  );
  return { ...ui, DateRange };
});

const inConsole = (ui: React.ReactNode) =>
  render(
    <Providers>
      <OpsConsole>{ui}</OpsConsole>
    </Providers>,
  );

const [MERIDIAN, NORDHAFEN, GULF] = OPS_WORKSPACES;
const table = () => screen.getByRole("table", { name: "Workspaces" });
const rowIds = () => within(table()).getAllByRole("row").slice(1).map((r) => r.getAttribute("data-workspace"));
const row = (id: string) => table().querySelector(`tr[data-workspace="${id}"]`) as HTMLElement;
const total = (key: string) => screen.getByTestId("ops-totals").querySelector(`[data-total="${key}"]`)!.textContent!;

beforeEach(() => {
  push.mockReset();
  resetOpsMock();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  resetOpsMock();
});

describe("platform console insights (#263)", () => {
  it("list totals sort range and filter", async () => {
    const user = userEvent.setup();
    inConsole(<InsightsScreen />);
    await screen.findByRole("table", { name: "Workspaces" });
    const r30 = presetRange("30");
    const data = insightsListMock({ from: r30.from, to: r30.to });

    // totals: workspaces, active in 7 days, sign-ups, credits used (formatNumber), AI cost in USD
    expect(total("workspaces")).toContain("3");
    expect(total("active")).toContain(String(data.totals.active_7d));
    expect(total("signups")).toContain(String(data.totals.signups_by_week.reduce((s, w) => s + w.count, 0)));
    expect(total("credits")).toContain(formatCredits(data.totals.credits_used_range));
    expect(total("cost")).toContain(formatUsd(data.totals.cost_usd_range));
    expect(formatUsd(data.totals.cost_usd_range)).toMatch(/^\$[\d,]+\.\d\d$/);

    // the row from the ticket's example: name, country, created, 3/4 active, last active, 5 of 6, credits, used, cost, alert
    const m = data.items.find((x) => x.workspace_id === MERIDIAN.workspace_id)!;
    const mRow = row(MERIDIAN.workspace_id).textContent!;
    for (const text of ["Meridian Exports Synthetic", "IN", formatOpsDate(m.created_at), "3/4 active", formatOpsDate(m.last_active_at!), "5 of 6", "212.5 credits", "Running low", formatCredits(m.credits_used_range), formatUsd(m.cost_usd_range), "Near zero"])
      expect(mRow).toContain(text);
    expect(formatCredits("1287.50")).toBe("1,287.5");

    // default sort: last active, newest first; then by name A→Z and back
    expect(rowIds()).toEqual([NORDHAFEN.workspace_id, MERIDIAN.workspace_id, GULF.workspace_id]);
    await user.click(screen.getByRole("button", { name: "Sort by Workspace" }));
    await waitFor(() => expect(rowIds()).toEqual([GULF.workspace_id, MERIDIAN.workspace_id, NORDHAFEN.workspace_id]));
    expect(screen.getByRole("columnheader", { name: /Workspace/ }).getAttribute("aria-sort")).toBe("ascending");
    await user.click(screen.getByRole("button", { name: "Sort by Workspace" }));
    await waitFor(() => expect(rowIds()).toEqual([NORDHAFEN.workspace_id, MERIDIAN.workspace_id, GULF.workspace_id]));
    await user.click(screen.getByRole("button", { name: "Sort by AI cost in range" }));
    const byCost = [...data.items].sort((a, b) => Number(b.cost_usd_range) - Number(a.cost_usd_range)).map((x) => x.workspace_id);
    await waitFor(() => expect(rowIds()).toEqual(byCost));

    // range: 7 days recomputes what was used in the range
    await user.click(screen.getByRole("tab", { name: "7 days" }));
    const r7 = presetRange("7");
    const week = insightsListMock({ from: r7.from, to: r7.to });
    const m7 = week.items.find((x) => x.workspace_id === MERIDIAN.workspace_id)!;
    expect(m7.credits_used_range).not.toBe(m.credits_used_range);
    await waitFor(() => expect(row(MERIDIAN.workspace_id).textContent).toContain(formatCredits(m7.credits_used_range)));
    await waitFor(() => expect(total("credits")).toContain(formatCredits(week.totals.credits_used_range)));

    // alert filter
    await user.click(screen.getByRole("button", { name: "Exhausted" }));
    await waitFor(() => expect(rowIds()).toEqual([GULF.workspace_id]));
    expect(screen.getByRole("button", { name: "Exhausted" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "Near zero" }));
    await waitFor(() => expect(rowIds()).toEqual([MERIDIAN.workspace_id]));
    await user.click(screen.getByRole("button", { name: "All" }));
    await waitFor(() => expect(rowIds()).toHaveLength(3));
  });

  it("workspace detail", async () => {
    const user = userEvent.setup();
    const list = inConsole(<InsightsScreen />);
    await screen.findByRole("table", { name: "Workspaces" });
    const r30 = presetRange("30");
    // a row (anywhere outside its link) opens the workspace, keeping the range
    await user.click(within(row(MERIDIAN.workspace_id)).getByText("5 of 6", { selector: "span" }));
    const href = `/ops/insights/${MERIDIAN.workspace_id}?from=${r30.from}&to=${r30.to}`;
    expect(push).toHaveBeenCalledWith(href);
    expect(within(row(MERIDIAN.workspace_id)).getByRole("link", { name: "Open insights for Meridian Exports Synthetic" }).getAttribute("href")).toBe(href);
    list.unmount();

    inConsole(<WorkspaceInsightsScreen workspaceId={MERIDIAN.workspace_id} from={r30.from} to={r30.to} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Meridian Exports Synthetic" })).toBeTruthy();
    const d = workspaceInsightsMock(MERIDIAN.workspace_id, { from: r30.from, to: r30.to });
    expect(screen.getByText("Plan: growth")).toBeTruthy();
    expect(screen.getByText(`Created ${formatOpsDate(d.workspace.created_at)}`)).toBeTruthy();

    // funnel: six steps with the date each was reached, "Not yet" after
    const funnel = screen.getByTestId("ops-funnel");
    expect(within(funnel).getAllByRole("listitem")).toHaveLength(6);
    for (const s of d.funnel) {
      const item = funnel.querySelector(`[data-step="${s.key}"]`)!;
      expect(item.textContent).toContain(s.at ? formatOpsDate(s.at) : "Not yet");
    }
    expect(funnel.querySelector('[data-step="first_approval"]')!.textContent).toContain("First approval");
    expect(funnel.querySelector('[data-step="first_approval"]')!.textContent).toContain("Not yet");

    // daily chart: one point per day in the range
    expect(d.days).toHaveLength(30);
    expect(screen.getByTestId("ops-daily").textContent).toContain("Daily activity");
    const daily = screen.getByTestId("ops-daily");
    const activity = daily.querySelector('[data-chart="Active members and AI events per day"]')!;
    expect(activity.getAttribute("data-points")).toBe("30");
    expect(activity.textContent).toContain(`Active members: ${d.days.map((x) => x.active_members).join(",")}`);
    expect(activity.textContent).toContain(`AI events: ${d.days.map((x) => x.ai_events).join(",")}`);
    const credits = daily.querySelector('[data-chart="Credits used per day"]')!;
    expect(credits.textContent).toContain(`Credits used: ${d.days.map((x) => Number(x.credits_used)).join(",")}`);

    // meters this month: quantity, credits, cost, and the month's total
    const meters = screen.getByTestId("ops-meters");
    for (const m of d.meters_mtd) {
      const r = meters.querySelector(`[data-meter="${m.meter}"]`)!;
      expect(r.textContent).toContain(formatCredits(m.credits));
      expect(r.textContent).toContain(formatUsd(m.cost_usd));
    }
    expect(within(meters).getByText("Document pages read")).toBeTruthy();
    expect(meters.querySelector("tfoot")!.textContent).toContain(formatUsd(d.cost_usd_mtd));
  });

  it("workspace detail for an unknown workspace", async () => {
    inConsole(<WorkspaceInsightsScreen workspaceId="0190f0d4-7c1a-7000-a000-000000009999" />);
    expect(await screen.findByText("This workspace doesn't exist or was removed.")).toBeTruthy();
  });

  it("refresh by role", async () => {
    const user = userEvent.setup();
    setOpsMock({ me: "operator" });
    const first = inConsole(<InsightsScreen />);
    await screen.findByRole("table", { name: "Workspaces" });
    expect(screen.getByTestId("ops-as-of").textContent).toMatch(/^As of /);
    await user.click(screen.getByRole("button", { name: "Refresh now" }));
    expect(await screen.findByText("Refreshing: figures update in a few minutes.")).toBeTruthy();
    expect(opsMockRefreshes()).toBe(1);
    first.unmount();

    setOpsMock({ me: "reviewer" });
    inConsole(<InsightsScreen />);
    await screen.findByRole("table", { name: "Workspaces" });
    expect(screen.getByText("Reviewer")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Refresh now" })).toBeNull();
  });

  it("loading empty and error", async () => {
    const user = userEvent.setup();
    // loading
    const a = inConsole(<InsightsScreen />);
    expect(await screen.findByTestId("ops-insights-loading")).toBeTruthy();
    await screen.findByRole("table", { name: "Workspaces" });
    expect(screen.queryByTestId("ops-insights-loading")).toBeNull();
    a.unmount();

    // empty: no snapshots yet
    setOpsMock({ insights: "empty" });
    const b = inConsole(<InsightsScreen />);
    expect(await screen.findByText("No insights yet: they are computed every night.")).toBeTruthy();
    expect(screen.getByTestId("ops-as-of").textContent).toBe("Not computed yet");
    expect(screen.queryByRole("table")).toBeNull();
    b.unmount();

    // error, then retry
    setOpsMock({ insights: "error" });
    inConsole(<InsightsScreen />);
    expect(await screen.findByText("Couldn't load insights.")).toBeTruthy();
    setOpsMock({ insights: "data" });
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table", { name: "Workspaces" })).toBeTruthy();
  });

  it("phone cards carry the same rows", async () => {
    inConsole(<InsightsScreen />);
    await screen.findByRole("table", { name: "Workspaces" });
    const cards = screen.getByRole("list", { name: "Workspaces" });
    expect(cards.className).toContain("shell:hidden");
    expect(table().closest("section")!.className).toContain("max-shell:hidden");
    expect(within(cards).getAllByRole("listitem")).toHaveLength(3);
    expect(within(cards).getByRole("link", { name: "Open insights for Gulf Line Trading Synthetic" })).toBeTruthy();
  });

  it("step up expiry brings back confirm it's you (review fix 2)", async () => {
    const user = userEvent.setup();
    inConsole(<InsightsScreen />);
    await screen.findByRole("table", { name: "Workspaces" });
    // the second factor gets too old: the next ops call answers 401 step_up_required
    setOpsMock({ me: "step_up" });
    await user.click(screen.getByRole("tab", { name: "7 days" }));
    expect(await screen.findByTestId("ops-step-up")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Workspaces" })).toBeNull();
  });

  it("leaving ops removes ops queries (review fix 1)", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(["parties"], []);
    const view = render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <OpsConsole>
            <InsightsScreen />
          </OpsConsole>
        </ToastProvider>
      </QueryClientProvider>,
    );
    await screen.findByRole("table", { name: "Workspaces" });
    expect(qc.getQueryCache().findAll({ queryKey: ["ops"] }).length).toBeGreaterThan(1);
    view.unmount();
    expect(qc.getQueryCache().findAll({ queryKey: ["ops"] })).toHaveLength(0);
    expect(qc.getQueryData(["parties"])).toEqual([]); // the customer app's cache is not the console's to drop
  });

  it("custom range is capped at 366 days (review nit)", async () => {
    expect(isRangeAllowed("2026-01-01", "2027-01-01")).toBe(true); // 366 days
    expect(isRangeAllowed("2026-01-01", "2027-01-02")).toBe(false); // 367
    expect(isRangeAllowed("2026-02-01", "2026-01-01")).toBe(false);
    expect(rangeFromParams("2025-01-01", "2026-03-01")).toEqual(presetRange("30"));
    expect(rangeFromParams("2026-01-01", "2026-03-01")).toEqual({ preset: "custom", from: "2026-01-01", to: "2026-03-01" });

    const user = userEvent.setup();
    inConsole(<InsightsScreen />);
    await screen.findByRole("table", { name: "Workspaces" });
    await user.click(screen.getByRole("tab", { name: "Custom" }));
    await user.click(screen.getByRole("button", { name: "Pick 425 days" }));
    expect(screen.getByRole("alert").textContent).toBe("Pick at most 366 days.");
    expect(screen.queryByText(/1 Jan 2025/)).toBeNull(); // the range didn't change
    await user.click(screen.getByRole("button", { name: "Pick 60 days" }));
    expect(screen.queryByRole("alert")).toBeNull();
    await waitFor(() => expect(screen.getByText(/1 Jan 2026 – 1 Mar 2026/)).toBeTruthy());
  });

  it("a workspace id that isn't a UUID is not found without a request (review nit)", async () => {
    const spy = vi.fn();
    const ops = await import("@/lib/api/ops/mock");
    const original = ops.opsMock.getInsights;
    ops.opsMock.getInsights = (...args) => (spy(...args), original(...args));
    inConsole(<WorkspaceInsightsScreen workspaceId="not-a-uuid" />);
    expect(await screen.findByText("This workspace doesn't exist or was removed.")).toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
    ops.opsMock.getInsights = original;
  });
});

