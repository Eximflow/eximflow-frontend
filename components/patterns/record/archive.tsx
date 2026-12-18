"use client";

// W-04 Archive or cancel — reason, then archive; a 409 `has_dependents` lists the open work with links.
// Also: the archived banner with Restore (owners/admins), and the read-only notice.
import Link from "next/link";
import { useState } from "react";
import { ApiError, errorMessage, isApiError, type Dependent } from "@/lib/api/core/errors";
import { DOMAIN_OF } from "@/lib/api/core/keys";
import { cn } from "@/lib/cn";
import { Dialog } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { usePatternsT } from "../i18n";
import { IconArchive, IconRestore } from "@/components/ui/icons";
import { Banner } from "../states/states";
import { formatAbsolute } from "../table/cells";

export interface ArchiveDialogProps {
  open: boolean;
  onClose: () => void;
  /** "archive" hides the record (DELETE); "cancel" ends it with a reason (a transition). */
  mode?: "archive" | "cancel";
  /** The record as people say it: "SO-26-0142". */
  label: string;
  /** Singular noun: "sales order". */
  noun: string;
  /** Preset reasons to pick from (the person can always write their own). */
  reasons?: string[];
  archiveDescription?: string;
  hideReason?: boolean;
  /** Reason required (cancellations; default: optional for archive). */
  reasonRequired?: boolean;
  /** Linked records that stay as they are (shown before confirming). */
  linked?: { label: string; href?: string }[];
  onConfirm: (reason: string) => Promise<unknown>;
  /** Where a dependent opens: default `/<domain>?q=<ref>`. */
  dependentHref?: (d: Dependent, ref: string) => string | undefined;
  onDone?: () => void;
}

function defaultDependentHref(d: Dependent, ref: string): string | undefined {
  const domain = (DOMAIN_OF as Record<string, string>)[d.subject_type];
  return domain ? `/${domain}?q=${encodeURIComponent(ref)}` : undefined;
}

export function DependentsList({ dependents, hrefOf = defaultDependentHref }: { dependents: Dependent[]; hrefOf?: (d: Dependent, ref: string) => string | undefined }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {dependents.map((d) => (
        <li key={d.subject_type} className="flex flex-col gap-1 rounded-control border border-line bg-subtle px-3 py-2">
          <span className="text-[13px] font-medium">
            {d.label} <span className="mono text-ink-4">{d.count}</span>
          </span>
          <span className="flex flex-wrap gap-1.5">
            {d.refs.map((ref) => {
              const href = hrefOf(d, ref);
              return href ? (
                <Link key={ref} href={href} className="mono rounded-[6px] border border-line bg-panel px-1.5 py-0.5 text-[12px] text-action hover:border-action">
                  {ref}
                </Link>
              ) : (
                <span key={ref} className="mono rounded-[6px] border border-line bg-panel px-1.5 py-0.5 text-[12px] text-ink-2">
                  {ref}
                </span>
              );
            })}
            {d.count > d.refs.length && <span className="text-[12px] text-ink-4">+{d.count - d.refs.length}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ArchiveDialog({ open, onClose, mode = "archive", label, noun, archiveDescription, hideReason, reasons = [], reasonRequired, linked = [], onConfirm, dependentHref, onDone }: ArchiveDialogProps) {
  const t = usePatternsT();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [dependents, setDependents] = useState<Dependent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const required = reasonRequired ?? mode === "cancel";
  const cancel = mode === "cancel";

  const submit = async () => {
    if (required && !reason.trim()) {
      setError(t("archive.reasonNeeded"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      toast(cancel ? t("archive.cancelled", { label }) : t("archive.archived", { label }));
      onDone?.();
      onClose();
    } catch (err) {
      if (isApiError(err, "has_dependents")) setDependents((err as ApiError).dependents);
      else setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const title = dependents ? t("archive.dependentsTitle", { label }) : cancel ? t("archive.cancelTitle", { label }) : t("archive.title", { label });

  return (
    <Dialog open={open} onClose={onClose} title={title}>
      {dependents ? (
        <div className="flex flex-col gap-4 p-5">
          <p className="m-0 text-[13.5px] leading-5 text-ink-2">{t("archive.dependentsBody", { noun })}</p>
          <DependentsList dependents={dependents} hrefOf={dependentHref} />
          <div className="flex justify-end">
            <button type="button" onClick={onClose} className="h-9 rounded-control bg-ink px-3.5 text-[13px] font-medium text-on-ink touch:h-11">
              {t("archive.gotIt")}
            </button>
          </div>
        </div>
      ) : (
        <form noValidate
          className="flex flex-col gap-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <p className="m-0 text-[13.5px] leading-5 text-ink-2">{cancel ? t("archive.cancelBody", { noun }) : archiveDescription ?? t("archive.body", { noun })}</p>
          {reasons.length > 0 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("archive.commonReasons")}>
              {reasons.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={reason === r}
                  onClick={() => setReason(r)}
                  className={cn("h-8 rounded-full border px-3 text-[12.5px] touch:h-11", reason === r ? "border-ink bg-ink text-on-ink" : "border-control bg-panel text-ink-3 hover:bg-subtle")}
                >
                  {r}
                </button>
              ))}
            </div>
          )}
          {(!hideReason || required) && <label className="flex flex-col gap-1.5 text-[13px] font-medium">
            <span>
              {t("archive.reason")} {!required && <span className="font-normal text-ink-4">({t("common.optional")})</span>}
            </span>
            <textarea
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setError(null);
              }}
              rows={3}
              aria-invalid={!!error}
              className="rounded-control border border-control bg-panel px-3 py-2 text-[14px] font-normal outline-none focus:border-action aria-[invalid=true]:border-block"
              placeholder={t("archive.reasonPlaceholder")}
            />
          </label>}
          {linked.length > 0 && (
            <div className="flex flex-col gap-1.5 text-[12.5px] text-ink-3">
              <span>{t("archive.linkedStay")}</span>
              <span className="flex flex-wrap gap-1.5">
                {linked.map((l) =>
                  l.href ? (
                    <Link key={l.label} href={l.href} className="mono rounded-[6px] bg-canvas px-1.5 py-0.5 text-[12px] text-ink-2 underline decoration-line underline-offset-2 hover:text-action">
                      {l.label}
                    </Link>
                  ) : (
                    <span key={l.label} className="mono rounded-[6px] bg-canvas px-1.5 py-0.5 text-[12px] text-ink-2">
                      {l.label}
                    </span>
                  ),
                )}
              </span>
            </div>
          )}
          {error && (
            <p role="alert" className="m-0 text-[12.5px] text-block-ink">
              {error}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="h-9 rounded-control px-3 text-[13px] text-ink-3 hover:bg-hover touch:h-11">
              {t("archive.keep", { noun })}
            </button>
            <button type="submit" disabled={busy} className="inline-flex h-9 items-center justify-center gap-2 rounded-control border border-block-line bg-panel px-3.5 text-[13px] font-medium text-block-ink hover:bg-block-tint disabled:opacity-50 touch:h-11">
              <IconArchive size={14} />
              {busy ? t("common.saving") : cancel ? t("archive.cancelConfirm", { label }) : t("archive.confirm", { label })}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** Banner on an archived record: read-only, who/when/why, and Restore for those allowed. */
export function ArchivedBanner({ archivedAt, by, reason, canRestore, onRestore, noun }: { archivedAt: string; by?: string | null; reason?: string | null; canRestore?: boolean; onRestore?: () => Promise<unknown>; noun: string }) {
  const t = usePatternsT();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Banner
      tone="warn"
      icon={<IconArchive size={15} />}
      action={
        canRestore && onRestore ? (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onRestore();
                toast(t("archive.restored", { noun }));
              } catch (err) {
                toast(errorMessage(err), { tone: "block" });
              } finally {
                setBusy(false);
              }
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-control border border-warn-line bg-panel px-3 text-[12.5px] font-medium text-ink hover:bg-subtle touch:h-11"
          >
            <IconRestore size={13} />
            {busy ? t("common.saving") : t("archive.restore")}
          </button>
        ) : undefined
      }
    >
      <span className="font-medium">{t("archive.bannerTitle", { noun })}</span>{" "}
      <span className="text-warn-ink">
        {by ? t("archive.bannerBy", { when: formatAbsolute(archivedAt), by }) : t("archive.bannerWhen", { when: formatAbsolute(archivedAt) })}
        {reason ? ` · “${reason}”` : ""}
        {!canRestore && ` · ${t("archive.askToRestore")}`}
      </span>
    </Banner>
  );
}
