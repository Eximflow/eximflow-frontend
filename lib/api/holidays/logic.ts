/** SET-21 business days and holidays: the library calendar plus the workspace's own add/remove overrides. */
import type { Schema } from "@/lib/api/core/typed";
import { addDays } from "@/lib/dates";

export type HolidayList = Schema<"HolidayList">;
export type HolidayItem = Schema<"HolidayItem">;
export type HolidayOverrideItem = Schema<"HolidayOverrideItem">;
export type HolidayOverrideCreate = Schema<"HolidayOverrideCreate">;
export type BusinessDay = Schema<"BusinessDay">;

/** One line of the year's list: a holiday in force, or a library holiday the workspace removed. */
export interface HolidayRow {
  key: string;
  day: string;
  name: string;
  source: "library" | "workspace";
  /** "remove" = a library holiday this workspace works through. */
  kind: "add" | "remove" | null;
  override_id: string | null;
}

/**
 * The rows to show: every holiday in force (library and workspace additions), plus the workspace's removals, in day
 * order. A removal appears once even when the API lists it both as an item and as an override.
 */
export function holidayRows(list: Pick<HolidayList, "items" | "overrides">): HolidayRow[] {
  const rows: HolidayRow[] = list.items.map((i) => ({ key: i.override_id ?? `${i.source}:${i.day}:${i.name}`, day: i.day, name: i.name, source: i.source, kind: i.kind, override_id: i.override_id }));
  const seen = new Set(rows.map((r) => r.override_id).filter(Boolean));
  for (const o of list.overrides) {
    if (o.kind !== "remove" || seen.has(o.override_id)) continue;
    rows.push({ key: o.override_id, day: o.day, name: o.reason, source: "workspace", kind: "remove", override_id: o.override_id });
  }
  return rows.sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name));
}

/** The reason a person gave for an override, by id (the list row only carries the holiday's name). */
export function reasonFor(list: Pick<HolidayList, "overrides">, override_id: string | null): string | null {
  return list.overrides.find((o) => o.override_id === override_id)?.reason ?? null;
}

export interface OverrideDraft {
  day: string | null;
  reason: string;
}

/** Field errors for the add/remove dialogs: a day inside the year shown, and a reason. Keys are catalogue keys. */
export function validateOverride(draft: OverrideDraft, year: number): Partial<Record<"day" | "reason", "dayRequired" | "dayYear" | "reasonRequired">> {
  const errors: Partial<Record<"day" | "reason", "dayRequired" | "dayYear" | "reasonRequired">> = {};
  if (!draft.day) errors.day = "dayRequired";
  else if (!draft.day.startsWith(`${year}-`)) errors.day = "dayYear";
  if (!draft.reason.trim()) errors.reason = "reasonRequired";
  return errors;
}

/** Years offered in the picker: last year to two years ahead of `year` (calendar numbers, no Date). */
export function yearOptions(current: number): number[] {
  return [current - 1, current, current + 1, current + 2];
}

export function yearOfDay(day: string): number {
  return Number(day.slice(0, 4));
}

/** "Wed" style weekday of a calendar day, computed in UTC so no time zone shifts it. */
export function weekdayOf(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

/** Calendar-day arithmetic stays string-in, string-out (see lib/dates). */
export { addDays };
