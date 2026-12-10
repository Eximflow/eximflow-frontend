"use client";

// W-07 Files — attach (drag and drop or choose), preview, download, label, versions; removing unlinks the file
// from this record (the document itself stays in Documents).
import { useEffect, useRef, useState, type DragEvent } from "react";
import { errorMessage } from "@/lib/api/core/errors";
import type { Subject } from "@/lib/api/core/keys";
import { cn } from "@/lib/cn";
import { Dialog } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { IconUpload } from "@/components/ui/icons";
import { ACCEPTED_TYPES, MAX_FILE_BYTES, fileDownloadUrl, formatBytes, uploadForm, useFilePreview, useFiles, useUnlinkFile, useUpdateFileLink, useUploadFile, type FileItem } from "@/lib/api/files";
import { useMembers, memberName } from "@/lib/api/comments";
import { Menu } from "../_adapters/menu";
import { usePatternsT } from "../i18n";
import { IconDownload, IconEdit, IconFile, IconImage, IconMore, IconSpreadsheet, IconTrash } from "@/components/ui/icons";
import { ErrorPanel } from "../states/states";
import { DateText } from "../table/cells";

function TypeIcon({ mime }: { mime: string }) {
  const cls = "flex size-9 shrink-0 items-center justify-center rounded-control border border-line-soft bg-subtle text-ink-4";
  if (mime.startsWith("image/")) return <span className={cls}><IconImage size={16} /></span>;
  if (mime.includes("sheet") || mime.includes("excel") || mime === "text/csv") return <span className={cls}><IconSpreadsheet size={16} /></span>;
  return (
    <span className={cn(cls, mime === "application/pdf" && "text-block-ink")}>
      <IconFile size={16} />
    </span>
  );
}

function Preview({ item, onClose }: { item: FileItem; onClose: () => void }) {
  const t = usePatternsT();
  const preview = useFilePreview(item);
  const url = preview.data?.src;
  const openUrl = preview.data?.openUrl;
  const revoke = preview.data?.revoke ? url : null;
  useEffect(() => () => void (revoke && URL.revokeObjectURL(revoke)), [revoke]);
  return (
    <Dialog open onClose={onClose} title={item.label ?? item.original_filename} className="w-[min(920px,calc(100vw-24px))]">
      <div className="flex h-[calc(var(--dvh)*0.7)] items-center justify-center bg-canvas p-3">
        {preview.isLoading ? (
          <span className="text-[13px] text-ink-4">{t("common.loading")}</span>
        ) : url && item.mime_type.startsWith("image/") ? (
          // eslint-disable-next-line @next/next/no-img-element -- object URL preview
          <img src={url} alt={item.label ?? item.original_filename} className="max-h-full max-w-full rounded-control object-contain shadow-raise" />
        ) : url && item.mime_type === "application/pdf" ? (
          <iframe src={url} title={item.original_filename} className="size-full rounded-control border border-line bg-panel" />
        ) : (
          <div className="flex flex-col items-center gap-2 text-center">
            <TypeIcon mime={item.mime_type} />
            <p className="m-0 text-[13px] text-ink-3">{t("files.noPreview")}</p>
            {openUrl && (
              <a href={openUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-[13px] font-medium text-action hover:underline">
                {t("files.openFile")}
              </a>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

export function FilesPanel({ subject, readOnly, className }: { subject: Subject; readOnly?: boolean; className?: string }) {
  const t = usePatternsT();
  const toast = useToast();
  const files = useFiles(subject);
  const members = useMembers();
  const upload = useUploadFile();
  const relabel = useUpdateFileLink();
  const unlink = useUnlinkFile();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [uploading, setUploading] = useState<string[]>([]);
  const [previewing, setPreviewing] = useState<FileItem | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [removing, setRemoving] = useState<FileItem | null>(null);

  const send = async (list: FileList | File[]) => {
    for (const f of Array.from(list)) {
      if (f.size > MAX_FILE_BYTES) {
        toast(t("files.tooLarge", { name: f.name }), { tone: "block" });
        continue;
      }
      if (f.type && !ACCEPTED_TYPES.includes(f.type)) {
        toast(t("files.wrongType", { name: f.name }), { tone: "block" });
        continue;
      }
      setUploading((u) => [...u, f.name]);
      try {
        await upload.mutateAsync({ form: uploadForm(subject, f) } as never);
        toast(t("files.uploaded", { name: f.name }));
      } catch (err) {
        toast(t("files.uploadFailed", { name: f.name, error: errorMessage(err) }), { tone: "block" });
      } finally {
        setUploading((u) => u.filter((n) => n !== f.name));
      }
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (!readOnly && e.dataTransfer.files.length) void send(e.dataTransfer.files);
  };

  const download = async (item: FileItem) => {
    const url = await fileDownloadUrl(item);
    if (!url) {
      toast(t("files.downloadUnavailable"), { tone: "info" });
      return;
    }
    // Navigate to the signed link: the backend signs it as an attachment named for the file.
    const a = document.createElement("a");
    a.href = url;
    a.download = item.original_filename;
    a.rel = "noopener";
    a.click();
  };

  return (
    <div data-screen="W-07" className={cn("flex flex-col gap-3", className)} onDragOver={(e) => !readOnly && (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={onDrop}>
      {!readOnly && (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className={cn(
            "flex flex-col items-center justify-center gap-1.5 rounded-card border border-dashed px-4 py-5 text-center transition-colors",
            over ? "border-action bg-action-tint" : "border-ink-6 bg-subtle hover:border-ink-5 hover:bg-panel",
          )}
        >
          <IconUpload size={18} className="text-ink-4" />
          <span className="text-[13px] font-medium text-ink-2">{over ? t("files.dropNow") : t("files.drop")}</span>
          <span className="text-[12px] text-ink-4">{t("files.limits")}</span>
          <input ref={input} type="file" multiple hidden accept={ACCEPTED_TYPES.join(",")} onChange={(e) => e.target.files && void send(e.target.files).then(() => (e.target.value = ""))} />
        </button>
      )}
      {uploading.map((n) => (
        <div key={n} className="flex items-center gap-3 rounded-control border border-line-soft px-3 py-2" aria-live="polite">
          <TypeIcon mime="" />
          <span className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="truncate text-[13px]">{n}</span>
            <span className="h-1 overflow-hidden rounded-full bg-canvas">
              <span className="block h-full w-1/3 animate-[shim_1.2s_linear_infinite] rounded-full bg-action" />
            </span>
          </span>
          <span className="text-[12px] text-ink-4">{t("files.uploading")}</span>
        </div>
      ))}
      {files.query.error ? (
        <ErrorPanel error={files.query.error} onRetry={() => files.query.refetch()} compact />
      ) : files.query.isLoading ? (
        <div aria-hidden="true" className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-14 animate-pulse rounded-control bg-canvas" />
          ))}
        </div>
      ) : files.items.length === 0 ? (
        <p className="m-0 py-4 text-center text-[13px] text-ink-4">{t("files.empty")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-hairline bg-panel p-0">
          {files.items.map((f) => {
            const previewable = f.mime_type.startsWith("image/") || f.mime_type === "application/pdf";
            const who = memberName(members.data, f.linked_by);
            return (
              <li key={f.link_id ?? f.document_id} className="group/file flex items-center gap-3 px-3 py-2.5">
                <TypeIcon mime={f.mime_type} />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  {editing === f.link_id ? (
                    <form noValidate
                      className="flex gap-1.5"
                      onSubmit={(e) => {
                        e.preventDefault();
                        relabel.mutate({ path: { file_link_id: f.link_id! }, body: { label: label.trim() || null } }, { onSuccess: () => setEditing(null), onError: (err) => toast(errorMessage(err), { tone: "block" }) });
                      }}
                    >
                      <input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setEditing(null)} aria-label={t("files.label")} placeholder={f.original_filename} className="h-8 min-w-0 flex-1 rounded-control border border-action bg-panel px-2 text-[13px] outline-none touch:h-11" />
                      <button type="submit" className="h-8 rounded-control bg-ink px-2.5 text-[12px] font-medium text-on-ink touch:h-11">
                        {t("record.save")}
                      </button>
                    </form>
                  ) : (
                    <button type="button" onClick={() => previewable && setPreviewing(f)} className={cn("flex min-w-0 items-center gap-2 text-start text-[13.5px] font-medium", previewable ? "hover:text-action" : "cursor-default")}>
                      <span className="truncate">{f.label ?? f.original_filename}</span>
                      {f.version > 1 && <span className="mono shrink-0 rounded-[5px] bg-canvas px-1 text-[10.5px] text-ink-4">v{f.version}</span>}
                    </button>
                  )}
                  <span className="flex flex-wrap items-center gap-x-1.5 text-[12px] text-ink-4">
                    {f.label && <span className="max-w-[180px] truncate">{f.original_filename}</span>}
                    {f.label && <span aria-hidden="true">·</span>}
                    <span>{formatBytes(f.size_bytes)}</span>
                    {f.doc_number && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="mono">{f.doc_number}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>
                      {who ? `${who}, ` : ""}
                      <DateText value={f.linked_at} mode="relative" />
                    </span>
                  </span>
                </div>
                <Menu
                  label={t("files.actions", { name: f.original_filename })}
                  items={[
                    previewable && { id: "preview", label: t("files.preview"), onSelect: () => setPreviewing(f) },
                    { id: "download", label: t("files.download"), icon: <IconDownload size={14} />, onSelect: () => void download(f) },
                    !readOnly && !!f.link_id && { id: "label", label: t("files.rename"), icon: <IconEdit size={14} />, onSelect: () => (setLabel(f.label ?? ""), setEditing(f.link_id)) },
                    !readOnly && !!f.link_id && { id: "remove", label: t("files.remove"), icon: <IconTrash size={14} />, tone: "danger", separator: true, onSelect: () => setRemoving(f) },
                  ]}
                  trigger={(p) => (
                    <button {...p} type="button" aria-label={t("files.actions", { name: f.original_filename })} className="flex size-8 shrink-0 items-center justify-center rounded-control text-ink-4 hover:bg-hover hover:text-ink touch:size-11">
                      <IconMore size={16} />
                    </button>
                  )}
                />
              </li>
            );
          })}
        </ul>
      )}
      {previewing && <Preview item={previewing} onClose={() => setPreviewing(null)} />}
      {removing && (
        <Dialog open onClose={() => setRemoving(null)} title={t("files.removeTitle", { name: removing.label ?? removing.original_filename })}>
          <div className="flex flex-col gap-4 p-5">
            <p className="m-0 text-[13.5px] text-ink-2">{t("files.removeBody")}</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRemoving(null)} className="h-9 rounded-control px-3 text-[13px] text-ink-3 hover:bg-hover touch:h-11">
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={() =>
                  unlink.mutate(
                    { path: { file_link_id: removing.link_id! } },
                    { onSuccess: () => (toast(t("files.removed")), setRemoving(null)), onError: (err) => toast(errorMessage(err), { tone: "block" }) },
                  )
                }
                className="h-9 rounded-control border border-block-line bg-panel px-3.5 text-[13px] font-medium text-block-ink hover:bg-block-tint touch:h-11"
              >
                {t("files.removeConfirm")}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
