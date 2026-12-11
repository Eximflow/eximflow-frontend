import { getApiMode } from "@/lib/api/core/config";
import { isApiError } from "@/lib/api/core/errors";
import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import { fetchOnboardingFileContent } from "./http";
import { mockOnboardingFileContent } from "./mock";
import { FILES_PER_REQUEST, type OnboardingFile, type OnboardingImport, type OnboardingUploadResult, type SkippedFile } from "./types";

/** The multipart body of one upload request: every file under `files`. */
export function uploadForm(files: readonly File[]): FormData {
  const form = new FormData();
  for (const f of files) form.append("files", f, f.name);
  return form;
}

/** `files` split into runs of at most `size` (the backend takes 1..20 per request). */
export function chunk<T>(items: readonly T[], size = FILES_PER_REQUEST): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export interface ChunkedUpload {
  /** Rows the backend returned, in upload order (a file sent twice comes back as its existing row, listed once). */
  items: OnboardingFile[];
  /** Files that got no row (empty files). */
  skipped: SkippedFile[];
  /** The error that stopped the run; the chunks after it were not sent. */
  error: unknown | null;
  /** How many files were not sent because of `error`. */
  notSent: number;
}

/**
 * Upload dropped files in sequential requests of 20, each with its own result list. A failed request stops the run
 * (the later chunks wouldn't be accepted either: closed batch, too many files); what was stored stays. A chunk of only
 * empty files is the exception: its files are listed as skipped and the next chunk is sent.
 */
export async function uploadInChunks(importId: string, files: readonly File[], onChunk?: (result: OnboardingUploadResult, sent: number) => void): Promise<ChunkedUpload> {
  const out: ChunkedUpload = { items: [], skipped: [], error: null, notSent: 0 };
  const seen = new Set<string>();
  let sent = 0;
  for (const part of chunk(files)) {
    try {
      const res = await callOp("upload_onboarding_files", { path: { onboarding_import_id: importId }, form: uploadForm(part) });
      for (const row of res.items) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        out.items.push(row);
      }
      out.skipped.push(...(res.skipped ?? []));
      sent += part.length;
      onChunk?.(res, sent);
    } catch (err) {
      // A request of empty files only is refused (422 `empty_file`): they are "not added" lines, and the run goes on.
      if (isApiError(err) && err.code === "empty_file") {
        const named = err.problem.details?.filenames;
        const names = Array.isArray(named) ? named.map(String) : part.map((f) => f.name);
        out.skipped.push(...names.map((filename) => ({ filename, reason: "empty" as const, message: err.message })));
        sent += part.length;
        onChunk?.({ items: [], skipped: [] }, sent);
        continue;
      }
      out.error = err;
      out.notSent = files.length - sent;
      return out;
    }
  }
  return out;
}

export const closeInit = (batch: Pick<OnboardingImport, "id" | "version">) => ({ path: { onboarding_import_id: batch.id }, ifMatch: etagFor(batch.version) });

/** The stored bytes of a file as a Blob (authenticated; a plain link can't send the token). 404 `file_not_stored` when the file wasn't kept. */
export function onboardingFileContent(importId: string, fileId: string): Promise<Blob> {
  return getApiMode() === "mock" ? mockOnboardingFileContent(importId, fileId) : fetchOnboardingFileContent(importId, fileId);
}

/** Save a file the person uploaded earlier: fetched as a blob, then handed to the browser under its own name. */
export async function downloadOnboardingFile(file: Pick<OnboardingFile, "id" | "onboarding_import_id" | "filename">): Promise<void> {
  const blob = await onboardingFileContent(file.onboarding_import_id, file.id);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Where "Map columns" opens the spreadsheet's import in the wizard (IMX-02), coming back to this batch. */
export function mapColumnsHref(importId: string, backTo: string): string {
  return `/settings/data/import?import=${encodeURIComponent(importId)}&return=${encodeURIComponent(backTo)}`;
}

export function batchHref(id: string): string {
  return `/settings/data/onboarding-import/${encodeURIComponent(id)}`;
}
export const BATCHES_HREF = "/settings/data/onboarding-import";
