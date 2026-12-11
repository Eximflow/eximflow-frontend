"use client";

// Drop zone for the batch: files go up in requests of 20, the files list below shows each row as it arrives.
import { useEffect, useRef, useState } from "react";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { ACCEPTED_TYPES, FILES_PER_REQUEST, MAX_FILES_PER_BATCH, useUploadOnboardingFiles, type SkippedFile } from "@/lib/api/onboarding-import";
import { Callout, FileDrop } from "@/components/ui";
import { useOiT, useReasonText } from "./reasons";

const UPLOAD_CODES = ["onboarding_import_too_many_files", "onboarding_import_too_many_files_in_request", "onboarding_import_closed", "no_files"] as const;

/** One sentence for a refused upload: the codes the backend documents have our words, anything else its own message. */
export function useUploadErrorText() {
  const { tx } = useOiT();
  const errorText = useErrorText();
  return (err: unknown): string => {
    const code = isApiError(err) ? err.code : undefined;
    if (!code || !(UPLOAD_CODES as readonly string[]).includes(code)) return errorText(err);
    const limit = isApiError(err) ? Number(err.problem.details?.limit) : NaN;
    return tx(`upload.error.${code}`, { limit: Number.isFinite(limit) ? limit : code === "onboarding_import_too_many_files" ? MAX_FILES_PER_BATCH : FILES_PER_REQUEST });
  };
}

/** `knownIds`: the files already in the batch, so a file that comes back as its existing row isn't counted as added. */
export function UploadPanel({ batchId, knownIds }: { batchId: string; knownIds: ReadonlySet<string> }) {
  const { tx } = useOiT();
  const reason = useReasonText();
  const uploadError = useUploadErrorText();
  const wrap = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState<{ sent: number; total: number } | null>(null);
  const [skipped, setSkipped] = useState<SkippedFile[]>([]);
  const [failure, setFailure] = useState<{ text: string; notSent: number } | null>(null);
  const [added, setAdded] = useState<number | null>(null);

  const upload = useUploadOnboardingFiles(batchId);

  // The picker offers the types we read (set on the input here because FileDrop applies `accept` to drops too;
  // follow-up for the ui owner: a FileDrop option to filter the picker only); a dropped file of any other type is still sent so the person sees why it can't be read.
  useEffect(() => {
    wrap.current?.querySelector<HTMLInputElement>("input[type=file]")?.setAttribute("accept", ACCEPTED_TYPES);
  }, []);

  const send = async (files: File[]) => {
    if (!files.length) return;
    setSkipped([]);
    setFailure(null);
    setAdded(null);
    const known = new Set(knownIds);
    setProgress({ sent: 0, total: files.length });
    const result = await upload.mutateAsync({ files, onProgress: (sent) => setProgress((p) => (p ? { ...p, sent } : p)) });
    setProgress(null);
    setSkipped(result.skipped);
    setAdded(result.items.filter((r) => !known.has(r.id)).length);
    if (result.error) setFailure({ text: uploadError(result.error), notSent: result.notSent });
  };

  const busy = upload.isPending;
  return (
    <div ref={wrap} className="flex flex-col gap-2.5" data-testid="onboarding-import-upload">
      <FileDrop onFiles={(files) => void send(files)} disabled={busy} title={tx("upload.title")} hint={tx("upload.hint")} />
      {progress && (
        <p role="status" className="m-0 text-[12.5px] text-ink-3">
          {tx("upload.progress", { sent: progress.sent, total: progress.total })}
        </p>
      )}
      {failure && (
        <Callout tone="block">
          <p className="m-0">{failure.text}</p>
          {failure.notSent > 0 && <p className="m-0 mt-0.5">{tx("upload.notSent", { count: failure.notSent })}</p>}
        </Callout>
      )}
      {skipped.length > 0 && (
        <Callout tone="warn">
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {skipped.map((s, i) => (
              <li key={`${s.filename}-${i}`}>{tx("upload.skipped", { name: s.filename, reason: reason({ reason: s.reason, message: s.message, status: "failed" }) ?? s.message })}</li>
            ))}
          </ul>
        </Callout>
      )}
      {added !== null && !failure && !busy && added > 0 && (
        <p role="status" className="m-0 text-[12.5px] text-ink-3">
          {tx("upload.added", { count: added })}
        </p>
      )}
    </div>
  );
}
