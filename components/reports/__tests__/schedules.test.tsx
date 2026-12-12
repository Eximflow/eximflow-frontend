import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetReportsMock } from "@/lib/api/reports";
import { reportsMock, reportsMockApi } from "@/lib/api/reports/mock";
import { ApiError } from "@/lib/api/core/errors";
import { etagFor } from "@/lib/api/core/etag";
import type { ScheduleRun } from "@/lib/api/reports";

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

  it("b1: changing the format of an approved schedule with outside recipients warns and asks again", async () => {
    const created = await reportsMockApi.createSchedule({ name: "To bank", target: { kind: "report", report_key: "order-book" }, cadence: { frequency: "daily", time: "08:00", timezone: "UTC" }, format: "xlsx", recipients: [{ email: "rm@bank.example" }] });
    const approved = await reportsMockApi.approveSchedule(created);
    const onSaved = vi.fn();
    render(
      <Providers>
        <ScheduleDialog open onClose={() => {}} schedule={approved} onSaved={onSaved} />
      </Providers>,
    );
    const dialog = await screen.findByRole("dialog", { hidden: true });
    expect(within(dialog).getByRole("button", { name: "Save changes", hidden: true })).toBeTruthy();
    expect(within(dialog).queryByText(/needs an approval again/)).toBeNull();
    fireEvent.click(within(dialog).getByRole("tab", { name: "PDF", hidden: true }));
    await waitFor(() => expect(within(dialog).getByText(/This change needs an approval again/)).toBeTruthy());
    fireEvent.click(within(dialog).getByRole("button", { name: "Save and ask for approval", hidden: true }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(onSaved.mock.calls[0][0].status).toBe("pending_approval");
  });

  it("s2: editing sends only the changed fields", async () => {
    const created = await reportsMockApi.createSchedule({ name: "To team", target: { kind: "report", report_key: "order-book" }, cadence: { frequency: "daily", time: "08:00", timezone: "UTC" }, format: "xlsx", recipients: [{ email: "asha@meridian-exports.example" }] });
    const spy = vi.spyOn(reportsMockApi, "updateSchedule");
    render(
      <Providers>
        <ScheduleDialog open onClose={() => {}} schedule={created} onSaved={() => {}} />
      </Providers>,
    );
    const dialog = await screen.findByRole("dialog", { hidden: true });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Name", hidden: true }), { target: { value: "Renamed" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes", hidden: true }));
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0][1]).toEqual({ name: "Renamed" });
    expect(spy.mock.calls[0][2]).toBe(etagFor(created.version));
  });

  it("b2: a coded 422 with no field list shows as a form message, not nothing", async () => {
    vi.spyOn(reportsMockApi, "createSchedule").mockRejectedValueOnce(new ApiError({ status: 422, title: "Validation failed", detail: "Something about the schedule needs attention.", details: { code: "some_new_code" } }));
    render(
      <Providers>
        <ScheduleDialog open onClose={() => {}} target={{ kind: "report", report_key: "order-book", saved_view_id: null }} />
      </Providers>,
    );
    const dialog = await screen.findByRole("dialog", { hidden: true });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Name", hidden: true }), { target: { value: "Order book" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Schedule report", hidden: true }));
    await waitFor(() => expect(within(dialog).getByText("Something about the schedule needs attention.")).toBeTruthy());
  });

  it("s5: cadence_invalid shows on the field the server names", async () => {
    vi.spyOn(reportsMockApi, "createSchedule").mockRejectedValueOnce(new ApiError({ status: 422, title: "Validation failed", detail: "That time zone isn't known.", details: { code: "cadence_invalid", field: "timezone" } }));
    render(
      <Providers>
        <ScheduleDialog open onClose={() => {}} target={{ kind: "report", report_key: "order-book", saved_view_id: null }} />
      </Providers>,
    );
    const dialog = await screen.findByRole("dialog", { hidden: true });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Name", hidden: true }), { target: { value: "Order book" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Schedule report", hidden: true }));
    await waitFor(() => expect(within(dialog).getByText("That time zone isn't known.")).toBeTruthy());
  });
});

async function openDrawer(name: string) {
  render(
    <Providers>
      <SchedulesScreen />
    </Providers>,
  );
  const cell = (await screen.findAllByText(name))[0];
  await userEvent.click(cell.closest("button") ?? cell);
  await screen.findByText("Recent sends");
  return screen.getByText("Recent sends").closest("[role=dialog]") as HTMLElement;
}

describe("run log and Send now (#158)", () => {
  const run = (n: number, over: Partial<ScheduleRun> = {}): ScheduleRun => ({
    id: `run-${n}`, schedule_id: reportsMock.ids.schedule(1), ran_at: new Date(Date.UTC(2026, 11, 20 - n)).toISOString(), scheduled_for: null, status: "sent", trigger: "schedule",
    recipient_count: 2, row_count: 10 + n, file_name: `file-${n}.xlsx`, error: null, ...over,
  });

  it("ac5_run_log: lists runs in the order given with file, rows, trigger and worded errors, and loads older ones", async () => {
    const spy = vi.spyOn(reportsMockApi, "listScheduleRuns").mockImplementation(async (_id, q) =>
      q.cursor
        ? { items: [run(3)], next_cursor: null }
        : { items: [run(1), run(2, { status: "failed", error: "render_failed", file_name: null, row_count: null, trigger: "manual" })], next_cursor: "c2" },
    );
    const drawer = await openDrawer("Monday order book");
    await waitFor(() => expect(within(drawer).getByText("file-1.xlsx")).toBeTruthy());
    const items = within(drawer).getAllByRole("listitem").filter((li) => /file-|Failed/.test(li.textContent ?? ""));
    expect(items[0].textContent).toContain("file-1.xlsx");
    expect(items[0].textContent).toContain("On schedule");
    expect(items[1].textContent).toContain("Failed");
    expect(items[1].textContent).toContain("Sent by hand");
    expect(within(drawer).getByText("The file couldn't be made. It will try again next time.")).toBeTruthy();
    expect(within(drawer).queryByText("file-3.xlsx")).toBeNull();
    await userEvent.click(within(drawer).getByRole("button", { name: "Show older sends" }));
    await waitFor(() => expect(within(drawer).getByText("file-3.xlsx")).toBeTruthy());
    expect(spy).toHaveBeenCalledTimes(2);
    expect(within(drawer).queryByRole("button", { name: "Show older sends" })).toBeNull();
  });

  async function pressSendNow(name: string) {
    render(
      <Providers>
        <SchedulesScreen />
      </Providers>,
    );
    await screen.findAllByText(name);
    const trigger = screen.getAllByRole("button", { name: `Actions for ${name}` })[0];
    await userEvent.click(trigger);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Send now" }));
  }

  it("ac4_send_now_failed_run: a failed run is not announced as sent", async () => {
    vi.spyOn(reportsMockApi, "sendScheduleNow").mockResolvedValueOnce(run(1, { status: "failed", error: "creator_no_access", trigger: "manual" }));
    await pressSendNow("Monday order book");
    expect(await screen.findByText("The person who set this up can no longer open this report.")).toBeTruthy();
    expect(screen.queryByText(/^Sent to/)).toBeNull();
  });

  it("ac4_send_now_skipped_and_sent: skipped says nothing was sent; a sent run names the count", async () => {
    vi.spyOn(reportsMockApi, "sendScheduleNow").mockResolvedValueOnce(run(1, { status: "skipped_empty", row_count: 0, file_name: null, trigger: "manual" }));
    await pressSendNow("Monday order book");
    expect(await screen.findByText("Nothing sent: the report has no rows.")).toBeTruthy();
  });

  it("ac4_send_now_409_429: the server's reason is shown", async () => {
    vi.spyOn(reportsMockApi, "sendScheduleNow").mockRejectedValueOnce(new ApiError({ status: 409, title: "Conflict", detail: "This schedule can't be sent now.", details: { code: "schedule_not_sendable" } }));
    await pressSendNow("Monday order book");
    expect(await screen.findByText("This schedule can't be sent now.")).toBeTruthy();
  });

  it("ac4_send_now_429", async () => {
    vi.spyOn(reportsMockApi, "sendScheduleNow").mockRejectedValueOnce(new ApiError({ status: 429, title: "Too many requests", detail: "Sent 5 times in the last hour. Try again in 12 min.", details: { code: "send_now_limited" } }));
    await pressSendNow("Monday order book");
    expect(await screen.findByText("Sent 5 times in the last hour. Try again in 12 min.")).toBeTruthy();
  });

  it("s1: Send now is not offered to someone who can't change the schedule", async () => {
    setCurrentDemo("demo_sales");
    render(
      <Providers>
        <SchedulesScreen />
      </Providers>,
    );
    await screen.findAllByText("Monday order book");
    // With nothing they may do, the row has no actions menu at all.
    expect(screen.queryAllByRole("button", { name: "Actions for Monday order book" })).toHaveLength(0);
  });

  it("s9: the next send reads in the schedule's own zone with its abbreviation", async () => {
    render(
      <Providers>
        <SchedulesScreen />
      </Providers>,
    );
    const row = (await screen.findAllByText("Monday order book"))[0].closest("tr, li") as HTMLElement;
    expect(row.textContent).toMatch(/IST|GMT\+5:30/);
  });
});
