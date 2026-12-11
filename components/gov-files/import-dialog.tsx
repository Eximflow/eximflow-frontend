"use client";

// Upload the portal's response: the server reads it row by row and records the references on the invoices. The file is
// sent as it is; what the dialog shows comes only from the server's answer (nothing in the file is rendered).
import { useState } from "react";
import { Button, Dialog, FileDrop, Pill } from "@/components/ui";
import { ApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { outcomeCounts, useImportGovFile, type GovFileKind, type GovFileOutcome, type GovFileRun } from "@/lib/api/gov-files";
import type { Tone } from "@/lib/api/core/types";
import { useGovT } from "./shared";

/** The backend refuses larger files with 422 `gov_file_too_large`. */
const MAX_BYTES = 5 * 1024 * 1024;
const OUTCOME_TONE: Record<GovFileOutcome, Tone> = { applied: "ok", already_recorded: "neutral", conflict: "warn", not_found: "warn", invalid: "block" };

export function ImportResultsTable({ run }: { run: GovFileRun }) {
  const t = useGovT();
  const rows = run.rows ?? [];
  const applied = outcomeCounts(rows).applied;
  return (
    <div className="flex flex-col gap-3" data-testid="gov-results">
      <p className="m-0 text-[13.5px] font-medium text-ink" role="status">
        {applied > 0 ? t("import.summaryApplied", { count: applied }) : t("import.summaryNone")}
      </p>
      <div className="overflow-x-auto rounded-control border border-hairline">
        <table className="w-full border-collapse text-start text-[13px]" aria-label={t("import.results")}>
          <thead>
            <tr className="bg-subtle text-[11.5px] uppercase tracking-[0.05em] text-ink-4">
              <th scope="col" className="px-3 py-2 text-start font-semibold">{t("import.line")}</th>
              <th scope="col" className="px-3 py-2 text-start font-semibold">{t("import.document")}</th>
              <th scope="col" className="px-3 py-2 text-start font-semibold">{t("import.outcome")}</th>
              <th scope="col" className="px-3 py-2 text-start font-semibold">{t("import.note")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.line} className="border-t border-hairline align-top">
                <td className="px-3 py-2 tabular-nums text-ink-4">{r.line}</td>
                <td className="mono px-3 py-2 text-ink">{r.identifier ?? "—"}</td>
                <td className="px-3 py-2">
                  <Pill tone={OUTCOME_TONE[r.outcome]}>{t(`outcome.${r.outcome}`)}</Pill>
                </td>
                <td className="px-3 py-2 text-ink-3">{r.message ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ImportDialog({ kind, onClose }: { kind: GovFileKind | null; onClose: () => void }) {
  const t = useGovT();
  const errorText = useErrorText();
  const [file, setFile] = useState<File | null>(null);
  const [run, setRun] = useState<GovFileRun | null>(null);
  const [tooLarge, setTooLarge] = useState(false);
  const read = useImportGovFile();
  const reset = () => {
    setFile(null);
    setRun(null);
    setTooLarge(false);
    read.reset();
  };
  const close = () => {
    reset();
    onClose();
  };
  const submit = () => {
    if (!kind || !file) return;
    read.mutate({ kindCode: kind.code, file }, { onSuccess: setRun });
  };
  return (
    <Dialog
      open={!!kind}
      onClose={close}
      size="lg"
      title={t("import.title")}
      description={t("import.description")}
      footer={
        run ? (
          <>
            <Button variant="secondary" onClick={reset}>{t("import.another")}</Button>
            <Button variant="primary" onClick={close}>{t("import.done")}</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={close}>{t("import.cancel")}</Button>
            <Button variant="primary" disabled={!file} loading={read.isPending} onClick={submit}>{t("import.read")}</Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4">
        {kind && <p className="m-0 text-[12.5px] text-ink-4">{t("import.kind", { name: kind.name })}</p>}
        {run ? (
          <ImportResultsTable run={run} />
        ) : (
          <>
            <FileDrop
              multiple={false}
              compact
              accept={kind ? `.${kind.format}` : undefined}
              maxSize={MAX_BYTES}
              title={t("import.drop")}
              hint={kind ? t("import.hint", { format: kind.format.toUpperCase() }) : undefined}
              onFiles={(f) => {
                setTooLarge(false);
                setFile(f[0] ?? null);
              }}
              onReject={(rejected) => setTooLarge(rejected.some((r) => r.reason === "size"))}
            />
            {file && <p className="m-0 text-[13px] text-ink-2">{t("import.chosen", { name: file.name })}</p>}
            {tooLarge && <p className="m-0 text-[12.5px] text-block-ink" role="alert">{t("import.tooLarge")}</p>}
            {read.error && (
              <p className="m-0 text-[12.5px] text-block-ink" role="alert">
                {read.error instanceof ApiError && read.error.problem.details?.code === "gov_file_too_large" ? t("import.tooLarge") : errorText(read.error)}
              </p>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
