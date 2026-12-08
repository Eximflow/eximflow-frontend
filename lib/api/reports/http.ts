/**
 * Reports over the real API. Typed operations where the contract has them (catalogue, report runs, exports,
 * saved views, approvals); `request()` with the planned paths (API_PLAN §14, backend wave B3A / P1-W3)
 * for the rest, each marked `// MOCK:` until openapi.json lists it — then swap to `callOp` with the new ids.
 */
import { request } from "@/lib/api/core/http";
import { callOp } from "@/lib/api/core/ops";
import type { Page } from "@/lib/api/core/types";
import type { ReportsApi } from "./api";
import { reportQueryToParams } from "./logic";
import { toBackendKey, toBackendQuery, toCatalogue, toExportBody, toExportJob, toReportResult } from "./adapt";
import type {
  Dashboard,
  ReportAskResult,
  ReportSchedule,
  ReportSummary,
  ScheduleRun,
} from "./types";
import { createViewVia, deleteViewVia, listViewsVia, updateViewVia } from "./views";

const enc = encodeURIComponent;

export const reportsHttp: ReportsApi = {
  catalogue: async (signal) => toCatalogue(await callOp("list_reports", { signal })),

  run: async (key, query, signal) => toReportResult(await callOp("get_report", { path: { key: toBackendKey(key) }, query: toBackendQuery(query, toBackendKey(key)), signal })),

  // MOCK: POST /reports/ask {question} not in openapi.json (AI twin; "questions answered as reports", AG2).
  ask: (question, signal) => request<ReportAskResult>("/reports/ask", { method: "POST", body: { question }, signal, idempotencyKey: false }),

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
  // MOCK: GET /dashboards not in openapi.json (owner dashboard, Build Map #171 / B3B).
  listDashboards: async (q, signal) => (await request<{ items: Dashboard[] }>("/dashboards", { query: { include_archived: q.include_archived }, signal })).items,
  // MOCK: GET /dashboards/{id} not in openapi.json.
  getDashboard: (id, signal) => request<Dashboard>(`/dashboards/${enc(id)}`, { signal }),
  // MOCK: POST /dashboards not in openapi.json.
  createDashboard: (body, opts) => request<Dashboard>("/dashboards", { method: "POST", body, idempotencyKey: opts?.idempotencyKey }),
  // MOCK: PATCH /dashboards/{id} not in openapi.json.
  updateDashboard: (id, body, ifMatch) => request<Dashboard>(`/dashboards/${enc(id)}`, { method: "PATCH", body, ifMatch }),
  // MOCK: DELETE /dashboards/{id} not in openapi.json (archives; 409 has_dependents).
  archiveDashboard: async (id, ifMatch) => {
    await request(`/dashboards/${enc(id)}`, { method: "DELETE", ifMatch });
  },
  // MOCK: POST /dashboards/{id}/restore not in openapi.json.
  restoreDashboard: (id) => request<Dashboard>(`/dashboards/${enc(id)}/restore`, { method: "POST", idempotencyKey: false }),
};
