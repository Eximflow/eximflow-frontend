import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError, ConflictError } from "@/lib/api/core/errors";
import { setCurrentDemo } from "@/lib/auth/demo";
import { reportsApi, resetReportsMock } from "@/lib/api/reports";
import type { Dashboard } from "@/lib/api/reports";
import { reportsMockApi } from "@/lib/api/reports/mock";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/reports",
  useSearchParams: () => new URLSearchParams(),
}));

const { DashboardBoard, DashboardNameDialog, invalidWidgetIndex } = await import("../dashboard");
const { DashboardScreen } = await import("../dashboard-screen");
const { ReportsScreen } = await import("../reports-screen");

beforeEach(() => {
  setApiMode(null);
  setCurrentDemo("demo_owner");
  resetReportsMock();
});
afterEach(() => {
  setCurrentDemo(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const base = (over: Partial<Dashboard["widgets"][number]> = {}): Dashboard["widgets"][number] => ({
  id: "w1", kind: "kpi", title: "Open exceptions", report_key: "shipment-register", saved_view_id: null, filters: {}, measure: "exceptions",
  group_by: null, chart_kind: null, compare: null, size: "s", unavailable: false, ...over,
});

const board = (widgets: Dashboard["widgets"], invalidIndex: number | null = null) => ({
  id: "d", name: "Board", description: null, scope: "team" as const, owner_user_id: null, is_default: false, widgets,
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", archived_at: null, version: 1, invalidIndex,
});

describe("dashboards (#157)", () => {
  it("ac3_default_dashboard: /reports opens on the team default dashboard", async () => {
    // A second team dashboard sorts after the default by name, so picking the default is not an accident.
    await reportsApi.createDashboard({ name: "Aardvark", scope: "team" });
    render(
      <Providers>
        <ReportsScreen />
      </Providers>,
    );
    expect(await screen.findByRole("heading", { name: "Owner overview" })).toBeInTheDocument();
    expect(screen.getAllByText("Team default").length).toBeGreaterThan(0);
  });

  it("ac4_unavailable_and_widget_invalid: a hidden widget says so; the rejected widget is highlighted", async () => {
    const { invalidIndex, ...d } = board([base({ unavailable: true, title: "Cash position" }), base({ id: "w2", title: "Open exceptions" })], 1);
    const { container } = render(
      <Providers>
        <DashboardBoard dashboard={d} editing invalidIndex={invalidIndex} />
      </Providers>,
    );
    expect(await screen.findByText("Hidden for your role")).toBeInTheDocument();
    expect(container.querySelector("[data-widget-unavailable]")).not.toBeNull();
    const marked = container.querySelectorAll("[data-widget-invalid]");
    expect(marked).toHaveLength(1);
    expect(marked[0]).toHaveAccessibleName("Open exceptions");
    expect(screen.getByRole("alert")).toHaveTextContent(/problem/i);
  });

  it("reads the widget index off a 422 widget_invalid", () => {
    const e = new ApiError({ title: "Invalid", status: 422, code: "widget_invalid", details: { code: "widget_invalid", widget_index: 3 } });
    expect(invalidWidgetIndex(e)).toBe(3);
    expect(invalidWidgetIndex(new ApiError({ title: "x", status: 422 }))).toBeNull();
  });

  it("ac5_team_permissions: 'Share with team' and 'Make default' need settings:manage", async () => {
    const onSave = vi.fn();
    const dialog = (canTeam: boolean) => (
      <Providers>
        <DashboardNameDialog open mode="create" canTeam={canTeam} busy={false} error={null} onClose={() => {}} onSave={onSave} />
      </Providers>
    );
    const { unmount } = render(dialog(false));
    expect(await screen.findByRole("radio", { name: /Only me/ })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /Everyone in the workspace/ })).not.toBeInTheDocument();
    unmount();
    render(dialog(true));
    expect(await screen.findByRole("radio", { name: /Everyone in the workspace/ })).toBeEnabled();
  });

  it("ac5_make_default_menu: a team dashboard offers 'Make the team's default' to an admin, not to sales", async () => {
    const team = await reportsApi.createDashboard({ name: "Finance", scope: "team" });
    const open = async () => {
      const { unmount } = render(
        <Providers>
          <DashboardScreen id={team.id} />
        </Providers>,
      );
      await screen.findByRole("heading", { name: "Finance" });
      return unmount;
    };
    let unmount = await open();
    await userEvent.setup().click(await screen.findByRole("button", { name: "More actions" }));
    expect(await screen.findByRole("menuitem", { name: "Make the team's default" })).toBeInTheDocument();
    unmount();

    setCurrentDemo("demo_sales");
    unmount = await open();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Edit dashboard" })).not.toBeInTheDocument());
    expect(screen.queryByText("Make the team's default")).not.toBeInTheDocument();
    unmount();
  });

  async function openEditing() {
    const mine = await reportsApi.createDashboard({
      name: "Mine",
      widgets: [base({ id: "w1", title: "Open exceptions" }), base({ id: "w2", title: "Second" })] as never,
    });
    render(
      <Providers>
        <DashboardScreen id={mine.id} />
      </Providers>,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Edit dashboard" }));
    return user;
  }

  it("a 412 on save opens the reload dialog with its explanation", async () => {
    vi.spyOn(reportsMockApi, "updateDashboard").mockRejectedValue(new ConflictError({ title: "Stale", status: 412, details: { current_version: 5 } }));
    const user = await openEditing();
    await user.click(await screen.findByRole("button", { name: /Remove Open exceptions/ }));
    expect(await screen.findByText("This dashboard changed")).toBeInTheDocument();
    expect(screen.getByText(/Someone saved a newer version/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
  });

  it("a 422 with details.widget_index highlights that widget and clears when the list changes", async () => {
    vi.spyOn(reportsMockApi, "updateDashboard").mockRejectedValueOnce(new ApiError({ title: "Invalid", status: 422, details: { widget_index: 0 } }));
    const user = await openEditing();
    await user.click(await screen.findByRole("button", { name: /Remove Second/ }));
    await waitFor(() => expect(document.querySelectorAll("[data-widget-invalid]")).toHaveLength(1));
    // The next edit starts a new save and clears the highlight.
    await user.click(await screen.findByRole("button", { name: /Remove Second/ }));
    await waitFor(() => expect(document.querySelectorAll("[data-widget-invalid]")).toHaveLength(0));
  });

  it("restoring an archived team dashboard needs settings:manage", async () => {
    const team = await reportsApi.createDashboard({ name: "Finance", scope: "team" });
    await reportsApi.archiveDashboard(team.id, `"${team.version}"`);
    setCurrentDemo("demo_sales");
    render(
      <Providers>
        <DashboardScreen id={team.id} />
      </Providers>,
    );
    await screen.findByText(/This dashboard is archived/);
    expect(screen.queryByRole("button", { name: "Restore" })).not.toBeInTheDocument();
  });
});
