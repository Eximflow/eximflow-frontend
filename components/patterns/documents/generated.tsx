"use client";

// §5.7 Generated documents — data form left, live preview right (POST /documents/generate/preview), Finalize locks
// it, Revise with a reason creates the next version, Versions and Diff tabs. DOC-04/06/07/08 build on this.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/api/core/errors";
import { Dialog } from "@/components/ui/overlay";
import { IconLock } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { RefChip } from "@/components/ui/display";
import { DiffView } from "../_adapters/display";
import { useDebounced, usePhone } from "../hooks";
import { usePatternsT } from "../i18n";
import { ErrorPanel } from "../states/states";
import { DateText } from "../table/cells";
import { useDocumentDiff, useDocumentPreview, useDocumentVersions, useFinalizeDocument, useReviseDocument, type PreviewSource } from "./data";

export interface GeneratedDocumentSurfaceProps {
  /** Screen id ("DOC-04"). */
  screen?: string;
  title: string;
  /** The document (lineage) id once it exists; Versions, Diff, Finalize and Revise need it. */
  documentId?: string | null;
  docNumber?: string | null;
  version?: number;
  /** Final (locked) — the form becomes read-only until revised. */
  locked?: boolean;
  /** Who/when it was finalised, for the banner. */
  lockedAt?: string | null;
  /** What the preview renders: the generate request (type + source record). */
  request: PreviewSource;
  /**
   * Anything that changes the preview (the saved draft data or its version). The preview refreshes 450 ms after it
   * last changed: save the form (PUT the document data / the source record) and bump this.
   */
  previewKey: unknown;
  /** The data form; receives `locked`. */
  form: (locked: boolean) => ReactNode;
  /** Extra header actions (Send for approval, Download). */
  actions?: ReactNode;
  onFinalized?: () => void;
  onRevised?: () => void;
  className?: string;
}

type Tab = "edit" | "versions" | "diff";

export function GeneratedDocumentSurface({ screen = "DOC-04", title, documentId, docNumber, version = 1, locked = false, lockedAt, request, previewKey, form, actions, onFinalized, onRevised, className }: GeneratedDocumentSurfaceProps) {
  const t = usePatternsT();
  const toast = useToast();
  const phone = usePhone();
  const [tab, setTab] = useState<Tab>("edit");
  const [pane, setPane] = useState<"form" | "preview">("form");
  // null = fit the page to the pane's width; a number once the person zooms.
  const [zoomPick, setZoom] = useState<number | null>(null);
  const [fit, setFit] = useState(1);
  const paneRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = paneRef.current;
    if (!el) return;
    const measure = () => setFit(Math.max(0.35, Math.min(1.2, (el.clientWidth - 32) / 794)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tab, pane, phone]);
  const zoom = zoomPick ?? fit;
  const [confirming, setConfirming] = useState(false);
  const [revising, setRevising] = useState(false);
  const [reason, setReason] = useState("");
  const key = useDebounced(previewKey, 450);
  const preview = useDocumentPreview(request, key);
  const stale = preview.isFetching || key !== previewKey;
  const finalize = useFinalizeDocument();
  const revise = useReviseDocument();
  const versions = useDocumentVersions(tab === "versions" || tab === "diff" ? (documentId ?? null) : null);
  const [against, setAgainst] = useState<string | null>(null);
  const diff = useDocumentDiff(tab === "diff" ? (documentId ?? null) : null, against);

  const tabs: { id: Tab; label: string; disabled?: boolean }[] = [
    { id: "edit", label: locked ? t("doc.view") : t("doc.edit") },
    { id: "versions", label: t("doc.versions"), disabled: !documentId },
    { id: "diff", label: t("doc.diff"), disabled: !documentId || version < 2 },
  ];

  const previewPane = (
    <section data-print-preview aria-label={t("doc.preview")} className="flex min-h-[560px] min-w-0 flex-col overflow-hidden rounded-card border border-hairline bg-sunken">
      <div className="flex items-center gap-2 border-b border-line-soft bg-panel px-3 py-2 text-[12px] text-ink-4">
        <span className={cn("size-1.5 rounded-full", preview.error ? "bg-block" : stale ? "animate-pulse bg-warn" : "bg-ok")} />
        <span aria-live="polite">{preview.error ? t("doc.previewFailed") : stale ? t("doc.updating") : t("doc.upToDate")}</span>
        <span className="ms-auto flex items-center gap-1">
          <button type="button" onClick={() => setZoom(Math.max(0.4, +(zoom - 0.1).toFixed(2)))} aria-label={t("doc.zoomOut")} className="flex size-7 items-center justify-center rounded-control hover:bg-hover touch:size-11">
            −
          </button>
          <button type="button" onClick={() => setZoom(null)} title={t("doc.fit")} className="mono h-7 w-12 rounded-control text-center hover:bg-hover touch:h-11">
            {Math.round(zoom * 100)}%
          </button>
          <button type="button" onClick={() => setZoom(Math.min(1.6, +(zoom + 0.1).toFixed(2)))} aria-label={t("doc.zoomIn")} className="flex size-7 items-center justify-center rounded-control hover:bg-hover touch:size-11">
            +
          </button>
        </span>
      </div>
      <div data-print-paper ref={paneRef} tabIndex={0} role="region" aria-label={t("doc.previewOf", { title })} className="relative flex-1 overflow-auto p-4">
        {preview.error && !preview.data ? (
          <ErrorPanel error={preview.error} onRetry={() => preview.refetch()} compact />
        ) : preview.data ? (
          <div className="mx-auto overflow-hidden bg-paper shadow-lift" style={{ width: 794 * zoom, height: 1123 * zoom }}>
            <iframe
              title={t("doc.previewOf", { title })}
              sandbox=""
              srcDoc={preview.data}
              className={cn("block border-0 transition-opacity", stale && "opacity-70")}
              style={{ width: 794, height: 1123, transform: `scale(${zoom})`, transformOrigin: "top left" }}
            />
          </div>
        ) : (
          <div aria-hidden="true" className="mx-auto flex h-[600px] max-w-[560px] animate-pulse flex-col gap-3 rounded-[4px] bg-panel p-8">
            <span className="h-5 w-1/3 rounded bg-canvas" />
            <span className="h-3 w-2/3 rounded bg-canvas" />
            <span className="mt-6 h-24 rounded bg-canvas" />
            <span className="h-40 rounded bg-canvas" />
          </div>
        )}
      </div>
    </section>
  );

  return (
    <div data-screen={screen} className={cn("flex min-w-0 flex-col gap-4", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="m-0 text-[18px] font-semibold">{title}</h2>
          {docNumber && <RefChip value={docNumber} size="sm" />}
          <span className="mono rounded-full bg-canvas px-2 py-0.5 text-[11.5px] text-ink-3">v{version}</span>
          <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium", locked ? "bg-ok-tint text-ok-ink" : "bg-warn-tint text-warn-ink")}>
            {locked && <IconLock size={11} />}
            {locked ? t("doc.final") : t("doc.draft")}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          {documentId &&
            (locked ? (
              <button type="button" onClick={() => setRevising(true)} className="h-9 rounded-control border border-control bg-panel px-3 text-[13px] text-ink-2 hover:bg-subtle touch:h-11">
                {t("doc.revise")}
              </button>
            ) : (
              <button type="button" onClick={() => setConfirming(true)} className="h-9 rounded-control bg-ink px-3.5 text-[13px] font-medium text-on-ink touch:h-11">
                {t("doc.finalize", { number: docNumber ?? title })}
              </button>
            ))}
        </div>
      </div>

      <div role="tablist" aria-label={t("doc.sections")} className="flex gap-1 border-b border-line-soft">
        {tabs.map((x) => (
          <button
            key={x.id}
            role="tab"
            type="button"
            aria-selected={tab === x.id}
            disabled={x.disabled}
            onClick={() => setTab(x.id)}
            className={cn("relative h-10 px-2.5 text-[13.5px] disabled:opacity-40 touch:h-11", tab === x.id ? "font-medium text-ink after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-ink" : "text-ink-4 hover:text-ink")}
          >
            {x.label}
          </button>
        ))}
      </div>

      {locked && tab === "edit" && (
        <div role="status" className="flex items-center gap-2 rounded-card border border-ok-line bg-ok-tint px-3.5 py-2.5 text-[13px] text-ok-ink">
          <IconLock size={14} />
          {lockedAt ? t("doc.lockedAt", { when: new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(lockedAt)) }) : t("doc.locked")}
        </div>
      )}

      {tab === "edit" && (
        <>
          {phone && (
            <div role="radiogroup" aria-label={t("doc.pane")} className="flex rounded-control bg-canvas p-[3px]">
              {(["form", "preview"] as const).map((p) => (
                <button key={p} type="button" role="radio" aria-checked={pane === p} onClick={() => setPane(p)} className={cn("h-11 flex-1 rounded-md text-[13px]", pane === p ? "bg-panel font-medium shadow-tab" : "text-ink-3")}>
                  {p === "form" ? t("doc.data") : t("doc.preview")}
                </button>
              ))}
            </div>
          )}
          <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(360px,0.85fr)_minmax(0,1.15fr)]">
            {(!phone || pane === "form") && <section aria-label={t("doc.data")} className="min-w-0 rounded-card border border-hairline bg-panel p-4 md:p-5">{form(locked)}</section>}
            {(!phone || pane === "preview") && previewPane}
          </div>
        </>
      )}

      {tab === "versions" && (
        <section className="overflow-hidden rounded-card border border-hairline bg-panel">
          {versions.error ? (
            <ErrorPanel error={versions.error} onRetry={() => versions.refetch()} compact />
          ) : (
            <ul className="m-0 list-none divide-y divide-line-soft p-0">
              {(versions.data ?? []).map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-[13px]">
                  <span className="mono w-10 font-medium">v{v.version}</span>
                  <span className={cn("rounded-full px-2 py-0.5 text-[11.5px] font-medium", v.locked_at ? "bg-ok-tint text-ok-ink" : v.generated_status === "superseded" ? "bg-canvas text-ink-4" : "bg-warn-tint text-warn-ink")}>
                    {v.locked_at ? t("doc.final") : v.generated_status === "superseded" ? t("doc.superseded") : t("doc.draft")}
                  </span>
                  {v.is_current && <span className="text-[12px] text-action">{t("doc.current")}</span>}
                  <span className="min-w-0 flex-1 text-ink-3">{v.revision_reason ? t("doc.reason", { reason: v.revision_reason }) : v.version === 1 ? t("doc.firstVersion") : ""}</span>
                  <DateText value={v.created_at} mode="relative" className="text-[12px] text-ink-4" />
                  {v.version > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setAgainst((versions.data ?? []).find((x) => x.version === v.version - 1)?.id ?? null);
                        setTab("diff");
                      }}
                      className="h-8 rounded-control px-2 text-[12.5px] text-action hover:bg-action-tint touch:h-11"
                    >
                      {t("doc.compareWith", { n: v.version - 1 })}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === "diff" && (
        <section className="flex flex-col gap-3 rounded-card border border-hairline bg-panel p-4 md:p-5">
          {diff.error ? (
            <ErrorPanel error={diff.error} onRetry={() => diff.refetch()} compact />
          ) : diff.data ? (
            <>
              <h3 className="m-0 text-[14px] font-semibold">{t("doc.diffTitle", { from: diff.data.against_version, to: diff.data.version })}</h3>
              {diff.data.changes.length === 0 ? (
                <p className="m-0 text-[13px] text-ink-4">{t("doc.noChanges")}</p>
              ) : (
                <DiffView items={diff.data.changes.map((c) => ({ field: c.path, label: c.label, old: c.old, new: c.new }))} />
              )}
            </>
          ) : (
            <span className="h-24 animate-pulse rounded-control bg-canvas" aria-hidden="true" />
          )}
        </section>
      )}

      {confirming && documentId && (
        <Dialog open onClose={() => setConfirming(false)} title={t("doc.finalizeTitle", { number: docNumber ?? title })}>
          <div className="flex flex-col gap-4 p-5">
            <p className="m-0 text-[13.5px] leading-5 text-ink-2">{t("doc.finalizeBody")}</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirming(false)} className="h-9 rounded-control px-3 text-[13px] text-ink-3 hover:bg-hover touch:h-11">
                {t("doc.keepDraft")}
              </button>
              <button
                type="button"
                disabled={finalize.isPending}
                onClick={() =>
                  finalize.mutate(
                    { path: { document_id: documentId } },
                    {
                      onSuccess: () => {
                        setConfirming(false);
                        toast(t("doc.finalized", { number: docNumber ?? title }));
                        onFinalized?.();
                      },
                      onError: (e) => toast(errorMessage(e), { tone: "block" }),
                    },
                  )
                }
                className="h-9 rounded-control bg-ink px-3.5 text-[13px] font-medium text-on-ink disabled:opacity-50 touch:h-11"
              >
                {finalize.isPending ? t("common.saving") : t("doc.finalize", { number: docNumber ?? title })}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {revising && documentId && (
        <Dialog open onClose={() => setRevising(false)} title={t("doc.reviseTitle", { number: docNumber ?? title, n: version + 1 })}>
          <form noValidate
            className="flex flex-col gap-4 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!reason.trim()) return;
              revise.mutate(
                { path: { document_id: documentId }, body: { reason: reason.trim() } },
                {
                  onSuccess: () => {
                    setRevising(false);
                    setReason("");
                    toast(t("doc.revised", { n: version + 1 }));
                    onRevised?.();
                  },
                  onError: (er) => toast(errorMessage(er), { tone: "block" }),
                },
              );
            }}
          >
            <p className="m-0 text-[13.5px] leading-5 text-ink-2">{t("doc.reviseBody")}</p>
            <label className="flex flex-col gap-1.5 text-[13px] font-medium">
              {t("doc.reasonLabel")}
              <textarea autoFocus required value={reason} onChange={(e) => setReason(e.target.value)} rows={3} placeholder={t("doc.reasonPlaceholder")} className="rounded-control border border-control bg-panel px-3 py-2 text-[14px] font-normal outline-none focus:border-action" />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRevising(false)} className="h-9 rounded-control px-3 text-[13px] text-ink-3 hover:bg-hover touch:h-11">
                {t("common.cancel")}
              </button>
              <button type="submit" disabled={!reason.trim() || revise.isPending} className="h-9 rounded-control bg-ink px-3.5 text-[13px] font-medium text-on-ink disabled:opacity-50 touch:h-11">
                {revise.isPending ? t("common.saving") : t("doc.createVersion", { n: version + 1 })}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
