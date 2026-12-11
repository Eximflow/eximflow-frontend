"use client";

import { useOp, useOpMutation } from "@/lib/api/core/hooks";
import "./mock";

export function useHolidays(country: string | null | undefined, year: number) {
  return useOp("list_calendar_holidays", { query: { country: country ?? "", year } }, { enabled: !!country });
}

/** `from` is a calendar date (YYYY-MM-DD); the query only runs once the form was submitted. */
export function useBusinessDays(params: { country: string; from: string; days: number } | null) {
  return useOp("calendar_business_days", { query: params ?? { country: "", from: "", days: 0 } }, { enabled: !!params });
}

export const useAddHolidayOverride = () => useOpMutation("add_calendar_holiday_override", { invalidate: [["calendar"]] });
export const useArchiveHolidayOverride = () => useOpMutation("archive_calendar_holiday_override", { invalidate: [["calendar"]] });
