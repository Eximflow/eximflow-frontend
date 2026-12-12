// #488 The bank's view of a shipping bill on the countdown: record, replace, differs, errors. Mock adapter.
import "@/components/ui/__tests__/helpers";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { mockError } from "@/lib/api/core/mock";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { proceedsMock, resetBankConfirmations } from "@/lib/api/proceeds/mock";
import { dayKey } from "@/lib/dates";
import { setCurrentDemo } from "@/lib/auth/demo";
import { CountdownScreen } from "../proceeds/countdown-screen";

// The URL is real state here: router.replace changes what useSearchParams returns and re-renders.
let search = new URLSearchParams();
const listeners = new Set<() => void>();
const setSearch = (next: URLSearchParams) => {
  search = next;
  listeners.forEach((l) => l());
};
const push = vi.fn();
const replace = vi.fn((url: string) => {
  window.history.replaceState(null, "", url);
  setSearch(new URLSearchParams(url.split("?")[1] ?? ""));
});
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    usePathname: () => "/payments/realisation/countdown",
    useRouter: () => ({ push, replace, prefetch: vi.fn() }),
    useSearchParams: () => useSyncExternalStore((cb) => (listeners.add(cb), () => void listeners.delete(cb)), () => search, () => search),
  };
});
// jsdom has no layout width: show every column.
vi.mock("../shared", async (orig) => ({ ...(await orig<typeof import("../shared")>()), useFittedColumns: <T,>(columns: T[]) => columns }));

beforeEach(() => {
  setSearch(new URLSearchParams());
  window.history.replaceState(null, "", "/payments/realisation/countdown");
  push.mockClear();
  replace.mockClear();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetAllMoneyMocks();
  resetBankConfirmations();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

const OPEN_BILL = "00000000-0000-4000-8061-000000000001"; // 4410275, open in our books
const CLOSED_BILL = "00000000-0000-4000-8061-000000000006"; // 4409800, closed in our books

const today = () => dayKey(Date.now());
const bank = (status: "open" | "closed", note: string | null = null) => ({ bank_status: status, confirmed_on: today(), note });

async function openBill(number: string) {
  const cell = (await screen.findAllByText(number))[0];
  await userEvent.click(cell);
  return screen.findByRole("dialog");
}
async function openRecordDialog(number = "4410275") {
  const drawer = await openBill(number);
  await userEvent.click(await within(drawer).findByRole("button", { name: "Record the bank's view" }));
  return screen.findByRole("dialog", { name: "Record the bank's view" });
}

describe("record the bank's view", () => {
  it("ac1_records_first_confirmation", async () => {
    const put = vi.spyOn(proceedsMock, "putBankConfirmation");
    const list = vi.spyOn(proceedsMock, "exportProceeds");
    const detail = vi.spyOn(proceedsMock, "exportProceedsDetail");
    renderWithProviders(<CountdownScreen />);
    const dialog = await openRecordDialog();
    // Nothing is recorded yet: the answer starts as open, checked today, and the dialog says earlier answers stay in the history.
    expect(within(dialog).getByText("To change it, record a new answer; earlier answers stay in the history.")).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("tab", { name: "Bank shows open" }));
    await userEvent.type(within(dialog).getByLabelText(/^Note/), "Bank statement of today shows the bill open");
    const before = list.mock.calls.length;
    await userEvent.click(within(dialog).getByRole("button", { name: "Save the bank's view" }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    // The first answer goes out with no version (no If-Match).
    expect(put).toHaveBeenCalledWith(OPEN_BILL, { bank_status: "open", confirmed_on: today(), note: "Bank statement of today shows the bill open" }, undefined);
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(before));
    expect((await screen.findAllByText(/^Bank shows open, checked /)).length).toBeGreaterThan(0);
    expect(screen.queryByRole("dialog", { name: "Record the bank's view" })).toBeNull();
    const reopened = await openBill("4410275");
    expect(await within(reopened).findByText(/^Bank shows open, checked /)).toBeTruthy();
    expect(within(reopened).getByText("Bank statement of today shows the bill open")).toBeTruthy();
    // The detail that was open before the save was refreshed (it is read again, not served from its old cache).
    expect(detail.mock.calls.length).toBeGreaterThan(1);
  });

  it("shows the checked-on day as a calendar date, whatever the machine's zone", async () => {
    await proceedsMock.putBankConfirmation(OPEN_BILL, { bank_status: "closed", confirmed_on: "2026-12-10", note: null });
    renderWithProviders(<CountdownScreen />);
    const row = (await screen.findAllByText("4410275"))[0].closest("[role=row]") as HTMLElement;
    expect(within(row).getByText("Bank shows closed, checked 10 Dec 2026")).toBeTruthy();
    // The as-of date in the header is a calendar day too.
    const asOf = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${today()}T00:00:00Z`));
    expect(screen.getByText(`As of ${asOf}`)).toBeTruthy();
  });

  it("ac2_replace_uses_if_match", async () => {
    await proceedsMock.putBankConfirmation(OPEN_BILL, bank("open"));
    await proceedsMock.putBankConfirmation(OPEN_BILL, bank("closed", "First look"), 1); // version 2
    const put = vi.spyOn(proceedsMock, "putBankConfirmation");
    renderWithProviders(<CountdownScreen />);
    const dialog = await openRecordDialog();
    // The form starts from the recorded answer.
    await waitFor(() => expect((within(dialog).getByLabelText(/^Note/) as HTMLTextAreaElement).value).toBe("First look"));
    expect(within(dialog).getByRole("tab", { name: "Bank shows closed" }).getAttribute("aria-selected")).toBe("true");
    await userEvent.click(within(dialog).getByRole("tab", { name: "Bank shows open" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Save the bank's view" }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put).toHaveBeenCalledWith(OPEN_BILL, { bank_status: "open", confirmed_on: today(), note: "First look" }, 2);
    expect((await put.mock.results[0].value).version).toBe(3);
  });

  it("ac2_same_values_change_nothing", async () => {
    await proceedsMock.putBankConfirmation(OPEN_BILL, bank("closed", "First look"));
    const put = vi.spyOn(proceedsMock, "putBankConfirmation");
    renderWithProviders(<CountdownScreen />);
    const dialog = await openRecordDialog();
    await waitFor(() => expect((within(dialog).getByLabelText(/^Note/) as HTMLTextAreaElement).value).toBe("First look"));
    await userEvent.click(within(dialog).getByRole("button", { name: "Save the bank's view" }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect((await put.mock.results[0].value).version).toBe(1);
    expect(screen.queryByRole("dialog", { name: "Record the bank's view" })).toBeNull();
    expect((await screen.findAllByText(/^Bank shows closed, checked /)).length).toBeGreaterThan(0);
  });

  it("ac2_412_refreshes", async () => {
    await proceedsMock.putBankConfirmation(OPEN_BILL, bank("open", "Mine"));
    await proceedsMock.putBankConfirmation(OPEN_BILL, bank("closed", "Mine"), 1); // version 2
    const put = vi.spyOn(proceedsMock, "putBankConfirmation");
    renderWithProviders(<CountdownScreen />);
    const dialog = await openRecordDialog();
    await waitFor(() => expect((within(dialog).getByLabelText(/^Note/) as HTMLTextAreaElement).value).toBe("Mine"));
    // Someone else saves first.
    await proceedsMock.putBankConfirmation(OPEN_BILL, bank("open", "Theirs"), 2); // version 3
    put.mockClear();
    await userEvent.click(within(dialog).getByRole("button", { name: "Save the bank's view" }));
    expect(await within(dialog).findByText("This changed. The latest is shown, check it and save again.")).toBeTruthy();
    expect(put.mock.calls[0][2]).toBe(2);
    // The latest values are shown; saving again carries the latest version.
    await waitFor(() => expect((within(dialog).getByLabelText(/^Note/) as HTMLTextAreaElement).value).toBe("Theirs"));
    expect(within(dialog).getByRole("tab", { name: "Bank shows open" }).getAttribute("aria-selected")).toBe("true");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save the bank's view" }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    expect(put.mock.calls[1][2]).toBe(3);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Record the bank's view" })).toBeNull());
  });
});

describe("a first answer recorded meanwhile", () => {
  it("ac2_428_refreshes: saving without a version after someone else saved first shows the latest", async () => {
    const put = vi.spyOn(proceedsMock, "putBankConfirmation");
    renderWithProviders(<CountdownScreen />);
    const dialog = await openRecordDialog();
    // Someone else records the first answer while this dialog is open.
    await proceedsMock.putBankConfirmation(OPEN_BILL, bank("closed", "Theirs"));
    put.mockClear();
    await userEvent.click(within(dialog).getByRole("button", { name: "Save the bank's view" }));
    expect(await within(dialog).findByText("This changed. The latest is shown, check it and save again.")).toBeTruthy();
    expect(put.mock.calls[0][2]).toBeUndefined();
    await waitFor(() => expect((within(dialog).getByLabelText(/^Note/) as HTMLTextAreaElement).value).toBe("Theirs"));
    await userEvent.click(within(dialog).getByRole("button", { name: "Save the bank's view" }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    expect(put.mock.calls[1][2]).toBe(1);
  });
});

describe("differs", () => {
  it("ac3_differs_pill_and_filter", async () => {
    await proceedsMock.putBankConfirmation(OPEN_BILL, bank("closed"));
    const list = vi.spyOn(proceedsMock, "exportProceeds");
    renderWithProviders(<CountdownScreen />);
    const row = (await screen.findAllByText("4410275"))[0].closest("[role=row]") as HTMLElement;
    expect(within(row).getByText("Differs from our records")).toBeTruthy();
    expect(within(row).getByText(/^Bank shows closed, checked /)).toBeTruthy();
    // The other rows show nothing recorded.
    expect(screen.getAllByText("Not checked with the bank").length).toBeGreaterThan(0);
    const chip = screen.getByRole("button", { name: "Differs from the bank" });
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(chip);
    expect(replace).toHaveBeenLastCalledWith("/payments/realisation/countdown?differs=1", { scroll: false });
    await waitFor(() => expect(list.mock.calls.some(([q]) => q?.differs === true)).toBe(true));
    await waitFor(() => expect([...new Set(screen.getAllByText(/^44\d{5}$/).map((e) => e.textContent))]).toEqual(["4410275"]));
    expect(screen.getByRole("button", { name: "Differs from the bank" }).getAttribute("aria-pressed")).toBe("true");
    // The drawer shows the same pill.
    const drawer = await openBill("4410275");
    expect(within(drawer).getByText("Differs from our records")).toBeTruthy();
  });

  it("ac3_closed_but_bank_open_row_listed", async () => {
    renderWithProviders(<CountdownScreen />);
    await screen.findAllByText("4410275");
    expect(screen.queryByText("4409800")).toBeNull();
    cleanup();
    await proceedsMock.putBankConfirmation(CLOSED_BILL, bank("open"));
    renderWithProviders(<CountdownScreen />);
    const row = (await screen.findAllByText("4409800"))[0].closest("[role=row]") as HTMLElement;
    expect(within(row).getByText("Differs from our records")).toBeTruthy();
    expect(within(row).getByText("We show this closed; the bank still shows it open.")).toBeTruthy();
    // No days-left countdown on a closed bill, and no request to draft.
    expect(within(row).queryByText(/days (left|overdue)/)).toBeNull();
    const drawer = await openBill("4409800");
    expect(within(drawer).queryByRole("button", { name: /^Draft/ })).toBeNull();
    expect(within(drawer).getByText("We show this closed; the bank still shows it open.")).toBeTruthy();
  });
});

describe("errors and permissions", () => {
  it("ac4_errors_and_permissions", async () => {
    const put = vi.spyOn(proceedsMock, "putBankConfirmation");
    renderWithProviders(<CountdownScreen />);
    const dialog = await openRecordDialog();
    // A date in the future is refused on the field, before anything is sent.
    const date = within(dialog).getByLabelText(/^Checked on/);
    await userEvent.clear(date);
    await userEvent.type(date, "+3{Enter}");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save the bank's view" }));
    expect(await within(dialog).findByText("The date can't be in the future.")).toBeTruthy();
    expect(put).not.toHaveBeenCalled();
    // The same sentence when the server refuses the date (422 bank_confirmation_date).
    await userEvent.clear(date);
    await userEvent.type(date, "today{Enter}");
    put.mockRejectedValueOnce(mockError(422, "The date can't be in the future.", { code: "bank_confirmation_date" }, "Unprocessable"));
    await userEvent.click(within(dialog).getByRole("button", { name: "Save the bank's view" }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(await within(dialog).findByText("The date can't be in the future.")).toBeTruthy();
    // 404 shipping_bill_not_found closes the dialog with the unavailable sentence.
    put.mockRejectedValueOnce(mockError(404, "Shipping bill was not found", { code: "shipping_bill_not_found" }, "Not found"));
    await userEvent.click(within(dialog).getByRole("button", { name: "Save the bank's view" }));
    expect(await screen.findByText("This record is no longer available.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Record the bank's view" })).toBeNull());
  });

  it("ac4_read_only_member_has_no_action", async () => {
    await proceedsMock.putBankConfirmation(OPEN_BILL, bank("closed", "Seen at the bank"));
    setCurrentDemo("demo_admin");
    renderWithProviders(<CountdownScreen />);
    const drawer = await openBill("4410275");
    expect(within(drawer).queryByRole("button", { name: "Record the bank's view" })).toBeNull();
    // The answer is still read-only visible, as plain text.
    expect(within(drawer).getByText(/^Bank shows closed, checked /)).toBeTruthy();
    expect(within(drawer).getByText("Seen at the bank")).toBeTruthy();
  });
});
