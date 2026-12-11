"use client";

// #229 Out-of-date documents: the badge (DOC-01, SHP-03f), the banner and the one-step reissue (DOC-04), and the
// note on the new draft listing the changes that were not carried over.
// Colour is meaning: warn tokens. The API sends paths only; the words come from the catalogue. Flags are eventually
// consistent (~1.5 min), so nothing here ever says "up to date".
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { dayKey } from "@/lib/dates";
import { formatRelative } from "@/lib/format";
import { isApiError } from "@/lib/api/core/errors";
import { useLocale } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { ApiError } from "@/lib/api/core/errors";
import { Button, DateInput, Dialog, Pill } from "@/components/ui";
import { IconAlert, IconClose } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { documentsKeys, useOutOfDateDocuments, useReissueDocument, type GeneratedDocument } from "@/lib/api/documents";
import { OUT_OF_DATE_VISIBLE, changedFieldLabels, type FieldWords } from "@/lib/api/documents/logic";
import { useDocT } from "./shared";

/* ---------------- words ---------------- */

type Loose = (key: string, values?: Record<string, string | number>) => string;

/** A path's words from the catalogue: `documents.outOfDate.fields.<segment>` with a fallback in `shared` logic. */
export function useChangedFieldWords(): FieldWords {
  const t = useDocT();
  const locale = useLocale();
  return useMemo(() => {
    const tx = t as unknown as Loose;
    const has = (k: string) => (t as unknown as { has: (k: string) => boolean }).has(k);
    return {
      field: (segment) => (has(`outOfDate.fields.${segment}`) ? tx(`outOfDate.fields.${segment}`) : null),
      line: (n) => tx("outOfDate.line", { n }),
      lineField: (n, field) => tx("outOfDate.lineField", { n, field }),
      locale,
    };
  }, [t, locale]);
}

/* ---------------- flags for lists ---------------- */

let loggedFailure = false;

/**
 * The out-of-date map for a list (by document id). It never blocks the list: empty while loading, and empty (logged
 * once) when it fails: absence of a badge says nothing. `loading`, `error` and `refetch` are for the "Out of date" filter only (it must not claim an empty list it could not check).
 */
export function useOutOfDateFlags(shipmentId?: string | null, enabled = true) {
  const q = useOutOfDateDocuments(shipmentId, { enabled });
  const flags = useMemo(() => q.data ?? new Map<string, GeneratedDocument>(), [q.data]);
  useEffect(() => {
    if (q.error && !loggedFailure) {
      loggedFailure = true;
      console.warn("Out-of-date flags unavailable:", q.error);
    }
  }, [q.error]);
  return { flags, loading: enabled && q.isLoading, error: enabled ? q.error : null, refetch: q.refetch };
}

/* ---------------- badge ---------------- */

export function OutOfDateBadge({ className }: { className?: string }) {
  const t = useDocT();
  return (
    <span data-testid="out-of-date-badge" className={cn("inline-flex shrink-0", className)}>
      <Pill tone="warn" icon={<IconAlert size={11} />}>
        {t("outOfDate.badge")}
      </Pill>
    </span>
  );
}

/* ---------------- banner ---------------- */

/** DOC-04, issued and out of date: what changed in words, when it was checked, and Reissue (when allowed). */
export function OutOfDateBanner({ generated, onReissue }: { generated: Pick<GeneratedDocument, "changed_fields" | "staleness_checked_at">; onReissue?: () => void }) {
  const t = useDocT();
  const words = useChangedFieldWords();
  const [all, setAll] = useState(false);
  const listId = useId();
  const labels = useMemo(() => changedFieldLabels(generated.changed_fields ?? [], words), [generated.changed_fields, words]);
  const shown = all ? labels : labels.slice(0, OUT_OF_DATE_VISIBLE);
  const hidden = labels.length - shown.length;
  return (
    <div role="status" data-testid="out-of-date-banner" className="flex flex-wrap items-start gap-x-4 gap-y-2 border-b border-warn-line bg-warn-tint px-4 py-2.5 text-[13px] text-warn-ink md:px-5">
      <IconAlert size={14} className="mt-0.5 shrink-0" />
      <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
        <span className="font-medium">{t("outOfDate.title")}</span>
        {labels.length > 0 && (
          <span id={listId} className="flex flex-wrap items-center gap-x-1.5 gap-y-1 leading-5 text-ink-2">
            <span className="text-ink-3">{t("outOfDate.changed")}</span>
            {shown.map((l, i) => (
              <span key={l} className="inline-flex items-center rounded-full bg-panel px-2 text-[12.5px] ring-1 ring-inset ring-warn-line">
                {l}
                <span className="sr-only">{i < shown.length - 1 ? "," : ""}</span>
              </span>
            ))}
            {hidden > 0 && (
              <button type="button" aria-expanded={false} aria-controls={listId} onClick={() => setAll(true)} className="inline-flex min-h-6 items-center font-medium text-action hover:underline touch:min-h-11">
                {t("outOfDate.more", { count: hidden })}
              </button>
            )}
            {all && labels.length > OUT_OF_DATE_VISIBLE && (
              <button type="button" aria-expanded aria-controls={listId} onClick={() => setAll(false)} className="inline-flex min-h-6 items-center font-medium text-action hover:underline touch:min-h-11">
                {t("outOfDate.fewer")}
              </button>
            )}
          </span>
        )}
        {generated.staleness_checked_at && <span className="text-[12px] text-ink-3">{t("outOfDate.checked", { when: formatRelative(generated.staleness_checked_at) })}</span>}
      </div>
      {onReissue && (
        <Button variant="primary" onClick={onReissue} className="max-md:min-h-11 max-md:w-full">
          {t("outOfDate.reissue")}
        </Button>
      )}
    </div>
  );
}

/* ---------------- reissue dialog ---------------- */

const DROPPED_KEY = (documentId: string) => `eximflow:reissue-dropped:${documentId}`;

function rememberDropped(documentId: string, paths: string[]) {
  try {
    if (paths.length) window.sessionStorage.setItem(DROPPED_KEY(documentId), JSON.stringify(paths));
  } catch {
    /* storage unavailable: the note is a convenience */
  }
}

function readDropped(documentId: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(DROPPED_KEY(documentId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === "string") : [];
  } catch {
    return [];
  }
}

/** The refusals a reissue can answer with a plain sentence of their own (the generate dialog keeps its own copy). */
const REISSUE_CODES = new Set(["document_not_issued", "document_superseded", "reissue_not_supported", "reissue_unchanged", "forwarder_required"]);

/** DOC-04 reissue: an optional document date, the plain consequence, and the API's refusals in plain sentences. */
export function ReissueDialog({ generated, title, onClose }: { generated: Pick<GeneratedDocument, "id" | "version">; title: string; onClose: () => void }) {
  const t = useDocT();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const baseErrorText = useErrorText();
  const reissue = useReissueDocument();
  const errorText = (e: unknown) => {
    const code = e instanceof ApiError ? e.code : undefined;
    return code && REISSUE_CODES.has(code) ? (t as unknown as (k: string) => string)(`outOfDate.errors.${code}`) : baseErrorText(e);
  };
  const [date, setDate] = useState<string | null>(() => dayKey(Date.now()));
  const [error, setError] = useState<{ text: string; stale: boolean } | null>(null);

  const run = async () => {
    setError(null);
    try {
      const res = await reissue.mutateAsync({ id: generated.id, version: generated.version, body: date ? { doc_date: date } : {} });
      const next = res.generated_document;
      rememberDropped(next.document_id, res.dropped_overrides ?? []);
      toast(t("outOfDate.drafted"), { tone: "ok" });
      onClose();
      router.push(`/documents/${next.document_id}/edit`);
    } catch (e) {
      setError({ text: isApiError(e, "precondition_failed") ? t("outOfDate.errors.stale") : errorText(e), stale: isApiError(e, "precondition_failed") });
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      dismissible={!reissue.isPending}
      title={t("outOfDate.dialog.title", { title })}
      description={t("outOfDate.dialog.body")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={reissue.isPending}>
            {t("common.cancel")}
          </Button>
          {error?.stale ? (
            <Button
              variant="primary"
              onClick={() => {
                void qc.invalidateQueries({ queryKey: documentsKeys.generated.all });
                onClose();
              }}
            >
              {t("outOfDate.reload")}
            </Button>
          ) : (
            <Button variant="primary" onClick={run} loading={reissue.isPending}>
              {t("outOfDate.dialog.confirm")}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4">
        <DateInput label={t("outOfDate.dialog.date")} value={date} onChange={setDate} className="w-full sm:w-56" disabled={reissue.isPending || !!error?.stale} />
        {error && (
          <p role="alert" className="m-0 flex items-start gap-2 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
            <IconAlert size={14} className="mt-0.5 shrink-0" />
            {error.text}
          </p>
        )}
      </div>
    </Dialog>
  );
}

/* ---------------- note on the new draft ---------------- */

/** On the new draft (mount it with `key={documentId}`): what the person changed on the old version that master data replaced. Dismissible. */
export function DroppedChangesNote({ documentId }: { documentId: string }) {
  const t = useDocT();
  const words = useChangedFieldWords();
  // Read in the initializer (the note is client-only: the editor renders after its data loads). The key is deleted
  // right after the first commit, not in the initializer: React may call an initializer twice in development and
  // would hand the second call an empty store. The paths live on in state, so the note survives re-renders.
  const [paths, setPaths] = useState<string[]>(() => readDropped(documentId));
  useEffect(() => {
    try {
      window.sessionStorage.removeItem(DROPPED_KEY(documentId));
    } catch {
      /* ignore */
    }
  }, [documentId]);
  if (paths.length === 0) return null;
  const labels = changedFieldLabels(paths, words);
  const dismiss = () => setPaths([]);
  return (
    <div role="status" data-testid="dropped-changes-note" className="flex items-start gap-3 border-b border-warn-line bg-warn-tint px-4 py-2.5 text-[13px] text-warn-ink md:px-5">
      <IconAlert size={14} className="mt-0.5 shrink-0" />
      <p className="m-0 min-w-0 flex-1 leading-5">
        <span className="font-medium">{t("outOfDate.dropped", { fields: labels.join(", ") })}</span> <span className="text-ink-2">{t("outOfDate.droppedHint")}</span>
      </p>
      <button type="button" aria-label={t("outOfDate.dismiss")} onClick={dismiss} className="-me-1.5 flex size-7 shrink-0 items-center justify-center rounded-control text-ink-3 hover:bg-hover hover:text-ink touch:size-11">
        <IconClose size={12} />
      </button>
    </div>
  );
}

/* ---------------- DOC-01 filter chip ---------------- */

/** The "Out of date" chip above the list (`?stale=1`): a toggle, never a claim about the other rows. */
export function OutOfDateChip({ active, onToggle }: { active: boolean; onToggle: () => void }) {
  const t = useDocT();
  return (
    <div className="flex">
      <button
        type="button"
        aria-pressed={active}
        onClick={onToggle}
        className={cn("press inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium touch:h-11", active ? "border-warn-line bg-warn-tint text-warn-ink" : "border-line bg-panel text-ink-3 hover:bg-hover hover:text-ink")}
      >
        <IconAlert size={12} />
        {t("outOfDate.filter")}
      </button>
    </div>
  );
}
