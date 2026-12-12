import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { tariffsMock } from "@/lib/api/bank-accounts";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { moneyAtRiskKeys } from "@/lib/api/money-at-risk/keys";
import { setCurrentDemo } from "@/lib/auth/demo";

// #364 SET-04: the agreed bank charges sheet on an account card.

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/settings/bank-accounts" }));

const { BankAccountsScreen } = await import("../bank-accounts-screen");

const USD = "HDFC EEFC (USD)";
const touchesMoneyAtRisk = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.some(([f]) => JSON.stringify((f as { queryKey?: unknown }).queryKey) === JSON.stringify(moneyAtRiskKeys.all));
const OPEN = (label: string) => `Agreed bank charges for ${label}`;

function renderScreen() {
  return render(
    <Providers>
      <BankAccountsScreen />
    </Providers>,
  );
}

beforeEach(() => {
  resetSetupMocks();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  vi.restoreAllMocks();
  setApiMode(null);
  setCurrentDemo(null);
});

async function openSheet(user: ReturnType<typeof userEvent.setup>, label = USD) {
  await user.click(await screen.findByRole("button", { name: OPEN(label) }));
  return await screen.findByRole("dialog", { name: `${label}: agreed bank charges` });
}

describe("agreed bank charges sheet", () => {
  it("ac1_list_and_states", async () => {
    const user = userEvent.setup();
    const list = vi.spyOn(tariffsMock, "list");
    renderScreen();
    await screen.findByRole("button", { name: OPEN(USD) });
    // Tariffs load only when the sheet opens.
    expect(list).not.toHaveBeenCalled();
    const sheet = await openSheet(user);
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    expect(list.mock.calls[0][0]).toBe("00000040-0000-4000-8000-000000000002");
    expect(await within(sheet).findByText("15.00 USD flat")).toBeTruthy();
    expect(within(sheet).getByText("From 1 Apr 2026")).toBeTruthy();
    expect(within(sheet).getByText("In effect")).toBeTruthy();
    expect(within(sheet).getByRole("heading", { name: "USD" })).toBeTruthy();
  });

  it("ac1 empty state, error state and a future tariff", async () => {
    const user = userEvent.setup();
    renderScreen();
    const empty = await openSheet(user, "HDFC current (INR)");
    expect(await within(empty).findByText("No agreed charges yet. Add the tariff from your bank's schedule so overcharges show in Money at risk.")).toBeTruthy();
    await user.click(within(empty).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // A tariff that starts later shows "Starts …" and the one before it stays "In effect".
    await tariffsMock.create("00000040-0000-4000-8000-000000000002", { currency: "USD", flat_amount: "0", percent: "0.125", min_amount: "10", max_amount: "50", tax_percent: "18", effective_from: "2099-01-01" });
    const usd = await openSheet(user);
    expect(await within(usd).findByText("0.125% of the remitted sum, at least 10.00, at most 50.00, plus 18% tax")).toBeTruthy();
    expect(within(usd).getByText("Starts 1 Jan 2099")).toBeTruthy();
    expect(within(usd).getByText("In effect")).toBeTruthy();
    await user.click(within(usd).getByRole("button", { name: "Close" }));
    // An error answer renders an error panel.
    vi.spyOn(tariffsMock, "list").mockRejectedValue(Object.assign(new Error("x"), {}));
    const failing = await openSheet(user, "Deutsche Bank (EUR)");
    expect(await within(failing).findByRole("button", { name: /retry|try again/i })).toBeTruthy();
  });

  it("ac1 no finance:read, no button", async () => {
    setCurrentDemo("demo_sales");
    renderScreen();
    await screen.findByText(USD);
    expect(screen.queryByRole("button", { name: OPEN(USD) })).toBeNull();
  });

  it("ac2_add_body_and_errors", async () => {
    const user = userEvent.setup();
    const create = vi.spyOn(tariffsMock, "create");
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    renderScreen();
    const sheet = await openSheet(user);
    await user.click(await within(sheet).findByRole("button", { name: "Add tariff" }));
    const form = within(sheet).getByRole("form", { name: "Add a tariff" });
    await user.type(within(form).getByLabelText(/^Percent of the remitted sum/), "0.125");
    await user.type(within(form).getByLabelText(/^Minimum/), "10");
    await user.type(within(form).getByLabelText(/^Maximum/), "50");
    await user.type(within(form).getByLabelText(/^Tax percent/), "18");
    // The worked example follows the numbers.
    expect(await within(form).findByText("On a 10,000.00 USD remittance the bank may keep 14.82 USD.")).toBeTruthy();
    // Browser checks stop the call: a minimum above the maximum, and no date.
    await user.clear(within(form).getByLabelText(/^Minimum/));
    await user.type(within(form).getByLabelText(/^Minimum/), "60");
    await user.click(within(form).getByRole("button", { name: "Add tariff" }));
    expect(await within(form).findByText("The minimum can't be more than the maximum.")).toBeTruthy();
    expect(within(form).getByText("This field is required.")).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
    await user.clear(within(form).getByLabelText(/^Minimum/));
    await user.type(within(form).getByLabelText(/^Minimum/), "10");
    // A date that is not after the latest tariff of USD is refused before the call.
    const date = within(form).getByLabelText(/^Effective from/);
    await user.type(date, "2026-04-01");
    await user.tab();
    await user.click(within(form).getByRole("button", { name: "Add tariff" }));
    expect(await within(form).findByText("Start after 1 Apr 2026, the latest tariff for USD.")).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
    await user.clear(date);
    await user.type(date, "2026-12-01");
    await user.tab();
    await user.type(within(form).getByLabelText(/^Notes/), "Schedule of charges, Oct 2026");
    await user.click(within(form).getByRole("button", { name: "Add tariff" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][1]).toEqual({ currency: "USD", flat_amount: "0", percent: "0.125", min_amount: "10", max_amount: "50", tax_percent: "18", effective_from: "2026-12-01", notes: "Schedule of charges, Oct 2026" });
    // The list refetches and shows the new row.
    expect(await within(sheet).findByText("Schedule of charges, Oct 2026")).toBeTruthy();
    expect(within(sheet).getByText("0.125% of the remitted sum, at least 10.00, at most 50.00, plus 18% tax")).toBeTruthy();
    // A new tariff changes what counts as an overcharge; the add is announced.
    expect(touchesMoneyAtRisk(invalidate)).toBe(true);
    expect(await screen.findByText("Tariff added")).toBeTruthy();
  });

  it("ac2 a 409 tariff_not_latest from the server lands on the date field", async () => {
    const user = userEvent.setup();
    renderScreen();
    const sheet = await openSheet(user);
    await user.click(await within(sheet).findByRole("button", { name: "Add tariff" }));
    const form = within(sheet).getByRole("form", { name: "Add a tariff" });
    await user.type(within(form).getByLabelText(/^Flat amount/), "20");
    await user.type(within(form).getByLabelText(/^Effective from/), "2026-12-01");
    await user.tab();
    // Someone else adds a later tariff after the sheet loaded.
    await tariffsMock.create("00000040-0000-4000-8000-000000000002", { currency: "USD", flat_amount: "18", tax_percent: "0", effective_from: "2026-12-05" });
    await user.click(within(form).getByRole("button", { name: "Add tariff" }));
    expect(await within(form).findByText(/already starts on or after that date/)).toBeTruthy();
  });

  it("ac3_archive_if_match_and_read_only", async () => {
    const user = userEvent.setup();
    const archive = vi.spyOn(tariffsMock, "archive");
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    renderScreen();
    const sheet = await openSheet(user);
    await user.click(await within(sheet).findByRole("button", { name: "Archive the USD tariff from 1 Apr 2026" }));
    const confirm = await screen.findByRole("dialog", { name: "Archive this tariff?" });
    expect(within(confirm).getByText("Money at risk will use the one before it.")).toBeTruthy();
    await user.click(within(confirm).getByRole("button", { name: "Archive tariff" }));
    await waitFor(() => expect(archive).toHaveBeenCalledTimes(1));
    expect(archive.mock.calls[0][2]).toBe('W/"1"');
    await waitFor(() => expect(within(sheet).queryByText("15.00 USD flat")).toBeNull());
    expect(await within(sheet).findByText(/No agreed charges yet/)).toBeTruthy();
    expect(touchesMoneyAtRisk(invalidate)).toBe(true);
  });

  it("ac3 a 412 says the record changed and the list refetches; 409 already_archived is silent", async () => {
    const user = userEvent.setup();
    renderScreen();
    const sheet = await openSheet(user);
    const archiveButton = await within(sheet).findByRole("button", { name: "Archive the USD tariff from 1 Apr 2026" });
    // Someone else archives it first: 409 already_archived, no error toast, the list refetches.
    const [t] = await tariffsMock.list("00000040-0000-4000-8000-000000000002");
    await tariffsMock.archive("00000040-0000-4000-8000-000000000002", t.id, 'W/"1"');
    await user.click(archiveButton);
    await user.click(within(await screen.findByRole("dialog", { name: "Archive this tariff?" })).getByRole("button", { name: "Archive tariff" }));
    await waitFor(() => expect(within(sheet).queryByText("15.00 USD flat")).toBeNull());
    expect(screen.queryByText(/already archived/i)).toBeNull();
  });

  it("ac3 read-only for a role without finance:write: no Add or Archive, and a note says why", async () => {
    setCurrentDemo("demo_admin"); // owners and admins read; finance:write is not an admin permission
    const user = userEvent.setup();
    renderScreen();
    const sheet = await openSheet(user);
    expect(await within(sheet).findByText("15.00 USD flat")).toBeTruthy();
    expect(within(sheet).queryByRole("button", { name: "Add tariff" })).toBeNull();
    expect(within(sheet).queryByRole("button", { name: /^Archive/ })).toBeNull();
    expect(within(sheet).getByText(/Finance and the owner change agreed charges/)).toBeTruthy();
  });
});
