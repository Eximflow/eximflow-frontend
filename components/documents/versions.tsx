"use client";

// DOC-08 Version history
// Every version of a document, newest first: who made it, when, why (the revision reason), its status and how many
// changes over master data it carries. Compare any version with the one before it (by data for generated
// documents, by fields for received ones); download any version.
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { formatDateTime, formatRelative } from "@/lib/format";
import { ErrorPanel } from "@/components/patterns";
import { Button, DiffView, Drawer } from "@/components/ui";
import { IconDownload, IconLock } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { useDocumentDiff, useDocumentVersions, useDownloadDocument, type DocumentVersion, type Json } from "@/lib/api/documents";
import { pathLabel } from "@/lib/api/documents/logic";
import { GeneratedStatusText, DocumentStatusText, VersionChip, useDocT, useErrorCopy } from "./shared";

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (Array.isArray(v)) return v.map(show).join(" / ");
  if (typeof v === "object") return JSON.stringify(v as Json);
  return String(v);
}

export function VersionHistory({ documentId, onOpenVersion }: { documentId: string; onOpenVersion?: (id: string) => void }) {
  const t = useDocT();
  const toast = useToast();
  const errorText = useErrorCopy();
  const versions = useDocumentVersions(documentId);
  const download = useDownloadDocument();
  const [compare, setCompare] = useState<{ id: string; against: string } | null>(null);

  if (versions.error) return <ErrorPanel error={versions.error} onRetry={() => versions.refetch()} compact />;
  if (!versions.data)
    return (
      <div className="flex flex-col gap-2 p-4" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span key={i} className="skeleton h-16 rounded-card" />
        ))}
      </div>
    );

  const list = [...versions.data].sort((a, b) => b.version - a.version);
  const prevOf = (v: DocumentVersion) => list.find((x) => x.version === v.version - 1);

  return (
    <div className="flex flex-col">
      <ol className="m-0 flex list-none flex-col p-0" aria-label={t("versions.label")}>
        {list.map((v, i) => {
          const prev = prevOf(v);
          const comparing = compare?.id === v.id;
          return (
            <li key={v.id} className={cn("relative flex gap-3 px-4 py-3", i < list.length - 1 && "border-b border-line-soft")}>
              <span aria-hidden="true" className="relative flex w-4 shrink-0 justify-center pt-1">
                <span className={cn("size-2.5 rounded-full ring-4 ring-panel", v.is_current ? "bg-action" : "bg-ink-6")} />
                {i < list.length - 1 && <span className="absolute top-4 -bottom-4 w-px bg-line" />}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <VersionChip version={v.version} />
                  {v.generated_status ? <GeneratedStatusText status={v.generated_status} /> : <DocumentStatusText status={v.status} />}
                  {v.locked_at && (
                    <span className="inline-flex items-center gap-1 text-[12px] text-ok-ink">
                      <IconLock size={11} />
                      {t("versions.final")}
                    </span>
                  )}
                  {v.is_current && <span className="text-[12px] font-medium text-action">{t("versions.current")}</span>}
                </div>
                <p className="m-0 text-[13px] leading-[18px] text-ink-2">{v.revision_reason ? t("versions.reason", { reason: v.revision_reason }) : v.version === 1 ? t("versions.first") : t("versions.noReason")}</p>
                <p className="m-0 text-[12px] text-ink-4" title={formatDateTime(v.created_at)}>
                  {t("versions.made", { when: formatRelative(v.created_at) })}
                  {v.override_count > 0 && ` · ${t("versions.overrides", { count: v.override_count })}`}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {prev && (
                    <Button size="sm" variant={comparing ? "secondary" : "ghost"} onClick={() => setCompare(comparing ? null : { id: v.id, against: prev.id })} aria-expanded={comparing}>
                      {t("versions.compare", { n: prev.version })}
                    </Button>
                  )}
                  {!v.is_current &&
                    (onOpenVersion ? (
                      <Button size="sm" variant="ghost" onClick={() => onOpenVersion(v.id)}>
                        {t("versions.open")}
                      </Button>
                    ) : (
                      <Link href={`/documents/${v.id}`} className="inline-flex h-7 items-center rounded-[7px] px-2.5 text-[12.5px] text-ink-3 hover:bg-subtle hover:text-ink touch:h-11">
                        {t("versions.open")}
                      </Link>
                    ))}
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<IconDownload size={13} />}
                    onClick={async () => {
                      try {
                        // Each click needs its own result when requests overlap.
                        const signed = await download.mutateAsync(v.id);
                        window.open(signed.url, "_blank", "noopener");
                      } catch (e) {
                        toast(errorText(e), { tone: "block" });
                      }
                    }}
                    aria-label={t("versions.download", { n: v.version })}
                  >
                    <span className="max-md:sr-only">{t("versions.downloadShort")}</span>
                  </Button>
                </div>
                {comparing && compare && <VersionDiff id={compare.id} against={compare.against} />}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function VersionDiff({ id, against }: { id: string; against?: string | null }) {
  const t = useDocT();
  const diff = useDocumentDiff(id, against);
  if (diff.error) return <ErrorPanel error={diff.error} onRetry={() => diff.refetch()} compact className="mt-2" />;
  if (!diff.data) return <span className="skeleton mt-2 block h-24 rounded-card" aria-hidden="true" />;
  const d = diff.data;
  return (
    <section aria-label={t("versions.diffTitle", { from: d.against_version, to: d.version })} className="mt-2 flex flex-col gap-2 rounded-card border border-hairline bg-subtle p-3">
      <h4 className="m-0 flex items-baseline justify-between gap-2 text-[12.5px] font-semibold text-ink-2">
        {t("versions.diffTitle", { from: d.against_version, to: d.version })}
        <span className="font-normal text-ink-4">{d.basis === "data" ? t("versions.byData") : t("versions.byFields")}</span>
      </h4>
      {d.changes.length === 0 ? (
        <p className="m-0 text-[12.5px] text-ink-4">{t("versions.noChanges")}</p>
      ) : (
        <DiffView changes={d.changes.map((c) => ({ field: c.path, label: c.label || pathLabel(c.path), before: show(c.old), after: show(c.new) }))} />
      )}
    </section>
  );
}

/** DOC-08 as a drawer (from the viewer's header and the editor). */
export function VersionsDrawer({ open, onClose, documentId, title }: { open: boolean; onClose: () => void; documentId: string; title: string }) {
  const t = useDocT();
  return (
    <Drawer open={open} onClose={onClose} title={t("versions.title")} description={title} size="sm">
      <VersionHistory documentId={documentId} />
    </Drawer>
  );
}
