"use client";

// IMX-05 Files tab: the AI banner, the drop zone, each file's reading progress and the Finish button.
import Link from "next/link";
import { useState } from "react";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { useLocale } from "@/lib/i18n";
import { ErrorPanel } from "@/components/patterns";
import { Button, Callout, EmptyState, formatBytes } from "@/components/ui";
import { IconFile, IconSpreadsheet } from "@/components/ui/icons";
import { StatusLabel } from "@/components/settings/kit";
import { batchHref, downloadOnboardingFile, mapColumnsHref, useCloseOnboardingImport, useOnboardingFiles, useOnboardingImport, type OnboardingFile } from "@/lib/api/onboarding-import";
import { ImportNoAccess } from "./no-access";
import { statusTone, useOiT, useReasonText } from "./reasons";
import { UploadPanel } from "./upload-panel";

/** The words for why the AI isn't reading: the backend's reason code, when we have words for it. */
function useAiReasonText() {
  const { tx, has } = useOiT();
  return (reason: string | null | undefined) => (reason && has(`ai.reason.${reason}`) ? tx(`ai.reason.${reason}`) : null);
}

export function FilesPanel({ id }: { id: string }) {
  const { tx } = useOiT();
  const batch = useOnboardingImport(id);
  if (batch.error) return isApiError(batch.error, "forbidden") ? <ImportNoAccess /> : <ErrorPanel error={batch.error} onRetry={() => batch.refetch()} />;
  if (!batch.data) return <div className="skeleton h-40 rounded-card" aria-busy="true" aria-label={tx("files.heading")} />;
  return <Loaded id={id} />;
}

function Loaded({ id }: { id: string }) {
  const { tx } = useOiT();
  const aiReason = useAiReasonText();
  const batch = useOnboardingImport(id).data!;
  const files = useOnboardingFiles(id, batch.reading);
  const closed = batch.status === "closed";
  if (files.query.error && isApiError(files.query.error, "forbidden")) return <ImportNoAccess />;
  const why = aiReason(batch.ai.reason);
  return (
    <div className="flex flex-col gap-4">
      {!batch.ai.enabled && (
        <div data-testid="onboarding-import-ai-off">
          <Callout tone="info">
            <p className="m-0">{tx("ai.off")}</p>
            {why && <p className="m-0 mt-0.5 text-ink-4">{why}</p>}
          </Callout>
        </div>
      )}
      {closed ? <Callout tone="info">{tx("batch.finishedNote")}</Callout> : <UploadPanel batchId={id} knownIds={new Set(files.items.map((f) => f.id))} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-[14px] font-semibold text-ink">
          {tx("files.heading")} <span className="font-normal text-ink-4">{tx("list.filesRead", { read: batch.files.read, total: batch.files.total })}</span>
        </h2>
        <FinishControl batch={batch} />
      </div>
      {files.query.error ? (
        <ErrorPanel error={files.query.error} onRetry={() => files.query.refetch()} compact />
      ) : files.query.isPending ? (
        <div className="skeleton h-32 rounded-card" aria-busy="true" />
      ) : files.items.length === 0 ? (
        <EmptyState title={tx("files.emptyTitle")} drawing="doc" compact>
          {tx("files.emptyBody")}
        </EmptyState>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-hairline overflow-hidden rounded-card border border-hairline bg-panel p-0 shadow-raise" aria-label={tx("files.heading")}>
          {files.items.map((f) => (
            <FileRow key={f.id} file={f} batchId={id} />
          ))}
        </ul>
      )}
      {files.hasMore && (
        <div className="text-center">
          <Button size="sm" variant="ghost" loading={files.isLoadingMore} onClick={() => files.loadMore()}>
            {tx("list.more")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** "Finish this import": needs the batch's version (If-Match); not while files are being read. */
function FinishControl({ batch }: { batch: { id: string; version: number; status: "open" | "closed"; reading: boolean } }) {
  const { tx } = useOiT();
  const errorText = useErrorText();
  const closer = useCloseOnboardingImport();
  const [error, setError] = useState<string | null>(null);
  if (batch.status === "closed") return <StatusLabel tone="ok">{tx("batch.finished")}</StatusLabel>;
  const finish = async () => {
    setError(null);
    try {
      await closer.close(batch);
    } catch (err) {
      const code = isApiError(err) ? err.code : undefined;
      setError(
        code === "onboarding_import_reading" ? tx("batch.closeReading") : code === "onboarding_import_closed" ? tx("batch.finishedNote") : isApiError(err) && err.status === 412 ? tx("batch.closeChanged") : errorText(err),
      );
    }
  };
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2.5">
        {batch.reading && <span className="text-[12.5px] text-ink-4">{tx("batch.finishWait")}</span>}
        <Button size="sm" variant="secondary" disabled={batch.reading} loading={closer.isPending} onClick={() => void finish()}>
          {tx("batch.finish")}
        </Button>
      </div>
      {error && (
        <p role="alert" className="m-0 max-w-md text-end text-[12.5px] text-block-ink">
          {error}
        </p>
      )}
    </div>
  );
}

function FileRow({ file, batchId }: { file: OnboardingFile; batchId: string }) {
  const { tx } = useOiT();
  const reason = useReasonText();
  const errorText = useErrorText();
  const locale = useLocale();
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const sentence = reason(file);
  const Icon = file.source_kind === "spreadsheet" ? IconSpreadsheet : IconFile;
  const label =
    file.status === "read" && file.proposals_count > 0 ? tx("file.status.readCount", { count: file.proposals_count }) : tx(`file.status.${file.status}`);
  const back = batchHref(batchId);
  const open = async () => {
    setOpenError(null);
    setOpening(true);
    try {
      await downloadOnboardingFile(file);
    } catch (err) {
      setOpenError(isApiError(err) && err.code === "file_not_stored" ? tx("file.notKept") : errorText(err));
    } finally {
      setOpening(false);
    }
  };
  // The backend keeps no bytes for these, so there is nothing to open.
  const neverKept = file.status === "failed" && (file.reason === "unsupported_type" || file.reason === "too_large" || file.reason === "virus_found");
  const unclearSheet = file.source_kind === "spreadsheet" && file.reason === "spreadsheet_kind_unclear";
  return (
    <li data-testid="onboarding-file" data-status={file.status} className="flex flex-col gap-2 px-4 py-3 md:grid md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_auto] md:items-center md:gap-x-4">
      <span className="flex min-w-0 items-center gap-2.5">
        <Icon size={15} className="shrink-0 text-ink-4" />
        <span className="min-w-0">
          <span className="block truncate text-[13.5px] font-medium text-ink">{file.filename}</span>
          <span className="block text-[12px] text-ink-4">
            {formatBytes(file.size_bytes, locale)}
            {file.page_count ? ` · ${tx("files.pages", { count: file.page_count })}` : ""}
          </span>
        </span>
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <StatusLabel tone={statusTone(file.status)} live={file.status === "reading"} className="self-start">
          {label}
        </StatusLabel>
        {sentence && <span className="text-[12.5px] leading-[18px] text-ink-3">{sentence}</span>}
        {file.status === "needs_manual" && !unclearSheet && file.reason !== "ai_off" && file.reason !== "budget_reached" && <span className="text-[12.5px] leading-[18px] text-ink-4">{tx("file.needsManualHint")}</span>}
        {openError && (
          <span role="alert" className="text-[12.5px] text-block-ink">
            {openError}
          </span>
        )}
      </span>
      <span className="flex flex-wrap items-center gap-2 md:justify-end">
        {file.import_id && (
          <Link href={mapColumnsHref(file.import_id, back)} aria-label={tx("file.mapColumnsNamed", { name: file.filename })} className="inline-flex h-8 items-center rounded-control border border-control bg-panel px-3 text-[12.5px] font-medium text-ink-2 shadow-raise hover:bg-subtle touch:h-11 max-md:min-h-11">
            {tx("file.mapColumns")}
          </Link>
        )}
        {unclearSheet && !file.import_id && (
          <Link href={`/settings/data/import?return=${encodeURIComponent(back)}`} aria-label={tx("file.openWizardNamed", { name: file.filename })} className="inline-flex h-8 items-center rounded-control border border-control bg-panel px-3 text-[12.5px] font-medium text-ink-2 shadow-raise hover:bg-subtle touch:h-11 max-md:min-h-11">
            {tx("file.openWizard")}
          </Link>
        )}
        {!neverKept && (
          <Button size="sm" variant="ghost" className="max-md:min-h-11" loading={opening} aria-label={tx("file.openNamed", { name: file.filename })} onClick={() => void open()}>
            {tx("file.open")}
          </Button>
        )}
      </span>
    </li>
  );
}

