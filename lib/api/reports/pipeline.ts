/**
 * What the reports API does to a report's rows, written once: filter (by the report's declared filters only),
 * search, hide columns the role can't see, sort, group with subtotals, total, page with a cursor. The mock
 * server runs every report through it; the http adapter runs the ageing report through it after mapping
 * `GET /payments/ageing` (the one report with a real endpoint today), so both modes answer the same shape.
 */
import type { Permission } from "@/lib/permissions-map";
import { computeTotals, groupRows, normaliseFilters, orderByGroups, sortRows, splitColumns } from "./logic";
import type { FilterValue, FxRateUsed, ReportDefinition, ReportQuery, ReportResult, ReportRow } from "./types";

export type DimValue = string | number | boolean | null | undefined;

/** A row before the pipeline: cells plus the raw values filters and group-bys read (`dims`). */
export interface EngineRow extends ReportRow {
  dims: Record<string, DimValue>;
  /** Labels for group keys (`dims[k]` → label), e.g. a buyer id → its name. */
  labels?: Record<string, string>;
}

export interface PipelineContext {
  permissions: readonly (Permission | string)[];
  /** "Today" in the workspace zone (YYYY-MM-DD). */
  today: string;
  timeZone: string;
  baseCurrency: string;
  generatedAt: string;
  rates: FxRateUsed[];
  missingRates: string[];
  /** Label for a group key when rows don't carry one (status codes, months). */
  groupLabel?: (groupBy: string, key: string) => string;
}

export const DEFAULT_LIMIT = 100;
export const MAX_LIMIT = 500;

function matchesFilter(def: ReportDefinition, key: string, value: FilterValue, row: EngineRow): boolean {
  const f = def.filters.find((x) => x.key === key);
  if (!f) return true;
  const raw = row.dims[key];
  if (f.type === "boolean") return value === true ? raw === true : true;
  if (f.type === "date_range" || f.type === "number_range") {
    if (raw === null || raw === undefined) return false;
    const r = value as { from?: string | null; to?: string | null };
    const v = String(raw).slice(0, f.type === "date_range" ? 10 : undefined);
    if (f.type === "number_range") {
      const n = Number(raw);
      return (!r.from || n >= Number(r.from)) && (!r.to || n <= Number(r.to));
    }
    return (!r.from || v >= r.from) && (!r.to || v <= r.to);
  }
  if (raw === null || raw === undefined) return false;
  const s = String(raw);
  if (f.type === "text") {
    const needle = String(Array.isArray(value) ? value[0] : value).toLowerCase();
    return f.match === "prefix" ? s.toLowerCase().replace(/\./g, "").startsWith(needle.replace(/\./g, "")) : s.toLowerCase().includes(needle);
  }
  const list = Array.isArray(value) ? value : [String(value)];
  return list.includes(s);
}

function searchable(row: EngineRow): string {
  return Object.values(row.cells)
    .map((v) => {
      if (v === null || v === undefined) return "";
      if (typeof v === "string") return v;
      if (typeof v === "object" && "name" in v) return v.name;
      return "";
    })
    .join(" ")
    .toLowerCase();
}

/** Filters whose meaning rests on a column (the server drops them with that column: margin's `below_costed` needs the variance). */
const FILTER_NEEDS: Record<string, string> = { below_costed: "variance_base" };

/**
 * The definition as one person gets it: like the server's `visible()`, a filter or group-by that rests on a column
 * they can't see is dropped with the column (so a viewer can't group margin by its cost driver).
 */
export function gateDefinition<T extends Pick<ReportDefinition, "columns" | "filters" | "group_by">>(def: T, permissions: readonly (Permission | string)[]): T {
  const { hidden } = splitColumns(def as unknown as ReportDefinition, permissions);
  if (!hidden.length) return def;
  const gone = new Set(hidden);
  return {
    ...def,
    filters: def.filters.filter((f) => !gone.has(f.key) && !gone.has(FILTER_NEEDS[f.key] ?? "")),
    group_by: def.group_by.filter((g) => !gone.has(g.key)),
  };
}

/** Filter, search, sort, group, total and page a report's rows for one person. */
export function runPipeline(fullDef: ReportDefinition, input: readonly EngineRow[], query: ReportQuery, ctx: PipelineContext): ReportResult {
  const def = gateDefinition(fullDef, ctx.permissions);
  const filters = normaliseFilters(def, query.filters);
  let rows = input.filter((r) => Object.entries(filters).every(([k, v]) => matchesFilter(def, k, v, r)));
  const q = query.q?.trim().toLowerCase();
  if (q) rows = rows.filter((r) => searchable(r).includes(q));

  const { visible, hidden } = splitColumns(def, ctx.permissions);
  const canSort = (s: string | null | undefined) => {
    if (!s) return false;
    const k = s.replace(/^-/, "");
    return visible.some((c) => c.key === k && c.sortable);
  };
  const sort = canSort(query.sort) ? query.sort! : canSort(def.default_sort) ? def.default_sort : "";
  rows = sortRows(rows, sort || null);

  // Omitted = the report's default grouping; null = no grouping.
  const requested = query.group_by === undefined ? def.default_group_by : query.group_by;
  const groupBy = requested && def.group_by.some((g) => g.key === requested) ? requested : null;
  let groups: ReportResult["groups"] = [];
  if (groupBy) {
    rows = rows.map((r) => ({ ...r, group_key: r.dims[groupBy] === null || r.dims[groupBy] === undefined ? "" : String(r.dims[groupBy]) }));
    const labels = new Map<string, string>();
    for (const r of rows) if (r.group_key && r.labels?.[groupBy]) labels.set(r.group_key, r.labels[groupBy]);
    const options = def.columns.find((c) => c.key === groupBy)?.options;
    groups = groupRows(rows, visible, (k) => labels.get(k) ?? ctx.groupLabel?.(groupBy, k) ?? k, options);
    rows = orderByGroups(rows, groups);
  }

  const totals = computeTotals(rows, visible);
  const limit = Math.max(1, Math.min(query.limit ?? DEFAULT_LIMIT, MAX_LIMIT));
  const start = query.cursor ? Math.max(0, Number.parseInt(query.cursor, 10) || 0) : 0;
  const page = rows.slice(start, start + limit);
  const keep = new Set(visible.map((c) => c.key));

  return {
    key: def.key,
    generated_at: ctx.generatedAt,
    as_of: ctx.today,
    time_zone: ctx.timeZone,
    base_currency: ctx.baseCurrency,
    columns: visible,
    hidden_columns: hidden,
    group_by: groupBy,
    sort,
    applied_filters: filters,
    rows: page.map((r) => ({
      id: r.id,
      href: r.href,
      group_key: groupBy ? (r.group_key ?? "") : null,
      tone: r.tone ?? null,
      cells: Object.fromEntries(Object.entries(r.cells).filter(([k]) => keep.has(k))),
    })),
    next_cursor: start + limit < rows.length ? String(start + limit) : null,
    total_count: rows.length,
    totals,
    groups,
    rates: ctx.rates,
    missing_rates: ctx.missingRates,
  };
}
