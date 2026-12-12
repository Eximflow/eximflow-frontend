/**
 * Pure business logic for the reports screens (no React, no I/O): exact decimal totals and ratios, date presets
 * and periods (fiscal-year aware), ageing buckets, filter ↔ query ↔ URL encoding, saved-view mapping, column
 * visibility by permission, sorting/grouping/totals, chart data (top N + "Other", stable series order), schedule
 * validation and next-run times in a time zone, dashboard guards and export guards.
 *
 * Money stays a decimal string + currency throughout; numbers for chart geometry are made only at the very end
 * (`chartData`), never for anything a person reads as a figure.
 */
import { addDec, cmpDec, decToString, divDec, mulDec, roundDec, subDec, toDec, ZERO, type Dec } from "@/components/patterns/decimal";
import type { Query } from "@/lib/api/core/config";
import type { Tone } from "@/lib/api/core/types";
import type { Permission } from "@/lib/permissions-map";
import { AGEING_BUCKETS } from "./catalogue";
import type {
  ColumnTotal,
  DashboardCreate,
  DashboardUpdate,
  DashboardWidget,
  FilterValue,
  Money,
  Quantity,
  ReportCellValue,
  ReportChartSpec,
  ReportColumn,
  ReportDefinition,
  ReportExportFormat,
  ReportGroup,
  ReportKey,
  ReportQuery,
  ReportResult,
  ReportRow,
  ReportScheduleCreate,
  ReportView,
  ReportViewState,
  SavedView,
  ScheduleCadence,
  ScheduleRecipient,
  ScheduleRecipientRead,
  ScheduleStatus,
  ScheduleTarget,
} from "./types";

/* ================================================================== decimals */

const dec = (v: string | null | undefined): Dec => (v ? (toDec(v) ?? ZERO) : ZERO);

/** Exact sum of decimal strings (blanks skipped), at `scale` places when given. */
export function sumExact(values: readonly (string | null | undefined)[], scale?: number): string {
  let t = ZERO;
  for (const v of values) if (v !== null && v !== undefined && v !== "") t = addDec(t, dec(v));
  return decToString(scale === undefined ? t : roundDec(t, scale));
}

/** a × b exactly, rounded to `scale` places when given. */
export function mulAmount(a: string, b: string, scale?: number): string {
  const r = mulDec(dec(a), dec(b));
  return decToString(scale === undefined ? r : roundDec(r, scale));
}

export function subExact(a: string, b: string, scale?: number): string {
  const r = subDec(dec(a), dec(b));
  return decToString(scale === undefined ? r : roundDec(r, scale));
}

/** a / b as a decimal ratio string to `scale` places ("0.2345"), null when b is zero or missing. */
export function ratio(a: string | null | undefined, b: string | null | undefined, scale = 4): string | null {
  if (a === null || a === undefined || b === null || b === undefined) return null;
  const r = divDec(dec(a), dec(b), scale);
  return r ? decToString(r) : null;
}

/** (current − previous) / previous, or null when there is no previous figure. */
export function changeRatio(current: string | null, previous: string | null, scale = 4): string | null {
  if (current === null || previous === null || cmpDec(dec(previous), ZERO) === 0) return null;
  return ratio(subExact(current, previous), previous, scale);
}

/** (revenue − cost) / revenue: the margin as a ratio, or null without revenue. */
export function marginRatio(revenue: string | null, cost: string | null, scale = 4): string | null {
  if (revenue === null || cost === null) return null;
  return ratio(subExact(revenue, cost), revenue, scale);
}

/** amount × rate, rounded to the target currency's minor units (JPY 0, KWD/BHD/OMR 3, others 2). */
export function convertAmount(amount: string, rate: string, to: string): string {
  const r = mulDec(dec(amount), dec(rate));
  return decToString(roundDec(r, currencyScale(to)));
}

const THREE_DP = new Set(["KWD", "BHD", "OMR", "JOD", "TND", "LYD", "IQD"]);
const ZERO_DP = new Set(["JPY", "KRW", "VND", "CLP", "ISK", "UGX", "XOF", "XAF", "PYG", "RWF"]);

export function currencyScale(currency: string): number {
  return THREE_DP.has(currency) ? 3 : ZERO_DP.has(currency) ? 0 : 2;
}

export function compareExact(a: string, b: string): number {
  return cmpDec(dec(a), dec(b));
}

export function isNegative(v: string | null | undefined): boolean {
  return !!v && cmpDec(dec(v), ZERO) < 0;
}

/** Money summed per currency, in currency-code order (never converted). */
export function sumByCurrency(items: readonly (Money | null | undefined)[]): Money[] {
  const by = new Map<string, Dec>();
  for (const m of items) {
    if (!m || m.amount === null || m.amount === undefined) continue;
    by.set(m.currency, addDec(by.get(m.currency) ?? ZERO, dec(m.amount)));
  }
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, d]) => ({ currency, amount: decToString(roundDec(d, Math.max(d.scale, currencyScale(currency)))) }));
}

/** Quantities summed per unit (never across units). */
export function sumByUnit(items: readonly (Quantity | null | undefined)[]): Quantity[] {
  const by = new Map<string, Dec>();
  for (const q of items) if (q) by.set(q.unit, addDec(by.get(q.unit) ?? ZERO, dec(q.value)));
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([unit, d]) => ({ unit, value: decToString(d) }));
}

/* ================================================================== dates and periods */

export const DAY_MS = 86_400_000;

/** YYYY-MM-DD of an instant in a time zone. */
export function localDate(instant: number | string | Date, timeZone: string): string {
  const d = new Date(instant);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function ymd(date: string): [number, number, number] {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  return [y, m, d];
}

function fmt(y: number, m: number, d: number): string {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toISOString().slice(0, 10);
}

/** Days from `a` to `b` (calendar dates or ISO instants), b − a, whole days. */
export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = ymd(a);
  const [by, bm, bd] = ymd(b);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / DAY_MS);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = ymd(date);
  return fmt(y, m, d + days);
}

/** "2026-11" for a date. */
export function monthKey(date: string): string {
  return date.slice(0, 7);
}

/** Quarter key in the fiscal year: "FY2026-Q3" (the fiscal year is named after the calendar year it starts in). */
export function quarterKey(date: string, fiscalStartMonth = 1): string {
  const [y, m] = ymd(date);
  const offset = (m - fiscalStartMonth + 12) % 12;
  const fy = m >= fiscalStartMonth ? y : y - 1;
  return `FY${fy}-Q${Math.floor(offset / 3) + 1}`;
}

export type DatePreset = "today" | "last_7" | "last_30" | "last_90" | "next_30" | "this_month" | "last_month" | "this_quarter" | "last_quarter" | "this_fy" | "last_fy" | "ytd";

export const DATE_PRESETS: readonly DatePreset[] = ["today", "last_7", "last_30", "last_90", "next_30", "this_month", "last_month", "this_quarter", "last_quarter", "this_fy", "last_fy", "ytd"];

export interface DateRange {
  from: string;
  to: string;
}

/**
 * A preset as a date range in the workspace's zone and fiscal year (India starts in April, most packs in
 * January): `datePreset("this_fy", now, "Asia/Kolkata", 4)` → 1 Apr … 31 Mar.
 */
export function datePreset(preset: DatePreset, now: number, timeZone: string, fiscalStartMonth = 1): DateRange {
  const today = localDate(now, timeZone);
  const [y, m] = ymd(today);
  const monthStart = (yy: number, mm: number) => fmt(yy, mm, 1);
  const monthEnd = (yy: number, mm: number) => fmt(yy, mm + 1, 0);
  const qStartMonth = (() => {
    const offset = (m - fiscalStartMonth + 12) % 12;
    return m - (offset % 3);
  })();
  const fyStartYear = m >= fiscalStartMonth ? y : y - 1;
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "last_7":
      return { from: addDays(today, -6), to: today };
    case "last_30":
      return { from: addDays(today, -29), to: today };
    case "last_90":
      return { from: addDays(today, -89), to: today };
    case "next_30":
      return { from: today, to: addDays(today, 30) };
    case "this_month":
      return { from: monthStart(y, m), to: monthEnd(y, m) };
    case "last_month":
      return { from: monthStart(y, m - 1), to: monthEnd(y, m - 1) };
    case "this_quarter":
      return { from: monthStart(y, qStartMonth), to: monthEnd(y, qStartMonth + 2) };
    case "last_quarter":
      return { from: monthStart(y, qStartMonth - 3), to: monthEnd(y, qStartMonth - 1) };
    case "this_fy":
      return { from: monthStart(fyStartYear, fiscalStartMonth), to: monthEnd(fyStartYear + 1, fiscalStartMonth - 1) };
    case "last_fy":
      return { from: monthStart(fyStartYear - 1, fiscalStartMonth), to: monthEnd(fyStartYear, fiscalStartMonth - 1) };
    case "ytd":
      return { from: monthStart(fyStartYear, fiscalStartMonth), to: today };
  }
}

/** The range of the same length just before `r` (for "compare with previous period"). */
export function previousPeriod(r: DateRange): DateRange {
  const len = daysBetween(r.from, r.to);
  const to = addDays(r.from, -1);
  return { from: addDays(to, -len), to };
}

/** The same dates a year earlier (29 Feb → 28 Feb). */
export function samePeriodLastYear(r: DateRange): DateRange {
  const back = (d: string) => {
    const [y, m, dd] = ymd(d);
    const last = new Date(Date.UTC(y - 1, m, 0)).getUTCDate();
    return fmt(y - 1, m, Math.min(dd, last));
  };
  return { from: back(r.from), to: back(r.to) };
}

export function inRange(date: string | null | undefined, r: { from?: string | null; to?: string | null }): boolean {
  if (!date) return false;
  const d = date.slice(0, 10);
  if (r.from && d < r.from) return false;
  if (r.to && d > r.to) return false;
  return true;
}

/* ================================================================== ageing, deadlines, tones */

export type AgeingBucketCode = (typeof AGEING_BUCKETS)[number];

/** Days past due → the backend's ageing bucket (`AgeingBucket`): not yet due is "current". */
export function ageingBucket(daysPastDue: number): AgeingBucketCode {
  if (daysPastDue <= 0) return "current";
  if (daysPastDue <= 30) return "1_30";
  if (daysPastDue <= 60) return "31_60";
  if (daysPastDue <= 90) return "61_90";
  return "90_plus";
}

/** Tone for a bucket: overdue over 60 days is blocking, any overdue is a warning. */
export function bucketTone(bucket: AgeingBucketCode): Tone {
  return bucket === "current" ? "neutral" : bucket === "1_30" || bucket === "31_60" ? "warn" : "block";
}

/** Delay of an order line against its promised date: days late while a balance is open, 0 otherwise. */
export function delayDays(promised: string, today: string, balanceOpen: boolean): number {
  if (!balanceOpen) return 0;
  return Math.max(0, daysBetween(promised, today));
}

/** Days left to a deadline date (negative = missed) and its tone: > 30 d neutral, ≤ 30 d warn, ≤ 7 d or missed block. */
export function deadlineState(deadline: string, today: string, warnDays = 30, blockDays = 7): { days: number; tone: Tone } {
  const days = daysBetween(today, deadline);
  return { days, tone: days <= blockDays ? "block" : days <= warnDays ? "warn" : "neutral" };
}

/* ================================================================== columns and permissions */

/** Whether a role sees a column: finance amounts need finance:read; costs need finance:read or trade:write. */
export function canSeeColumn(col: Pick<ReportColumn, "sensitivity">, permissions: readonly (Permission | string)[]): boolean {
  if (!col.sensitivity) return true;
  const has = (p: Permission) => permissions.includes(p);
  return col.sensitivity === "finance" ? has("finance:read") : has("finance:read") || has("trade:write");
}

export function splitColumns(def: ReportDefinition, permissions: readonly (Permission | string)[]): { visible: ReportColumn[]; hidden: string[] } {
  const visible: ReportColumn[] = [];
  const hidden: string[] = [];
  for (const c of def.columns) {
    if (canSeeColumn(c, permissions)) visible.push(c);
    else hidden.push(c.key);
  }
  return { visible, hidden };
}

/** Whether the person and workspace can run a report at all. */
export function reportAvailability(
  def: Pick<ReportDefinition, "requires" | "packs"> & { requires_any?: readonly string[] },
  ctx: { permissions: readonly (Permission | string)[]; enabledPacks: readonly string[] },
): "ok" | "forbidden" | "pack_not_enabled" {
  const allowed = def.requires_any ? def.requires_any.some((p) => ctx.permissions.includes(p)) : def.requires.every((p) => ctx.permissions.includes(p));
  if (!allowed) return "forbidden";
  if (def.packs && !def.packs.some((p) => ctx.enabledPacks.includes(p))) return "pack_not_enabled";
  return "ok";
}

/** The columns a table shows: the person's chosen order (unknown/hidden dropped) or the report's defaults. */
export function shownColumns(columns: readonly ReportColumn[], chosen: readonly string[] | null | undefined): ReportColumn[] {
  if (!chosen?.length) return columns.filter((c) => c.default_visible || c.pinned);
  const byKey = new Map(columns.map((c) => [c.key, c]));
  const out = chosen.map((k) => byKey.get(k)).filter((c): c is ReportColumn => !!c);
  const pinned = columns.filter((c) => c.pinned && !out.includes(c));
  return [...pinned, ...out];
}

/* ================================================================== filters ↔ query ↔ URL */

/** Whether a filter value is set (empty arrays, blank strings, open ranges and `false` flags are "not set"). */
export function isFilterSet(v: FilterValue | undefined | null): v is FilterValue {
  if (v === undefined || v === null) return false;
  if (typeof v === "boolean") return v;
  if (typeof v === "string") return v.trim() !== "";
  if (Array.isArray(v)) return v.length > 0;
  return !!(v.from || v.to);
}

/** Only the filters the report knows, normalised to their declared shape. Unknown keys are dropped, never guessed. */
export function normaliseFilters(def: Pick<ReportDefinition, "filters">, filters: Record<string, FilterValue | undefined> | undefined): Record<string, FilterValue> {
  const out: Record<string, FilterValue> = {};
  for (const f of def.filters) {
    const v = filters?.[f.key];
    if (!isFilterSet(v)) continue;
    if (f.type === "date_range" || f.type === "number_range") {
      if (typeof v === "object" && !Array.isArray(v)) out[f.key] = { from: v.from || null, to: v.to || null };
    } else if (f.type === "boolean") {
      out[f.key] = v === true || v === "true";
    } else if (f.multiple) {
      const list = (Array.isArray(v) ? v : String(v).split(",")).map((s) => String(s).trim()).filter(Boolean);
      const allowed = f.type === "enum" && f.options?.length ? list.filter((s) => f.options!.includes(s)) : list;
      if (allowed.length) out[f.key] = [...new Set(allowed)];
    } else {
      const s = Array.isArray(v) ? String(v[0] ?? "") : String(v);
      if (f.type === "enum" && f.options?.length && !f.options.includes(s)) continue;
      if (s.trim()) out[f.key] = s.trim();
    }
  }
  return out;
}

/**
 * A report query as the API's query string: each filter by its key (`status=a&status=b`), ranges as
 * `<key>_from` / `<key>_to`, flags as `true`; plus `group_by`, `sort`, `q`, `rate_source`, `cursor`, `limit`.
 */
export function reportQueryToParams(def: Pick<ReportDefinition, "filters"> | null, query: ReportQuery): Query {
  const filters = def ? normaliseFilters(def, query.filters) : (query.filters ?? {});
  const out: Query = {};
  for (const [key, v] of Object.entries(filters)) {
    if (!isFilterSet(v)) continue;
    if (typeof v === "object" && !Array.isArray(v)) {
      if (v.from) out[`${key}_from`] = v.from;
      if (v.to) out[`${key}_to`] = v.to;
    } else out[key] = v;
  }
  if (query.group_by) out.group_by = query.group_by;
  if (query.sort) out.sort = query.sort;
  if (query.q) out.q = query.q;
  if (query.rate_source) out.rate_source = query.rate_source;
  if (query.cursor) out.cursor = query.cursor;
  if (query.limit) out.limit = query.limit;
  return out;
}

type ParamSource = URLSearchParams | Record<string, string | string[] | number | boolean | null | undefined>;

function paramGetAll(src: ParamSource, key: string): string[] {
  if (src instanceof URLSearchParams) return src.getAll(key);
  const v = src[key];
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v.map(String) : [String(v)];
}

/** The inverse of `reportQueryToParams` (the mock server and URL state use it). */
export function paramsToReportQuery(def: Pick<ReportDefinition, "filters" | "group_by">, src: ParamSource): ReportQuery {
  const filters: Record<string, FilterValue> = {};
  for (const f of def.filters) {
    if (f.type === "date_range" || f.type === "number_range") {
      const from = paramGetAll(src, `${f.key}_from`)[0] ?? null;
      const to = paramGetAll(src, `${f.key}_to`)[0] ?? null;
      if (from || to) filters[f.key] = { from, to };
    } else if (f.type === "boolean") {
      const v = paramGetAll(src, f.key)[0];
      if (v === "true" || v === "1") filters[f.key] = true;
    } else {
      const all = paramGetAll(src, f.key).flatMap((s) => (f.multiple ? s.split(",") : [s]));
      if (all.length) filters[f.key] = f.multiple ? all : all[0];
    }
  }
  const one = (k: string) => paramGetAll(src, k)[0] ?? null;
  const groupBy = one("group_by");
  const limit = one("limit");
  return {
    filters: normaliseFilters(def, filters),
    group_by: groupBy && def.group_by.some((g) => g.key === groupBy) ? groupBy : null,
    sort: one("sort"),
    q: one("q"),
    rate_source: (one("rate_source") as ReportQuery["rate_source"]) ?? null,
    cursor: one("cursor"),
    limit: limit ? Number(limit) : null,
  };
}

/** Filter chips for the filter bar: one per set filter, with the value as codes (the UI labels them). */
export function filterChips(def: Pick<ReportDefinition, "filters">, filters: Record<string, FilterValue | undefined>): { key: string; label: string; values: string[]; range: { from: string | null; to: string | null } | null }[] {
  const norm = normaliseFilters(def, filters);
  return def.filters
    .filter((f) => norm[f.key] !== undefined)
    .map((f) => {
      const v = norm[f.key];
      if (typeof v === "object" && !Array.isArray(v)) return { key: f.key, label: f.label, values: [], range: { from: v.from ?? null, to: v.to ?? null } };
      return { key: f.key, label: f.label, values: Array.isArray(v) ? v : [String(v)], range: null };
    });
}

/* ================================================================== saved views and URL state */

/** Frontend report keys the backend names differently (the other keys are the same on both sides). */
export const BACKEND_KEY_MAP: Partial<Record<ReportKey, string>> = {
  ageing: "receivables-ageing",
  realisation: "realisation-pending",
  incentives: "incentives-pending",
};

/** The `page` a report's saved views live under (`/saved-views?page=report:<backend key>`). */
export function reportViewPage(key: ReportKey): string {
  return `report:${BACKEND_KEY_MAP[key] ?? key}`;
}

export function defaultViewState(def: Pick<ReportDefinition, "default_group_by" | "default_sort" | "chart">): ReportViewState {
  return {
    filters: {},
    group_by: def.default_group_by,
    sort: def.default_sort,
    q: null,
    columns: null,
    chart: def.chart ? { kind: def.chart.kind, measure: def.chart.measure, dimension: def.chart.dimension, series_by: def.chart.series_by ?? null } : null,
    show: "both",
  };
}

/** What goes into `SavedViewCreate`/`Update` for a report view: `sort`, `columns` and `display` are fields of their own. */
export function viewStateToSavedView(state: ReportViewState, def?: Pick<ReportDefinition, "default_sort"> | null): {
  filters: SavedView["filters"];
  group_by: string | null;
  sort: string | null;
  columns: string[] | null;
  display: NonNullable<SavedView["display"]>;
  layout: "list";
  show_empty: false;
} {
  const filters: Record<string, unknown> = { rf: state.filters };
  if (state.q) filters.q = state.q;
  const display: Record<string, unknown> = { show: state.show, chart: state.chart ?? null };
  return {
    filters: filters as SavedView["filters"],
    group_by: state.group_by,
    // The report's own default sort is sent as null: the backend checks team views against the least-privileged
    // role, so naming a sort column (sales' value) in a team view would be a 422 `unknown_sort`.
    sort: state.sort && state.sort !== def?.default_sort ? state.sort : null,
    columns: state.columns?.length ? state.columns : null,
    display: display as NonNullable<SavedView["display"]>,
    layout: "list",
    show_empty: false,
  };
}

/**
 * Whether a view's chart measure can be drawn with the columns this viewer gets back. `display` isn't validated
 * server-side, so a team view made by someone who sees more may name a column the viewer doesn't have.
 */
export function chartMeasureAvailable(measure: string, returnedColumns: readonly { key: string }[] | null | undefined): boolean {
  return measure === "count" || !returnedColumns || returnedColumns.some((c) => c.key === measure);
}

/** A saved view → the report view state (tolerant: unknown or missing parts fall back to the report's defaults). */
export function savedViewToReportView(sv: SavedView, def: ReportDefinition): ReportView {
  const f = (sv.filters ?? {}) as Record<string, unknown>;
  const d = (sv.display ?? {}) as Record<string, unknown>;
  const base = defaultViewState(def);
  const rf = f.rf && typeof f.rf === "object" && !Array.isArray(f.rf) ? (f.rf as Record<string, FilterValue>) : {};
  const show = d.show === "table" || d.show === "chart" || d.show === "both" ? d.show : base.show;
  const cols = Array.isArray(sv.columns) ? sv.columns.filter((c): c is string => typeof c === "string" && def.columns.some((x) => x.key === c)) : null;
  const rawChart = d.chart && typeof d.chart === "object" && !Array.isArray(d.chart) ? (d.chart as Record<string, unknown>) : null;
  const chartOk = rawChart && typeof rawChart.measure === "string" && typeof rawChart.dimension === "string";
  const chart = chartOk ? (rawChart as unknown as ReportViewState["chart"]) : base.chart;
  return {
    id: sv.id,
    report_key: def.key,
    name: sv.name,
    scope: sv.scope,
    owner_user_id: sv.owner_user_id,
    version: sv.version,
    updated_at: sv.updated_at,
    state: {
      filters: normaliseFilters(def, rf),
      group_by: sv.group_by && def.group_by.some((g) => g.key === sv.group_by) ? sv.group_by : sv.group_by === null ? null : base.group_by,
      sort: typeof sv.sort === "string" ? sv.sort : base.sort,
      q: typeof f.q === "string" ? f.q : null,
      columns: cols && cols.length ? cols : null,
      chart,
      show,
    },
  };
}

/** Whether the screen's state differs from the view it was opened from ("Save changes" lights up). */
export function isViewDirty(a: ReportViewState, b: ReportViewState): boolean {
  return stableJson(a) !== stableJson(b);
}

function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v ?? null);
}

/**
 * The viewer's state in the URL (shareable, back button works): filters as in the API query, plus `view`,
 * `cols`, `show`. Defaults are left out so a clean URL means the report's defaults.
 */
export function viewStateToSearchParams(def: ReportDefinition, state: ReportViewState, viewId?: string | null): URLSearchParams {
  const sp = new URLSearchParams();
  const base = defaultViewState(def);
  const q = reportQueryToParams(def, { filters: state.filters, group_by: state.group_by !== base.group_by ? state.group_by : null, sort: state.sort !== base.sort ? state.sort : null, q: state.q });
  for (const [k, v] of Object.entries(q)) {
    if (Array.isArray(v)) v.forEach((x) => sp.append(k, String(x)));
    else if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  if (state.group_by === null && base.group_by !== null) sp.set("group_by", "none");
  if (state.columns?.length) sp.set("cols", state.columns.join(","));
  if (state.show !== base.show) sp.set("show", state.show);
  if (viewId) sp.set("view", viewId);
  return sp;
}

export function searchParamsToViewState(def: ReportDefinition, sp: URLSearchParams): { state: ReportViewState; viewId: string | null } {
  const base = defaultViewState(def);
  const q = paramsToReportQuery(def, sp);
  const rawGroup = sp.get("group_by");
  const show = sp.get("show");
  const cols = sp.get("cols")?.split(",").filter((c) => def.columns.some((d) => d.key === c)) ?? null;
  return {
    viewId: sp.get("view"),
    state: {
      ...base,
      filters: (q.filters ?? {}) as Record<string, FilterValue>,
      group_by: rawGroup === "none" ? null : (q.group_by ?? base.group_by),
      sort: q.sort ?? base.sort,
      q: q.q ?? null,
      columns: cols?.length ? cols : null,
      show: show === "table" || show === "chart" || show === "both" ? show : base.show,
    },
  };
}

/** The API query for a view state (what the viewer fetches). */
export function viewStateToQuery(state: ReportViewState): ReportQuery {
  return { filters: state.filters, group_by: state.group_by, sort: state.sort, q: state.q };
}

/* ================================================================== sorting, grouping, totals */

function isMoney(v: ReportCellValue): v is Money {
  return !!v && typeof v === "object" && "amount" in v && "currency" in v;
}
function isQuantity(v: ReportCellValue): v is Quantity {
  return !!v && typeof v === "object" && "value" in v && "unit" in v;
}

/** A comparable key for a cell: money by currency then amount, quantities by unit then value, parties by name. */
export function compareCells(a: ReportCellValue, b: ReportCellValue): number {
  if (a === null || a === undefined) return b === null || b === undefined ? 0 : 1; // blanks last
  if (b === null || b === undefined) return -1;
  if (isMoney(a) && isMoney(b)) {
    if (a.amount === null || b.amount === null) return a.amount === null ? (b.amount === null ? 0 : 1) : -1;
    return a.currency === b.currency ? compareExact(a.amount, b.amount) : a.currency.localeCompare(b.currency);
  }
  if (isQuantity(a) && isQuantity(b)) return a.unit === b.unit ? compareExact(a.value, b.value) : a.unit.localeCompare(b.unit);
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(b) - Number(a);
  if (typeof a === "object" && typeof b === "object" && "name" in a && "name" in b) return String(a.name).localeCompare(String(b.name));
  const sa = String(a);
  const sb = String(b);
  if (/^-?\d+(\.\d+)?$/.test(sa) && /^-?\d+(\.\d+)?$/.test(sb)) return compareExact(sa, sb);
  return sa.localeCompare(sb, undefined, { numeric: true });
}

/** Sort rows by `"col"` or `"-col"`; ties keep their order (stable), blanks always last. */
export function sortRows<T extends Pick<ReportRow, "cells">>(rows: readonly T[], sort: string | null | undefined): T[] {
  if (!sort) return [...rows];
  const desc = sort.startsWith("-");
  const key = desc ? sort.slice(1) : sort;
  return rows
    .map((r, i) => ({ r, i }))
    .sort((x, y) => {
      const a = x.r.cells[key] ?? null;
      const b = y.r.cells[key] ?? null;
      if (a === null || b === null) return compareCells(a, b) || x.i - y.i;
      const c = compareCells(a, b);
      return (desc ? -c : c) || x.i - y.i;
    })
    .map((x) => x.r);
}

/** The total of one column over rows, by the column's aggregate. Null when the column doesn't total. */
export function columnTotal(rows: readonly Pick<ReportRow, "cells">[], col: Pick<ReportColumn, "key" | "type" | "aggregate">): ColumnTotal | null {
  if (!col.aggregate) return null;
  const cells = rows.map((r) => r.cells[col.key]).filter((v) => v !== null && v !== undefined);
  if (col.aggregate === "count") return { kind: "count", value: cells.length };
  if (col.type === "money" || col.type === "money_base") {
    if (col.aggregate === "avg") {
      const by = sumByCurrency(cells as Money[]);
      return { kind: "money", values: by.map((m) => ({ currency: m.currency, amount: avgOf(m.amount, (cells as Money[]).filter((c) => c.currency === m.currency && c.amount !== null).length, currencyScale(m.currency)) })) };
    }
    return { kind: "money", values: sumByCurrency(cells as Money[]) };
  }
  if (col.type === "quantity") return { kind: "quantity", values: sumByUnit(cells as Quantity[]) };
  const nums = cells.map((v) => (typeof v === "number" ? String(v) : String(v)));
  if (!nums.length) return { kind: "number", value: "0" };
  switch (col.aggregate) {
    case "sum":
      return { kind: "number", value: sumExact(nums) };
    case "avg":
      return { kind: "number", value: avgOf(sumExact(nums), nums.length, 1) };
    case "max":
      return { kind: "number", value: nums.reduce((m, v) => (compareExact(v, m) > 0 ? v : m)) };
    case "min":
      return { kind: "number", value: nums.reduce((m, v) => (compareExact(v, m) < 0 ? v : m)) };
  }
}

function avgOf(total: string, n: number, scale: number): string {
  if (!n) return "0";
  const r = divDec(dec(total), dec(String(n)), scale);
  return r ? decToString(r) : "0";
}

export function computeTotals(rows: readonly Pick<ReportRow, "cells">[], columns: readonly ReportColumn[]): Record<string, ColumnTotal> {
  const out: Record<string, ColumnTotal> = {};
  for (const c of columns) {
    const t = columnTotal(rows, c);
    if (t) out[c.key] = t;
  }
  return out;
}

/**
 * Group rows (`group_key` already set) into ordered groups with counts and totals. Months and quarters sort
 * chronologically, status codes in their declared order, everything else by label.
 */
export function groupRows(
  rows: readonly ReportRow[],
  columns: readonly ReportColumn[],
  labelOf: (key: string) => string,
  order?: readonly string[],
): ReportGroup[] {
  const by = new Map<string, ReportRow[]>();
  for (const r of rows) {
    const k = r.group_key ?? "";
    let list = by.get(k);
    if (!list) by.set(k, (list = []));
    list.push(r);
  }
  const keys = [...by.keys()];
  const chrono = keys.every((k) => /^\d{4}-\d{2}$/.test(k) || /^FY\d{4}-Q\d$/.test(k) || k === "");
  keys.sort((a, b) => {
    if (a === "") return 1;
    if (b === "") return -1;
    if (order) {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    }
    return chrono ? a.localeCompare(b) : labelOf(a).localeCompare(labelOf(b));
  });
  return keys.map((k) => ({ key: k, label: labelOf(k), count: by.get(k)!.length, totals: computeTotals(by.get(k)!, columns) }));
}

/** Rows in group order (when grouped) so pages stream group by group. */
export function orderByGroups<T extends ReportRow>(rows: readonly T[], groups: readonly ReportGroup[]): T[] {
  if (!groups.length) return [...rows];
  const rank = new Map(groups.map((g, i) => [g.key, i]));
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (rank.get(a.r.group_key ?? "") ?? 1e9) - (rank.get(b.r.group_key ?? "") ?? 1e9) || a.i - b.i)
    .map((x) => x.r);
}

/** One currency's figure from a total (`null` when the total has several currencies or none). */
export function singleMoney(total: ColumnTotal | undefined): Money | null {
  return total?.kind === "money" && total.values.length === 1 ? total.values[0] : null;
}

/* ================================================================== charts */

export interface ChartData {
  categories: string[];
  /** Category keys in the same order (for drill-down). */
  categoryKeys: string[];
  series: { key: string; label: string; values: (number | null)[] }[];
  /** True when some categories or series were folded into "Other". */
  folded: boolean;
  /** Base currency of the measure, for the axis format. */
  currency: string | null;
}

export const MAX_SERIES = 8;
export const OTHER_KEY = "__other";

/** A number for plotting only (chart geometry). Figures people read stay decimal strings. */
export function plotValue(v: ReportCellValue | ColumnTotal | undefined): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return v;
  if (typeof v === "string") return /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : null;
  if (typeof v === "object" && "kind" in v) {
    if (v.kind === "count") return v.value;
    if (v.kind === "number") return Number(v.value);
    if (v.values.length !== 1) return null;
    return Number("amount" in v.values[0] ? v.values[0].amount : v.values[0].value);
  }
  if (typeof v === "object" && "amount" in v) return v.amount === null ? null : Number(v.amount);
  if (typeof v === "object" && "value" in v) return Number(v.value);
  return null;
}

/**
 * Series order that follows the entity, never its rank (dataviz rule): the declared option order when the
 * dimension has one (status, phase, bucket), else alphabetical by key. Filtering never repaints survivors.
 */
export function stableSeriesOrder(keys: readonly string[], declared?: readonly string[]): string[] {
  const uniq = [...new Set(keys)];
  return uniq.sort((a, b) => {
    if (a === OTHER_KEY) return 1;
    if (b === OTHER_KEY) return -1;
    if (declared) {
      const ia = declared.indexOf(a);
      const ib = declared.indexOf(b);
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    }
    return a.localeCompare(b);
  });
}

export interface ChartPoint {
  /** Category (x) key and label. */
  category: string;
  categoryLabel: string;
  /** Series key and label (one series when the chart isn't split). */
  series: string;
  seriesLabel: string;
  /** Exact value as a decimal string. */
  value: string;
}

/**
 * Chart data from points: categories largest-first (or chronological for periods), capped at `top` with the
 * rest folded into "Other"; series capped at 8 in stable order with the tail folded into "Other".
 */
export function chartData(points: readonly ChartPoint[], opts: { top?: number | null; chronological?: boolean; seriesOrder?: readonly string[]; otherLabel?: string; currency?: string | null; /** False for averages and rates, which don't add up: the chart keeps the top N and drops the rest instead of an "Other" sum. */ fold?: boolean } = {}): ChartData {
  const otherLabel = opts.otherLabel ?? "Other";
  const catTotals = new Map<string, Dec>();
  const catLabels = new Map<string, string>();
  const serTotals = new Map<string, Dec>();
  const serLabels = new Map<string, string>();
  for (const p of points) {
    catTotals.set(p.category, addDec(catTotals.get(p.category) ?? ZERO, dec(p.value)));
    serTotals.set(p.series, addDec(serTotals.get(p.series) ?? ZERO, dec(p.value)));
    catLabels.set(p.category, p.categoryLabel);
    serLabels.set(p.series, p.seriesLabel);
  }
  let cats = [...catTotals.keys()];
  if (opts.chronological) cats.sort();
  else cats.sort((a, b) => cmpDec(abs(catTotals.get(b)!), abs(catTotals.get(a)!)) || a.localeCompare(b));
  let folded = false;
  const top = opts.top ?? null;
  if (top && cats.length > top) {
    if (opts.fold === false) cats = cats.slice(0, top);
    else {
      cats = [...cats.slice(0, top - 1), OTHER_KEY];
      folded = true;
    }
  }
  const keepCat = new Set(cats);
  let sers = stableSeriesOrder([...serTotals.keys()], opts.seriesOrder);
  if (sers.length > MAX_SERIES) {
    const byWeight = [...sers].sort((a, b) => cmpDec(abs(serTotals.get(b)!), abs(serTotals.get(a)!)));
    const keep = new Set(byWeight.slice(0, MAX_SERIES - 1));
    sers = [...sers.filter((s) => keep.has(s)), OTHER_KEY];
    folded = true;
  }
  const keepSer = new Set(sers);
  const grid = new Map<string, Dec>();
  for (const p of points) {
    if (opts.fold === false && !keepCat.has(p.category)) continue;
    const c = keepCat.has(p.category) ? p.category : OTHER_KEY;
    const s = keepSer.has(p.series) ? p.series : OTHER_KEY;
    const k = `${c}\u0000${s}`;
    grid.set(k, addDec(grid.get(k) ?? ZERO, dec(p.value)));
  }
  return {
    categories: cats.map((c) => (c === OTHER_KEY ? otherLabel : (catLabels.get(c) ?? c))),
    categoryKeys: cats,
    series: sers.map((s) => ({
      key: s,
      label: s === OTHER_KEY ? otherLabel : (serLabels.get(s) ?? s),
      values: cats.map((c) => {
        const d = grid.get(`${c}\u0000${s}`);
        return d ? Number(decToString(d)) : null;
      }),
    })),
    folded,
    currency: opts.currency ?? null,
  };
}

function abs(d: Dec): Dec {
  return d.units < ZERO.units ? { units: -d.units, scale: d.scale } : d;
}

/** Points for a result's chart: by group (with `groups`) or by row cell (`dimension` = a column). */
export function resultPoints(result: Pick<ReportResult, "rows" | "groups" | "group_by">, spec: Pick<ReportChartSpec, "measure" | "dimension">, labelOf: (cell: ReportCellValue) => string = cellLabel): ChartPoint[] {
  if (spec.measure === "count") {
    if (result.groups.length && result.group_by === spec.dimension) return result.groups.map((g) => ({ category: g.key, categoryLabel: g.label, series: "count", seriesLabel: "count", value: String(g.count) }));
  } else if (result.groups.length && result.group_by === spec.dimension) {
    return result.groups
      .map((g) => ({ g, v: totalValue(g.totals[spec.measure]) }))
      .filter((x) => x.v !== null)
      .map(({ g, v }) => ({ category: g.key, categoryLabel: g.label, series: spec.measure, seriesLabel: spec.measure, value: v! }));
  }
  return result.rows
    .map((r) => {
      const c = r.cells[spec.dimension] ?? null;
      const key = cellKey(c) ?? r.id;
      const v = spec.measure === "count" ? "1" : cellDecimal(r.cells[spec.measure] ?? null);
      return v === null ? null : { category: key, categoryLabel: labelOf(c) || key, series: spec.measure, seriesLabel: spec.measure, value: v };
    })
    .filter((p): p is ChartPoint => !!p);
}

/** The exact decimal behind a cell, or null. */
export function cellDecimal(v: ReportCellValue): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return String(v);
  if (typeof v === "string") return /^-?\d+(\.\d+)?$/.test(v) ? v : null;
  if (typeof v === "object" && "amount" in v) return v.amount;
  if (typeof v === "object" && "value" in v) return v.value;
  return null;
}

function totalValue(t: ColumnTotal | undefined): string | null {
  if (!t) return null;
  if (t.kind === "count") return String(t.value);
  if (t.kind === "number") return t.value;
  if (t.values.length !== 1) return null;
  const v = t.values[0];
  return "amount" in v ? v.amount : v.value;
}

function cellKey(v: ReportCellValue): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "object" && "id" in v) return v.id;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return String(v);
  return null;
}

/** Plain text for a cell (chart labels, search). The UI formats cells itself; this is a fallback. */
export function cellLabel(v: ReportCellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return String(v);
  if ("name" in v) return v.name;
  if ("amount" in v) return `${v.amount ?? ""} ${v.currency}`.trim();
  if ("value" in v) return `${v.value} ${v.unit}`;
  return "";
}

/** A KPI tile: the measure's total and, with a previous figure, the change. */
export function kpi(current: ColumnTotal | undefined, previous?: ColumnTotal | undefined): { value: string | null; currency: string | null; change: string | null; tone: Tone } {
  const value = totalValue(current);
  const currency = current?.kind === "money" && current.values.length === 1 ? current.values[0].currency : null;
  const prev = totalValue(previous);
  const change = value !== null && prev !== null ? changeRatio(value, prev) : null;
  const tone: Tone = change === null ? "neutral" : isNegative(change) ? "warn" : "ok";
  return { value, currency, change, tone };
}

/* ================================================================== schedules (RPT-15) */

export const MAX_RECIPIENTS = 20;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Field errors for a schedule (keys match the API's 422 paths, values are catalogue keys under
 * `reports.schedule.errors`). Empty = valid.
 */
export function validateSchedule(input: Partial<ReportScheduleCreate>, ctx: { reportFormats?: readonly ReportExportFormat[] } = {}): Record<string, string> {
  const e: Record<string, string> = {};
  if (!input.name?.trim()) e.name = "nameRequired";
  else if (input.name.trim().length > 120) e.name = "nameTooLong";
  if (!input.target) e.target = "targetRequired";
  const c = input.cadence;
  if (!c) e.cadence = "cadenceRequired";
  else {
    if (!TIME_RE.test(c.time ?? "")) e["cadence.time"] = "timeInvalid";
    if (!c.timezone || !isValidTimeZone(c.timezone)) e["cadence.timezone"] = "timezoneInvalid";
    if (c.frequency === "weekly") {
      const days = c.weekdays ?? [];
      if (!days.length) e["cadence.weekdays"] = "weekdaysRequired";
      else if (days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) e["cadence.weekdays"] = "weekdaysInvalid";
    }
    if (c.frequency === "monthly") {
      const d = c.day_of_month;
      if (d === null || d === undefined || !(d === -1 || (Number.isInteger(d) && d >= 1 && d <= 28))) e["cadence.day_of_month"] = "dayOfMonthInvalid";
    }
    if (!["daily", "weekly", "monthly"].includes(c.frequency)) e["cadence.frequency"] = "frequencyInvalid";
  }
  if (input.format && ctx.reportFormats && !ctx.reportFormats.includes(input.format)) e.format = "formatNotAllowed";
  const r = input.recipients ?? [];
  if (!r.length) e.recipients = "recipientsRequired";
  else if (r.length > MAX_RECIPIENTS) e.recipients = "tooManyRecipients";
  else {
    const seen = new Set<string>();
    r.forEach((x, i) => {
      const email = (x.email ?? "").trim().toLowerCase();
      if (!EMAIL_RE.test(email)) e[`recipients.${i}.email`] = "emailInvalid";
      else if (seen.has(email)) e[`recipients.${i}.email`] = "emailDuplicate";
      seen.add(email);
    });
  }
  if ((input.subject ?? "").length > 200) e.subject = "subjectTooLong";
  if ((input.message ?? "").length > 2000) e.message = "messageTooLong";
  return e;
}

/**
 * Mark each recipient internal (a workspace member, matched by id or email) or external. External recipients
 * mean the report leaves the company: the schedule needs an approval before it sends (rule 4).
 */
export function classifyRecipients(recipients: readonly ScheduleRecipient[], members: readonly { id: string; email: string; name?: string }[]): ScheduleRecipientRead[] {
  return recipients.map((r) => {
    const email = r.email.trim().toLowerCase();
    const m = members.find((x) => (r.user_id && x.id === r.user_id) || x.email.toLowerCase() === email);
    return m ? { user_id: m.id, email: m.email, name: r.name ?? m.name ?? null, external: false } : { user_id: null, email, name: r.name ?? null, external: true };
  });
}

export function needsApproval(recipients: readonly ScheduleRecipient[]): boolean {
  return recipients.some((r) => r.external);
}

/** Whether the external recipients changed (adding one re-opens the approval; removing them doesn't). Kept for callers that only ask about new addresses; the approval rule itself is `asksApprovalAgain`. */
export function addsExternalRecipient(before: readonly ScheduleRecipient[], after: readonly ScheduleRecipient[]): boolean {
  const had = new Set(before.filter((r) => r.external).map((r) => r.email.toLowerCase()));
  return after.some((r) => r.external && !had.has(r.email.toLowerCase()));
}

type FingerprintInput = { target: ScheduleTarget; format: string; recipients: readonly ScheduleRecipient[]; subject?: string | null; message?: string | null };

/** What a person approves for outside recipients: the target, format, outside addresses (sorted), subject and message. Mirrors the backend's `schedule_fingerprint`. */
export function approvalFingerprint(s: FingerprintInput): string {
  const text = (v: string | null | undefined) => (v && v.trim() ? v : null);
  const outside = [...new Set(s.recipients.filter((r) => r.external).map((r) => r.email.toLowerCase()))].sort();
  const target = s.target.kind === "dashboard" ? { kind: "dashboard", dashboard_id: s.target.dashboard_id } : { kind: "report", report_key: s.target.report_key, saved_view_id: s.target.saved_view_id ?? null };
  return JSON.stringify([target, s.format, outside, text(s.subject), text(s.message)]);
}

/**
 * Whether saving a change sends the schedule back for approval (the backend's `_settle_approval`). Nothing to ask
 * when no recipient is outside. Active or paused: when what was approved changed (`approvedFingerprint` is the
 * server's; the stored schedule stands in for it). Pending: when that changed, or the cadence did. Rejected: when
 * what was asked for changed.
 */
export function asksApprovalAgain(
  before: FingerprintInput & { status: ScheduleStatus; cadence: ScheduleCadence },
  after: FingerprintInput & { cadence: ScheduleCadence },
  approvedFingerprint?: string,
): boolean {
  if (!needsApproval(after.recipients)) return false;
  const now = approvalFingerprint(after);
  if (before.status === "active" || before.status === "paused") return now !== (approvedFingerprint ?? approvalFingerprint(before));
  if (before.status === "pending_approval") return now !== approvalFingerprint(before) || JSON.stringify(sortedCadence(before.cadence)) !== JSON.stringify(sortedCadence(after.cadence));
  return now !== approvalFingerprint(before);
}

/**
 * Only the fields a person changed, for a PATCH: the backend re-checks the target against the editor whenever
 * `target` is sent (an admin who only renames another member's schedule must not trip on the creator's personal
 * view), and a changed field can ask for approval again.
 */
export function scheduleChanges(before: ReportScheduleCreate, after: ReportScheduleCreate): Partial<ReportScheduleCreate> {
  const out: Partial<ReportScheduleCreate> = {};
  const norm = (v: unknown) => JSON.stringify(v ?? null);
  const people = (r: readonly ScheduleRecipient[]) => norm([...r].map((x) => `${x.user_id ?? ""}|${x.email.trim().toLowerCase()}`).sort());
  const target = (x: ScheduleTarget) => norm(x.kind === "report" ? { ...x, saved_view_id: x.saved_view_id ?? null } : x);
  if (before.name !== after.name) out.name = after.name;
  if (target(before.target) !== target(after.target)) out.target = after.target;
  if (norm(sortedCadence(before.cadence)) !== norm(sortedCadence(after.cadence))) out.cadence = after.cadence;
  if (before.format !== after.format) out.format = after.format;
  if (people(before.recipients) !== people(after.recipients)) out.recipients = after.recipients;
  if ((before.subject || null) !== (after.subject || null)) out.subject = after.subject ?? null;
  if ((before.message || null) !== (after.message || null)) out.message = after.message ?? null;
  if (Boolean(before.skip_if_empty) !== Boolean(after.skip_if_empty)) out.skip_if_empty = after.skip_if_empty ?? false;
  return out;
}

function sortedCadence(c: ScheduleCadence) {
  return { frequency: c.frequency, time: c.time, timezone: c.timezone, weekdays: c.weekdays ? [...c.weekdays].sort() : null, day_of_month: c.day_of_month ?? null };
}

export type ScheduleAction = "pause" | "resume" | "approve" | "reject" | "send_now" | "edit" | "archive";

/** The status after an action, or null when the action isn't allowed in this status (the API answers 409). */
export function scheduleTransition(status: ScheduleStatus, action: ScheduleAction): ScheduleStatus | null {
  switch (action) {
    case "pause":
      return status === "active" ? "paused" : null;
    case "resume":
      return status === "paused" ? "active" : null;
    case "approve":
    case "reject":
      return status === "pending_approval" ? (action === "approve" ? "active" : "rejected") : null;
    case "send_now":
      return status === "active" || status === "paused" ? status : null;
    case "edit":
    case "archive":
      return status;
  }
}

/** Offset of a time zone from UTC at an instant, in ms (wall time − UTC). */
export function zoneOffsetMs(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(instant));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const wall = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  return wall - Math.floor(instant / 1000) * 1000;
}

/** The UTC instant of a local wall time in a zone (DST-safe: re-checks the offset at the result). */
export function zonedInstant(date: string, time: string, timeZone: string): number {
  const [y, m, d] = ymd(date);
  const [hh, mm] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const first = guess - zoneOffsetMs(guess, timeZone);
  const second = guess - zoneOffsetMs(first, timeZone);
  return second;
}

function isoWeekday(date: string): number {
  const [y, m, d] = ymd(date);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return wd === 0 ? 7 : wd;
}

function lastDayOfMonth(date: string): number {
  const [y, m] = ymd(date);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** The next time a cadence fires strictly after `after` (UTC ISO), in the cadence's own zone. */
export function nextRunAt(cadence: ScheduleCadence, after: number): string | null {
  if (!TIME_RE.test(cadence.time) || !isValidTimeZone(cadence.timezone)) return null;
  const start = localDate(after, cadence.timezone);
  for (let i = 0; i < 400; i++) {
    const date = addDays(start, i);
    const [, , d] = ymd(date);
    const matches =
      cadence.frequency === "daily" ||
      (cadence.frequency === "weekly" && (cadence.weekdays ?? []).includes(isoWeekday(date))) ||
      (cadence.frequency === "monthly" && (cadence.day_of_month === -1 ? d === lastDayOfMonth(date) : d === cadence.day_of_month));
    if (!matches) continue;
    const t = zonedInstant(date, cadence.time, cadence.timezone);
    if (t > after) return new Date(t).toISOString();
  }
  return null;
}

/* ================================================================== dashboards */

export const MAX_WIDGETS = 12;
const WIDGET_KINDS = ["kpi", "chart", "table"] as const;
const NUMERIC_TYPES = new Set(["money", "money_base", "number", "days", "percent", "quantity"]);

/** Field errors for a dashboard and its widgets (catalogue keys under `reports.dashboard.errors`). */
export function validateDashboard(
  input: DashboardCreate | DashboardUpdate,
  ctx: { definitions: readonly ReportDefinition[]; partial?: boolean },
): Record<string, string> {
  const e: Record<string, string> = {};
  if (!ctx.partial || input.name !== undefined) {
    if (!input.name?.trim()) e.name = "nameRequired";
    else if (input.name.trim().length > 80) e.name = "nameTooLong";
  }
  const widgets = input.widgets ?? [];
  if (widgets.length > MAX_WIDGETS) e.widgets = "tooManyWidgets";
  widgets.forEach((w, i) => {
    const def = ctx.definitions.find((d) => d.key === w.report_key);
    if (!def) {
      e[`widgets.${i}.report_key`] = "unknownReport";
      return;
    }
    if (!WIDGET_KINDS.includes(w.kind)) e[`widgets.${i}.kind`] = "kindInvalid";
    if (w.kind !== "table") {
      if (w.measure !== "count") {
        const col = def.columns.find((c) => c.key === w.measure);
        if (!col || !NUMERIC_TYPES.has(col.type)) e[`widgets.${i}.measure`] = "measureInvalid";
      }
    }
    if (w.group_by && !def.group_by.some((g) => g.key === w.group_by) && !(def.key === "sales" && w.group_by)) e[`widgets.${i}.group_by`] = "groupByInvalid";
    if (w.kind === "chart" && !w.group_by && !def.chart) e[`widgets.${i}.group_by`] = "groupByRequired";
  });
  return e;
}

/** Move a widget (keyboard reorder and drag): returns a new array. */
export function moveWidget<T>(widgets: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= widgets.length) return [...widgets];
  const clamped = Math.max(0, Math.min(widgets.length - 1, to));
  const next = [...widgets];
  const [w] = next.splice(from, 1);
  next.splice(clamped, 0, w);
  return next;
}

/** The report query a widget runs: its view's state, then the widget's own filters and group-by on top. */
export function widgetQuery(widget: Pick<DashboardWidget, "filters" | "group_by" | "kind">, view: ReportViewState | null): ReportQuery {
  const base = view ? viewStateToQuery(view) : {};
  return {
    ...base,
    filters: { ...(base.filters ?? {}), ...widget.filters },
    group_by: widget.group_by ?? base.group_by ?? null,
    limit: widget.kind === "table" ? 10 : widget.kind === "kpi" ? 1 : 200,
  };
}

/* ================================================================== export */

export const PDF_MAX_ROWS = 2000;
export const PDF_MAX_COLUMNS = 14;

/** Whether an export can run as asked; the reason is a catalogue key under `reports.export.errors`. */
export function exportGuard(def: Pick<ReportDefinition, "formats">, format: ReportExportFormat, rowCount: number, columnCount: number): { ok: true } | { ok: false; reason: "formatNotAllowed" | "tooManyRowsForPdf" | "tooManyColumnsForPdf" | "nothingToExport" } {
  if (!def.formats.includes(format)) return { ok: false, reason: "formatNotAllowed" };
  if (rowCount === 0) return { ok: false, reason: "nothingToExport" };
  if (format === "pdf" && rowCount > PDF_MAX_ROWS) return { ok: false, reason: "tooManyRowsForPdf" };
  if (format === "pdf" && columnCount > PDF_MAX_COLUMNS) return { ok: false, reason: "tooManyColumnsForPdf" };
  return { ok: true };
}

/** "order-book-2026-12-02.xlsx" */
export function exportFileName(key: ReportKey, format: ReportExportFormat, asOf: string): string {
  return `${key}-${asOf}.${format}`;
}
