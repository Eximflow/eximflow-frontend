/**
 * Exports (IMX-01, IMX-03; "Export" on every list): a list's rows as CSV or XLSX, with its columns and current
 * filter, run as a job (queued → running → ready, download link that expires).
 */
import type { Schema } from "@/lib/api/core/typed";
import type { ExportFilters as ListExportFilters } from "@/lib/api/exports";

export type ExportJob = Schema<"ExportRead">;
/** The list's filter: every field optional (the server fills `include_inactive: false`). */
export type ExportFilters = Partial<ListExportFilters>;
/** Create body; `format` defaults to CSV on the server. */
export type ExportCreate = Omit<Schema<"ExportCreate">, "format" | "filters"> & { format?: ExportFormat; filters?: ExportFilters };
export type ExportResource = Schema<"ExportResource">;
export type ExportResourceInfo = Schema<"ExportResourceRead">;
export type ExportStatus = Schema<"ExportStatus">;
export type ExportFormat = Schema<"app__core__record_constants__ExportFormat">;

export const FORMAT_LABELS: Record<ExportFormat, string> = { csv: "CSV", xlsx: "Excel (.xlsx)", pdf: "PDF" };

export function isRunning(e: Pick<ExportJob, "status">): boolean {
  return e.status === "queued" || e.status === "running";
}

/** History omits signed URLs. Only the file retention deadline controls availability here. */
export function canRequestDownload(e: Pick<ExportJob, "status" | "expires_at">, now = Date.now()): boolean {
  return e.status === "ready" && (!e.expires_at || Date.parse(e.expires_at) > now);
}

export function isDownloadable(e: Pick<ExportJob, "status" | "download_url" | "download_expires_at">, now = Date.now()): boolean {
  return e.status === "ready" && !!e.download_url && (!e.download_expires_at || Date.parse(e.download_expires_at) > now);
}

export function statusTone(s: ExportStatus): "ok" | "warn" | "block" | "neutral" {
  return s === "ready" ? "ok" : s === "failed" ? "block" : s === "expired" ? "neutral" : "warn";
}

/** "1.2 MB", "860 KB", "312 B". */
export function formatBytes(n: number | null | undefined): string {
  if (n == null) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** The columns to preselect: what the list shows, else the resource's defaults. */
export function defaultColumns(info: ExportResourceInfo, shown?: readonly string[]): string[] {
  const keys = new Set(info.columns.map((c) => c.key));
  const picked = (shown ?? []).filter((k) => keys.has(k));
  return picked.length ? picked : info.columns.filter((c) => c.default).map((c) => c.key);
}

/** Keep only filters the resource accepts (others would be a 422). */
export function allowedFilters(info: ExportResourceInfo, filters: Record<string, unknown>): ExportFilters {
  const allowed = new Set(info.filters);
  return Object.fromEntries(Object.entries(filters).filter(([k, v]) => allowed.has(k) && v !== undefined && v !== null && v !== "")) as ExportFilters;
}

/** File name the server will give it: "parties-2026-12-02.xlsx". */
export function exportFileName(resource: ExportResource, format: ExportFormat, date = new Date()): string {
  return `${resource.replace(/_/g, "-")}-${date.toISOString().slice(0, 10)}.${format}`;
}
