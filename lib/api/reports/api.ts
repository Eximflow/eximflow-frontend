/**
 * The reports API as one interface (screens never see which adapter answers). `http.ts` calls the backend,
 * `mock.ts` serves the synthetic book of business with the backend's rules. Writes to versioned records take
 * the record's ETag (`ifMatch`); creates take an Idempotency-Key so a retry is applied once.
 */
import type { Page } from "@/lib/api/core/types";
import type {
  Dashboard,
  DashboardCreate,
  DashboardUpdate,
  ReportAskResult,
  ReportCatalogue,
  ReportExportJob,
  ReportExportRequest,
  ReportKey,
  ReportQuery,
  ReportResult,
  ReportSchedule,
  ReportScheduleCreate,
  ReportScheduleUpdate,
  ReportSummary,
  ReportView,
  ReportViewState,
  ScheduleListQuery,
  ScheduleRun,
} from "./types";
import type { Schema } from "@/lib/api/core/typed";

/** A workspace member as the schedule dialog needs it (colleague vs outside address). */
export interface ReportMember {
  id: string;
  email: string;
  name: string;
}

export interface CreateOpts {
  idempotencyKey?: string;
}

export interface ReportsApi {
  /** RPT-01: every report with availability for this person and workspace. */
  catalogue(signal?: AbortSignal): Promise<ReportCatalogue>;
  /** RPT-02…14: one page of a report's rows, with totals and groups over all rows. */
  run(key: ReportKey, query: ReportQuery, signal?: AbortSignal): Promise<ReportResult>;
  /** AI twin: a question → a report query (needs the Purser AI feature). */
  ask(question: string, signal?: AbortSignal): Promise<ReportAskResult>;
  /** AI twin: plain findings about a result, with the rows as evidence. */
  summary(key: ReportKey, query: ReportQuery, signal?: AbortSignal): Promise<ReportSummary>;

  startExport(req: ReportExportRequest, opts?: CreateOpts): Promise<ReportExportJob>;
  getExport(id: string, signal?: AbortSignal): Promise<ReportExportJob>;

  listViews(key: ReportKey, signal?: AbortSignal): Promise<ReportView[]>;
  createView(key: ReportKey, body: { name: string; scope: Schema<"SavedViewScope">; state: ReportViewState }, opts?: CreateOpts): Promise<ReportView>;
  updateView(key: ReportKey, id: string, body: { name?: string; state?: ReportViewState }, ifMatch: string): Promise<ReportView>;
  /** 409 has_dependents when a schedule or dashboard widget uses the view. */
  deleteView(id: string): Promise<void>;

  listSchedules(q: ScheduleListQuery, signal?: AbortSignal): Promise<Page<ReportSchedule>>;
  getSchedule(id: string, signal?: AbortSignal): Promise<ReportSchedule>;
  createSchedule(body: ReportScheduleCreate, opts?: CreateOpts): Promise<ReportSchedule>;
  updateSchedule(id: string, body: ReportScheduleUpdate, ifMatch: string): Promise<ReportSchedule>;
  pauseSchedule(id: string, ifMatch: string): Promise<ReportSchedule>;
  resumeSchedule(id: string, ifMatch: string): Promise<ReportSchedule>;
  /** Decide the approval a schedule with outside recipients waits on (the approvals queue does the same). */
  approveSchedule(schedule: Pick<ReportSchedule, "id" | "approval_id">): Promise<ReportSchedule>;
  rejectSchedule(schedule: Pick<ReportSchedule, "id" | "approval_id">, reason: string): Promise<ReportSchedule>;
  sendScheduleNow(id: string, opts?: CreateOpts): Promise<ScheduleRun>;
  archiveSchedule(id: string, ifMatch: string): Promise<void>;
  /** `ifMatch` is the version the person last saw (the backend answers 428 without it; optional only so the in-memory mock keeps its older call shape). */
  restoreSchedule(id: string, ifMatch?: string): Promise<ReportSchedule>;
  listScheduleRuns(id: string, q: { cursor?: string | null; limit?: number | null }, signal?: AbortSignal): Promise<Page<ScheduleRun>>;

  /** Workspace members: the schedule dialog offers them and marks every other address "Outside the company". */
  members(signal?: AbortSignal): Promise<ReportMember[]>;

  listDashboards(q: { include_archived?: boolean }, signal?: AbortSignal): Promise<Dashboard[]>;
  getDashboard(id: string, signal?: AbortSignal): Promise<Dashboard>;
  createDashboard(body: DashboardCreate, opts?: CreateOpts): Promise<Dashboard>;
  updateDashboard(id: string, body: DashboardUpdate, ifMatch: string): Promise<Dashboard>;
  /** 409 has_dependents when a schedule emails the dashboard. */
  archiveDashboard(id: string, ifMatch: string): Promise<void>;
  /** `ifMatch` is the version the person last saw (the backend answers 428 without it; optional only so the in-memory mock keeps its older call shape). */
  restoreDashboard(id: string, ifMatch?: string): Promise<Dashboard>;
}
