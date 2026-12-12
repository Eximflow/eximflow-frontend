"use client";

// LC-02 / LC-05 AI twin (`document_reading`): upload the bank's PDF or scan, get the SWIFT text back for review.
// Hidden while the feature is off (the paste box stays). Nothing is saved by reading; lines the reader wasn't sure
// about are listed as "Check this" with the page and quote they were read from.
import { useState } from "react";
import { ApiError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { useAiFeature } from "@/lib/api/me";
import { readSwiftDocument, SWIFT_READ_MAX_BYTES, unsureLines, unsureNotes, type SwiftKind, type SwiftReading } from "@/lib/api/lc/read";
import { FileDrop, Pill } from "@/components/ui";
import { AiLabel } from "@/components/ai";

type State = { busy: boolean; reading?: SwiftReading; error?: string };

export function ReadSwiftFromDocument({ kind, title, dropTitle, hint, text, onText }: { kind: SwiftKind; title: string; dropTitle?: string; hint?: string; /** The box's current text: the "Check this" list goes away once the person edits it. */ text: string; onText: (text: string) => void }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const ai = useAiFeature("document_reading");
  const [state, setState] = useState<State>({ busy: false });
  if (!ai.enabled) return null;

  const message = (err: unknown): string => {
    if (err instanceof ApiError) {
      const code = err.problem.details?.code;
      if (err.status === 413) return t("read.errors.tooLarge");
      if (err.status === 415) return t("read.errors.unsupported");
      // The virus scan: 422 with problem type `file-rejected`.
      if (err.status === 422 && /(^|\/)file-rejected$/.test(err.problem.type ?? "")) return t("read.errors.blocked");
      if (err.status === 422) return t("read.errors.unreadable");
      if (err.status === 409 && code === "ai_feature_disabled") return t("read.errors.off");
    }
    return errorText(err);
  };

  const read = async (file: File) => {
    setState({ busy: true });
    try {
      const reading = await readSwiftDocument(file, kind);
      onText(reading.text);
      setState({ busy: false, reading });
    } catch (err) {
      setState({ busy: false, error: message(err) });
    }
  };

  const reading = state.reading && state.reading.text === text ? state.reading : undefined;
  const notes = reading ? unsureNotes(reading) : [];
  const checks = reading ? unsureLines(reading) : [];
  return (
    <div className="flex flex-col gap-2 rounded-card border border-dashed border-line p-3" data-testid="read-swift">
      <AiLabel>{title}</AiLabel>
      <FileDrop
        compact
        multiple={false}
        accept=".pdf,.png,.jpg,.jpeg,.tif,.tiff,image/png,image/jpeg,image/tiff,application/pdf"
        maxSize={SWIFT_READ_MAX_BYTES}
        disabled={state.busy}
        title={state.busy ? t("create.reading") : (dropTitle ?? t("create.dropPdf"))}
        hint={hint ?? t("create.dropPdfHint")}
        onFiles={(f) => f[0] && void read(f[0])}
      />
      {state.busy && (
        <p role="status" className="m-0 text-[12px] text-ink-3">
          {t("create.reading")}
        </p>
      )}
      {reading && (
        <div className="flex flex-col gap-2" role="status">
          <p className="m-0 text-[12px] text-ink-3">{t(kind === "mt707" ? "read.doneAmendment" : "read.done", { pct: Math.round(reading.confidence * 100) })}</p>
          {!reading.parsed_ok && <p className="m-0 text-[12px] text-warn-ink">{t("read.notParsed")}</p>}
          {notes.map((n, i) => (
            <p key={i} className="m-0 text-[12px] text-warn-ink">
              {n.found ? t("read.wrongType", { found: n.found }) : t("read.wrongTypeUnknown")}
            </p>
          ))}
          {checks.length > 0 && (
            <section aria-label={t("read.checkHeading", { count: checks.length })} className="flex flex-col gap-1.5">
              <h4 className="m-0 text-[12px] font-semibold text-ink-2">{t("read.checkHeading", { count: checks.length })}</h4>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {checks.map((c) => (
                  <li key={c.tag} data-testid="check-line" className="flex flex-col gap-1 rounded-control border border-warn-line bg-warn-tint px-2.5 py-1.5 text-[12.5px]">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="mono font-medium text-ink" dir="ltr">
                        :{c.tag}:
                      </span>
                      <Pill tone="warn">{t("read.checkThis")}</Pill>
                    </span>
                    <span className="mono min-w-0 break-words text-ink-2" dir="ltr">
                      {c.line ?? t("read.notFound")}
                    </span>
                    {c.evidence.map((e, i) => (
                      <span key={i} tabIndex={0} title={`${t("read.evidencePage", { page: e.page })}: ${e.quote}`} className="min-w-0 text-[12px] text-ink-4 touch:min-h-11 touch:py-2">
                        {t("read.evidence")}: {t("read.evidencePage", { page: e.page })} <q className="italic">{e.quote}</q>
                      </span>
                    ))}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      {state.error && (
        <p role="alert" className="m-0 text-[12px] text-block-ink">
          {state.error}
        </p>
      )}
    </div>
  );
}
