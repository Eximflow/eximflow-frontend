/**
 * Reports over the real API. Typed operations where the contract has them (catalogue, report runs, exports,
 * saved views, approvals); `request()` with the planned paths (API_PLAN §14, backend wave B3A / P1-W3)
 * for the rest, each marked `// MOCK:` until openapi.json lists it — then swap to `callOp` with the new ids.
 */
import { request } from "@/lib/api/core/http";
import { callOp } from "@/lib/api/core/ops";
import type { Page } from "@/lib/api/core/types";
import type { Schema } from "@/lib/api/core/typed";
import type { ReportsApi } from "./api";
import { reportQueryToParams } from "./logic";
import { fromBackendKey, toBackendKey, toBackendQuery, toCatalogue, toExportBody, toExportJob, toReportResult, toAskResult } from "./adapt";
import type {
  Dashboard,
  DashboardCreate,
  DashboardUpdate,
  DashboardWidget,
  ReportKey,
  ReportSchedule,
  ReportSummary,
  ScheduleRun,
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

export const reportsHttp: ReportsApi = {
  catalogue: async (signal) => toCatalogue(await callOp("list_reports", { signal })),

  run: async (key, query, signal) => toReportResult(await callOp("get_report", { path: { key: toBackendKey(key) }, query: toBackendQuery(query, toBackendKey(key)), signal })),

  ask: async (question, signal) => toAskResult(await callOp("ask_report_question", { body: { question }, signal, idempotencyKey: false })),

  // MOCK: POST /reports/{key}/summary not in openapi.json (AI twin: findings with evidence rows).
  summary: (key, query, signal) => request<ReportSummary>(`/reports/${enc(key)}/summary`, { method: "POST", body: { query: reportQueryToParams(null, { ...query, cursor: null, limit: null }) }, signal, idempotencyKey: false }),

  // `saved_view_id` is not in ExportCreate: it stays on the request type and is ignored here.
  startExport: async (req, opts) => toExportJob(await callOp("create_export", { body: toExportBody(req), idempotencyKey: opts?.idempotencyKey })),
  getExport: async (id, signal) => toExportJob(await callOp("get_export", { path: { export_id: id }, signal })),

  listViews: (key, signal) => listViewsVia(key, signal),
  createView: (key, body, opts) => createViewVia(key, body, opts),
  updateView: (key, id, body, ifMatch) => updateViewVia(key, id, body, ifMatch),
  deleteView: (id) => deleteViewVia(id),

  // MOCK: GET /report-schedules not in openapi.json (RPT-15, P1-W3).
  listSchedules: (q, signal) => request<Page<ReportSchedule>>("/report-schedules", { query: { ...q }, signal }),
  // MOCK: GET /report-schedules/{id} not in openapi.json.
  getSchedule: (id, signal) => request<ReportSchedule>(`/report-schedules/${enc(id)}`, { signal }),
  // MOCK: POST /report-schedules not in openapi.json.
  createSchedule: (body, opts) => request<ReportSchedule>("/report-schedules", { method: "POST", body, idempotencyKey: opts?.idempotencyKey }),
  // MOCK: PATCH /report-schedules/{id} not in openapi.json.
  updateSchedule: (id, body, ifMatch) => request<ReportSchedule>(`/report-schedules/${enc(id)}`, { method: "PATCH", body, ifMatch }),
  // MOCK: POST /report-schedules/{id}/pause not in openapi.json.
  pauseSchedule: (id, ifMatch) => request<ReportSchedule>(`/report-schedules/${enc(id)}/pause`, { method: "POST", ifMatch, idempotencyKey: false }),
  // MOCK: POST /report-schedules/{id}/resume not in openapi.json.
  resumeSchedule: (id, ifMatch) => request<ReportSchedule>(`/report-schedules/${enc(id)}/resume`, { method: "POST", ifMatch, idempotencyKey: false }),
  // Approvals are real (`approve`, `reject` on /approvals/{id}); the schedule is re-read afterwards.
  approveSchedule: async (s) => {
    if (s.approval_id) await callOp("approve", { path: { approval_id: s.approval_id }, body: { allow_similar: false } });
    return reportsHttp.getSchedule(s.id);
  },
  rejectSchedule: async (s, reason) => {
    if (s.approval_id) await callOp("reject", { path: { approval_id: s.approval_id }, body: { reason } });
    return reportsHttp.getSchedule(s.id);
  },
  // MOCK: POST /report-schedules/{id}/send-now not in openapi.json.
  sendScheduleNow: (id, opts) => request<ScheduleRun>(`/report-schedules/${enc(id)}/send-now`, { method: "POST", idempotencyKey: opts?.idempotencyKey }),
  // MOCK: DELETE /report-schedules/{id} not in openapi.json (archives).
  archiveSchedule: async (id, ifMatch) => {
    await request(`/report-schedules/${enc(id)}`, { method: "DELETE", ifMatch });
  },
  // MOCK: POST /report-schedules/{id}/restore not in openapi.json.
  restoreSchedule: (id) => request<ReportSchedule>(`/report-schedules/${enc(id)}/restore`, { method: "POST", idempotencyKey: false }),
  // MOCK: GET /report-schedules/{id}/runs not in openapi.json.
  listScheduleRuns: (id, q, signal) => request<Page<ScheduleRun>>(`/report-schedules/${enc(id)}/runs`, { query: { cursor: q.cursor, limit: q.limit }, signal }),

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
