"use client";

// A drive's folders, one level at a time with a breadcrumb. `mode="folders"` is for choosing the root folder;
// `mode="files"` lists files too and calls `onPickFile`. Folders and files page in with "Load more".
import { useState } from "react";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import { Button, Skeleton, formatBytes } from "@/components/ui";
import { IconChevronRight, IconFile, IconArchive } from "@/components/ui/icons";
import { ErrorPanel } from "@/components/patterns";
import { useBrowseDrive } from "@/lib/api/drives/hooks";
import { currentFolder, goTo, openFolder, type Crumb } from "@/lib/api/drives/logic";
import type { DriveFile } from "@/lib/api/drives/types";
import { useDriveT } from "./shared";

export function FolderBrowser({
  connectionId,
  mode,
  onFolder,
  onPickFile,
  selectedFileId,
  className,
}: {
  connectionId: string;
  mode: "folders" | "files";
  /** Called with the folder being looked at (null = the drive's top) whenever it changes. */
  onFolder?: (folder: Crumb) => void;
  onPickFile?: (file: DriveFile) => void;
  selectedFileId?: string | null;
  className?: string;
}) {
  const t = useDriveT();
  const [trail, setTrail] = useState<Crumb[]>([{ id: null, name: t("drives.browser.top") }]);
  const here = currentFolder(trail);
  const q = useBrowseDrive(connectionId, here.id);
  const pages = q.data?.pages ?? [];
  const folders = pages.flatMap((p) => p.folders);
  const files = mode === "files" ? pages.flatMap((p) => p.files) : [];
  const go = (next: Crumb[]) => {
    setTrail(next);
    onFolder?.(currentFolder(next));
  };

  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)}>
      <nav aria-label={t("drives.browser.path")} className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[12.5px]">
        {trail.map((c, i) => {
          const last = i === trail.length - 1;
          return (
            <span key={`${c.id ?? "top"}-${i}`} className="inline-flex items-center gap-1">
              {i > 0 && <IconChevronRight size={11} className="text-ink-4 rtl:-scale-x-100" />}
              {last ? (
                <span aria-current="location" className="font-medium text-ink">
                  {c.name}
                </span>
              ) : (
                <button type="button" onClick={() => go(goTo(trail, i))} className="hit-y rounded-sm text-ink-3 underline-offset-2 hover:text-ink hover:underline">
                  {c.name}
                </button>
              )}
            </span>
          );
        })}
      </nav>
      <div className="max-h-[320px] min-h-[160px] overflow-y-auto rounded-card border border-hairline bg-panel" aria-busy={q.isPending}>
        {q.isPending ? (
          <div className="flex flex-col gap-2 p-3" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        ) : q.error ? (
          <ErrorPanel error={q.error} onRetry={() => q.refetch()} compact />
        ) : folders.length === 0 && files.length === 0 ? (
          <p className="m-0 px-4 py-8 text-center text-[13px] text-ink-4">{mode === "files" ? t("drives.browser.emptyFiles") : t("drives.browser.emptyFolders")}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
            {folders.map((f) => (
              <li key={`d-${f.id}`}>
                <button type="button" onClick={() => go(openFolder(trail, { id: f.id, name: f.name }))} className="flex min-h-10 w-full items-center gap-2.5 px-3 py-2 text-start text-[13.5px] text-ink hover:bg-hover touch:min-h-11">
                  <IconArchive size={15} className="shrink-0 text-ink-3" />
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <IconChevronRight size={12} className="shrink-0 text-ink-4 rtl:-scale-x-100" />
                </button>
              </li>
            ))}
            {files.map((f) => (
              <li key={`f-${f.id}`}>
                <button
                  type="button"
                  onClick={() => onPickFile?.(f)}
                  aria-pressed={selectedFileId === f.id}
                  className={cn("flex min-h-10 w-full items-center gap-2.5 px-3 py-2 text-start text-[13.5px] text-ink hover:bg-hover touch:min-h-11", selectedFileId === f.id && "bg-action-tint/50")}
                >
                  <IconFile size={15} className="shrink-0 text-ink-3" />
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <span className="hidden shrink-0 text-[12px] text-ink-4 tabular sm:inline">{f.modified_at ? formatDate(f.modified_at) : ""}</span>
                  <span className="shrink-0 text-[12px] text-ink-4 tabular">{f.size != null ? formatBytes(f.size) : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {q.hasNextPage && (
        <Button size="sm" variant="ghost" className="self-start" loading={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
          {t("drives.browser.more")}
        </Button>
      )}
    </div>
  );
}
