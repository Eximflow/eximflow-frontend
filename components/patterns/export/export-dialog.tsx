"use client";

// IMX-03 Export — format, columns as shown, filters applied; runs as a job with a toast and a download link.
import { useMemo, useState } from "react";
import type { QueryValue } from "@/lib/api/core/config";
import { cn } from "@/lib/cn";
import { Dialog } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { exportFiltersFrom, useExportResources, useStartExport, type ExportFormat, type ExportResource } from "@/lib/api/exports";
import { usePatternsT } from "../i18n";
import { IconDownload } from "@/components/ui/icons";

export interface ExportColumn {
  key: string;
  label: string;
}

export interface ExportDialogProps {
  open: boolean;
  onClose: () => void;
  resource: ExportResource;
  /** What the person calls these records ("shipments"), for the copy. */
  noun: string;
  /** Columns as shown in the table, in order. Keys must be the export resource's column keys. */
  columns?: ExportColumn[];
  /** The list's API query; the export keeps the filters it understands. */
  query?: Record<string, QueryValue>;
  /** Human summary of the active filters ("Status is any of Planning, Booked"). */
  filterSummary?: string[];
  partyClauses?: readonly { field: string; op: string; values: string[] }[];
}

export { downloadExport } from "@/lib/api/exports/download";
import { downloadExport } from "@/lib/api/exports/download";

/** Hook used by the dialog and by bulk "Export selected": starts the job and drives the toasts. */
export function useExportWithToasts() {
  const t = usePatternsT();
  const toast = useToast();
  const start = useStartExport();
  return (body: Parameters<typeof start>[0], noun: string) =>
    start(body, {
      onQueued: () => toast(t("export.preparing", { noun }), { tone: "info" }),
      onReady: (job) => toast(t("export.ready", { file: job.file_name ?? noun }), { action: { label: t("export.download"), onClick: () => void downloadExport(job).catch(() => toast(t("export.failed"), { tone: "block" })) }, duration: 15_000 }),
      onFailed: (msg) => toast(msg ? t("export.failedWith", { error: msg }) : t("export.failed"), { tone: "block" }),
    });
}

export function ExportDialog({ open, onClose, resource, noun, columns, query = {}, partyClauses, filterSummary = [] }: ExportDialogProps) {
  const t = usePatternsT();
  const resources = useExportResources();
  const info = resources.data?.find((r) => r.resource === resource);
  const [format, setFormat] = useState<ExportFormat>("xlsx");
  const [which, setWhich] = useState<"shown" | "all">(columns?.length ? "shown" : "all");
  const run = useExportWithToasts();

  const known = useMemo(() => new Set(info?.columns.map((c) => c.key) ?? []), [info]);
  const shown = useMemo(() => (columns ?? []).filter((c) => !info || known.has(c.key)), [columns, info, known]);
  const chosen = which === "shown" && shown.length ? shown : (info?.columns.map((c) => ({ key: c.key, label: c.label })) ?? []);
  const filters = resource === "parties" && partyClauses?.length
    ? { ...exportFiltersFrom({ q: query.q, include_inactive: true }), party_clauses: partyClauses.map(({ field, op, values }) => ({ field, op, values })) }
    : exportFiltersFrom(resource === "parties" ? { ...query, include_inactive: true } : query);
  if (resource === "parties" && query.include_archived === true) filters.include_archived = true;
  // The search is part of the submitted query, but not one of the list's filter chips.
  const summary = filters.q ? [`${t("filter.search")}: ${filters.q}`, ...filterSummary] : filterSummary;

  return (
    <Dialog open={open} onClose={onClose} title={t("export.title", { noun })}>
      <form noValidate
        className="flex flex-col gap-5 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void run({ resource, format, columns: chosen.map((c) => c.key), filters }, noun);
          onClose();
        }}
      >
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-2 p-0 text-[13px] font-medium">{t("export.format")}</legend>
          <div className="grid grid-cols-2 gap-2">
            {(["xlsx", "csv"] as const).map((f) => (
              <label key={f} className={cn("flex cursor-pointer items-center gap-2.5 rounded-control border p-3 text-[13px]", format === f ? "border-action bg-action-tint" : "border-line hover:bg-subtle")}>
                <input type="radio" name="format" checked={format === f} onChange={() => setFormat(f)} className="accent-action" />
                <span className="flex flex-col">
                  <span className="font-medium">{f === "xlsx" ? "Excel (.xlsx)" : "CSV (.csv)"}</span>
                  <span className="text-[12px] text-ink-3">{f === "xlsx" ? t("export.xlsxHint") : t("export.csvHint")}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-2 p-0 text-[13px] font-medium">{t("export.columns")}</legend>
          {shown.length > 0 && (
            <label className="flex items-center gap-2.5 text-[13px]">
              <input type="radio" name="cols" checked={which === "shown"} onChange={() => setWhich("shown")} className="accent-action" />
              {t("export.columnsShown", { count: shown.length })}
            </label>
          )}
          <label className="flex items-center gap-2.5 text-[13px]">
            <input type="radio" name="cols" checked={which === "all" || !shown.length} onChange={() => setWhich("all")} className="accent-action" />
            {t("export.columnsAll", { count: info?.columns.length ?? 0 })}
          </label>
          <div className="mt-1 flex flex-wrap gap-1">
            {chosen.map((c) => (
              <span key={c.key} className="rounded-[6px] bg-canvas px-1.5 py-0.5 text-[11.5px] text-ink-3">
                {c.label}
              </span>
            ))}
          </div>
        </fieldset>

        <div className="rounded-control bg-subtle px-3 py-2.5 text-[12.5px] text-ink-3">
          {summary.length ? (
            <>
              <span className="font-medium text-ink-2">{t("export.filtersApplied")}</span> {summary.join(" · ")}
            </>
          ) : (
            t("export.noFilters", { noun })
          )}
        </div>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
          <button type="button" onClick={onClose} className="h-9 rounded-control px-3 text-[13px] text-ink-3 hover:bg-hover touch:h-11">
            {t("common.cancel")}
          </button>
          <button type="submit" disabled={!info || chosen.length === 0} className="inline-flex h-9 items-center justify-center gap-2 rounded-control bg-ink px-3.5 text-[13px] font-medium text-on-ink disabled:opacity-50 touch:h-11">
            <IconDownload size={14} />
            {t("export.start", { noun, format: format.toUpperCase() })}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
