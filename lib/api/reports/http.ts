/**
 * Reports over the real API. Typed operations where the contract has them (catalogue, report runs, exports,
 * saved views, approvals); `request()` with the planned paths (API_PLAN §14, backend wave B3A / P1-W3)
 * for the rest, each marked `// MOCK:` until openapi.json lists it — then swap to `callOp` with the new ids.
 */
import { request } from "@/lib/api/core/http";
import { callOp } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import type { ReportsApi } from "./api";
import { fromBackendKey, toBackendKey, toBackendFilters, toBackendQuery, toCatalogue, toExportBody, toExportJob, toReportResult, toAskResult } from "./adapt";
import type {
  Dashboard,
  DashboardCreate,
  DashboardUpdate,
  DashboardWidget,
  ReportKey,
  ReportSchedule,
  ReportScheduleCreate,
  ReportScheduleUpdate,
  ReportSummary,
  ScheduleTarget,
} from "./types";
import { createViewVia, deleteViewVia, listViewsVia, updateViewVia } from "./views";

const enc = encodeURIComponent;

/** A widget from the backend: its report key mapped to the frontend's (an unknown key is kept; the widget then reads "not available"). */
function toWidget(w: Schema<"WidgetRead">): DashboardWidget {
  return { ...w, report_key: (fromBackendKey(w.report_key) ?? w.report_key) as ReportKey, filters: w.filters as DashboardWidget["filters"], unavailable: w.unavailable ?? false };
}

export function toDashboard(d: Schema<"DashboardRead">): Dashboard {
  return { ...d, widgets: d.widgets.map(toWidget) };
}

/** A widget as saved: backend report key, no `unavailable`, and no placeholder ids from optimistic edits. */
function toWriteWidget(w: DashboardWidget | Omit<DashboardWidget, "id">): Schema<"WidgetWrite"> {
  const rest: Partial<DashboardWidget> = { ...w };
  delete rest.unavailable;
  const id = "id" in w && w.id && !w.id.startsWith("pending-") ? w.id : null;
  return { ...rest, id, report_key: toBackendKey(w.report_key) } as Schema<"WidgetWrite">;
}

function toDashboardBody(body: DashboardCreate | DashboardUpdate) {
  const { widgets, ...rest } = body;
  return { ...rest, ...(widgets ? { widgets: widgets.map(toWriteWidget) } : {}) };
}

/** A schedule from the backend: the report key mapped to the frontend's (an unknown key is kept; the row then reads "not available"). */
export function toSchedule(s: Schema<"ReportScheduleRead">): ReportSchedule {
  const target: ScheduleTarget = s.target.kind === "report" ? { kind: "report", report_key: (fromBackendKey(s.target.report_key) ?? s.target.report_key) as ReportKey, saved_view_id: s.target.saved_view_id ?? null } : { kind: "dashboard", dashboard_id: s.target.dashboard_id };
  return { ...s, target, format: s.format as ReportSchedule["format"] };
}

/** A schedule as sent: the backend's report key, and only what the server takes from a recipient (`external` and `name` are its to set). */
function toScheduleBody(b: ReportScheduleCreate | ReportScheduleUpdate) {
  const { target, recipients, cadence, ...rest } = b;
  return {
    ...rest,
    ...(target ? { target: target.kind === "report" ? { kind: "report", report_key: toBackendKey(target.report_key), saved_view_id: target.saved_view_id ?? null } : target } : {}),
    ...(cadence ? { cadence: { frequency: cadence.frequency, time: cadence.time, timezone: cadence.timezone, weekdays: cadence.weekdays ?? null, day_of_month: cadence.day_of_month ?? null } } : {}),
    ...(recipients ? { recipients: recipients.map((r) => (r.user_id ? { user_id: r.user_id } : { email: r.email })) } : {}),
  };
}

export const reportsHttp: ReportsApi = {
  catalogue: async (signal) => toCatalogue(await callOp("list_reports", { signal })),

  run: async (key, query, signal) => toReportResult(await callOp("get_report", { path: { key: toBackendKey(key) }, query: toBackendQuery(query, toBackendKey(key)), signal })),

  ask: async (question, signal) => toAskResult(await callOp("ask_report_question", { body: { question }, signal, idempotencyKey: false })),

  summary: (key, query, signal) => {
    const report = toBackendKey(key);
    return request<ReportSummary>(`/reports/${enc(report)}/summary`, {
      method: "POST",
      body: {
        query: {
          filters: toBackendFilters(query, report),
          group_by: query.group_by ?? null,
          sort: query.sort ?? null,
        },
      },
      signal,
      idempotencyKey: false,
    });
  },

  // `saved_view_id` is not in ExportCreate: it stays on the request type and is ignored here.
  startExport: async (req, opts) => toExportJob(await callOp("create_export", { body: toExportBody(req), idempotencyKey: opts?.idempotencyKey })),
  getExport: async (id, signal) => toExportJob(await callOp("get_export", { path: { export_id: id }, signal })),

  listViews: (key, signal) => listViewsVia(key, signal),
  createView: (key, body, opts) => createViewVia(key, body, opts),
  updateView: (key, id, body, ifMatch) => updateViewVia(key, id, body, ifMatch),
  deleteView: (id) => deleteViewVia(id),

  listSchedules: async (q, signal) => {
    const page = await callOp("list_report_schedules", {
      query: { report_key: q.report_key ? toBackendKey(q.report_key) : undefined, dashboard_id: q.dashboard_id, status: q.status, include_archived: q.include_archived, cursor: q.cursor, limit: q.limit },
      signal,
    });
    return { items: page.items.map(toSchedule), next_cursor: page.next_cursor ?? null };
  },
  getSchedule: async (id, signal) => toSchedule(await callOp("get_report_schedule", { path: { report_schedule_id: id }, signal })),
  createSchedule: async (body, opts) => toSchedule(await callOp("create_report_schedule", { body: toScheduleBody(body) as Schema<"ReportScheduleCreate">, idempotencyKey: opts?.idempotencyKey })),
  updateSchedule: async (id, body, ifMatch) => toSchedule(await callOp("update_report_schedule", { path: { report_schedule_id: id }, body: toScheduleBody(body) as Schema<"ReportScheduleUpdate">, ifMatch })),
  pauseSchedule: async (id, ifMatch) => toSchedule(await callOp("pause_report_schedule", { path: { report_schedule_id: id }, ifMatch })),
  resumeSchedule: async (id, ifMatch) => toSchedule(await callOp("resume_report_schedule", { path: { report_schedule_id: id }, ifMatch })),
  // Approvals are real (`approve`, `reject` on /approvals/{id}); the schedule is re-read afterwards.
  approveSchedule: async (s) => {
    if (s.approval_id) await callOp("approve", { path: { approval_id: s.approval_id }, body: { allow_similar: false } });
    return reportsHttp.getSchedule(s.id);
  },
  rejectSchedule: async (s, reason) => {
    if (s.approval_id) await callOp("reject", { path: { approval_id: s.approval_id }, body: { reason } });
    return reportsHttp.getSchedule(s.id);
  },
  sendScheduleNow: (id, opts) => callOp("send_report_schedule_now", { path: { report_schedule_id: id }, idempotencyKey: opts?.idempotencyKey }),
  archiveSchedule: async (id, ifMatch) => {
    await callOp("archive_report_schedule", { path: { report_schedule_id: id }, ifMatch });
  },
  restoreSchedule: async (id, ifMatch) => toSchedule(await callOp("restore_report_schedule", { path: { report_schedule_id: id }, ifMatch })),
  listScheduleRuns: async (id, q, signal) => {
    const page = await callOp("list_report_schedule_runs", { path: { report_schedule_id: id }, query: { cursor: q.cursor, limit: q.limit }, signal });
    return { items: page.items, next_cursor: page.next_cursor ?? null };
  },

  members: async (signal) => {
    const list = await callOp("list_members", { signal });
    return list.filter((m) => m.status === "active").map((m) => ({ id: m.user_id, email: m.email, name: m.full_name }));
  },
  listDashboards: async (q, signal) => {
    const out: Dashboard[] = [];
    let cursor: string | null | undefined;
    do {
      const page = await callOp("list_dashboards", { query: { include_archived: q.include_archived, cursor, limit: 100 }, signal });
      out.push(...page.items.map(toDashboard));
      cursor = page.next_cursor;
    } while (cursor && out.length < 1000);
    return out;
  },
  getDashboard: async (id, signal) => toDashboard(await callOp("get_dashboard", { path: { dashboard_id: id }, signal })),
  createDashboard: async (body, opts) => toDashboard(await callOp("create_dashboard", { body: toDashboardBody(body) as Schema<"DashboardCreate">, idempotencyKey: opts?.idempotencyKey })),
  updateDashboard: async (id, body, ifMatch) => toDashboard(await callOp("update_dashboard", { path: { dashboard_id: id }, body: toDashboardBody(body) as Schema<"DashboardUpdate">, ifMatch })),
  archiveDashboard: async (id, ifMatch) => {
    await callOp("archive_dashboard", { path: { dashboard_id: id }, ifMatch });
  },
  restoreDashboard: async (id, ifMatch) => toDashboard(await callOp("restore_dashboard", { path: { dashboard_id: id }, ifMatch })),
};
