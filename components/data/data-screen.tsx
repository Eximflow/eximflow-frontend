"use client";

// IMX-01 Import and export: past imports and exports with results; IMX-04 full workspace export; IMX-03 lives on every list.
import Link from "next/link";
import { useState } from "react";
import { importRowAction, isImportKind, wizardStep, type ImportRecord } from "@/lib/api/data-imports";
import { useImports } from "@/lib/api/data-imports/hooks";
import { canRequestDownload, exportsApi, isDownloadable, isRunning, statusTone, type ExportJob } from "@/lib/api/data-exports";
import { useExports } from "@/lib/api/data-exports/hooks";
import { exportDownloadable, isOpen } from "@/lib/api/workspace";
import { useDataRequests, useRequestWorkspaceExport } from "@/lib/api/workspace/hooks";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { useT } from "@/lib/i18n";
import { ErrorPanel } from "@/components/patterns";
import { Button, ButtonLink, Dialog, DialogFooter, EmptyState, Segmented } from "@/components/ui";
import { IconDownload, IconSpreadsheet, IconUpload } from "@/components/ui/icons";
import { formatBytes as fmtBytes } from "@/lib/api/data-exports";
import { formatDateTime, formatRelative, formatNumber } from "@/lib/format";
import { usePhone } from "@/components/patterns";
import { Panel, PanelHead, SettingsPage, useHas, useRun, type Tx, StatusLabel } from "@/components/settings/kit";
import { OnboardingImportEntry } from "@/components/onboarding-import/import-entry";

export function useDataT() {
  const t = useT("data");
  return { t, tx: t as unknown as Tx };
}

/** "18 ready, 3 to fix, 2 already exist" in the person's language. */
export function useImportSummary() {
  const { t } = useDataT();
  return (i: Pick<ImportRecord, "summary" | "status">) =>
    i.status === "completed"
      ? t("imports.summaryDone", { created: i.summary.created ?? 0, invalid: i.summary.invalid ?? 0, duplicate: i.summary.duplicate ?? 0 })
      : t("imports.summaryOpen", { valid: i.summary.valid ?? 0, invalid: i.summary.invalid ?? 0, duplicate: i.summary.duplicate ?? 0 });
}

export function DataScreen() {
  const { t } = useDataT();
  const has = useHas();
  const phone = usePhone();
  const [pane, setPane] = useState<"imports" | "exports">("imports");
  const owner = has("workspace:data");
  const [exporting, setExporting] = useState(false);
  return (
    <SettingsPage
      screen="IMX-01"
      title={t("title")}
      description={t("intro")}
      actions={
        <>
          {owner && (
            <Button variant="secondary" size="sm" icon={<IconDownload size={13} />} onClick={() => setExporting(true)}>
              {t("workspace.button")}
            </Button>
          )}
          {has("master:write") && (
            <ButtonLink href="/settings/data/import" variant="primary" size="sm" icon={<IconUpload size={13} />}>
              {t("importButton")}
            </ButtonLink>
          )}
        </>
      }
    >
      {owner && <WorkspaceExports />}
      {phone && <Segmented label={t("show")} value={pane} onChange={setPane} items={[{ key: "imports", label: t("imports.title") }, { key: "exports", label: t("exports.title") }]} className="self-start" />}
      {(!phone || pane === "imports") && <Imports />}
      {(!phone || pane === "exports") && <Exports />}
      <WorkspaceExportDialog open={exporting} onClose={() => setExporting(false)} />
    </SettingsPage>
  );
}

function Imports() {
  const { t, tx } = useDataT();
  const q = useImports();
  const summary = useImportSummary();
  const rows = q.items;
  return (
    <Panel as="section" aria-labelledby="imp-h" className="overflow-hidden">
      <PanelHead title={<span id="imp-h">{t("imports.title")}</span>} meta={t("imports.meta")} /* --- #239 */ actions={<OnboardingImportEntry variant="link" />} /* --- end #239 */ />
      {q.query.error ? (
        <ErrorPanel error={q.query.error} onRetry={() => q.query.refetch()} compact />
      ) : q.query.isPending ? (
        <div className="skeleton m-4 h-24 rounded-control" />
      ) : rows.length === 0 ? (
        <EmptyState title={t("imports.empty.title")} drawing="doc" action={<ButtonLink href="/settings/data/import" size="sm" variant="primary">{t("importButton")}</ButtonLink>}>
          {t("imports.empty.body")}
        </EmptyState>
      ) : (
        <ul className="m-0 list-none divide-y divide-hairline p-0">
          {rows.map((i) => {
            const step = wizardStep(i.status);
            const action = importRowAction(i);
            return (
              <li key={i.id} className="grid items-center gap-x-4 gap-y-1 px-4 py-3 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_140px_auto]">
                <span className="flex min-w-0 items-center gap-2.5">
                  <IconSpreadsheet size={15} className="shrink-0 text-ink-4" />
                  <span className="min-w-0">
                    <span className="block truncate text-[13.5px] font-medium text-ink">{i.filename}</span>
                    <span className="block text-[12px] text-ink-4">
                      {isImportKind(i.kind) ? tx(`imports.kinds.${i.kind}`) : t("imports.otherKind")} · {t("imports.rows", { count: i.row_count })} · {formatRelative(i.created_at)}
                    </span>
                  </span>
                </span>
                <span className="text-[12.5px] text-ink-3">{summary(i)}</span>
                <StatusLabel tone={step === "done" ? "ok" : step === "failed" ? "block" : "warn"}>{tx(`imports.status.${i.status}`)}</StatusLabel>
                <span className="justify-self-end">
                  {action === "unavailable" ? (
                    <span className="text-[12.5px] text-ink-4">{t("imports.unavailable")}</span>
                  ) : action === "continue" ? (
                    <ButtonLink href={`/settings/data/import?import=${i.id}&kind=${i.kind}`} size="sm" variant="secondary">
                      {t("imports.continue")}
                    </ButtonLink>
                  ) : action === "import_again" ? (
                    <ButtonLink href={`/settings/data/import?kind=${i.kind}`} size="sm" variant="ghost">
                      {t("imports.importFailedAgain", { count: i.summary.invalid ?? 0 })}
                    </ButtonLink>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {q.hasMore && (
        <div className="border-t border-line-soft p-3 text-center">
          <Button size="sm" variant="ghost" loading={q.isLoadingMore} onClick={() => q.loadMore()}>
            {t("more")}
          </Button>
        </div>
      )}
    </Panel>
  );
}

function ExportDownload({ job }: { job: ExportJob }) {
  const { t } = useDataT();
  const run = useRun();
  const [busy, setBusy] = useState(false);
  const [expired, setExpired] = useState(false);
  if (job.status !== "ready") return null;
  if (expired || !canRequestDownload(job)) return <span className="text-[12px] text-ink-4">{t("exports.linkExpired")}</span>;

  async function download() {
    setBusy(true);
    try {
      // Fetch a new short-lived URL and recheck permissions at click time.
      const fresh = await run(() => exportsApi().get(job.id));
      if (!fresh) return;
      if (!canRequestDownload(fresh) || !isDownloadable(fresh)) {
        setExpired(true);
        return;
      }
      const link = document.createElement("a");
      link.href = fresh.download_url!;
      link.download = fresh.file_name ?? "";
      link.click();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="ghost" size="sm" icon={<IconDownload size={13} />} loading={busy} onClick={() => void download()}>
      {t("exports.download")}
    </Button>
  );
}

function Exports() {
  const { t, tx } = useDataT();
  const q = useExports();
  const rows = q.items as ExportJob[];
  return (
    <Panel as="section" aria-labelledby="exp-h" className="overflow-hidden">
      <PanelHead title={<span id="exp-h">{t("exports.title")}</span>} />
      {q.query.error ? (
        <ErrorPanel error={q.query.error} onRetry={() => q.query.refetch()} compact />
      ) : q.query.isPending ? (
        <div className="skeleton m-4 h-24 rounded-control" />
      ) : rows.length === 0 ? (
        <EmptyState title={t("exports.empty.title")} drawing="doc">
          {t("exports.empty.body")}
        </EmptyState>
      ) : (
        <ul className="m-0 list-none divide-y divide-hairline p-0">
          {rows.map((e) => (
            <li key={e.id} className="grid items-center gap-x-4 gap-y-1 px-4 py-3 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_140px_auto]">
              <span className="min-w-0">
                <span className="block truncate text-[13.5px] font-medium text-ink">{e.resource_label}</span>
                <span className="block text-[12px] text-ink-4">
                  {tx(`exports.formats.${e.format}`)} · {formatRelative(e.created_at)}
                </span>
                {e.status === "ready" && e.expires_at && (
                  <time className="block text-[12px] text-ink-4" dateTime={e.expires_at}>
                    {t("exports.meta", { when: formatDateTime(e.expires_at, { year: true, zone: true }) })}
                  </time>
                )}
              </span>
              <span className="text-[12.5px] text-ink-3">{e.row_count != null ? t("exports.size", { rows: formatNumber(e.row_count), size: fmtBytes(e.size_bytes) }) : e.error ?? (isRunning(e) ? t("exports.preparing") : "")}</span>
              <StatusLabel tone={statusTone(e.status)} live={isRunning(e)}>
                {tx(`exports.status.${e.status}`)}
              </StatusLabel>
              <span className="justify-self-end">
                <ExportDownload job={e} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {q.hasMore && (
        <div className="border-t border-line-soft p-3 text-center">
          <Button size="sm" variant="ghost" loading={q.isLoadingMore} onClick={() => q.loadMore()}>
            {t("more")}
          </Button>
        </div>
      )}
    </Panel>
  );
}

/** IMX-04: full workspace exports (owner), with progress and the integrity hash. */
function WorkspaceExports() {
  const { t, tx } = useDataT();
  const q = useDataRequests();
  const list = (q.data ?? []).filter((r) => r.kind === "export").slice(0, 3);
  if (!list.length) return null;
  return (
    <Panel as="section" aria-labelledby="ws-h" className="overflow-hidden">
      <PanelHead title={<span id="ws-h">{t("workspace.title")}</span>} meta={t("workspace.meta")} />
      <ul className="m-0 list-none divide-y divide-hairline p-0">
        {list.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[13.5px] font-medium text-ink">
                {t("workspace.requested", { when: formatRelative(r.created_at) })}
                <StatusLabel tone={r.status === "ready" ? "ok" : r.status === "failed" ? "block" : isOpen(r) ? "warn" : "neutral"} live={isOpen(r)}>
                  {tx(`workspace.status.${r.status}`)}
                </StatusLabel>
              </div>
              {r.sha256 && <div className="mono mt-0.5 truncate text-[11.5px] text-ink-4">SHA-256 {r.sha256}</div>}
              {r.error && <div className="mt-0.5 text-[12px] text-block-ink">{r.error}</div>}
            </div>
            {exportDownloadable(r) && (
              <a href={r.download_url!} className="inline-flex h-8 items-center gap-1.5 rounded-control bg-ink px-3 text-[12.5px] font-medium text-on-ink hover:bg-ink-2 touch:h-11">
                <IconDownload size={13} />
                {t("workspace.download", { size: fmtBytes(r.size_bytes) })}
              </a>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function WorkspaceExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useDataT();
  const request = useRequestWorkspaceExport();
  const run = useRun();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("workspace.dialogTitle")}
      description={t("workspace.dialogBody")}
      footer={
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button
            variant="primary"
            loading={request.isPending}
            onClick={async () => {
              setError(null);
              try {
                await request.mutateAsync();
                onClose();
                await run(async () => undefined, { success: t("workspace.started") });
              } catch (err) {
                setError(isApiError(err) && err.code === "export_running" ? t("workspace.running") : errorText(err));
              }
            }}
          >
            {t("workspace.confirm")}
          </Button>
        </DialogFooter>
      }
    >
      <ul className="m-0 flex list-disc flex-col gap-1.5 ps-5 text-[13px] text-ink-3">
        <li>{t("workspace.point1")}</li>
        <li>{t("workspace.point2")}</li>
        <li>{t("workspace.point3")}</li>
      </ul>
      {error && (
        <p role="alert" className="m-0 mt-3 text-[12.5px] text-block-ink">
          {error}
        </p>
      )}
      <p className="m-0 mt-3 text-[12px] text-ink-4">
        {t("workspace.listsNote")} <Link href="/parties" className="hit-y text-action hover:underline">{t("workspace.listsLink")}</Link>
      </p>
    </Dialog>
  );
}

