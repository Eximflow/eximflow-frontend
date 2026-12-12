/**
 * Reports domain types (screen group O: RPT-01…RPT-15).
 *
 * The backend's report endpoints are planned in API_PLAN §14 (`GET /reports`, `GET /reports/{key}`,
 * `/report-schedules` CRUD) but are not in openapi.json yet, so the contract for them is written here, shaped
 * like the rest of the API (cursor pages, `version` + ETag, `archived_at`, Money as decimal string + ISO code).
 * Everything that *is* in the contract comes from the generated schema: saved views (`SavedViewRead`), export
 * jobs (`ExportRead`), receivables ageing (`AgeingReport`), permissions, packs.
 *
 * When the backend publishes these schemas, replace the hand-written types below with `Schema<"…">` aliases
 * (the names are chosen to match: `ReportDefinitionRead`, `ReportResultRead`, `ReportScheduleRead`, …).
 */
import type { Money, Quantity, Tone } from "@/lib/api/core/types";
import type { Schema } from "@/lib/api/core/typed";
import type { Permission } from "@/lib/permissions-map";
import type { PackTerm } from "@/lib/packs";

export type { Money, Quantity };

/* ------------------------------------------------------------------ catalogue */

/** C7 reports (RPT-03…09) and P1 reports (RPT-10…14). The key is the URL segment after `/reports/`. */
export type ReportKey =
  | "order-book"
  | "shipment-register"
  | "pending-documents"
  | "ageing"
  | "realisation"
  | "incentives"
  | "export-register"
  | "lc"
  | "sales"
  | "margin"
  | "freight"
  | "licences";

export type ReportCategory = "sales" | "shipments" | "money" | "compliance";
export type ReportPhase = "C7" | "P1";

/**
 * How a cell is read and shown. The UI formats by type (money through lib/format, refs as mono chips, parties
 * with flags, countdown tone for deadlines); the export uses the same types for XLSX cell formats.
 */
export type ColumnType =
  | "text"
  | "ref"
  | "party"
  | "person"
  | "country"
  | "port"
  | "date"
  | "datetime"
  | "deadline"
  | "money"
  | "money_base"
  | "quantity"
  | "number"
  | "days"
  | "percent"
  | "status"
  | "tracks"
  | "boolean";

/**
 * What a role must hold to see a column. `finance`: amounts receivable/realised (finance:read, like the
 * operations summary's `amounts_visible`). `cost`: supplier costs and margins (backend can_see_costs).
 * Hidden columns are left out of rows and exports and listed in `ReportResult.hidden_columns`, so the UI can
 * say "Hidden for your role" instead of leaving a gap.
 */
export type ColumnSensitivity = "finance" | "cost";

export type Aggregate = "sum" | "avg" | "count" | "min" | "max";

export interface ReportColumn {
  key: string;
  /** English label from the server; the UI prefers `reports.columns.<key>` from the catalogue. */
  label: string;
  type: ColumnType;
  /** Label follows the home pack's word (e.g. "Shipping bill" / "EEI" / "Export declaration (MRN)"). */
  pack_term?: PackTerm | null;
  sortable: boolean;
  /** Shown before the person picks columns. */
  default_visible: boolean;
  /** How the column totals in group and report footers; null = no total. */
  aggregate: Aggregate | null;
  sensitivity?: ColumnSensitivity | null;
  /** For `status` columns: the codes it can hold (labels in `reports.status.<code>`). */
  options?: string[];
  /** Pinned at the start of the table (the reference column). */
  pinned?: boolean;
  /** For `status` columns from the server: code → the server's label (used when there is no translation). */
  option_labels?: Record<string, string>;
}

export type FilterType = "date_range" | "enum" | "party" | "person" | "country" | "currency" | "port" | "text" | "boolean" | "number_range";

export interface ReportFilterDef {
  key: string;
  label: string;
  type: FilterType;
  /** For `enum`: allowed codes. */
  options?: string[];
  /** Several values allowed (`?status=a&status=b`). */
  multiple?: boolean;
  /** Party filters: the role the picker offers. */
  party_role?: "buyer" | "supplier" | "forwarder" | "carrier" | "bank" | null;
  pack_term?: PackTerm | null;
  /** Text filters: substring (default) or starts-with (codes such as HS). */
  match?: "contains" | "prefix";
  /** For `enum` filters from the server: code → the server's label. */
  option_labels?: Record<string, string>;
}

export interface GroupOption {
  key: string;
  label: string;
}

/** The chart a report opens with (dataviz: the data's job picks the form). */
export type ChartKind = "bar" | "stacked_bar" | "hbar" | "line" | "area" | "segmented" | "meter_list" | "diverging_bar";

export interface ReportChartSpec {
  kind: ChartKind;
  /** The numeric column plotted (money_base, number, quantity, days, percent). */
  measure: string;
  /** Category axis: a group-by key or a period ("month" of a date column). */
  dimension: string;
  /** Split each category by this (stacked/grouped); the series count is capped at 8 with the tail in "Other". */
  series_by?: string | null;
  /** Show at most this many categories, largest first; the rest fold into "Other". */
  top?: number | null;
}

export interface ReportDefinition {
  key: ReportKey;
  /** RPT-xx id, matches `x-screens`. */
  screen: string;
  title: string;
  description: string;
  category: ReportCategory;
  phase: ReportPhase;
  /** Route of the dedicated page; every report also opens in the generic viewer `/reports/[key]`. */
  route: string;
  columns: ReportColumn[];
  filters: ReportFilterDef[];
  group_by: GroupOption[];
  default_group_by: string | null;
  /** `"-etd"` = descending. */
  default_sort: string;
  /** Required to run it at all (403 otherwise). */
  requires: Permission[];
  /** When set, any one of these opens the report instead of all of `requires` (the P1 money reports: trade:read or finance:read). */
  requires_any?: Permission[];
  /** Only for workspaces with one of these packs enabled (realisation, incentives, licences); null = every pack. */
  packs: string[] | null;
  chart: ReportChartSpec | null;
  /** Exports allowed for this report. */
  formats: ReportExportFormat[];
}

/** What `GET /reports` returns per report: the definition plus whether this person/workspace can run it. */
export interface ReportCatalogueEntry extends ReportDefinition {
  available: boolean;
  /** Why it isn't available: a missing permission or a pack the workspace hasn't enabled. */
  unavailable_reason: "forbidden" | "pack_not_enabled" | null;
  /** Columns this role won't see (the viewer says "Hidden for your role"). */
  hidden_columns: string[];
  /** Saved views of this report the person can see (personal + team). */
  saved_view_count: number;
  schedule_count: number;
}

export interface ReportCatalogue {
  items: ReportCatalogueEntry[];
  base_currency: string;
  home_pack: string | null;
  time_zone?: string;
}

/* ------------------------------------------------------------------ running a report */

/** One filter's value: a code, codes, a date/number range or a flag. */
export type FilterValue = string | string[] | boolean | { from?: string | null; to?: string | null };

export interface ReportQuery {
  filters?: Record<string, FilterValue | undefined>;
  group_by?: string | null;
  /** Column key, `-` prefix for descending. */
  sort?: string | null;
  /** Free-text search across text/ref/party columns. */
  q?: string | null;
  /** FX rate source used for base-currency columns (ageing and every `money_base` column). */
  rate_source?: Schema<"FxRateSource"> | null;
  /** Every group's subtotals and the totals, no rows (charts). Needs `group_by`. */
  groups_only?: boolean;
  cursor?: string | null;
  limit?: number | null;
}

export interface PartyCell {
  id: string;
  name: string;
  country: string;
}

export interface PersonCell {
  id: string;
  name: string;
}

export type TrackState = "done" | "active" | "waiting" | "blocked" | "not_started";

export interface TrackCell {
  ops: TrackState;
  documents: TrackState;
  money: TrackState;
  regulatory: TrackState;
}

export type ReportCellValue = string | number | boolean | Money | Quantity | PartyCell | PersonCell | TrackCell | null;

export interface ReportRow {
  id: string;
  /** The record the row opens (`/shipments/…`, `/sales-orders/…`). */
  href: string | null;
  /** Group the row belongs to when the query has `group_by`. */
  group_key?: string | null;
  cells: Record<string, ReportCellValue>;
  /** Row-level tone for the row marker (overdue, at risk). */
  tone?: Tone | null;
}

/** A footer/group total for one column. Money in FC totals per currency (never converted on the client). */
export type ColumnTotal =
  | { kind: "money"; values: Money[] }
  | { kind: "quantity"; values: Quantity[] }
  | { kind: "number"; value: string }
  | { kind: "count"; value: number };

export interface ReportGroup {
  key: string;
  label: string;
  count: number;
  totals: Record<string, ColumnTotal>;
}

export interface FxRateUsed {
  currency: string;
  rate: string;
  rate_date: string;
  source: Schema<"FxRateSource">;
}

export interface ReportResult {
  key: ReportKey;
  generated_at: string;
  /** The date the figures are as of, in the workspace time zone (YYYY-MM-DD). */
  as_of: string;
  time_zone: string;
  base_currency: string;
  /** Columns this person sees, in display order. */
  columns: ReportColumn[];
  hidden_columns: string[];
  group_by: string | null;
  sort: string;
  /** Filters the server applied (normalised: unknown keys dropped). */
  applied_filters: Record<string, FilterValue>;
  rows: ReportRow[];
  next_cursor: string | null;
  /** Rows matching the filters (all pages). */
  total_count: number;
  /** Totals over every matching row (all pages). */
  totals: Record<string, ColumnTotal>;
  /** Every group (all pages), in display order. */
  groups: ReportGroup[];
  /** Rates used for base-currency columns, and currencies with no rate (their base amounts are null). */
  rates: FxRateUsed[];
  missing_rates: string[];
  /** Server notes about the figures (for example why base amounts are blank). */
  notes?: string[];
}

/* ------------------------------------------------------------------ saved views */

export type SavedView = Schema<"SavedViewRead">;

/** What a saved report view remembers (stored in `SavedView.filters` under short keys, plus `group_by`). */
export interface ReportViewState {
  filters: Record<string, FilterValue>;
  group_by: string | null;
  sort: string | null;
  q: string | null;
  /** Visible columns in order; null = the report's defaults. */
  columns: string[] | null;
  chart: Pick<ReportChartSpec, "kind" | "measure" | "dimension" | "series_by"> | null;
  /** What the viewer shows. */
  show: "table" | "chart" | "both";
}

export interface ReportView {
  id: string;
  report_key: ReportKey;
  name: string;
  scope: Schema<"SavedViewScope">;
  owner_user_id: string | null;
  state: ReportViewState;
  version: number;
  updated_at: string;
}

/* ------------------------------------------------------------------ export */

export type ReportExportFormat = "xlsx" | "csv" | "pdf";

export interface ReportExportRequest {
  report: ReportKey;
  format: ReportExportFormat;
  query: Omit<ReportQuery, "cursor" | "limit">;
  /** Columns in order; hidden columns are dropped by the server. */
  columns?: string[] | null;
  saved_view_id?: string | null;
}

/**
 * An export job (`ExportRead`) for a report: `resource` is `report:<key>` and PDF is allowed. `report` is this
 * catalogue's key (the contract's `ReportKey` names fewer reports, some differently).
 */
export type ReportExportJob = Omit<Schema<"ExportRead">, "resource" | "format" | "report"> & {
  resource: string;
  report: ReportKey;
  format: ReportExportFormat;
};

/* ------------------------------------------------------------------ schedules (RPT-15) */

export type ScheduleFrequency = "daily" | "weekly" | "monthly";
export type ScheduleStatus = "pending_approval" | "active" | "paused" | "rejected";

export type ScheduleTarget = { kind: "report"; report_key: ReportKey; saved_view_id?: string | null } | { kind: "dashboard"; dashboard_id: string };

/** A recipient: a workspace member (by id) or an email address. Emails outside the workspace are external. */
export interface ScheduleRecipient {
  user_id?: string | null;
  email: string;
  name?: string | null;
  /** Set by the server: not a member of this workspace (the schedule then needs an approval). */
  external?: boolean;
}

export interface ScheduleCadence {
  frequency: ScheduleFrequency;
  /** ISO weekdays 1 (Mon) … 7 (Sun); weekly only. */
  weekdays?: number[] | null;
  /** 1–28, or -1 for the last day of the month; monthly only. */
  day_of_month?: number | null;
  /** Local time "HH:MM" (24 h) in `timezone`. */
  time: string;
  /** IANA zone the time is in (defaults to the creator's zone). */
  timezone: string;
}

export interface ReportSchedule {
  id: string;
  name: string;
  target: ScheduleTarget;
  cadence: ScheduleCadence;
  format: ReportExportFormat;
  recipients: ScheduleRecipient[];
  subject: string | null;
  message: string | null;
  /** Skip the email when the report has no rows. */
  skip_if_empty: boolean;
  status: ScheduleStatus;
  /** The approval created for external recipients (status `pending_approval`). */
  approval_id: string | null;
  rejection_reason: string | null;
  next_run_at: string | null;
  last_run_at: string | null;
  last_run_status: ScheduleRunStatus | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  version: number;
}

export interface ReportScheduleCreate {
  name: string;
  target: ScheduleTarget;
  cadence: ScheduleCadence;
  format: ReportExportFormat;
  recipients: ScheduleRecipient[];
  subject?: string | null;
  message?: string | null;
  skip_if_empty?: boolean;
}

export type ReportScheduleUpdate = Partial<ReportScheduleCreate>;

export type ScheduleRunStatus = "sent" | "skipped_empty" | "failed";

export interface ScheduleRun {
  id: string;
  schedule_id: string;
  ran_at: string;
  status: ScheduleRunStatus;
  recipient_count: number;
  row_count: number | null;
  file_name: string | null;
  error: string | null;
  /** "schedule" or a person's "Send now". */
  trigger: "schedule" | "manual";
}

export interface ScheduleListQuery {
  report_key?: ReportKey | null;
  dashboard_id?: string | null;
  status?: ScheduleStatus | null;
  include_archived?: boolean;
  cursor?: string | null;
  limit?: number | null;
}

/* ------------------------------------------------------------------ dashboards */

export type WidgetKind = Schema<"WidgetKind">;
export type WidgetSize = Schema<"WidgetSize">;

/**
 * A widget, from the generated `WidgetRead` with the frontend's own report keys and filter values (the HTTP
 * adapter maps backend report keys both ways). `unavailable: true` means the caller's role can't see its data.
 */
export type DashboardWidget = Omit<Schema<"WidgetRead">, "report_key" | "filters" | "unavailable"> & {
  report_key: ReportKey;
  /** Filters on top of the view's (e.g. this quarter). */
  filters: Record<string, FilterValue>;
  unavailable?: boolean;
};

/** The generated `DashboardRead` with frontend widgets. */
export type Dashboard = Omit<Schema<"DashboardRead">, "widgets"> & { widgets: DashboardWidget[] };

/** The generated `DashboardCreate` with optional defaults and frontend widgets (ids are kept on update only). */
export type DashboardCreate = { name: string } & Partial<Pick<Schema<"DashboardCreate">, "description" | "scope" | "is_default">> & {
    widgets?: (DashboardWidget | Omit<DashboardWidget, "id">)[];
  };

export type DashboardUpdate = Partial<Pick<NonNullable<Schema<"DashboardUpdate">>, "description">> & {
  name?: string;
  is_default?: boolean;
  widgets?: (DashboardWidget | Omit<DashboardWidget, "id">)[];
};

/* ------------------------------------------------------------------ AI twin */

export type ReportAskStatus = Schema<"ReportQuestionStatus">; // "answered" | "unsupported" | "failed"

/** "Ask in words": the AI turns a question into a report query the person can open and edit. */
export interface ReportAskResult {
  id: string;
  question: string;
  status: ReportAskStatus;
  /** Frontend key; null unless answered. */
  report_key: ReportKey | null;
  title: string | null;
  /** Frontend-shaped: q and rate_source lifted out of filters. */
  query: Omit<ReportQuery, "cursor" | "limit">;
  /** One sentence on how the question was read ("Receivables ageing, buyers in Germany, 60+ days"). */
  explanation: string;
  confidence: number;
  /** Other readings when unsure (up to 3). */
  alternatives: { report_key: ReportKey; title: string; explanation: string }[];
  /** Parts of the question the report can't apply (a filter key, "group_by" or "sort"). */
  dropped: { key: string; reason: string }[];
}

export interface ReportHighlight {
  text: string;
  tone: Tone;
  /** Rows the line is about (evidence: clicking highlights them). */
  row_ids: string[];
  /** The figure the line is built from, for the evidence popover. */
  figure?: { column: string; value: string } | null;
}

export interface ReportSummary {
  key: ReportKey;
  highlights: ReportHighlight[];
  confidence: number;
  generated_at: string;
}
