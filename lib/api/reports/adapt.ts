/**
 * The http boundary of reports: the backend report engine's shapes (`list_reports`, `get_report`, `create_export`,
 * ADR 0109–0111, 0394) to the frontend's own (`ReportCatalogueEntry`, `ReportResult`, `ReportExportJob`).
 * Pure: no fetch, so tests feed it JSON. Frontend report keys stay (URLs, mock, tests); only this file maps them.
 */
import type { Schema } from "@/lib/api/core/typed";
import { recordHref } from "@/lib/api/operations/logic";
import { BACKEND_KEY_MAP, isFilterSet, ratio } from "./logic";
import type {
  ColumnSensitivity,
  ReportAskResult,
  ColumnTotal,
  ColumnType,
  FilterType,
  FilterValue,
  ReportCatalogue,
  ReportCatalogueEntry,
  ReportCategory,
  ReportCellValue,
  ReportChartSpec,
  ReportColumn,
  ReportExportFormat,
  ReportExportJob,
  ReportFilterDef,
  ReportGroup,
  ReportKey,
  ReportPhase,
  ReportQuery,
  ReportResult,
  ReportRow,
} from "./types";

type BackendKey = Schema<"ReportKey">;
type ServerColumn = Schema<"ReportColumnRead">;
type ServerFilter = Schema<"ReportFilterRead">;

/** The server's largest page (`MAX_LIMIT`); a larger `limit` is a 422. */
export const MAX_REPORT_LIMIT = 200;

/* ------------------------------------------------------------------ keys */

const KEY_MAP = BACKEND_KEY_MAP as Partial<Record<ReportKey, BackendKey>>;

const BACKEND_KEYS: readonly BackendKey[] = [
  "order-book",
  "shipment-register",
  "pending-documents",
  "receivables-ageing",
  "realisation-pending",
  "incentives-pending",
  "export-register",
  "lc",
  "sales",
  "margin",
  "freight",
  "licences",
];

/** Frontend report key → the backend's. Keys without a mapping are the same on both sides. */
export function toBackendKey(key: ReportKey): BackendKey {
  return (KEY_MAP[key] ?? key) as BackendKey;
}

/** The backend's report key → the frontend's, or null for a report the frontend doesn't have. */
export function fromBackendKey(
  key: string | null | undefined,
): ReportKey | null {
  if (!key) return null;
  for (const [fe, be] of Object.entries(KEY_MAP))
    if (be === key) return fe as ReportKey;
  return (BACKEND_KEYS as readonly string[]).includes(key)
    ? (key as ReportKey)
    : null;
}

/* ------------------------------------------------------------------ role-restricted columns */

/** Columns a role may not see (backend `app/core/reports.py`), by backend key. Absent from the server's columns = hidden. */
export const RESTRICTED: Partial<Record<BackendKey, string[]>> = {
  "order-book": ["supplier", "unit_cost", "balance_cost", "margin_pct"],
  "receivables-ageing": [
    "outstanding",
    "bucket_current",
    "bucket_1_30",
    "bucket_31_60",
    "bucket_61_90",
    "bucket_90_plus",
    "outstanding_base",
    "base_rate",
    "base_rate_date",
  ],
  "realisation-pending": [
    "invoice_value",
    "received",
    "outstanding",
    "awaiting_certificate",
    "outstanding_base",
  ],
  "incentives-pending": ["expected", "claimed", "received", "pending"],
  "export-register": ["invoice_value", "realised"],
  lc: ["amount", "utilised", "balance", "balance_base"],
  sales: ["value_base", "previous_base", "change", "share"],
  // Cost columns follow the caller's cost visibility (ADR 0110); revenue and obligation figures follow amounts.
  margin: ["revenue_base", "costed_cost_base", "costed_margin", "actual_cost_base", "actual_margin", "variance_base", "variance_driver"],
  freight: ["freight_base", "local_base", "per_teu_base"],
  licences: ["eo_required_base", "eo_fulfilled_base", "eo_balance_base"],
};

/* ------------------------------------------------------------------ presentation */

interface Presentation {
  category: ReportCategory;
  phase: ReportPhase;
  group: string | null;
  pin: string;
  /** Default-visible columns; null = all. */
  show: string[] | null;
  chart: ReportChartSpec | null;
}

const words = (s: string) => s.split(/\s+/).filter(Boolean);

/** What the server doesn't say: category, phase, chart, default grouping and columns (by frontend key). */
export const PRESENTATION: Partial<Record<ReportKey, Presentation>> = {
  "order-book": {
    category: "sales",
    phase: "C7",
    group: null,
    pin: "order_ref",
    show: words(
      "order_ref customer product ordered_qty shipped_qty balance_qty balance_value balance_value_base latest_ship_date days_late order_status",
    ),
    chart: {
      kind: "hbar",
      measure: "balance_value_base",
      dimension: "customer",
      top: 8,
    },
  },
  "shipment-register": {
    category: "shipments",
    phase: "C7",
    group: null,
    pin: "shipment_ref",
    show: words(
      "shipment_ref customer status phase pol pod etd eta carrier containers value risk_level",
    ),
    chart: { kind: "bar", measure: "count", dimension: "etd_month" },
  },
  "pending-documents": {
    category: "shipments",
    phase: "C7",
    group: "shipment",
    pin: "shipment_ref",
    show: words(
      "shipment_ref document status stage owner due_at overdue customer",
    ),
    chart: { kind: "hbar", measure: "count", dimension: "owner", top: 8 },
  },
  ageing: {
    category: "money",
    phase: "C7",
    group: null,
    pin: "invoice_ref",
    show: words(
      "invoice_ref customer currency due_date days_overdue bucket outstanding outstanding_base lc_secured",
    ),
    chart: {
      kind: "hbar",
      measure: "outstanding_base",
      dimension: "customer",
      top: 8,
    },
  },
  realisation: {
    category: "compliance",
    phase: "C7",
    group: null,
    pin: "invoice_ref",
    show: words(
      "invoice_ref declaration_number shipment_ref customer currency invoice_value received outstanding outstanding_base deadline days_left progress",
    ),
    chart: {
      kind: "bar",
      measure: "outstanding_base",
      dimension: "deadline_month",
    },
  },
  incentives: {
    category: "compliance",
    phase: "C7",
    group: "status",
    pin: "shipment_ref",
    show: words(
      "programme shipment_ref declaration_number status blocker currency expected pending claim_deadline days_left",
    ),
    chart: { kind: "hbar", measure: "count", dimension: "programme" },
  },
  "export-register": {
    category: "compliance",
    phase: "C7",
    group: null,
    pin: "invoice_ref",
    show: words(
      "invoice_ref invoice_date declaration_number port customer destination_country hs_codes fob_value fob_base bl_number realisation certificate_number",
    ),
    chart: { kind: "bar", measure: "fob_base", dimension: "invoice_month" },
  },
  lc: {
    category: "money",
    phase: "P1",
    group: null,
    pin: "lc",
    show: words(
      "lc buyer bank amount utilised balance balance_base latest_shipment expiry status",
    ),
    chart: { kind: "bar", measure: "balance_base", dimension: "expiry_month" },
  },
  sales: {
    category: "sales",
    phase: "P1",
    group: "product",
    pin: "dimension",
    show: null,
    chart: {
      kind: "hbar",
      measure: "value_base",
      dimension: "dimension",
      top: 10,
    },
  },
  margin: {
    category: "money",
    phase: "P1",
    group: null,
    pin: "shipment",
    show: words(
      "shipment buyer revenue_base costed_cost_base costed_margin actual_cost_base actual_margin variance_base variance_driver",
    ),
    chart: {
      kind: "diverging_bar",
      measure: "variance_base",
      dimension: "shipment",
      top: 12,
    },
  },
  freight: {
    category: "shipments",
    phase: "P1",
    group: null,
    pin: "shipment",
    show: words(
      "shipment lane carrier forwarder teu freight_base local_base per_teu_base transit_days on_time",
    ),
    chart: { kind: "hbar", measure: "per_teu_base", dimension: "lane", top: 8 },
  },
  licences: {
    category: "compliance",
    phase: "P1",
    group: null,
    pin: "licence",
    show: null,
    chart: { kind: "meter_list", measure: "fulfilled", dimension: "licence" },
  },
};

/* ------------------------------------------------------------------ columns and filters */

function columnType(c: ServerColumn): ColumnType {
  switch (c.type) {
    case "money":
      // No currency source at all: a plain number the table shows without a code.
      if (!c.currency && !c.currency_column) return "number";
      return c.currency ? "money_base" : "money";
    case "quantity":
      return "quantity";
    case "integer":
      return /(^days_|_days$)/.test(c.key) ? "days" : "number";
    case "rate":
      return "number";
    case "percent":
      return "percent";
    case "date":
    case "datetime":
    case "boolean":
    case "ref":
      return c.type;
    case "enum":
      return "status";
    case "text":
      if (c.key.endsWith("country")) return "country";
      if (c.key === "pol" || c.key === "pod") return "port";
      return "text";
    default:
      return "text";
  }
}

function optionLabels(
  options: { code: string; label: string }[] | null | undefined,
): Record<string, string> | undefined {
  if (!options?.length) return undefined;
  return Object.fromEntries(options.map((o) => [o.code, o.label]));
}

function sensitivity(c: ServerColumn): ColumnSensitivity | null {
  return c.restricted === "amounts"
    ? "finance"
    : c.restricted === "costs"
      ? "cost"
      : null;
}

/** Server columns → frontend columns, with the presentation (default-visible set, pinned column) of the report. */
export function toColumns(
  feKey: ReportKey,
  columns: ServerColumn[],
): ReportColumn[] {
  const pres = PRESENTATION[feKey];
  const pin = pres?.pin ?? columns.find((c) => c.type === "ref")?.key ?? null;
  return columns.map((c) => {
    const type = columnType(c);
    const labels = c.type === "enum" ? optionLabels(c.options) : undefined;
    const col: ReportColumn = {
      key: c.key,
      label: c.label,
      type,
      sortable: c.sortable,
      default_visible: !pres?.show || pres.show.includes(c.key),
      aggregate: c.summable ? "sum" : null,
      sensitivity: sensitivity(c),
      pinned: c.key === pin,
    };
    if (c.type === "enum") col.options = (c.options ?? []).map((o) => o.code);
    if (labels) col.option_labels = labels;
    return col;
  });
}

const FILTER_TYPE: Partial<Record<ServerFilter["type"], FilterType>> = {
  party: "party",
  user: "person",
  flag: "boolean",
  enum: "enum",
  currency: "currency",
  country: "country",
  port: "port",
  date_range: "date_range",
  text: "text",
};

/** Filters the bar can't draw (`product`, `shipment`) or the viewer sends on its own (`q`, `rate_source`) are left out. */
function toFilters(filters: ServerFilter[]): ReportFilterDef[] {
  const out: ReportFilterDef[] = [];
  for (const f of filters) {
    if (f.key === "q" || f.key === "rate_source" || f.key === "dimension")
      continue;
    const type = FILTER_TYPE[f.type];
    if (!type) continue;
    const def: ReportFilterDef = { key: f.key, label: f.label, type };
    if (type === "party")
      def.party_role = f.key === "supplier_id" ? "supplier" : "buyer";
    if (type === "enum") {
      def.options = (f.options ?? []).map((o) => o.code);
      const labels = optionLabels(f.options);
      if (labels) def.option_labels = labels;
    }
    if (f.multiple) def.multiple = true;
    out.push(def);
  }
  return out;
}

/* ------------------------------------------------------------------ catalogue */

/** One server definition as a catalogue entry, or null for a report the frontend doesn't have. */
export function toCatalogueEntry(
  d: Schema<"ReportDefinitionRead">,
): ReportCatalogueEntry | null {
  const key = fromBackendKey(d.key);
  if (!key) return null;
  const pres = PRESENTATION[key];
  const group_by = d.group_by.map((g) => ({ key: g.key, label: g.label }));
  const restricted = RESTRICTED[d.key] ?? [];
  const present = new Set(d.columns.map((c) => c.key));
  const defaultGroup =
    pres?.group && group_by.some((g) => g.key === pres.group)
      ? pres.group
      : null;
  return {
    key,
    screen: d.screen,
    title: d.title,
    description: d.description,
    category: pres?.category ?? "money",
    phase: pres?.phase ?? "P1",
    route: `/reports/${key}`,
    columns: toColumns(key, d.columns),
    filters: toFilters(d.filters),
    group_by,
    default_group_by: defaultGroup,
    default_sort: d.default_sort,
    requires: ["trade:read"],
    packs: null,
    chart: pres?.chart ?? null,
    formats: d.formats as ReportExportFormat[],
    available: true,
    unavailable_reason: null,
    hidden_columns: restricted.filter((k) => !present.has(k)),
    saved_view_count: 0,
    schedule_count: 0,
  };
}

export function toCatalogue(c: Schema<"ReportCatalogue">): ReportCatalogue {
  return {
    items: c.items.flatMap((d) => toCatalogueEntry(d) ?? []),
    base_currency: c.base_currency,
    time_zone: c.time_zone,
    home_pack: null,
  };
}

/* ------------------------------------------------------------------ query */

/** Reports without a `q` filter (backend `app/core/reports.py`); only receivables-ageing has `rate_source`. */
const NO_SEARCH: ReadonlySet<BackendKey> = new Set(["lc", "sales", "margin", "freight", "licences"]);

/** The set filters as the JSON object the backend takes (`q` and `rate_source` ride along when set). */
export function toBackendFilters(
  query: Pick<ReportQuery, "filters" | "q" | "rate_source">,
  backendKey: BackendKey,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(query.filters ?? {})) {
    if (!isFilterSet(v)) continue;
    if (typeof v === "object" && !Array.isArray(v)) {
      const range: { from?: string; to?: string } = {};
      if (v.from) range.from = v.from;
      if (v.to) range.to = v.to;
      out[k] = range;
    } else out[k] = v;
  }
  // The server answers 422 unknown_filter for a key the report doesn't define.
  if (query.q && !NO_SEARCH.has(backendKey)) out.q = query.q;
  if (query.rate_source && backendKey === "receivables-ageing")
    out.rate_source = query.rate_source;
  return out;
}

export interface BackendReportQuery {
  filters?: string;
  group_by?: string;
  sort?: string;
  cursor?: string;
  limit?: number;
  groups_only?: boolean;
}

/** `ReportQuery` → the `get_report` query string params. No `filters` when none are set; `limit` is clamped to 200. */
export function toBackendQuery(
  query: ReportQuery,
  backendKey: BackendKey,
): BackendReportQuery {
  const filters = toBackendFilters(query, backendKey);
  const out: BackendReportQuery = {};
  if (Object.keys(filters).length) out.filters = JSON.stringify(filters);
  if (query.group_by) out.group_by = query.group_by;
  if (query.sort) out.sort = query.sort;
  // Every group's subtotals and the totals, no rows (charts); needs group_by, and cursor/limit are ignored.
  if (query.groups_only && query.group_by) {
    out.groups_only = true;
    return out;
  }
  if (query.cursor) out.cursor = query.cursor;
  if (query.limit)
    out.limit = Math.max(1, Math.min(query.limit, MAX_REPORT_LIMIT));
  return out;
}

/* ------------------------------------------------------------------ result */

/** "0.1250" → "0.125", "2.0000" → "2". */
function trimZeros(v: string | null): string | null {
  return v && v.includes(".") ? v.replace(/\.?0+$/, "") : v;
}

type Amount = Schema<"ReportAmountRead">;

function cell(
  c: ServerColumn,
  type: ColumnType,
  values: ReportRow["cells"] | Record<string, boolean | number | string | null>,
): ReportCellValue {
  const v = values[c.key] ?? null;
  if (v === null) return null;
  switch (type) {
    case "money":
    case "money_base": {
      const currency =
        (c.currency_column ? values[c.currency_column] : null) ??
        c.currency ??
        null;
      // A row whose currency can't be read has no honest money value: "Not stated" beats a guessed code.
      return currency === null
        ? null
        : { amount: String(v), currency: String(currency) };
    }
    case "quantity": {
      const unit = c.unit_column ? values[c.unit_column] : null;
      return {
        value: String(v),
        unit: unit === null || unit === undefined ? "" : String(unit),
      };
    }
    case "percent":
      // The backend's percents are 0–100; the frontend's percent cell is a ratio it multiplies by 100.
      return trimZeros(ratio(String(v), "100", 6));
    default:
      return v as ReportCellValue;
  }
}

function total(
  c: ServerColumn,
  type: ColumnType,
  amounts: Amount[],
  base: string,
): ColumnTotal | null {
  const set = amounts.filter(
    (a) => a.amount !== null && a.amount !== undefined,
  );
  switch (type) {
    case "money":
    case "money_base":
      // A base total is null while any row lacks a rate: show it blank (no values), never a partial sum.
      return {
        kind: "money",
        values: set.map((a) => ({
          amount: a.amount as string,
          currency: a.currency ?? c.currency ?? base,
        })),
      };
    case "quantity":
      return {
        kind: "quantity",
        values: set.map((a) => ({
          value: a.amount as string,
          unit: a.unit ?? "",
        })),
      };
    case "number":
    case "days":
      return set.length
        ? { kind: "number", value: set[0].amount as string }
        : null;
    default:
      return null;
  }
}

function totalsOf(
  values: Record<string, Amount[]>,
  cols: Map<string, ServerColumn>,
  base: string,
): Record<string, ColumnTotal> {
  const out: Record<string, ColumnTotal> = {};
  for (const [key, amounts] of Object.entries(values)) {
    const c = cols.get(key);
    if (!c) continue;
    const t = total(c, columnType(c), amounts, base);
    if (t) out[key] = t;
  }
  return out;
}

/** `ReportData` → `ReportResult`. */
export function toReportResult(data: Schema<"ReportData">): ReportResult {
  const key = fromBackendKey(data.key) ?? (data.key as unknown as ReportKey);
  const base = data.base_currency;
  const cols = new Map(data.columns.map((c) => [c.key, c]));
  const types = new Map(data.columns.map((c) => [c.key, columnType(c)]));
  const refs = data.columns.filter((c) => c.type === "ref");
  const rows: ReportRow[] = data.rows.map((r) => {
    const cells: Record<string, ReportCellValue> = {};
    for (const c of data.columns)
      cells[c.key] = cell(c, types.get(c.key)!, r.values);
    const linked = refs.find((c) => r.links[c.key]);
    return {
      id: r.id,
      href: linked ? recordHref(linked.link_type, r.links[linked.key]) : null,
      group_key: r.group ?? null,
      cells,
    };
  });
  const groups: ReportGroup[] = data.groups.map((g) => ({
    key: g.key ?? "",
    label: g.label ?? "",
    count: g.count,
    totals: totalsOf(g.values, cols, base),
  }));
  const {
    q: _q,
    rate_source: _rs,
    ...applied
  } = data.filters as Record<string, unknown>;
  void _q;
  void _rs;
  const present = new Set(cols.keys());
  return {
    key,
    generated_at: data.generated_at,
    as_of: data.as_of,
    time_zone: data.time_zone,
    base_currency: base,
    columns: toColumns(key, data.columns),
    hidden_columns: (RESTRICTED[data.key] ?? []).filter((k) => !present.has(k)),
    group_by: data.group_by,
    sort: data.sort,
    applied_filters: applied as Record<string, FilterValue>,
    rows,
    next_cursor: data.next_cursor ?? null,
    total_count: data.totals.count,
    totals: totalsOf(data.totals.values, cols, base),
    groups,
    rates: data.rates,
    missing_rates: data.missing_rates,
    notes: data.notes,
  };
}

/* ------------------------------------------------------------------ export */

/** The `create_export` body for a report export (the same filters object as the run request). */
export function toExportBody(req: {
  report: ReportKey;
  format: ReportExportFormat;
  query: Omit<ReportQuery, "cursor" | "limit">;
  columns?: string[] | null;
}): Schema<"ExportCreate"> {
  return {
    report: toBackendKey(req.report),
    format: req.format as Schema<"ExportCreate">["format"],
    filters: toBackendFilters(req.query, toBackendKey(req.report)) as Schema<"ExportCreate">["filters"],
    group_by: req.query.group_by ?? null,
    sort: req.query.sort ?? null,
    columns: req.columns ?? null,
  };
}

/** `ExportRead` → the frontend's export job (the report key mapped back). */
export function toExportJob(job: Schema<"ExportRead">): ReportExportJob {
  return {
    ...job,
    report: (fromBackendKey(job.report) ?? job.report) as ReportKey,
  } as unknown as ReportExportJob;
}

/* ------------------------------------------------------------------ ask */

/**
 * `ReportAskRead` → the frontend's ask result: keys mapped back, `q` and `rate_source` lifted out of the filters.
 * An answer for a report the frontend doesn't have reads as "unsupported"; unknown alternatives are dropped.
 */
export function toAskResult(r: Schema<"ReportAskRead">): ReportAskResult {
  const key = fromBackendKey(r.report_key);
  const { q, rate_source, ...filters } = (r.query.filters ?? {}) as Record<
    string,
    unknown
  >;
  const answered = r.status === "answered" && key !== null;
  return {
    id: r.id,
    question: r.question,
    status: answered
      ? "answered"
      : r.status === "answered"
        ? "unsupported"
        : r.status,
    report_key: answered ? key : null,
    title: answered ? r.title : null,
    query: {
      filters: filters as ReportQuery["filters"],
      group_by: r.query.group_by ?? null,
      sort: r.query.sort ?? null,
      q: typeof q === "string" ? q : null,
      rate_source:
        typeof rate_source === "string"
          ? (rate_source as ReportQuery["rate_source"])
          : null,
    },
    explanation: r.explanation,
    confidence: r.confidence,
    alternatives: r.alternatives.flatMap((a) => {
      const k = fromBackendKey(a.report_key);
      return k ? [{ report_key: k, title: a.title, explanation: a.explanation }] : [];
    }),
    dropped: r.dropped.map((d) => ({ key: d.key, reason: d.reason })),
  };
}
