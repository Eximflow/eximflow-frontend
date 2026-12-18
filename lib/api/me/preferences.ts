"use client";

import { useCallback, useSyncExternalStore } from "react";
import { useLocale, useSetLocale } from "@/lib/i18n/provider";
import type { Locale } from "@/lib/i18n/config";
import { getLocaleContext, setLocaleContext } from "@/lib/locale-context";
import { getFirstDayOfWeek, getFiscalYearStartMonth, localeFirstDayOfWeek } from "@/lib/format";
import { useTheme } from "@/lib/theme/provider";
import { readCookie, writeCookie, type Density, type ThemePreference } from "@/lib/theme/config";

/** Cookie for the person's own first day of the week ("1" Monday, "6" Saturday, "7" Sunday; absent = workspace's). */
export const WEEK_START_COOKIE = "ef_week_start";
export const WEEK_START_CHOICES = [1, 6, 7] as const;

/** The person's own week start from this browser, or null to follow the workspace's locale. */
export function readWeekStart(): number | null {
  const v = Number(readCookie(WEEK_START_COOKIE));
  return (WEEK_START_CHOICES as readonly number[]).includes(v) ? v : null;
}

const weekListeners = new Set<() => void>();
const subscribeWeek = (fn: () => void) => {
  weekListeners.add(fn);
  return () => weekListeners.delete(fn);
};
import { useMe, useUpdateMe } from "./index";

export interface Preferences {
  theme: ThemePreference;
  density: Density;
  /** UI language. */
  locale: Locale;
  /** The person's own zone, else the workspace's. */
  timeZone: string;
  workspaceTimeZone: string;
  /** BCP 47 tag numbers and dates use (the workspace's). */
  formatLocale: string;
  baseCurrency: string;
  /** The person's own first day of week (ISO 1/6/7), or null to follow the workspace. */
  weekStart: number | null;
  /** The week start in effect (own choice, else the workspace locale's). */
  firstDayOfWeek: number;
  /** The workspace's week start, from its locale. */
  workspaceFirstDayOfWeek: number;
  /** Month the workspace's fiscal year starts in. */
  fiscalYearStartMonth: number;
}

/**
 * Everything "how should this look for me" in one place (Settings › Profile, the user menu).
 * Theme and density live in this browser (cookies); language and time zone also save to the profile (/me).
 */
export function usePreferences() {
  const { theme, density, setTheme, setDensity } = useTheme();
  const locale = useLocale();
  const setLocaleCookie = useSetLocale();
  const me = useMe();
  const update = useUpdateMe();
  const ctx = getLocaleContext();
  const weekStart = useSyncExternalStore(subscribeWeek, readWeekStart, () => null);
  const formatLocale = me.data?.tenant.locale || ctx.formatLocale;
  const prefs: Preferences = {
    theme,
    density,
    locale,
    timeZone: me.data?.timezone || me.data?.tenant.timezone || ctx.timeZone,
    workspaceTimeZone: me.data?.tenant.timezone || ctx.workspaceTimeZone || ctx.timeZone,
    formatLocale: me.data?.tenant.locale || ctx.formatLocale,
    baseCurrency: me.data?.tenant.base_currency || ctx.baseCurrency || "USD",
    weekStart,
    firstDayOfWeek: weekStart ?? (me.data ? localeFirstDayOfWeek(formatLocale) : getFirstDayOfWeek()),
    workspaceFirstDayOfWeek: localeFirstDayOfWeek(formatLocale),
    fiscalYearStartMonth: me.data?.tenant.fiscal_year_start_month ?? getFiscalYearStartMonth(),
  };
  const setLocale = useCallback(
    (l: Locale, onError?: (err: Error) => void) => {
      if (l.includes("-X")) return setLocaleCookie(l);
      update.mutate({ body: { language: l } }, { onSuccess: () => setLocaleCookie(l), onError });
    },
    [setLocaleCookie, update],
  );
  const setTimeZone = useCallback(
    (tz: string | null, callbacks?: { onSuccess: () => void; onError: (err: Error) => void }) =>
      update.mutate({ body: { timezone: tz } }, callbacks),
    [update],
  );
  const setWeekStart = useCallback((day: number | null) => {
    if (day === null) document.cookie = `${WEEK_START_COOKIE}=; path=/; max-age=0; SameSite=Lax`;
    else writeCookie(WEEK_START_COOKIE, String(day));
    setLocaleContext({ firstDayOfWeek: day ?? undefined });
    weekListeners.forEach((fn) => fn());
  }, []);
  return { prefs, setTheme, setDensity, setLocale, setTimeZone, setWeekStart, saving: update.isPending };
}
