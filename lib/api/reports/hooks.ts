"use client";

/**
 * TanStack Query hooks for reports (RPT-01…15). Screens use only these. Keys:
 *   ["reports", "catalogue"] · ["reports", "data", key, query] · ["reports", "summary", key, query]
 *   ["saved-views", "report", key] · ["report-schedules", …] · ["dashboards", …] · ["reports", "exports", id]
 * Live events refetch by prefix (stream.ts). Writes to schedules, views and dashboards are optimistic with
 * rollback; creates keep one Idempotency-Key until they succeed.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { etagFor } from "@/lib/api/core/etag";
import { errorMessage } from "@/lib/api/core/errors";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { useCursorList } from "@/lib/api/core/pagination";
import type { Page } from "@/lib/api/core/types";
import type { Schema } from "@/lib/api/core/typed";
import { reportsApi } from "./index";
import { datePreset, previousPeriod, widgetQuery, type DateRange } from "./logic";
import { MAIN_DATE_FILTER } from "./insights";
import type {
  Dashboard,
  DashboardCreate,
  DashboardUpdate,
  DashboardWidget,
  ReportExportJob,
  ReportExportRequest,
  ReportKey,
  ReportQuery,
  ReportResult,
  ReportSchedule,
  ReportScheduleCreate,
  ReportScheduleUpdate,
  ReportView,
  ReportViewState,
  ScheduleListQuery,
  ScheduleRun,
} from "./types";

type PageQuery = Omit<ReportQuery, "cursor">;

export const reportsKeys = {
  all: ["reports"] as const,
  catalogue: ["reports", "catalogue"] as const,
  data: ["reports", "data"] as const,
  run: (key: ReportKey, q: PageQuery) => ["reports", "data", key, q] as const,
  preview: (key: ReportKey, q: ReportQuery) => ["reports", "data", key, "preview", q] as const,
  summary: (key: ReportKey, q: PageQuery) => ["reports", "summary", key, q] as const,
  exportJob: (id: string) => ["reports", "exports", id] as const,
  views: (key: ReportKey) => ["saved-views", "report", key] as const,
  schedules: (q?: ScheduleListQuery) => (q ? (["report-schedules", "list", q] as const) : (["report-schedules", "list"] as const)),
  schedule: (id: string) => ["report-schedules", "detail", id] as const,
  runs: (id: string) => ["report-schedules", "runs", id] as const,
  dashboards: (q?: { include_archived?: boolean }) => (q ? (["dashboards", "list", q] as const) : (["dashboards", "list"] as const)),
  dashboard: (id: string) => ["dashboards", "detail", id] as const,
};

/* ================================================================== optimistic helpers */

type Snapshot = [QueryKey, unknown][];

async function snapshot(qc: QueryClient, prefixes: readonly QueryKey[]): Promise<Snapshot> {
  await Promise.all(prefixes.map((k) => qc.cancelQueries({ queryKey: k })));
  return prefixes.flatMap((k) => qc.getQueriesData({ queryKey: k }));
}

function rollback(qc: QueryClient, snap: Snapshot | undefined) {
  snap?.forEach(([k, v]) => qc.setQueryData(k, v));
}

/** Apply `fn` to every cached copy of a record: infinite list pages, plain arrays and detail entries. */
export function patchCached<T extends { id: string }>(qc: QueryClient, prefixes: readonly QueryKey[], id: string, fn: (row: T) => T | null): void {
  for (const prefix of prefixes) {
    for (const [key, value] of qc.getQueriesData<unknown>({ queryKey: prefix })) {
      if (!value) continue;
      if (Array.isArray(value)) {
        qc.setQueryData(key, (value as T[]).flatMap((r) => (r.id === id ? (fn(r) ?? []) : [r])));
      } else if (typeof value === "object" && "pages" in (value as object)) {
        const inf = value as InfiniteData<Page<T>>;
        qc.setQueryData(key, { ...inf, pages: inf.pages.map((p) => ({ ...p, items: p.items.flatMap((r) => (r.id === id ? (fn(r) ?? []) : [r])) })) });
      } else if ((value as T).id === id) {
        const next = fn(value as T);
        if (next) qc.setQueryData(key, next);
      }
    }
  }
}

/* ================================================================== catalogue and running reports */

/** RPT-01: the catalogue (availability, hidden columns, counts) for this person and workspace. */
export function useReportCatalogue() {
  return useQuery({ queryKey: reportsKeys.catalogue, queryFn: ({ signal }) => reportsApi.catalogue(signal), staleTime: 5 * 60_000 });
}

/** One report's definition from the catalogue (columns, filters, group-bys, chart). */
export function useReportDefinition(key: ReportKey | null) {
  const cat = useReportCatalogue();
  const entry = useMemo(() => (key ? (cat.data?.items.find((r) => r.key === key) ?? null) : null), [cat.data, key]);
  return { ...cat, data: entry, baseCurrency: cat.data?.base_currency ?? null, homePack: cat.data?.home_pack ?? null };
}

/**
 * RPT-02…14: a report as an infinite list. `first` carries totals, groups, hidden columns and rates (they cover
 * every matching row); `items` is the rows loaded so far; `loadMore()` fetches the next page.
 */
export function useReport(key: ReportKey | null, query: PageQuery, options: { enabled?: boolean; limit?: number } = {}) {
  const q = useMemo(() => ({ ...query, limit: options.limit ?? query.limit ?? 100 }), [query, options.limit]);
  return useCursorList<ReportResult["rows"][number], ReportResult & { items: ReportResult["rows"] }>({
    queryKey: reportsKeys.run(key ?? ("order-book" as ReportKey), q),
    fetchPage: async (cursor, signal) => {
      const r = await reportsApi.run(key!, { ...q, cursor }, signal);
      return { ...r, items: r.rows };
    },
    enabled: !!key && options.enabled !== false,
  });
}

/** A single page of a report (dashboard widgets, KPI tiles, previews); keeps the last result while refetching. */
export function useReportPreview(key: ReportKey | null, query: ReportQuery, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: reportsKeys.preview(key ?? ("order-book" as ReportKey), query),
    queryFn: ({ signal }) => reportsApi.run(key!, query, signal),
    enabled: !!key && options.enabled !== false,
    placeholderData: keepPreviousData,
  });
}

/** AI twin: findings about the result (evidence = row ids). Only fetched when asked for. */
export function useReportSummary(key: ReportKey | null, query: PageQuery, enabled: boolean) {
  return useQuery({ queryKey: reportsKeys.summary(key ?? ("order-book" as ReportKey), query), queryFn: ({ signal }) => reportsApi.summary(key!, query, signal), enabled: !!key && enabled, staleTime: 5 * 60_000 });
}

/** AI twin: "Ask in words" → a report and query the person can open, edit or save. */
export function useAskReport() {
  return useMutation({ mutationFn: (question: string) => reportsApi.ask(question) });
}

/* ================================================================== export */

export interface ReportExportCallbacks {
  onQueued?: (job: ReportExportJob) => void;
  onReady?: (job: ReportExportJob) => void;
  onFailed?: (message: string) => void;
}

/** Poll an export until it is ready, failed or expired (1 s, growing to 2.5 s, up to ~2 minutes). */
export async function waitForReportExport(id: string, opts: { signal?: AbortSignal; intervalMs?: number; timeoutMs?: number } = {}): Promise<ReportExportJob> {
  const started = Date.now();
  let wait = opts.intervalMs ?? 1000;
  for (;;) {
    const job = await reportsApi.getExport(id, opts.signal);
    if (job.status === "ready" || job.status === "failed" || job.status === "expired") return job;
    if (Date.now() - started > (opts.timeoutMs ?? 120_000)) return job;
    await new Promise((r) => setTimeout(r, wait));
    wait = Math.min(wait * 1.5, 2500);
  }
}

/** Export a report as a job; the callbacks drive the toast ("Preparing…" → "Download"). */
export function useReportExport(opts: { intervalMs?: number } = {}) {
  const idem = useIdempotencyKey();
  return useCallback(
    async (req: ReportExportRequest, cb: ReportExportCallbacks = {}) => {
      try {
        const job = await reportsApi.startExport(req, { idempotencyKey: idem.key() });
        idem.reset();
        cb.onQueued?.(job);
        const done = await waitForReportExport(job.id, { intervalMs: opts.intervalMs });
        if (done.status === "ready") cb.onReady?.(done);
        else cb.onFailed?.(done.error ?? "");
        return done;
      } catch (err) {
        cb.onFailed?.(errorMessage(err));
        return null;
      }
    },
    [idem, opts.intervalMs],
  );
}

/* ================================================================== saved report views */

export function useReportViews(key: ReportKey | null) {
  return useQuery({ queryKey: reportsKeys.views(key ?? ("order-book" as ReportKey)), queryFn: ({ signal }) => reportsApi.listViews(key!, signal), enabled: !!key, staleTime: 60_000 });
}

export function useCreateReportView(key: ReportKey) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: { name: string; scope: Schema<"SavedViewScope">; state: ReportViewState }) => reportsApi.createView(key, body, { idempotencyKey: idem.key() }),
    onSuccess: (view) => {
      idem.reset();
      qc.setQueryData<ReportView[]>(reportsKeys.views(key), (prev) => [...(prev ?? []).filter((v) => v.id !== view.id), view].sort((a, b) => a.name.localeCompare(b.name)));
      return Promise.all([qc.invalidateQueries({ queryKey: ["saved-views"] }), qc.invalidateQueries({ queryKey: reportsKeys.catalogue })]);
    },
  });
}

/** Rename or overwrite a view's state (optimistic; 412 rolls back and the conflict dialog takes over). */
export function useUpdateReportView(key: ReportKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { view: Pick<ReportView, "id" | "version">; name?: string; state?: ReportViewState }) => reportsApi.updateView(key, v.view.id, { name: v.name, state: v.state }, etagFor(v.view.version)),
    onMutate: async (v) => {
      const snap = await snapshot(qc, [reportsKeys.views(key)]);
      patchCached<ReportView>(qc, [reportsKeys.views(key)], v.view.id, (row) => ({ ...row, ...(v.name !== undefined ? { name: v.name } : {}), ...(v.state ? { state: v.state } : {}) }));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => qc.invalidateQueries({ queryKey: ["saved-views"] }),
  });
}

/** Delete a view (optimistic). A 409 `has_dependents` rolls back; the error lists the schedules/dashboards. */
export function useDeleteReportView(key: ReportKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => reportsApi.deleteView(id),
    onMutate: async (id) => {
      const snap = await snapshot(qc, [reportsKeys.views(key)]);
      patchCached<ReportView>(qc, [reportsKeys.views(key)], id, () => null);
      return { snap };
    },
    onError: (_e, _id, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: ["saved-views"] }), qc.invalidateQueries({ queryKey: reportsKeys.catalogue })]),
  });
}

/* ================================================================== scheduled reports (RPT-15) */

export function useSchedules(q: Omit<ScheduleListQuery, "cursor"> = {}) {
  return useCursorList<ReportSchedule, Page<ReportSchedule>>({
    queryKey: [...reportsKeys.schedules(q), "infinite"],
    fetchPage: (cursor, signal) => reportsApi.listSchedules({ ...q, cursor }, signal),
  });
}

export function useSchedule(id: string | null) {
  return useQuery({ queryKey: reportsKeys.schedule(id ?? ""), queryFn: ({ signal }) => reportsApi.getSchedule(id!, signal), enabled: !!id });
}

export function useScheduleRuns(id: string | null) {
  return useCursorList<ScheduleRun, Page<ScheduleRun>>({ queryKey: reportsKeys.runs(id ?? ""), fetchPage: (cursor, signal) => reportsApi.listScheduleRuns(id!, { cursor, limit: 20 }, signal), enabled: !!id });
}

const SCHEDULE_KEYS: QueryKey[] = [["report-schedules", "list"], ["report-schedules", "detail"]];

function useScheduleSettled() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: ["report-schedules"] }), qc.invalidateQueries({ queryKey: reportsKeys.catalogue })]);
}

export function useCreateSchedule() {
  const idem = useIdempotencyKey();
  const settled = useScheduleSettled();
  return useMutation({
    mutationFn: (body: ReportScheduleCreate) => reportsApi.createSchedule(body, { idempotencyKey: idem.key() }),
    onSuccess: () => {
      idem.reset();
      return settled();
    },
  });
}

/** Edit a schedule (optimistic on name, cadence, recipients…; the server decides status and approval). */
export function useUpdateSchedule() {
  const qc = useQueryClient();
  const settled = useScheduleSettled();
  return useMutation({
    mutationFn: (v: { schedule: Pick<ReportSchedule, "id" | "version">; body: ReportScheduleUpdate }) => reportsApi.updateSchedule(v.schedule.id, v.body, etagFor(v.schedule.version)),
    onMutate: async (v) => {
      const snap = await snapshot(qc, SCHEDULE_KEYS);
      patchCached<ReportSchedule>(qc, SCHEDULE_KEYS, v.schedule.id, (s) => ({ ...s, ...(v.body as Partial<ReportSchedule>) }));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (row) => patchCached<ReportSchedule>(qc, SCHEDULE_KEYS, row.id, () => row),
    onSettled: settled,
  });
}

function useScheduleToggle(action: "pause" | "resume") {
  const qc = useQueryClient();
  const settled = useScheduleSettled();
  return useMutation({
    mutationFn: (s: Pick<ReportSchedule, "id" | "version">) => (action === "pause" ? reportsApi.pauseSchedule(s.id, etagFor(s.version)) : reportsApi.resumeSchedule(s.id, etagFor(s.version))),
    onMutate: async (s) => {
      const snap = await snapshot(qc, SCHEDULE_KEYS);
      patchCached<ReportSchedule>(qc, SCHEDULE_KEYS, s.id, (row) => ({ ...row, status: action === "pause" ? "paused" : "active", next_run_at: action === "pause" ? null : row.next_run_at }));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (row) => patchCached<ReportSchedule>(qc, SCHEDULE_KEYS, row.id, () => row),
    onSettled: settled,
  });
}

export const usePauseSchedule = () => useScheduleToggle("pause");
export const useResumeSchedule = () => useScheduleToggle("resume");

export function useApproveSchedule() {
  const qc = useQueryClient();
  const settled = useScheduleSettled();
  return useMutation({
    mutationFn: (s: Pick<ReportSchedule, "id" | "approval_id">) => reportsApi.approveSchedule(s),
    onSuccess: (row) => {
      patchCached<ReportSchedule>(qc, SCHEDULE_KEYS, row.id, () => row);
      return Promise.all([settled(), qc.invalidateQueries({ queryKey: ["approvals"] })]);
    },
  });
}

export function useRejectSchedule() {
  const qc = useQueryClient();
  const settled = useScheduleSettled();
  return useMutation({
    mutationFn: (v: { schedule: Pick<ReportSchedule, "id" | "approval_id">; reason: string }) => reportsApi.rejectSchedule(v.schedule, v.reason),
    onSuccess: (row) => {
      patchCached<ReportSchedule>(qc, SCHEDULE_KEYS, row.id, () => row);
      return Promise.all([settled(), qc.invalidateQueries({ queryKey: ["approvals"] })]);
    },
  });
}

export function useSendScheduleNow() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (id: string) => reportsApi.sendScheduleNow(id, { idempotencyKey: idem.key() }),
    onSuccess: (run) => {
      idem.reset();
      return Promise.all([qc.invalidateQueries({ queryKey: reportsKeys.runs(run.schedule_id) }), qc.invalidateQueries({ queryKey: ["report-schedules"] })]);
    },
  });
}

/** Archive (optimistic removal from lists; rolls back on error). */
export function useArchiveSchedule() {
  const qc = useQueryClient();
  const settled = useScheduleSettled();
  return useMutation({
    mutationFn: (s: Pick<ReportSchedule, "id" | "version">) => reportsApi.archiveSchedule(s.id, etagFor(s.version)),
    onMutate: async (s) => {
      const snap = await snapshot(qc, [["report-schedules", "list"]]);
      patchCached<ReportSchedule>(qc, [["report-schedules", "list"]], s.id, () => null);
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: settled,
  });
}

export function useRestoreSchedule() {
  const settled = useScheduleSettled();
  return useMutation({
    // Reads the schedule first: the version after an archive is not the one the list last saw (and Undo has only the id).
    mutationFn: async (id: string) => reportsApi.restoreSchedule(id, etagFor((await reportsApi.getSchedule(id)).version)),
    onSettled: settled,
  });
}

/* ================================================================== dashboards */

export function useDashboards(q: { include_archived?: boolean } = {}) {
  return useQuery({ queryKey: reportsKeys.dashboards(q), queryFn: ({ signal }) => reportsApi.listDashboards(q, signal) });
}

export function useDashboard(id: string | null) {
  return useQuery({ queryKey: reportsKeys.dashboard(id ?? ""), queryFn: ({ signal }) => reportsApi.getDashboard(id!, signal), enabled: !!id });
}

const DASHBOARD_KEYS: QueryKey[] = [["dashboards", "list"], ["dashboards", "detail"]];

export function useCreateDashboard() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: DashboardCreate) => reportsApi.createDashboard(body, { idempotencyKey: idem.key() }),
    onSuccess: () => {
      idem.reset();
      return qc.invalidateQueries({ queryKey: ["dashboards"] });
    },
  });
}

/** Rename, set default, add/remove/reorder widgets (optimistic; 412 rolls back). */
export function useUpdateDashboard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { dashboard: Pick<Dashboard, "id" | "version">; body: DashboardUpdate }) => reportsApi.updateDashboard(v.dashboard.id, v.body, etagFor(v.dashboard.version)),
    onMutate: async (v) => {
      const snap = await snapshot(qc, DASHBOARD_KEYS);
      patchCached<Dashboard>(qc, DASHBOARD_KEYS, v.dashboard.id, (d) => ({
        ...d,
        ...(v.body.name !== undefined ? { name: v.body.name } : {}),
        ...(v.body.description !== undefined ? { description: v.body.description } : {}),
        ...(v.body.is_default !== undefined ? { is_default: v.body.is_default } : {}),
        ...(v.body.widgets ? { widgets: v.body.widgets.map((w, i) => ({ ...w, id: "id" in w && w.id ? w.id : `pending-${i}` })) as DashboardWidget[] } : {}),
      }));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (row) => patchCached<Dashboard>(qc, DASHBOARD_KEYS, row.id, () => row),
    onSettled: () => qc.invalidateQueries({ queryKey: ["dashboards"] }),
  });
}

export function useArchiveDashboard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (d: Pick<Dashboard, "id" | "version">) => reportsApi.archiveDashboard(d.id, etagFor(d.version)),
    onMutate: async (d) => {
      const snap = await snapshot(qc, [["dashboards", "list"]]);
      patchCached<Dashboard>(qc, [["dashboards", "list"]], d.id, () => null);
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => qc.invalidateQueries({ queryKey: ["dashboards"] }),
  });
}

export function useRestoreDashboard() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (d: Pick<Dashboard, "id" | "version">) => reportsApi.restoreDashboard(d.id, etagFor(d.version)), onSettled: () => qc.invalidateQueries({ queryKey: ["dashboards"] }) });
}

/**
 * A dashboard widget's data: its report with the view's state and the widget's filters; for a KPI with
 * `compare: "previous_period"`, the same report over the period before the widget's date filter.
 */
/** `ctx.now` (from `useNow`) and the zone set the default period when the widget has no date filter. */
export function useWidgetData(widget: DashboardWidget, view: ReportViewState | null, ctx: { now?: number; timeZone?: string; fiscalStartMonth?: number } = {}) {
  const query = useMemo(() => widgetQuery(widget, view), [widget, view]);
  const current = useReportPreview(widget.report_key, query);
  const previousQuery = useMemo((): ReportQuery | null => {
    if (widget.kind !== "kpi" || widget.compare !== "previous_period") return null;
    const dateKey = MAIN_DATE_FILTER[widget.report_key];
    if (!dateKey) return null;
    const range = query.filters?.[dateKey];
    const r: DateRange | null =
      range && typeof range === "object" && !Array.isArray(range) && range.from && range.to ? { from: range.from, to: range.to } : ctx.timeZone && ctx.now !== undefined ? datePreset("this_month", ctx.now, ctx.timeZone, ctx.fiscalStartMonth ?? 1) : null;
    return r ? { ...query, filters: { ...query.filters, [dateKey]: previousPeriod(r) } } : null;
  }, [widget, query, ctx.now, ctx.timeZone, ctx.fiscalStartMonth]);
  const previous = useReportPreview(widget.report_key, previousQuery ?? query, { enabled: !!previousQuery });
  return { query, current, previous: previousQuery ? previous : null };
}

/* ================================================================== members and filter options */

/** Workspace members for the schedule dialog (colleagues vs outside addresses). */
export function useReportMembers() {
  return useQuery({ queryKey: ["reports", "members"], queryFn: ({ signal }) => reportsApi.members(signal), staleTime: 5 * 60_000 });
}

/**
 * Rows to build filter choices from (buyers, people, ports, carriers…): the report itself without filters, or, for
 * reports whose rows are aggregates (sales analysis), the report that holds the same people and countries.
 */
export const FACET_SOURCE: Partial<Record<ReportKey, ReportKey>> = { sales: "order-book" };

export function useReportFacetRows(key: ReportKey | null, enabled = true) {
  const source = key ? (FACET_SOURCE[key] ?? key) : null;
  return useQuery({
    queryKey: ["reports", "data", source ?? "order-book", "facets"],
    queryFn: ({ signal }) => reportsApi.run(source!, { group_by: null, limit: 500 }, signal),
    enabled: !!source && enabled,
    staleTime: 5 * 60_000,
  });
}
