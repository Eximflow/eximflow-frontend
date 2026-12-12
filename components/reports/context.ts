"use client";

/**
 * Shared helpers for the reports screens (group O): the `reports` translator with a loose variant for keys built
 * from server data (column keys, status codes), the workspace facts reports depend on (zone, fiscal year, base
 * currency, home pack) and label lookups that follow the home pack's words.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useMe } from "@/lib/api/me";
import { getLocaleContext } from "@/lib/locale-context";
import { useT } from "@/lib/i18n";
import { packCodeFor, packTerm } from "@/lib/packs";
import type { Tone } from "@/lib/api/core/types";
import type {
  GroupOption,
  ReportColumn,
  ReportFilterDef,
  ReportKey,
} from "@/lib/api/reports";

type Values = Record<
  string,
  string | number | boolean | Date | null | undefined
>;
export type LooseT = (key: string, values?: Values) => string;

/** `t` (typed keys) plus `tl` for keys built at runtime and `has` to test them. */
export function useReportsT() {
  const t = useT("reports");
  const loose = t as unknown as {
    (k: string, v?: Values): string;
    has: (k: string) => boolean;
  };
  const has = useCallback((k: string) => loose.has(k), [loose]);
  const tl = useCallback<LooseT>((k, v) => loose(k, v), [loose]);
  return { t, tl, has };
}

export interface ReportWorkspace {
  timeZone: string;
  fiscalStartMonth: number;
  baseCurrency: string | null;
  homePack: string;
  country: string | null;
  userId: string | null;
  permissions: readonly string[];
  ready: boolean;
}

/** The signed-in person's workspace as reports need it (from /me; the catalogue's base/home pack win when given). */
export function useReportWorkspace(): ReportWorkspace {
  const me = useMe();
  const tenant = me.data?.tenant;
  return useMemo(
    () => ({
      timeZone: tenant?.timezone ?? getLocaleContext().timeZone ?? "UTC",
      fiscalStartMonth: tenant?.fiscal_year_start_month ?? 1,
      baseCurrency: tenant?.base_currency ?? null,
      homePack: packCodeFor(tenant?.country),
      country: tenant?.country ?? null,
      userId: me.data?.user_id ?? null,
      permissions: me.data?.permissions ?? [],
      ready: !!me.data,
    }),
    [tenant, me.data],
  );
}

/** Which catalogue section labels a status-like code in a column or filter. */
function codeSection(reportKey: ReportKey | null, key: string): string {
  if (key === "document") return "documents";
  if (key === "scheme") return "schemes";
  if (reportKey === "licences" && key === "type") return "licenceTypes";
  if (key === "bucket") return "buckets";
  if (key === "compare") return "compare";
  if (key === "category") return "productCategories";
  return "status";
}

export interface ReportLabels {
  title: (key: ReportKey) => string;
  description: (key: ReportKey) => string;
  column: (col: Pick<ReportColumn, "key" | "label" | "pack_term">) => string;
  filter: (f: Pick<ReportFilterDef, "key" | "label" | "pack_term">) => string;
  group: (g: GroupOption | string | null) => string;
  /** A code in a status/enum column or filter ("in_transit" → "In transit"). */
  code: (field: string, code: string) => string;
  /** A group key's label: codes are translated, anything else keeps the server's label. */
  groupKey: (
    groupBy: string | null,
    key: string,
    serverLabel: string,
  ) => string;
}

const NO_OPTION_LABELS: Record<string, Record<string, string>> = {};

/** Labels for one report (or the catalogue when `reportKey` is null), in the home pack's words. */
export function useReportLabels(
  reportKey: ReportKey | null,
  homePack: string | null,
  groups: readonly GroupOption[] = [],
  /** Server labels for enum codes, by field then code (http mode). Used after the translations. */
  optionLabels: Record<string, Record<string, string>> = NO_OPTION_LABELS,
): ReportLabels {
  const { tl, has } = useReportsT();
  return useMemo(() => {
    const pack = homePack ?? "_global";
    const code = (field: string, value: string) => {
      const section = codeSection(reportKey, field);
      // Licence types are the pack's programme codes (EOU_SEZ); the catalogue keys them in lower case.
      const k = `${section}.${section === "licenceTypes" ? value.toLowerCase() : value}`;
      if (has(k)) return tl(k);
      if (has(`status.${value}`)) return tl(`status.${value}`);
      return optionLabels[field]?.[value] ?? value;
    };
    return {
      title: (k) => (has(`reports.${k}.title`) ? tl(`reports.${k}.title`) : k),
      description: (k) =>
        has(`reports.${k}.description`) ? tl(`reports.${k}.description`) : "",
      column: (c) => {
        if (c.pack_term) return packTerm(pack, c.pack_term);
        const k = `columns.${reportKey}.${c.key}`;
        return reportKey && has(k) ? tl(k) : c.label;
      },
      filter: (f) => {
        if (f.pack_term) return packTerm(pack, f.pack_term);
        const k = `filters.${reportKey}.${f.key}`;
        return reportKey && has(k) ? tl(k) : f.label;
      },
      group: (g) => {
        if (!g) return tl("viewer.noGrouping");
        const key = typeof g === "string" ? g : g.key;
        const k = `groupBy.${reportKey}.${key}`;
        if (reportKey && has(k)) return tl(k);
        return typeof g === "string"
          ? (groups.find((x) => x.key === g)?.label ?? g)
          : g.label;
      },
      code,
      groupKey: (groupBy, key, serverLabel) => {
        if (!groupBy || !key) return serverLabel;
        const section = codeSection(reportKey, groupBy);
        const direct = `${section}.${key}`;
        if (
          [
            "status",
            "phase",
            "document",
            "scheme",
            "type",
            "mode",
            "variance_driver",
            "realisation",
            "category",
          ].includes(groupBy) &&
          (has(direct) || has(`status.${key}`))
        )
          return code(groupBy, key);
        return serverLabel;
      },
    };
  }, [tl, has, reportKey, homePack, groups, optionLabels]);
}

const BLOCK = new Set([
  "overdue",
  "rejected",
  "missing",
  "expired",
  "lapsed",
  "on_hold",
  "failed",
]);
const WARN = new Set([
  "part_shipped",
  "part_realised",
  "extension_requested",
  "draft",
  "in_review",
  "claimed",
  "partly_utilised",
  "pending_approval",
  "advised",
]);
const OK = new Set([
  "credited",
  "realised",
  "eo_fulfilled",
  "redeemed",
  "fully_utilised",
  "sanctioned",
  "active",
  "sent",
  "confirmed_lc",
]);

/** The LC register's and the licences report's own states (the backend's codes), scoped so other reports' words keep their tone. */
const SCOPED_TONES: Partial<Record<string, Record<string, Tone>>> = {
  lc: {
    draft_received: "warn",
    received: "warn",
    under_review: "warn",
    amendment_requested: "warn",
    application_draft: "warn",
    applied: "warn",
    utilized: "warn",
    accepted: "ok",
    issued: "ok",
    cancelled: "block",
  },
  licences: { closure_applied: "warn", obligation_fulfilled: "ok" },
};

/** Tone of a status code: block can't proceed, warn needs attention, ok done; everything else is neutral. */
export function codeTone(code: string, reportKey?: string | null): Tone {
  const scoped = reportKey ? SCOPED_TONES[reportKey]?.[code] : undefined;
  if (scoped) return scoped;
  if (BLOCK.has(code)) return "block";
  if (WARN.has(code)) return "warn";
  if (OK.has(code)) return "ok";
  return "neutral";
}

/** "Asia/Kolkata" → "IST" (short zone name in the UI locale). */
export function zoneShort(timeZone: string, at: number = Date.now()): string {
  try {
    const parts = new Intl.DateTimeFormat(
      getLocaleContext().formatLocale || "en",
      { timeZone, timeZoneName: "short" },
    ).formatToParts(at);
    return parts.find((p) => p.type === "timeZoneName")?.value ?? timeZone;
  } catch {
    return timeZone;
  }
}

/** A country's name in the UI locale ("DE" → "Germany"). */
export function countryName(code: string): string {
  if (!code) return "";
  try {
    return (
      new Intl.DisplayNames([getLocaleContext().formatLocale || "en"], {
        type: "region",
      }).of(code.toUpperCase()) ?? code
    );
  } catch {
    return code;
  }
}

/** A date-only value (YYYY-MM-DD) formatted without shifting through a time zone. */
export function formatDay(
  date: string,
  opts: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    year: "numeric",
  },
): string {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return date;
  try {
    return new Intl.DateTimeFormat(getLocaleContext().formatLocale || "en", {
      ...opts,
      timeZone: "UTC",
    }).format(Date.UTC(y, m - 1, d));
  } catch {
    return date;
  }
}

/** "2026-12" → "Dec 2026"; "FY2026-Q3" stays. */
export function formatMonthKey(key: string): string {
  if (/^\d{4}-\d{2}$/.test(key))
    return formatDay(`${key}-01`, { month: "short", year: "numeric" });
  return key;
}

/**
 * Focus the first text field of a dialog form once the dialog is showing. React's `autoFocus` fires before the
 * native `<dialog>` opens, and `showModal()` then moves focus to the close button; this runs a frame later.
 */
export function useDialogFocus<T extends HTMLElement>(enabled = true) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!enabled) return;
    const id = requestAnimationFrame(() =>
      ref.current
        ?.querySelector<HTMLElement>(
          "input:not([type=hidden]):not([type=checkbox]):not([type=radio]),textarea",
        )
        ?.focus(),
    );
    return () => cancelAnimationFrame(id);
  }, [enabled]);
  return ref;
}

/** Segmented controls in dialogs fill the row with 36 px segments on phones (the hit area grows to 44 px). */
export const PHONE_SEGMENTED =
  "max-md:flex max-md:w-full max-md:[&>button]:h-9 max-md:[&>button]:flex-1 max-md:[&>button]:justify-center";
