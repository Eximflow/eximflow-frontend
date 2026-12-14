import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { problem, resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { entitiesTable } from "@/lib/api/entities/mock";
import { holidayOverridesTable } from "@/lib/api/holidays/mock";
import { dayKey } from "@/lib/dates";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(""), usePathname: () => "/settings/holidays" }));

const { HolidaysScreen } = await import("../holidays-screen");

const YEAR = Number(dayKey(Date.now()).slice(0, 4));

function renderScreen() {
  return render(
    <Providers>
      <HolidaysScreen />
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

const holidayRowDays = () => [...document.querySelectorAll("li[data-day]")].map((el) => el.getAttribute("data-day"));
const list = async () => within(await screen.findByRole("list", { name: "Holidays" }));

describe("SET-21 business days and holidays (#35)", () => {
  it("ac3_lists_library_holidays_for_the_home_country_and_year", async () => {
    renderScreen();
    const holidays = await list();
    expect(holidays.getByText("Republic Day")).toBeTruthy();
    expect(holidays.getAllByText("Library").length).toBe(4);
    expect(screen.getByText(`Holidays in India, ${YEAR}`)).toBeTruthy();
  });

  it("ac3_adding_an_override_needs_a_reason_and_appears_as_your_workspace", async () => {
    const user = userEvent.setup();
    renderScreen();
    await list();
    await user.click(screen.getByRole("button", { name: "Add a holiday" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByRole("textbox", { name: /Date/ }), `10 Mar ${YEAR}`);
    await user.tab();
    await user.click(dialog.getByRole("button", { name: "Add holiday" }));
    // No reason yet: nothing is saved and the field says why.
    expect(await dialog.findByText("Enter a reason: it is kept in the audit log.")).toBeTruthy();
    expect(holidayOverridesTable.all()).toHaveLength(0);
    await user.type(dialog.getByRole("textbox", { name: /Name and reason/ }), "Eid al-Fitr (announced)");
    await user.click(dialog.getByRole("button", { name: "Add holiday" }));
    await waitFor(() => expect(holidayOverridesTable.all()).toHaveLength(1));
    expect(holidayOverridesTable.all()[0]).toMatchObject({ country: "IN", day: `${YEAR}-03-10`, kind: "add", reason: "Eid al-Fitr (announced)" });
    const row = (await screen.findByText("Eid al-Fitr (announced)")).closest("li") as HTMLElement;
    expect(row.getAttribute("data-day")).toBe(`${YEAR}-03-10`);
    expect(within(row).getByText("Your workspace")).toBeTruthy();
    // The calendar day is shown as written, not shifted by a time zone: the 10th stays the 10th.
    expect(within(row).getByText(/10 Mar/)).toBeTruthy();
  });

  it("ac3_removing_a_library_holiday_needs_a_reason_and_archiving_the_override_restores_it", async () => {
    const user = userEvent.setup();
    renderScreen();
    const holidays = await list();
    await user.click(holidays.getByRole("button", { name: /Remove Independence Day/ }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("button", { name: "Remove from calendar" }));
    expect(await dialog.findByText("Enter a reason: it is kept in the audit log.")).toBeTruthy();
    await user.type(dialog.getByRole("textbox", { name: /Reason/ }), "Port works this day");
    await user.click(dialog.getByRole("button", { name: "Remove from calendar" }));
    // The removed holiday stays listed under its library name, with the reason.
    const removedRow = (await screen.findByText("Reason: Port works this day")).closest("li") as HTMLElement;
    expect(within(removedRow).getByText("Independence Day")).toBeTruthy();
    expect(within(removedRow).getByText("Removed by your workspace")).toBeTruthy();

    await user.click(within(removedRow).getByRole("button", { name: /Restore/ }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Restore holiday" }));
    await waitFor(() => expect(screen.queryByText("Removed by your workspace")).toBeNull());
    expect(screen.getByText("Independence Day")).toBeTruthy();
    expect(holidayOverridesTable.all().every((o) => o.archived_at)).toBe(true);
  });

  it("ac3_a_second_change_for_the_same_day_says_so", async () => {
    const user = userEvent.setup();
    holidayOverridesTable.append({ id: "22222222-2222-4222-8222-222222222222", country: "IN", subdivision: null, day: `${YEAR}-03-10`, kind: "add", reason: "Eid", archived_at: null, created_at: new Date().toISOString() });
    renderScreen();
    await list();
    await user.click(screen.getByRole("button", { name: "Add a holiday" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByRole("textbox", { name: /Date/ }), `10 Mar ${YEAR}`);
    await user.tab();
    await user.type(dialog.getByRole("textbox", { name: /Name and reason/ }), "Again");
    await user.click(dialog.getByRole("button", { name: "Add holiday" }));
    expect(await dialog.findByText("Your workspace already has a change for this day. Undo it first.")).toBeTruthy();
    expect(holidayOverridesTable.all()).toHaveLength(1);
  });

  it("ac3_undoing_an_added_holiday_archives_it", async () => {
    const user = userEvent.setup();
    holidayOverridesTable.append({ id: "11111111-1111-4111-8111-111111111111", country: "IN", subdivision: null, day: `${YEAR}-03-10`, kind: "add", reason: "Eid al-Fitr (announced)", archived_at: null, created_at: new Date().toISOString() });
    renderScreen();
    const row = (await screen.findByText("Eid al-Fitr (announced)")).closest("li") as HTMLElement;
    await user.click(within(row).getByRole("button", { name: /Undo the change/ }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Undo change" }));
    await waitFor(() => expect(screen.queryByText("Eid al-Fitr (announced)")).toBeNull());
    expect(holidayOverridesTable.all()[0].archived_at).toBeTruthy();
  });

  it("ac4_the_calculator_shows_the_date_the_api_returns", async () => {
    const user = userEvent.setup();
    renderScreen();
    await list();
    const calc = within(screen.getByRole("button", { name: "Calculate" }).closest("form") as HTMLElement);
    const from = calc.getByRole("textbox", { name: /From/ });
    await user.clear(from);
    // Friday 20 Mar 2026 + 3 business days = Wednesday 25 Mar 2026 (weekend skipped).
    await user.type(from, "20 Mar 2026");
    await user.tab();
    const days = calc.getByRole("textbox", { name: /Business days/ });
    await user.clear(days);
    await user.type(days, "3");
    await user.click(calc.getByRole("button", { name: "Calculate" }));
    const result = await screen.findByTestId("business-days-result");
    // The weekday separator differs between ICU versions ("Wed, 25 Mar, 2026" / "Wed 25 Mar 2026").
    expect(result.textContent).toMatch(/^3 business days after 20 Mar 2026 is Wed,? 25 Mar,? 2026$/);
  });

  it("blocks stale calculations after an invalid date until corrected", async () => {
    const user = userEvent.setup();
    renderScreen();
    await list();
    const go = screen.getByRole("button", { name: "Calculate" });
    const from = within(go.closest("form")!).getByRole("textbox", { name: /From/ });
    await user.click(go);
    await screen.findByTestId("business-days-result");
    await user.clear(from);
    await user.type(from, "not a date");
    await user.tab();
    expect(from).toHaveAttribute("aria-invalid", "true");
    expect(go).toBeDisabled();
    expect(screen.queryByTestId("business-days-result")).toBeNull();
    await user.clear(from);
    await user.type(from, "20 Mar 2026");
    await user.tab();
    await user.click(go);
    expect(await screen.findByTestId("business-days-result")).toHaveTextContent("20 Mar 2026");
  });

  it("ac5_viewer_sees_holidays_read_only", async () => {
    setCurrentDemo("demo_viewer");
    renderScreen();
    const holidays = await list();
    expect(holidays.getByText("Republic Day")).toBeTruthy();
    expect(screen.getByText("Owners and admins change holidays.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a holiday" })).toBeNull();
    expect(holidays.queryByRole("button")).toBeNull();
  });

  it("ac3_country_and_year_pickers_change_the_list_and_countries_without_a_calendar_say_so", async () => {
    const user = userEvent.setup();
    renderScreen();
    await list();
    // Hong Kong is one of the workspace's entities' countries.
    await user.click(screen.getByRole("combobox", { name: "Country" }));
    await user.click(await screen.findByRole("option", { name: /Hong Kong/ }));
    expect(await screen.findByText("HKSAR Establishment Day")).toBeTruthy();
    expect(screen.queryByText("Republic Day")).toBeNull();
    await user.click(screen.getByRole("combobox", { name: "Year" }));
    await user.click(await screen.findByRole("option", { name: String(YEAR + 1) }));
    expect(await screen.findByText(`Holidays in Hong Kong SAR China, ${YEAR + 1}`)).toBeTruthy();
    expect(holidayRowDays()).toContain(`${YEAR + 1}-07-01`);
  });

  it("ac5_a_country_without_a_calendar_has_a_note_and_the_calculator_counts_weekends_only", async () => {
    const user = userEvent.setup();
    entitiesTable.insert({ ...entitiesTable.all()[0], id: "99999999-0000-4000-8000-000000000001", code: "SYN-BR", country: "BR", pack: "BR", is_default: false });
    renderScreen();
    await list();
    await user.click(screen.getByRole("combobox", { name: "Country" }));
    await user.click(await screen.findByRole("option", { name: /Brazil/ }));
    expect(await screen.findByText("No holiday calendar for Brazil yet")).toBeTruthy();
    expect(await screen.findByText("No holidays listed")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Calculate" }));
    expect(await screen.findByText("No holiday calendar for this country, so only Saturdays and Sundays were skipped.")).toBeTruthy();
  });

  it("ac5_error_state", async () => {
    vi.spyOn(holidayOverridesTable, "all").mockImplementation(() => {
      throw problem(500, "Something broke.");
    });
    renderScreen();
    expect(await screen.findByRole("alert", undefined, { timeout: 8000 })).toBeTruthy();
  });

  it("ac5_no_access_names_the_permission", async () => {
    vi.spyOn(holidayOverridesTable, "all").mockImplementation(() => {
      throw problem(403, "Your role cannot do this.", { code: "forbidden", details: { permission: "tenant:read" } });
    });
    renderScreen();
    expect(await screen.findByText("You don't have access to this", undefined, { timeout: 8000 })).toBeTruthy();
  });
});
