import { defineMockOp } from "@/lib/api/core/ops";
import { addDays, weekdayOf, yearOfDay } from "./logic";
import { act, audit, invalidField, mockTable, mockUuid, notFound, nowIso, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import { DEFAULT_WEEKEND, LIBRARY_HOLIDAYS, WEEKENDS } from "./fixtures";
import type { HolidayItem, HolidayOverrideItem } from "./logic";

interface OverrideRow {
  id: string;
  country: string;
  subdivision: string | null;
  day: string;
  kind: "add" | "remove";
  reason: string;
  archived_at: string | null;
  created_at: string;
}

export const holidayOverridesTable = mockTable<OverrideRow>(() => [], "Holiday override");

const iso2 = (c: string) => c.trim().toUpperCase();
const liveOverrides = (country: string) => holidayOverridesTable.all().filter((o) => o.country === country && !o.archived_at);

function libraryOn(country: string, day: string): string | undefined {
  return LIBRARY_HOLIDAYS[country]?.[day.slice(5)];
}

/** The same rule the backend applies: a weekend, or a library holiday the workspace hasn't removed, or one it added. */
function isHoliday(country: string, day: string): boolean {
  const overrides = liveOverrides(country).filter((o) => o.day === day);
  if (overrides.some((o) => o.kind === "add")) return true;
  if (overrides.some((o) => o.kind === "remove")) return false;
  return !!libraryOn(country, day);
}

function isWorkingDay(country: string, day: string): boolean {
  return !(WEEKENDS[country] ?? DEFAULT_WEEKEND).includes(weekdayOf(day)) && !isHoliday(country, day);
}

export function registerHolidayMockOps(): void {
  defineMockOp("list_calendar_holidays", async ({ query }) => {
    requirePermission("trade:read");
    const country = iso2(query!.country);
    const year = query!.year;
    const known = !!LIBRARY_HOLIDAYS[country];
    const overrides = liveOverrides(country).filter((o) => yearOfDay(o.day) === year);
    // A library holiday the workspace works through stays listed with its library name, `kind` remove and the override id.
    const library: HolidayItem[] = Object.entries(LIBRARY_HOLIDAYS[country] ?? {}).map(([md, name]) => {
      const day = `${year}-${md}`;
      const gone = overrides.find((o) => o.kind === "remove" && o.day === day);
      return gone ? { day, name, source: "workspace" as const, kind: "remove" as const, override_id: gone.id } : { day, name, source: "library" as const, kind: null, override_id: null };
    });
    const added: HolidayItem[] = overrides.filter((o) => o.kind === "add").map((o) => ({ day: o.day, name: o.reason, source: "workspace" as const, kind: "add" as const, override_id: o.id }));
    const items = [...library, ...added].sort((a, b) => a.day.localeCompare(b.day));
    const list: HolidayOverrideItem[] = overrides.map((o) => ({ override_id: o.id, day: o.day, kind: o.kind, reason: o.reason, subdivision: o.subdivision, effective: o.kind === "add" ? !libraryOn(country, o.day) : !!libraryOn(country, o.day) }));
    return respond({ country, year, calendar_known: known, items, overrides: list });
  });
  defineMockOp("add_calendar_holiday_override", ({ body }) =>
    act(() => {
      requirePermission("settings:manage");
      const country = iso2(body!.country);
      if (!body!.reason?.trim()) throw invalidField("reason", "Say why: this is kept in the audit log.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(body!.day)) throw invalidField("day", "Choose a date.");
      const sub = body!.subdivision ?? null;
      if (liveOverrides(country).some((o) => o.day === body!.day && o.subdivision === sub)) throw problem(409, "This day already has a change for your workspace. Undo it first.", { code: "holiday_override_exists" });
      const row: OverrideRow = { id: mockUuid(), country, subdivision: body!.subdivision ?? null, day: body!.day, kind: body!.kind, reason: body!.reason.trim(), archived_at: null, created_at: nowIso() };
      holidayOverridesTable.append(row);
      audit({ subject_type: "holiday_override", subject_id: row.id, action: "create", summary: `${row.kind === "add" ? "Added" : "Removed"} holiday ${row.day} (${country})` });
      return { id: row.id, country, subdivision: row.subdivision, day: row.day, kind: row.kind, reason: row.reason, archived_at: null, created_at: row.created_at, updated_at: row.created_at };
    }),
  );
  defineMockOp("archive_calendar_holiday_override", ({ path }) =>
    act(() => {
      requirePermission("settings:manage");
      const row = holidayOverridesTable.find(path!.override_id);
      if (row.archived_at) throw notFound("Holiday override");
      holidayOverridesTable.put({ ...row, archived_at: nowIso() });
      audit({ subject_type: "holiday_override", subject_id: row.id, action: "delete", summary: `Undid holiday override ${row.day} (${row.country})` });
      return undefined;
    }),
  );
  defineMockOp("calendar_business_days", async ({ query }) => {
    requirePermission("trade:read");
    const country = iso2(query!.country);
    const from = query!.from;
    const days = query!.days;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) throw invalidField("from", "Choose a start date.");
    if (!Number.isInteger(days) || days < 0 || days > 3660) throw invalidField("days", "Enter a whole number of days from 0 to 3660.");
    let day = from;
    // 0 days rolls forward to the next business day.
    while (!isWorkingDay(country, day)) day = addDays(day, 1);
    let left = days;
    while (left > 0) {
      day = addDays(day, 1);
      if (isWorkingDay(country, day)) left -= 1;
    }
    return respond({ date: day, calendar_known: !!LIBRARY_HOLIDAYS[country] });
  });
}

registerHolidayMockOps();
