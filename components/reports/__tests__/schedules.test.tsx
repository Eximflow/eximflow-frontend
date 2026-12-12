import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetReportsMock } from "@/lib/api/reports";
import { reportsMock, reportsMockApi } from "@/lib/api/reports/mock";
import { ApiError } from "@/lib/api/core/errors";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/reports/schedules",
  useSearchParams: () => new URLSearchParams(),
}));

const { ScheduleDialog } = await import("../schedule-dialog");
const { SchedulesScreen } = await import("../schedules-screen");

beforeEach(() => {
  setApiMode(null);
  setCurrentDemo("demo_owner");
  resetReportsMock();
});
afterEach(() => {
  setCurrentDemo(null);
  vi.restoreAllMocks();
});

describe("report schedules (#158)", () => {
  it("ac2_outside_recipient_approval: a waiting schedule shows 'Waiting for approval' with a link to the approval", async () => {
    render(
      <Providers>
        <SchedulesScreen />
      </Providers>,
    );
    const row = (await screen.findAllByText("Month-end ageing for our accountants"))[0].closest("tr, li") as HTMLElement;
    expect(within(row).getByText("Waiting for approval")).toBeTruthy();
    const link = within(row).getByRole("link", { name: "View approval" });
    expect(link.getAttribute("href")).toBe(`/approvals?id=${reportsMock.ids.approval(1)}`);
  });

  it("ac3_dashboard_csv_disabled: a dashboard can be sent as Excel or PDF, not CSV", async () => {
    render(
      <Providers>
        <ScheduleDialog open onClose={() => {}} target={{ kind: "dashboard", dashboard_id: reportsMock.ids.dashboard(1) }} />
      </Providers>,
    );
    const dialog = await screen.findByRole("dialog", { hidden: true });
    expect(within(dialog).queryByRole("tab", { name: "CSV", hidden: true })).toBeNull();
    expect(within(dialog).getByRole("tab", { name: "PDF", hidden: true })).toBeTruthy();
    expect(within(dialog).getByRole("tab", { name: "Excel", hidden: true })).toBeTruthy();
  });

  it("ac3: a server error code shows on the field it concerns", async () => {
    vi.spyOn(reportsMockApi, "createSchedule").mockRejectedValueOnce(new ApiError({ status: 422, title: "Validation failed", detail: "One recipient isn't an active member of this workspace.", details: { code: "recipient_not_member" } }));
    render(
      <Providers>
        <ScheduleDialog open onClose={() => {}} target={{ kind: "report", report_key: "order-book", saved_view_id: null }} />
      </Providers>,
    );
    const dialog = await screen.findByRole("dialog", { hidden: true });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Name", hidden: true }), { target: { value: "Order book" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Schedule report", hidden: true }));
    await waitFor(() => expect(within(dialog).getByText("One recipient isn't an active member of this workspace.")).toBeTruthy());
  });
});
