"use client";

// LC-03d Amendments: requested and received amendments, each with its changes (from → to) and the tags to apply
// by hand; pending ones are accepted or rejected with a note.
// LC-05 Record amendment: paste the MT707 (or, with AI on, read it from a PDF), preview the changes against the
// current terms, then save; accept or reject from the list.
import { useMemo, useState } from "react";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { useAiFeature } from "@/lib/api/me";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import { Button, Callout, FileDrop, Textarea, useToast } from "@/components/ui";
import { AiLabel } from "@/components/ai";
import { DateText, StatusText } from "@/components/patterns";
import { TERM_FIELDS, amendmentChanges, isEnded, parseMt707, useAddLcAmendment, useDecideLcAmendment, useLcAmendments, type LCAmendment, type LetterOfCredit, type TermField } from "@/lib/api/lc";
import { readSwiftDocument } from "@/lib/api/lc/read";
import { PaddedDialog, errorCode, ReasonDialog } from "@/components/customs/shared";
import type { Tone } from "@/lib/api/core/types";

const STATUS_TONE: Record<LCAmendment["status"], Tone> = { pending: "warn", accepted: "ok", rejected: "neutral" };

function useFieldLabel() {
  const t = useT("lc");
  return (f: string) => ((TERM_FIELDS as readonly string[]).includes(f) ? t(`terms.fields.${f as TermField}`) : f.replace(/_/g, " "));
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A changed value as a person reads it: ISO days as dates, the rest verbatim (SWIFT wording stays as sent). */
export function changeValue(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "string" && ISO_DAY.test(v)) return formatDate(v, { day: "numeric", month: "short", year: "numeric" }, "UTC");
  return String(v);
}

function Changes({ changes }: { changes: LCAmendment["changes"] }) {
  const t = useT("lc");
  const label = useFieldLabel();
  const entries = Object.entries(changes);
  if (!entries.length) return null;
  return (
    <table className="w-full border-collapse text-[12.5px]">
      <caption className="sr-only">{t("amendments.changes")}</caption>
      <thead>
        <tr className="text-[11.5px] text-ink-4">
          <th scope="col" className="py-1.5 pe-3 text-start font-medium">{t("amendments.field")}</th>
          <th scope="col" className="py-1.5 pe-3 text-start font-medium">{t("amendments.from")}</th>
          <th scope="col" className="py-1.5 text-start font-medium">{t("amendments.to")}</th>
        </tr>
      </thead>
      <tbody>
        {entries.map(([field, c]) => (
          <tr key={field} className="border-t border-hairline align-top">
            <th scope="row" className="py-2 pe-3 text-start font-medium text-ink-2">{label(field)}</th>
            <td className="mono max-w-[260px] break-words py-2 pe-3 text-ink-4 line-through decoration-ink-5" dir="ltr">{changeValue(c.from)}</td>
            <td className="mono max-w-[260px] break-words py-2 text-ink" dir="ltr">{changeValue(c.to)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AmendmentsTab({ lc, readOnly, onRecord }: { lc: LetterOfCredit; readOnly: boolean; onRecord: () => void }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const q = useLcAmendments(lc.id);
  const decide = useDecideLcAmendment(lc.id);
  const [rejecting, setRejecting] = useState<LCAmendment | null>(null);
  const ro = readOnly || isEnded(lc.status);
  const list = [...(q.data ?? [])].sort((a, b) => b.amendment_no - a.amendment_no);

  const accept = async (a: LCAmendment) => {
    try {
      await decide.mutateAsync({ amendmentId: a.id, accept: true });
      toast(t("amendments.accepted", { n: a.amendment_no }), { tone: "ok" });
    } catch (err) {
      toast(errorText(err), { tone: "block" });
    }
  };

  if (q.isLoading) return <div className="skeleton h-48 w-full rounded-card" />;
  return (
    <div className="flex flex-col gap-4">
      {!ro && (
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onRecord}>
            {t("amendments.record")}
          </Button>
        </div>
      )}
      {list.length === 0 ? (
        <Callout tone="info">{t("amendments.empty")}</Callout>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-3 p-0">
          {list.map((a) => (
            <li key={a.id} className={cn("flex flex-col gap-3 rounded-card border bg-panel p-4 shadow-raise md:p-5", a.status === "pending" ? "border-warn-line" : "border-hairline")}>
              <header className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="m-0 text-[14px] font-semibold">{t("amendments.number", { n: a.amendment_no })}</h3>
                  {a.date_of_amendment && (
                    <span className="text-[12.5px] text-ink-4">
                      <DateText value={a.date_of_amendment} />
                    </span>
                  )}
                </div>
                <StatusText tone={STATUS_TONE[a.status]}>{t(`amendments.status.${a.status}`)}</StatusText>
              </header>
              <Changes changes={a.changes} />
              {a.unsupported_tags.length > 0 && <Callout tone="warn">{t("amendments.unsupported", { tags: a.unsupported_tags.join(", ") })}</Callout>}
              {a.decision_note && <p className="m-0 text-[12.5px] text-ink-3">{a.decision_note}</p>}
              {a.status === "pending" && !ro && (
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="danger" onClick={() => setRejecting(a)} disabled={decide.isPending}>
                    {t("amendments.reject")}
                  </Button>
                  <Button variant="primary" onClick={() => void accept(a)} loading={decide.isPending && decide.variables?.amendmentId === a.id && decide.variables.accept}>
                    {t("amendments.accept")}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {rejecting && (
        <ReasonDialog
          open
          onClose={() => setRejecting(null)}
          title={t("amendments.rejectTitle", { n: rejecting.amendment_no })}
          label={t("amendments.note")}
          confirmLabel={t("amendments.reject")}
          onConfirm={async (note) => {
            await decide.mutateAsync({ amendmentId: rejecting.id, accept: false, note });
            toast(t("amendments.rejected", { n: rejecting.amendment_no }), { tone: "ok" });
          }}
        />
      )}
    </div>
  );
}

export function RecordAmendmentDialog({ open, onClose, lc }: { open: boolean; onClose: () => void; lc: LetterOfCredit }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const ai = useAiFeature("document_reading");
  const add = useAddLcAmendment(lc.id);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const preview = useMemo(() => {
    if (!text.trim()) return null;
    try {
      const parsed = parseMt707(text);
      return { ok: true as const, parsed, changes: amendmentChanges(lc as unknown as Record<string, unknown> & LetterOfCredit, parsed) };
    } catch (err) {
      return { ok: false as const, reason: err instanceof Error ? err.message : String(err) };
    }
  }, [text, lc]);

  const save = async () => {
    setError(null);
    if (!preview?.ok) {
      setError(preview ? t("amendments.unreadable", { reason: preview.reason }) : t("amendments.pasteFirst"));
      return;
    }
    try {
      const a = await add.mutateAsync(text);
      toast(t("amendments.recorded", { n: a.amendment_no }), { tone: "ok" });
      setText("");
      onClose();
    } catch (err) {
      const code = errorCode(err);
      setError(code === "amendment_empty" ? t("amendments.emptyChanges") : code === "amendment_exists" ? t("amendments.exists") : errorText(err));
    }
  };

  return (
    <PaddedDialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t("amendments.record")}
      description={t("amendments.recordHelp", { number: lc.lc_number ?? t("shared.notStated") })}
      dismissible={!add.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={add.isPending}>
            {t("shared.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={add.isPending} disabled={!preview?.ok}>
            {t("amendments.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Textarea label={t("amendments.pasteMt707")} value={text} onChange={setText} rows={8} className="mono" spellCheck={false} dir="ltr" />
        {ai.enabled && (
          <div className="flex flex-col gap-2 rounded-card border border-dashed border-line p-3">
            <AiLabel>{t("amendments.readPdf")}</AiLabel>
            <FileDrop
              compact
              multiple={false}
              accept=".pdf,image/*"
              disabled={reading}
              title={reading ? t("create.reading") : t("create.dropPdf")}
              onFiles={async (f) => {
                if (!f[0]) return;
                setReading(true);
                try {
                  setText((await readSwiftDocument(f[0], "mt707")).text);
                } catch (err) {
                  setError(errorText(err));
                } finally {
                  setReading(false);
                }
              }}
            />
          </div>
        )}
        {preview && !preview.ok && <Callout tone="block">{t("amendments.unreadable", { reason: preview.reason })}</Callout>}
        {preview?.ok && (
          <section className="flex flex-col gap-2 rounded-card border border-hairline bg-subtle p-3.5" aria-live="polite">
            <h3 className="m-0 text-[13px] font-semibold">
              {preview.parsed.number !== null ? t("amendments.number", { n: preview.parsed.number }) : t("amendments.changes")}
            </h3>
            {Object.keys(preview.changes).length ? <Changes changes={preview.changes} /> : <p className="m-0 text-[12.5px] text-ink-4">{t("amendments.emptyChanges")}</p>}
            {preview.parsed.unsupported.length > 0 && <Callout tone="warn">{t("amendments.unsupported", { tags: preview.parsed.unsupported.join(", ") })}</Callout>}
          </section>
        )}
        {error && <Callout tone="block">{error}</Callout>}
      </div>
    </PaddedDialog>
  );
}
