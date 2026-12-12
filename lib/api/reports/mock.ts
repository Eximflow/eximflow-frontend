/**
 * Mock adapter for reports: the report catalogue and every report computed from the synthetic book of business
 * (`fixtures.ts` → `engine.ts`), report exports as jobs, scheduled reports and dashboards in memory with the
 * backend's rules:
 *
 * - Reports: 403 without the report's permission, 404 when the workspace's packs don't have the report,
 *   finance/cost columns hidden by role (never sent), totals over all rows, cursor pages.
 * - Schedules: validation (422 with field paths), outside recipients → `pending_approval` + an approval
 *   (rule 4: nothing leaves without approval), adding an outside recipient re-opens the approval, only
 *   `active ↔ paused` toggles, "Send now" only once approved, If-Match on every write (428 without, 412 stale),
 *   archive/restore, only the creator or a workspace manager edits.
 * - Dashboards: ≤ 12 widgets, widgets must reference a report and a numeric measure, team dashboards need
 *   `settings:manage`, one team default, archiving a dashboard a schedule emails → 409 has_dependents.
 * - Saved views run on F0's `/saved-views` mock (page `report:<key>`); deleting one that a schedule or widget
 *   uses → 409 has_dependents.
 *
 * Who "I" am, my permissions, the workspace (base currency, zone, packs) and the AI switch come from F0's demo
 * sign-in and /me mock; tests override any of them with `reportsMock.configure()`.
 */
import { apiErrorFrom, createMockStore, mockError, mockResponse, DAY, HOUR, type ApiError } from "@/lib/api/core";
import { versionOf } from "@/lib/api/core/etag";
import type { Page } from "@/lib/api/core/types";
import { savedViewsStore } from "@/lib/api/saved-views";
import { mockAiFeatures } from "@/lib/api/me/mock";
import { MOCK_ENABLED_PACKS } from "@/lib/api/me/packs-fixtures";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import { currentDemo, DEMO_IDENTITIES, DEMO_WORKSPACES } from "@/lib/auth/demo";
import { demoPerson } from "@/lib/auth/demo-person";
import { packCodeFor } from "@/lib/packs";
import { ROLE_PERMISSIONS, type Permission } from "@/lib/permissions-map";
import type { CreateOpts, ReportsApi } from "./api";
import { LICENCE_PROGRAMMES, REPORTS, reportDefinition } from "./catalogue";
import { gateDefinition } from "./pipeline";
import { REALISATION_DAYS, runReport, type EngineContext } from "./engine";
import { buildDataset, uid, type FxDataset } from "./fixtures";
import { interpretQuestion, reportHighlights } from "./insights";
import {
  cellLabel,
  approvalFingerprint,
  asksApprovalAgain,
  classifyRecipients,
  datePreset,
  exportFileName,
  exportGuard,
  needsApproval,
  nextRunAt,
  reportAvailability,
  reportViewPage,
  scheduleTransition,
  splitColumns,
  validateDashboard,
  validateSchedule,
  viewStateToSavedView,
} from "./logic";
import { createViewVia, deleteViewVia, listViewsVia, updateViewVia } from "./views";
import type {
  Dashboard,
  DashboardCreate,
  DashboardUpdate,
  DashboardWidget,
  ReportCatalogue,
  ReportDefinition,
  ReportExportJob,
  ReportExportRequest,
  ReportKey,
  ReportResult,
  ReportSchedule,
  ReportScheduleCreate,
  ReportScheduleUpdate,
  ScheduleListQuery,
  ScheduleRun,
} from "./types";

/* ------------------------------------------------------------------ session and workspace */

interface Overrides {
  permissions?: readonly Permission[];
  userId?: string;
  baseCurrency?: string;
  enabledPacks?: readonly string[];
  ai?: boolean;
  /** Export jobs are ready this long after they start (tests: 0). */
  exportRunMs?: number;
}

let overrides: Overrides = {};

function session() {
  const d = currentDemo();
  const identity = d?.identity ?? DEMO_IDENTITIES.demo_owner;
  const ws = DEMO_WORKSPACES.find((w) => w.org === d?.org) ?? DEMO_WORKSPACES[0];
  const homePack = packCodeFor(ws.country);
  return {
    userId: overrides.userId ?? identity.userId,
    permissions: (overrides.permissions ?? ROLE_PERMISSIONS[identity.role]) as readonly Permission[],
    baseCurrency: overrides.baseCurrency ?? ws.currency,
    timeZone: ws.timezone,
    homePack,
    enabledPacks: overrides.enabledPacks ?? (ws.country === "IN" ? MOCK_ENABLED_PACKS : ["EU", "US"]),
    fiscalStartMonth: ws.country === "IN" ? 4 : 1,
    ai: overrides.ai ?? mockAiFeatures().features.find((f) => f.key === "purser")?.enabled ?? true,
    askAi: overrides.ai ?? mockAiFeatures().features.find((f) => f.key === "report_questions")?.enabled ?? true,
  };
}

const MEMBERS = Object.values(DEMO_IDENTITIES).map((p) => ({ id: p.userId, email: p.email, name: p.name }));
const has = (p: Permission) => session().permissions.includes(p);

function engineCtx(): EngineContext {
  const s = session();
  return { now: Date.now(), timeZone: s.timeZone, baseCurrency: s.baseCurrency, permissions: s.permissions, fiscalStartMonth: s.fiscalStartMonth, realisationDays: REALISATION_DAYS[s.homePack] ?? 270, homePack: s.homePack };
}

/* ------------------------------------------------------------------ problems */

function forbidden(detail: string): ApiError {
  return mockError(403, detail, { code: "forbidden" }, "Not allowed");
}

const FIELD_TEXT: Record<string, string> = {
  nameRequired: "Name it",
  nameTooLong: "Keep the name shorter",
  targetRequired: "Choose a report or dashboard",
  cadenceRequired: "Choose when it sends",
  timeInvalid: "Use a time like 08:30",
  timezoneInvalid: "Choose a time zone",
  weekdaysRequired: "Pick at least one day",
  weekdaysInvalid: "Pick days of the week",
  dayOfMonthInvalid: "Pick a day from 1 to 28, or the last day",
  frequencyInvalid: "Choose daily, weekly or monthly",
  formatNotAllowed: "This report can't be sent in that format",
  recipientsRequired: "Add at least one recipient",
  tooManyRecipients: "At most 20 recipients",
  emailInvalid: "Enter an email address",
  emailDuplicate: "This address is already on the list",
  subjectTooLong: "Keep the subject shorter",
  messageTooLong: "Keep the message shorter",
  tooManyWidgets: "A dashboard holds at most 12 widgets",
  unknownReport: "Choose a report",
  kindInvalid: "Choose a widget type",
  measureInvalid: "Choose a number to show",
  groupByInvalid: "This report can't be grouped that way",
  groupByRequired: "Choose what to chart by",
  nameTaken: "There's already a dashboard with this name",
  questionTooShort: "Ask in at least 3 characters",
};

/** 422 with one issue per field, `loc` like the backend's (["body", "recipients", 0, "email"]). */
function validation(fields: Record<string, string>): ApiError {
  return apiErrorFrom({
    title: "Validation failed",
    status: 422,
    detail: "Check the highlighted fields.",
    errors: Object.entries(fields).map(([path, code]) => ({ loc: ["body", ...path.split(".").map((p) => (/^\d+$/.test(p) ? Number(p) : p))], msg: FIELD_TEXT[code] ?? code, type: code })),
  });
}

function requireIfMatch(ifMatch: string | null | undefined): number {
  const v = versionOf(ifMatch ?? null);
  if (v === null) throw mockError(428, "Send the version you loaded (If-Match).", { code: "precondition_required" }, "Precondition required");
  return v;
}

function checkVersion(current: number, ifMatch: string | null | undefined) {
  const v = requireIfMatch(ifMatch);
  if (v !== current) throw mockError(412, "Someone changed this after you loaded it. Reload and try again.", { current_version: current }, "The record changed since you loaded it");
}

/* ------------------------------------------------------------------ state */

let dataset: FxDataset | null = null;
function data(): FxDataset {
  // Rebuilt every few hours so relative dates don't drift during a long demo.
  if (!dataset || Date.now() - dataset.now > 6 * HOUR) dataset = buildDataset();
  return dataset;
}

const owner = DEMO_IDENTITIES.demo_owner.userId;
// F0's saved-views mock (lib/api/saved-views) owns personal views as the demo session's person (`demoPerson()`), so personal report
// views are seeded and counted under that id too; the catalogue also counts the signed-in demo identity's views.
const viewOwner = () => demoPerson().id;
const ids = { view: (n: number) => uid("rvw", n), schedule: (n: number) => uid("rsc", n), dashboard: (n: number) => uid("rdb", n), approval: (n: number) => uid("apr", n) };

function seedViews() {
  const now = Date.now();
  const fy = datePreset("this_fy", now, "Asia/Kolkata", 4);
  const views: [number, ReportKey, string, "team" | "user", Parameters<typeof viewStateToSavedView>[0]][] = [
    [1, "order-book", "Delayed lines by buyer", "team", { filters: { delayed: true }, group_by: "buyer", sort: "-delay_days", q: null, columns: null, chart: null, show: "both" }],
    [2, "export-register", "This financial year by destination", "team", { filters: { invoice_date: fy }, group_by: "country", sort: "-invoice_date", q: null, columns: null, chart: { kind: "bar", measure: "fob_base", dimension: "country" }, show: "both" }],
    [3, "ageing", "Overdue only", "user", { filters: { overdue_only: true }, group_by: null, sort: "-total_base", q: null, columns: null, chart: null, show: "table" }],
    [4, "shipment-register", "At sea now", "user", { filters: { phase: ["in_transit"] }, group_by: "carrier", sort: "eta", q: null, columns: ["shipment", "buyer", "carrier", "pod", "eta", "exceptions"], chart: null, show: "table" }],
  ];
  for (const [n, key, name, scope, state] of views) {
    const id = ids.view(n);
    if (savedViewsStore.has(id)) continue;
    const body = viewStateToSavedView(state);
    const at = new Date(now - n * 3 * DAY).toISOString();
    savedViewsStore.create({ id, page: reportViewPage(key) as never, name, scope, owner_user_id: scope === "user" ? viewOwner() : null, created_at: at, updated_at: at, ...body });
  }
}

function seedSchedules(): ReportSchedule[] {
  const now = Date.now();
  const base = { subject: null, message: null, skip_if_empty: false, rejection_reason: null, archived_at: null, version: 1, created_by: owner, last_run_status: "sent" as const };
  const at = (d: number) => new Date(now + d * DAY).toISOString();
  const rows: ReportSchedule[] = [
    {
      ...base,
      id: ids.schedule(1),
      name: "Monday order book",
      target: { kind: "report", report_key: "order-book", saved_view_id: ids.view(1) },
      cadence: { frequency: "weekly", weekdays: [1], time: "08:00", timezone: "Asia/Kolkata" },
      format: "xlsx",
      recipients: classifyRecipients([{ email: DEMO_IDENTITIES.demo_owner.email }, { email: DEMO_IDENTITIES.demo_sales.email }], MEMBERS),
      status: "active",
      approval_id: null,
      next_run_at: null,
      last_run_at: at(-2),
      created_at: at(-40),
      updated_at: at(-40),
    },
    {
      ...base,
      id: ids.schedule(2),
      name: "Month-end ageing for our accountants",
      target: { kind: "report", report_key: "ageing", saved_view_id: null },
      cadence: { frequency: "monthly", day_of_month: -1, time: "18:00", timezone: "Asia/Kolkata" },
      format: "pdf",
      recipients: classifyRecipients([{ email: DEMO_IDENTITIES.demo_finance.email }, { email: "ledger@harbourview-accounts.example", name: "Harbourview Accounts" }], MEMBERS),
      message: "Month-end receivables, as agreed.",
      status: "pending_approval",
      approval_id: ids.approval(1),
      next_run_at: null,
      last_run_at: null,
      last_run_status: null,
      created_by: DEMO_IDENTITIES.demo_finance.userId,
      created_at: at(-1),
      updated_at: at(-1),
    },
    {
      ...base,
      id: ids.schedule(3),
      name: "Documents due, every morning",
      target: { kind: "report", report_key: "pending-documents", saved_view_id: null },
      cadence: { frequency: "daily", time: "07:30", timezone: "Asia/Kolkata" },
      format: "csv",
      recipients: classifyRecipients([{ email: DEMO_IDENTITIES.demo_ops.email }, { email: DEMO_IDENTITIES.demo_ops2.email }], MEMBERS),
      skip_if_empty: true,
      status: "paused",
      approval_id: null,
      next_run_at: null,
      last_run_at: at(-9),
      last_run_status: "skipped_empty",
      created_by: DEMO_IDENTITIES.demo_ops.userId,
      created_at: at(-60),
      updated_at: at(-8),
    },
    {
      ...base,
      id: ids.schedule(4),
      name: "Owner overview, Friday evening",
      target: { kind: "dashboard", dashboard_id: ids.dashboard(1) },
      cadence: { frequency: "weekly", weekdays: [5], time: "17:00", timezone: "Asia/Kolkata" },
      format: "pdf",
      recipients: classifyRecipients([{ email: DEMO_IDENTITIES.demo_owner.email }], MEMBERS),
      status: "active",
      approval_id: null,
      next_run_at: null,
      last_run_at: at(-5),
      created_at: at(-90),
      updated_at: at(-30),
    },
  ];
  return rows;
}

function seedRuns(): ScheduleRun[] {
  const now = Date.now();
  const out: ScheduleRun[] = [];
  for (let i = 0; i < 6; i++) out.push({ id: uid("rrn", i + 1), schedule_id: ids.schedule(1), ran_at: new Date(now - (2 + i * 7) * DAY).toISOString(), status: i === 3 ? "failed" : "sent", recipient_count: 2, row_count: i === 3 ? null : 24 - i, file_name: i === 3 ? null : `order-book-${new Date(now - (2 + i * 7) * DAY).toISOString().slice(0, 10)}.xlsx`, error: i === 3 ? "render_failed" : null, trigger: "schedule", scheduled_for: new Date(now - (2 + i * 7) * DAY).toISOString() });
  for (let i = 0; i < 3; i++) out.push({ id: uid("rrn", 20 + i), schedule_id: ids.schedule(3), ran_at: new Date(now - (9 + i) * DAY).toISOString(), status: i === 0 ? "skipped_empty" : "sent", recipient_count: 2, row_count: i === 0 ? 0 : 7 + i, file_name: i === 0 ? null : "pending-documents.csv", error: null, trigger: "schedule", scheduled_for: new Date(now - (9 + i) * DAY).toISOString() });
  for (let i = 0; i < 4; i++) out.push({ id: uid("rrn", 40 + i), schedule_id: ids.schedule(4), ran_at: new Date(now - (5 + i * 7) * DAY).toISOString(), status: "sent", recipient_count: 1, row_count: null, file_name: "owner-overview.pdf", error: null, trigger: "schedule", scheduled_for: new Date(now - (5 + i * 7) * DAY).toISOString() });
  return out.sort((a, b) => b.ran_at.localeCompare(a.ran_at));
}

function widget(n: number, w: Omit<DashboardWidget, "id" | "title" | "saved_view_id" | "filters" | "compare" | "chart_kind" | "group_by" | "measure"> & Partial<DashboardWidget>): DashboardWidget {
  return { id: uid("rwg", n), title: null, saved_view_id: null, filters: {}, compare: null, chart_kind: null, group_by: null, measure: null, ...w };
}

function seedDashboards(): Dashboard[] {
  const now = Date.now();
  const at = (d: number) => new Date(now + d * DAY).toISOString();
  const fy = datePreset("this_fy", now, "Asia/Kolkata", 4);
  const q = datePreset("this_quarter", now, "Asia/Kolkata", 4);
  return [
    {
      id: ids.dashboard(1),
      name: "Owner overview",
      description: "Order book, cash and what's at risk, at a glance.",
      scope: "team",
      owner_user_id: null,
      is_default: true,
      widgets: [
        widget(1, { kind: "kpi", report_key: "order-book", measure: "balance_value_base", size: "s" }),
        widget(2, { kind: "kpi", report_key: "ageing", measure: "total_base", filters: { overdue_only: true }, size: "s", title: "Overdue receivables" }),
        widget(3, { kind: "kpi", report_key: "realisation", measure: "outstanding_base", size: "s" }),
        widget(4, { kind: "kpi", report_key: "export-register", measure: "fob_base", filters: { invoice_date: q }, compare: "previous_period", size: "s", title: "Exports this quarter" }),
        widget(5, { kind: "chart", report_key: "export-register", measure: "fob_base", group_by: "invoice_month", chart_kind: "bar", filters: { invoice_date: fy }, size: "l" }),
        widget(6, { kind: "chart", report_key: "order-book", saved_view_id: ids.view(1), measure: "balance_value_base", group_by: "buyer", chart_kind: "hbar", size: "m", title: "Delayed balance by buyer" }),
        widget(7, { kind: "table", report_key: "pending-documents", group_by: "owner", size: "m" }),
        widget(8, { kind: "chart", report_key: "sales", measure: "value_base", group_by: "country", chart_kind: "hbar", filters: { period: fy, compare: "previous_year" }, size: "m" }),
      ],
      created_at: at(-120),
      updated_at: at(-14),
      archived_at: null,
      version: 3,
    },
    {
      id: ids.dashboard(2),
      name: "My shipments",
      description: null,
      scope: "user",
      owner_user_id: owner,
      is_default: false,
      widgets: [
        widget(20, { kind: "kpi", report_key: "shipment-register", measure: "exceptions", size: "s", title: "Open exceptions" }),
        widget(21, { kind: "chart", report_key: "shipment-register", measure: "count", group_by: "etd_month", chart_kind: "stacked_bar", size: "l" }),
        widget(22, { kind: "table", report_key: "pending-documents", filters: { blocking: true }, group_by: "shipment", size: "m" }),
      ],
      created_at: at(-30),
      updated_at: at(-3),
      archived_at: null,
      version: 1,
    },
  ];
}

const schedules = createMockStore<ReportSchedule>(seedSchedules, { idPrefix: "rsc", label: "Scheduled report" });
const dashboards = createMockStore<Dashboard>(seedDashboards, { idPrefix: "rdb", label: "Dashboard" });
const exportJobs = createMockStore<ReportExportJob & { version?: number; run_ms: number }>([], { idPrefix: "rex", label: "Export" });
let runs: ScheduleRun[] = seedRuns();

/** Reset every report mock (tests), including the seeded report views in the saved-views store. */
export function resetReportsMock(): void {
  dataset = null;
  overrides = {};
  schedules.reset();
  dashboards.reset();
  exportJobs.reset();
  runs = seedRuns();
  approvedFp.clear();
  for (let n = 1; n <= 4; n++) if (savedViewsStore.has(ids.view(n))) savedViewsStore.remove(ids.view(n));
  seedViews();
}

export const reportsMock = {
  configure(o: Overrides) {
    overrides = { ...overrides, ...o };
  },
  reset: resetReportsMock,
  ids,
  /** The dataset the reports are computed from (tests). */
  dataset: () => data(),
};

seedViews();

/* ------------------------------------------------------------------ helpers */

function withNextRun(s: ReportSchedule): ReportSchedule {
  return { ...s, next_run_at: s.status === "active" && !s.archived_at ? nextRunAt(s.cadence, Date.now()) : null };
}

function canEditSchedule(s: ReportSchedule): boolean {
  const me = session();
  return s.created_by === me.userId || me.permissions.includes("settings:manage");
}

/** Who a schedule's target must be readable by: the person scheduling it (the backend's `_target`: 403 `target_not_readable`, 404 `dashboard_not_found`, 422 `unknown_report`). */
function assertTarget(target: ReportScheduleCreate["target"]) {
  const readable = (detail: string, extra: Record<string, unknown> = {}) => mockError(403, detail, { code: "target_not_readable", ...extra }, "Not allowed");
  if (target.kind === "report") {
    const def = reportDefinition(target.report_key);
    const s = session();
    const a = def ? reportAvailability(def, { permissions: s.permissions, enabledPacks: s.enabledPacks }) : "unknown";
    if (!def || a === "pack_not_enabled" || a === "unknown") throw mockError(422, `The report ${target.report_key} isn't available in this workspace.`, { code: "unknown_report", report_key: target.report_key }, "Validation failed");
    if (a === "forbidden") throw readable(`You can't schedule the ${def.title} report: you can't open it.`, { report_key: def.key });
    if (target.saved_view_id) {
      if (!savedViewsStore.has(target.saved_view_id) || savedViewsStore.get(target.saved_view_id).page !== reportViewPage(target.report_key)) throw mockError(422, `That saved view isn't one of this person's views of ${def.title}.`, { code: "saved_view_mismatch" }, "Validation failed");
    }
    return;
  }
  const d = dashboards.has(target.dashboard_id) ? dashboards.get(target.dashboard_id) : null;
  if (d && d.scope === "user" && d.owner_user_id !== session().userId) throw readable("You can't schedule another member's personal dashboard: you can't open it.");
  if (!d || d.archived_at) throw mockError(404, "We couldn't find that dashboard.", { code: "dashboard_not_found" }, "Not found");
}

/** A dashboard has no single table to put in a CSV (422 `format_not_supported`). */
function assertFormat(target: ReportScheduleCreate["target"], format: ReportScheduleCreate["format"]) {
  if (target.kind === "dashboard" && format === "csv") throw mockError(422, "A dashboard can be sent as Excel or PDF, not CSV.", { code: "format_not_supported", format }, "Validation failed");
}

/** An address that is an active member's counts as that member; a member id that isn't one is refused (422 `recipient_not_member`). */
function assertRecipients(recipients: readonly ReportScheduleCreate["recipients"][number][]) {
  const missing = recipients.filter((r) => r.user_id && !MEMBERS.some((m) => m.id === r.user_id)).map((r) => r.user_id as string);
  if (missing.length) throw mockError(422, "One recipient isn't an active member of this workspace.", { code: "recipient_not_member", user_ids: missing }, "Validation failed");
}

/** What was approved per schedule (the backend's `approved_fingerprint`); an active schedule with no entry stands approved as it is. */
const approvedFp = new Map<string, string>();

/** The backend's check order on a write: found (404), the person's to change (403), archived (409), then the version (412/428). */
function writable(id: string): ReportSchedule {
  const current = schedules.get(id);
  if (!canEditSchedule(current)) throw mockError(403, "Only the person who made this schedule, or a workspace admin, can change it.", { code: "schedule_change_not_allowed" }, "Not allowed");
  return current;
}

function notArchived(s: ReportSchedule) {
  if (s.archived_at) throw mockError(409, "This schedule is archived. Restore it to change it.", { code: "subject_archived" }, "Archived");
}

/** The licences report's `type` options are the home pack's duty-relief programmes (as the server's `resolve` does). */
function withPackLicenceTypes<T extends ReportDefinition>(def: T, homePack: string): T {
  const programmes = LICENCE_PROGRAMMES[homePack];
  if (def.key !== "licences" || !programmes) return def;
  const options = Object.keys(programmes);
  return {
    ...def,
    columns: def.columns.map((c) => (c.key === "type" ? { ...c, options, option_labels: programmes } : c)),
    filters: def.filters.map((f) => (f.key === "type" ? { ...f, options, option_labels: programmes } : f)),
  };
}

/** The licences report exists only where the workspace's home pack has duty-relief programmes (the server decides on the home pack alone). */
function availability(def: ReportDefinition, s: ReturnType<typeof session>): "ok" | "forbidden" | "pack_not_enabled" {
  const a = reportAvailability(def, { permissions: s.permissions, enabledPacks: s.enabledPacks });
  if (a === "ok" && def.key === "licences" && !LICENCE_PROGRAMMES[s.homePack]) return "pack_not_enabled";
  return a;
}

function assertRunnable(key: ReportKey) {
  const def = reportDefinition(key);
  if (!def) throw mockError(404, "There's no report with that name.", { code: "report_not_found" }, "Not found");
  const s = session();
  const a = availability(def, s);
  if (a === "forbidden") throw forbidden(`${def.title} needs ${(def.requires_any ?? def.requires).join(def.requires_any ? " or " : ", ")}.`);
  if (a === "pack_not_enabled") throw mockError(404, `${def.title} isn't available for this workspace's country.`, { code: "pack_not_enabled" }, "Not available for this workspace");
  return def;
}

/** "Send now" is limited to 5 an hour per schedule (429 `send_now_limited`). */
const SEND_NOW_PER_HOUR = 5;

function emit(type: string, subjectType: string, id: string, payload: Record<string, unknown> = {}) {
  emitMockStreamEvent({ type, subject_type: subjectType, subject_id: id, payload });
}

function dependentsOfView(viewId: string) {
  const sch = schedules.list().filter((s) => s.target.kind === "report" && s.target.saved_view_id === viewId);
  const dbs = dashboards.list().filter((d) => d.widgets.some((w) => w.saved_view_id === viewId));
  const out = [];
  if (sch.length) out.push({ subject_type: "report_schedule", label: "Scheduled reports", count: sch.length, refs: sch.map((s) => s.name) });
  if (dbs.length) out.push({ subject_type: "dashboard", label: "Dashboards", count: dbs.length, refs: dbs.map((d) => d.name) });
  return out;
}

function csvCell(v: unknown): string {
  const s = cellLabel(v as never);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The file a mock export produces: CSV of what the person sees (hidden columns are never in it). */
export function reportCsv(result: ReportResult, columns?: readonly string[] | null): string {
  const cols = columns?.length ? result.columns.filter((c) => columns.includes(c.key)) : result.columns.filter((c) => c.default_visible || c.pinned);
  const head = cols.map((c) => csvCell(c.label)).join(",");
  const body = result.rows.map((r) => cols.map((c) => csvCell(r.cells[c.key] ?? null)).join(","));
  return [head, ...body].join("\n");
}

/* ------------------------------------------------------------------ the adapter */

function cleanSchedule(body: ReportScheduleCreate): ReportScheduleCreate {
  return { ...body, name: body.name?.trim(), recipients: (body.recipients ?? []).map((r) => ({ ...r, email: r.email.trim() })) };
}

export const reportsMockApi: ReportsApi = {
  async catalogue(): Promise<ReportCatalogue> {
    const s = session();
    const allViews = savedViewsStore.list();
    const items = REPORTS.map((rawDef) => {
      const full = withPackLicenceTypes(rawDef, s.homePack);
      const a = availability(full, s);
      const { hidden } = splitColumns(full, s.permissions);
      const def = gateDefinition(full, s.permissions);
      const page = reportViewPage(def.key);
      return {
        ...def,
        available: a === "ok",
        unavailable_reason: a === "ok" ? null : a,
        hidden_columns: hidden,
        saved_view_count: allViews.filter((v) => v.page === page && (v.scope === "team" || v.owner_user_id === s.userId || v.owner_user_id === viewOwner())).length,
        schedule_count: schedules.list().filter((x) => x.target.kind === "report" && x.target.report_key === def.key).length,
      };
    });
    return mockResponse({ items, base_currency: s.baseCurrency, home_pack: s.homePack });
  },

  async run(key, query) {
    const def = assertRunnable(key);
    const result = runReport(data(), key, query, engineCtx());
    // The licences report's type options are the home pack's programmes in a run as in the catalogue.
    const narrowed = withPackLicenceTypes(def, session().homePack);
    return mockResponse(narrowed === def ? result : { ...result, columns: result.columns.map((c) => (c.key === "type" ? { ...c, options: narrowed.columns.find((x) => x.key === "type")?.options, option_labels: narrowed.columns.find((x) => x.key === "type")?.option_labels } : c)) });
  },

  async ask(question) {
    if (!session().askAi) throw mockError(409, "Questions answered as reports is off for this workspace.", { code: "ai_feature_disabled", feature: "report_questions" }, "AI is off");
    if (question.trim().length < 3) throw validation({ question: "questionTooShort" });
    const s = session();
    const read = interpretQuestion(question, { now: Date.now(), timeZone: s.timeZone, fiscalStartMonth: s.fiscalStartMonth });
    if (read.confidence < 0.5)
      return mockResponse({
        ...read,
        status: "unsupported" as const,
        report_key: null,
        title: null,
        query: { filters: {}, group_by: null, sort: null },
        confidence: 0,
        explanation: "No report answers that question. Open the closest report and set its filters yourself.",
        alternatives: [{ report_key: read.report_key!, title: read.title!, explanation: read.title! }],
        dropped: [],
      });
    return mockResponse(read);
  },

  async summary(key, query) {
    if (!session().ai) throw mockError(409, "Purser is off for this workspace.", { code: "ai_feature_disabled", feature: "purser" }, "AI is off");
    assertRunnable(key);
    const result = runReport(data(), key, { ...query, cursor: null, limit: 500 }, engineCtx());
    const highlights = reportHighlights(result);
    // Findings read off exact totals are near-certain; the mock keeps a little doubt when it names a cause.
    const confidence = highlights.some((h) => h.row_ids.length) ? 0.92 : 0.97;
    return mockResponse({ key, highlights, confidence, generated_at: new Date().toISOString() });
  },

  async startExport(req: ReportExportRequest) {
    const def = assertRunnable(req.report);
    const result = runReport(data(), req.report, { ...req.query, cursor: null, limit: 500 }, engineCtx());
    const cols = req.columns?.length ? req.columns.filter((c) => result.columns.some((x) => x.key === c)) : result.columns.filter((c) => c.default_visible || c.pinned).map((c) => c.key);
    const guard = exportGuard(def, req.format, result.total_count, cols.length);
    if (!guard.ok) throw mockError(422, guard.reason === "tooManyRowsForPdf" ? "PDF is limited to 2,000 rows. Export to Excel instead." : guard.reason === "nothingToExport" ? "There are no rows to export." : guard.reason === "tooManyColumnsForPdf" ? "PDF fits at most 14 columns. Hide some, or export to Excel." : "This report can't be exported in that format.", { code: guard.reason }, "Can't export");
    const now = new Date().toISOString();
    const job = exportJobs.create({
      resource: `report:${req.report}`,
      resource_label: def.title,
      report: req.report,
      columns: cols,
      filters: { ...(req.query as Record<string, unknown>) },
      format: req.format,
      status: "queued",
      created_at: now,
      created_by: session().userId,
      started_at: null,
      finished_at: null,
      file_name: null,
      row_count: null,
      size_bytes: null,
      error: null,
      expires_at: null,
      run_ms: overrides.exportRunMs ?? 1200,
    });
    // Remember the content for when the job is read back.
    exportFiles.set(job.id, { csv: reportCsv(result, cols), rows: result.total_count, asOf: result.as_of });
    emit("export.created", "export", job.id);
    return mockResponse(strip(job));
  },

  async getExport(id) {
    const job = exportJobs.get(id);
    const age = Date.now() - Date.parse(job.created_at);
    const file = exportFiles.get(id);
    if (job.status !== "ready" && age >= job.run_ms && file) {
      const ready = exportJobs.update(id, {
        status: "ready",
        started_at: job.started_at ?? job.created_at,
        finished_at: new Date().toISOString(),
        file_name: exportFileName(job.report, job.format, file.asOf),
        row_count: file.rows,
        size_bytes: file.csv.length,
        download_url: `data:text/csv;charset=utf-8,${encodeURIComponent(file.csv)}`,
        download_expires_at: new Date(Date.now() + HOUR).toISOString(),
        expires_at: new Date(Date.now() + 7 * DAY).toISOString(),
      });
      emit("export.ready", "export", id);
      return mockResponse(strip(ready));
    }
    if (job.status === "queued" && age >= Math.min(200, job.run_ms / 2)) return mockResponse(strip(exportJobs.update(id, { status: "running", started_at: new Date().toISOString() })));
    return mockResponse(strip(job));
  },

  listViews: (key, signal) => listViewsVia(key, signal),

  createView: (key, body, opts) => createViewVia(key, body, opts),
  updateView: (key, id, body, ifMatch) => updateViewVia(key, id, body, ifMatch),

  async deleteView(id) {
    const deps = dependentsOfView(id);
    if (deps.length) throw mockError(409, "Scheduled reports or dashboards still use this view.", { code: "has_dependents", dependents: deps }, "Still in use");
    await deleteViewVia(id);
    emit("saved_view.deleted", "saved_view", id);
  },

  async listSchedules(q: ScheduleListQuery): Promise<Page<ReportSchedule>> {
    if (q.include_archived && !has("records:archived")) throw forbidden("Archived records need records:archived.");
    const me = session();
    const page = schedules.page({
      includeArchived: q.include_archived,
      filter: (s) =>
        (!q.status || s.status === q.status) &&
        (!q.report_key || (s.target.kind === "report" && s.target.report_key === q.report_key)) &&
        (!q.dashboard_id || (s.target.kind === "dashboard" && s.target.dashboard_id === q.dashboard_id)) &&
        // People see their own schedules and those they receive; managers see all.
        (me.permissions.includes("settings:manage") || s.created_by === me.userId || s.recipients.some((r) => r.user_id === me.userId)),
      sort: (a, b) => a.name.localeCompare(b.name),
      cursor: q.cursor,
      limit: q.limit ?? 50,
    });
    return mockResponse({ ...page, items: page.items.map(withNextRun) });
  },

  async getSchedule(id) {
    return mockResponse(withNextRun(schedules.get(id)));
  },

  async createSchedule(input: ReportScheduleCreate, opts?: CreateOpts) {
    if (!has("trade:read")) throw forbidden("Scheduling reports needs trade:read.");
    if (opts?.idempotencyKey) {
      const prior = createdByKey.get(opts.idempotencyKey);
      if (prior && schedules.has(prior)) return mockResponse(withNextRun(schedules.get(prior)));
    }
    const body = cleanSchedule(input);
    const def = body.target?.kind === "report" ? reportDefinition(body.target.report_key) : null;
    const errors = validateSchedule(body, { reportFormats: def?.formats });
    if (Object.keys(errors).length) throw validation(errors);
    assertTarget(body.target);
    assertFormat(body.target, body.format);
    assertRecipients(body.recipients);
    const recipients = classifyRecipients(body.recipients, MEMBERS);
    const external = needsApproval(recipients);
    const now = new Date().toISOString();
    const row = schedules.create({
      name: body.name.trim(),
      target: body.target,
      cadence: body.cadence,
      format: body.format,
      recipients,
      subject: body.subject ?? null,
      message: body.message ?? null,
      skip_if_empty: body.skip_if_empty ?? false,
      status: external ? "pending_approval" : "active",
      approval_id: external ? ids.approval(900 + schedules.all().length) : null,
      rejection_reason: null,
      next_run_at: null,
      last_run_at: null,
      last_run_status: null,
      created_by: session().userId,
      created_at: now,
      updated_at: now,
      archived_at: null,
    });
    if (opts?.idempotencyKey) createdByKey.set(opts.idempotencyKey, row.id);
    emit("report_schedule.created", "report_schedule", row.id);
    if (external) emit("approval.created", "approval", row.approval_id!, { subject_type: "report_schedule", subject_id: row.id });
    return mockResponse(withNextRun(row));
  },

  async updateSchedule(id, input: ReportScheduleUpdate, ifMatch) {
    const current = writable(id);
    notArchived(current);
    checkVersion(current.version, ifMatch);
    const merged = cleanSchedule({ ...current, ...input } as ReportScheduleCreate);
    const def = merged.target.kind === "report" ? reportDefinition(merged.target.report_key) : null;
    const errors = validateSchedule(merged, { reportFormats: def?.formats });
    if (Object.keys(errors).length) throw validation(errors);
    if (input.target) assertTarget(merged.target);
    if (input.target || input.format) assertFormat(merged.target, merged.format);
    if (input.recipients) assertRecipients(merged.recipients);
    const recipients = classifyRecipients(merged.recipients, MEMBERS);
    const next = { target: merged.target, format: merged.format, recipients, subject: merged.subject ?? null, message: merged.message ?? null, cadence: merged.cadence };
    // The backend's `_settle_approval`: members only (nothing to approve), or ask again, or keep.
    const outside = needsApproval(recipients);
    const asksAgain = asksApprovalAgain(current, next, approvedFp.get(id));
    let status = current.status;
    let approvalId = current.approval_id;
    let rejection = current.rejection_reason;
    if (!outside) {
      if (status === "pending_approval" || status === "rejected") status = "active";
      if (current.status === "pending_approval" || current.status === "rejected") {
        approvalId = null;
        rejection = null;
      }
    } else if (asksAgain) {
      status = "pending_approval";
      approvalId = ids.approval(900 + current.version + schedules.all().length);
      rejection = null;
    }
    const row = schedules.update(
      id,
      {
        name: merged.name,
        target: merged.target,
        cadence: merged.cadence,
        format: merged.format,
        recipients,
        subject: merged.subject ?? null,
        message: merged.message ?? null,
        skip_if_empty: merged.skip_if_empty ?? false,
        status,
        approval_id: approvalId,
        rejection_reason: rejection,
      },
      ifMatch,
    );
    emit("report_schedule.updated", "report_schedule", id);
    return mockResponse(withNextRun(row));
  },

  pauseSchedule: (id, ifMatch) => transition(id, "pause", ifMatch),
  resumeSchedule: (id, ifMatch) => transition(id, "resume", ifMatch),

  async approveSchedule(s) {
    if (!has("approvals:decide")) throw forbidden("Approving needs approvals:decide.");
    const current = schedules.get(s.id);
    if (!scheduleTransition(current.status, "approve")) throw mockError(409, "This schedule isn't waiting for an approval.", { code: "invalid_transition", status: current.status }, "Can't approve");
    approvedFp.set(s.id, approvalFingerprint(current));
    const row = schedules.update(s.id, { status: "active", rejection_reason: null }, current.version);
    emit("report_schedule.approved", "report_schedule", s.id);
    return mockResponse(withNextRun(row));
  },

  async rejectSchedule(s, reason) {
    if (!has("approvals:decide")) throw forbidden("Rejecting needs approvals:decide.");
    if (!reason.trim()) throw validation({ reason: "nameRequired" });
    const current = schedules.get(s.id);
    if (!scheduleTransition(current.status, "reject")) throw mockError(409, "This schedule isn't waiting for an approval.", { code: "invalid_transition", status: current.status }, "Can't reject");
    const row = schedules.update(s.id, { status: "rejected", rejection_reason: reason.trim() }, current.version);
    emit("report_schedule.rejected", "report_schedule", s.id);
    return mockResponse(withNextRun(row));
  },

  async sendScheduleNow(id) {
    const current = writable(id);
    if (current.archived_at || !scheduleTransition(current.status, "send_now")) throw mockError(409, "This schedule can't be sent now: it waits for approval, was rejected or is archived.", { code: "schedule_not_sendable", status: current.status }, "Can't send yet");
    // At most 5 an hour per schedule, counted from the run log.
    const recent = runs.filter((r) => r.schedule_id === id && r.trigger === "manual" && Date.now() - Date.parse(r.ran_at) < HOUR);
    if (recent.length >= SEND_NOW_PER_HOUR) {
      const oldest = Date.parse(recent[SEND_NOW_PER_HOUR - 1].ran_at);
      const minutes = Math.max(1, Math.ceil((oldest + HOUR - Date.now()) / 60_000));
      throw mockError(429, `This schedule was sent ${SEND_NOW_PER_HOUR} times in the last hour. Try again in ${minutes} min.`, { code: "send_now_limited" }, "Too many requests");
    }
    let rowCount: number | null = null;
    if (current.target.kind === "report") rowCount = runReport(data(), current.target.report_key, { limit: 1 }, engineCtx()).total_count;
    const skipped = current.skip_if_empty && rowCount === 0;
    const run: ScheduleRun = {
      id: uid("rrn", 1000 + runs.length),
      schedule_id: id,
      ran_at: new Date().toISOString(),
      scheduled_for: null,
      status: skipped ? "skipped_empty" : "sent",
      recipient_count: current.recipients.length,
      row_count: rowCount,
      file_name: skipped ? null : current.target.kind === "report" ? exportFileName(current.target.report_key, current.format, new Date().toISOString().slice(0, 10)) : `dashboard.${current.format}`,
      error: null,
      trigger: "manual",
    };
    runs = [run, ...runs];
    // Never moves the next run.
    schedules.update(id, { last_run_at: run.ran_at, last_run_status: run.status }, current.version);
    emit("report_schedule.sent", "report_schedule", id, { run_id: run.id });
    return mockResponse(run);
  },

  async archiveSchedule(id, ifMatch) {
    const current = writable(id);
    notArchived(current);
    checkVersion(current.version, ifMatch);
    schedules.archive(id, ifMatch);
    emit("report_schedule.archived", "report_schedule", id);
    return mockResponse(undefined);
  },

  async restoreSchedule(id, ifMatch) {
    const current = writable(id);
    if (!current.archived_at) throw mockError(409, "This schedule isn't archived.", { code: "not_archived" }, "Nothing to restore");
    checkVersion(current.version, ifMatch);
    // It returns to the status it had (archiving never changed it).
    const row = schedules.restore(id, current.version);
    emit("report_schedule.restored", "report_schedule", id);
    return mockResponse(withNextRun(row));
  },

  async listScheduleRuns(id, q) {
    schedules.get(id);
    const all = runs.filter((r) => r.schedule_id === id);
    const start = q.cursor ? Number(q.cursor) || 0 : 0;
    const limit = Math.max(1, Math.min(q.limit ?? 20, 100));
    return mockResponse({ items: all.slice(start, start + limit), next_cursor: start + limit < all.length ? String(start + limit) : null });
  },

  async members() {
    return mockResponse(MEMBERS.map((m) => ({ ...m })));
  },

  async listDashboards(q) {
    if (q.include_archived && !has("records:archived")) throw forbidden("Archived records need records:archived.");
    const me = session().userId;
    return mockResponse(
      dashboards
        .list({ includeArchived: q.include_archived, filter: (d) => d.scope === "team" || d.owner_user_id === me, sort: (a, b) => Number(b.is_default) - Number(a.is_default) || a.name.localeCompare(b.name) })
        .map((d) => d),
    );
  },

  async getDashboard(id) {
    const d = dashboards.get(id);
    if (d.scope === "user" && d.owner_user_id !== session().userId) throw mockError(404, "Dashboard was not found", undefined, "Not found");
    return mockResponse(d);
  },

  async createDashboard(body: DashboardCreate, opts?: CreateOpts) {
    if (opts?.idempotencyKey) {
      const prior = createdByKey.get(opts.idempotencyKey);
      if (prior && dashboards.has(prior)) return mockResponse(dashboards.get(prior));
    }
    const scope = body.scope ?? "user";
    if ((scope === "team" || body.is_default) && !has("settings:manage")) throw forbidden("Only owners and admins make team dashboards.");
    const errors = validateDashboard(body, { definitions: REPORTS });
    if (!errors.name && nameTaken(body.name, scope)) errors.name = "nameTaken";
    if (Object.keys(errors).length) throw validation(errors);
    if (body.is_default) clearDefault();
    const now = new Date().toISOString();
    const row = dashboards.create({
      name: body.name.trim(),
      description: body.description ?? null,
      scope,
      owner_user_id: scope === "user" ? session().userId : null,
      is_default: !!body.is_default && scope === "team",
      widgets: (body.widgets ?? []).map((w, i) => ({ ...w, id: "id" in w && w.id ? w.id : uid("rwg", 5000 + dashboards.all().length * 20 + i) })) as DashboardWidget[],
      created_at: now,
      updated_at: now,
      archived_at: null,
    });
    if (opts?.idempotencyKey) createdByKey.set(opts.idempotencyKey, row.id);
    emit("dashboard.created", "dashboard", row.id);
    return mockResponse(row);
  },

  async updateDashboard(id, body: DashboardUpdate, ifMatch) {
    const current = dashboards.get(id);
    checkVersion(current.version, ifMatch);
    if (current.scope === "team" ? !has("settings:manage") : current.owner_user_id !== session().userId) throw forbidden(current.scope === "team" ? "Only owners and admins change team dashboards." : "Only its owner changes this dashboard.");
    if (body.is_default && current.scope !== "team") throw validation({ is_default: "nameRequired" });
    const errors = validateDashboard(body, { definitions: REPORTS, partial: true });
    if (body.name !== undefined && !errors.name && nameTaken(body.name, current.scope, id)) errors.name = "nameTaken";
    if (Object.keys(errors).length) throw validation(errors);
    if (body.is_default) clearDefault(id);
    const patch: Partial<Dashboard> = {
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.is_default !== undefined ? { is_default: body.is_default } : {}),
      ...(body.widgets ? { widgets: body.widgets.map((w, i) => ({ ...w, id: "id" in w && w.id ? w.id : uid("rwg", 7000 + current.version * 20 + i) })) as DashboardWidget[] } : {}),
    };
    const row = dashboards.update(id, patch, ifMatch);
    emit("dashboard.updated", "dashboard", id);
    return mockResponse(row);
  },

  async archiveDashboard(id, ifMatch) {
    const current = dashboards.get(id);
    checkVersion(current.version, ifMatch);
    if (current.scope === "team" ? !has("settings:manage") : current.owner_user_id !== session().userId) throw forbidden("You can't archive this dashboard.");
    const sch = schedules.list().filter((s) => s.target.kind === "dashboard" && s.target.dashboard_id === id);
    if (sch.length) throw mockError(409, "Scheduled reports still email this dashboard.", { code: "has_dependents", dependents: [{ subject_type: "report_schedule", label: "Scheduled reports", count: sch.length, refs: sch.map((s) => s.name) }] }, "Still in use");
    dashboards.update(id, { is_default: false }, ifMatch);
    dashboards.archive(id);
    emit("dashboard.archived", "dashboard", id);
    return mockResponse(undefined);
  },

  async restoreDashboard(id, ifMatch) {
    const d = dashboards.get(id);
    if (ifMatch) checkVersion(d.version, ifMatch);
    if (!d.archived_at) throw mockError(400, "This dashboard isn't archived.", { code: "not_archived" }, "Nothing to restore");
    const row = dashboards.restore(id);
    emit("dashboard.restored", "dashboard", id);
    return mockResponse(row);
  },
};

const createdByKey = new Map<string, string>();
const exportFiles = new Map<string, { csv: string; rows: number; asOf: string }>();


function nameTaken(name: string, scope: string, except?: string): boolean {
  const n = name.trim().toLowerCase();
  const me = session().userId;
  return dashboards.list().some((d) => d.id !== except && d.name.trim().toLowerCase() === n && d.scope === scope && (scope === "team" || d.owner_user_id === me));
}

function clearDefault(except?: string) {
  for (const d of dashboards.list()) if (d.is_default && d.id !== except) dashboards.update(d.id, { is_default: false }, d.version);
}

async function transition(id: string, action: "pause" | "resume", ifMatch: string): Promise<ReportSchedule> {
  const current = writable(id);
  notArchived(current);
  // The backend checks the status before the version.
  if (action === "pause" && current.status !== "active") throw mockError(409, "Only an active schedule can be paused.", { code: "schedule_not_active", status: current.status }, "Can't do that now");
  if (action === "resume" && current.status === "rejected") throw mockError(409, "This schedule's outside recipients were rejected. Change them to ask for approval again.", { code: "schedule_rejected" }, "Can't do that now");
  if (action === "resume" && current.status !== "paused") throw mockError(409, "Only a paused schedule can be resumed.", { code: "schedule_not_paused", status: current.status }, "Can't do that now");
  checkVersion(current.version, ifMatch);
  const row = schedules.update(id, { status: action === "pause" ? "paused" : "active" }, ifMatch);
  emit(`report_schedule.${action === "pause" ? "paused" : "resumed"}`, "report_schedule", id);
  return mockResponse(withNextRun(row));
}

function strip(job: ReportExportJob & { version?: number; run_ms: number; updated_at?: string }): ReportExportJob {
  const { version: _v, run_ms: _r, updated_at: _u, ...rest } = job;
  void _v;
  void _r;
  void _u;
  return rest;
}

