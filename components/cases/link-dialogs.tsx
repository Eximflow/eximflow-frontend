"use client";

// CASE-02: "Link a record" picker and "Resolve with note" dialog.
import { useState } from "react";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Dialog, TextInput, Textarea } from "@/components/ui";
import { isLinked, type CaseLinkOption, type CaseRead } from "@/lib/api/cases";
import { useCaseLinkTargets } from "@/lib/api/cases/hooks";
import { useCasesT } from "./shared";

/** Orders, shipments, invoices and returns, searched by number or party. Already-linked records are left out. */
export function LinkRecordDialog({ caseRecord, onPick, onClose }: { caseRecord: CaseRead; onPick: (o: CaseLinkOption) => Promise<unknown>; onClose: () => void }) {
  const { t, c } = useCasesT();
  const errorText = useErrorText();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const targets = useCaseLinkTargets(q.trim());
  const options = (targets.data ?? []).filter((o) => !isLinked(caseRecord, o.type, o.id));
  const pick = async (o: CaseLinkOption) => {
    setBusy(o.id);
    setError(null);
    try {
      await onPick(o);
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={c("links.pickTitle")}
      description={c("links.pickDescription")}
      footer={
        <Button variant="ghost" onClick={onClose}>
          {t("common.cancel")}
        </Button>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4">
        <TextInput label={c("links.search")} labelHidden placeholder={c("links.search")} value={q} onChange={setQ} clearable />
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
        {targets.isPending ? null : options.length === 0 ? (
          <p className="m-0 py-4 text-center text-[13px] text-ink-4">{c("links.noResults")}</p>
        ) : (
          <ul aria-label={c("links.pickTitle")} className="m-0 flex max-h-[320px] list-none flex-col gap-1 overflow-y-auto p-0">
            {options.map((o) => (
              <li key={`${o.type}:${o.id}`}>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void pick(o)}
                  className="flex min-h-9 w-full items-center gap-3 rounded-control px-3 py-2 text-start text-[13px] hover:bg-hover disabled:opacity-60 touch:min-h-11"
                >
                  <span className="mono w-[104px] shrink-0 truncate font-medium text-ink">{o.label}</span>
                  <span className="min-w-0 flex-1 truncate text-ink-3" dir="auto">
                    {o.line}
                  </span>
                  <span className="shrink-0 text-[12px] text-ink-4">{c(`links.kind.${o.type}`)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

/** Resolving needs a note: what was done. */
export function ResolveDialog({ caseRecord, onResolve, onClose }: { caseRecord: CaseRead; onResolve: (note: string) => Promise<unknown>; onClose: () => void }) {
  const { t, c } = useCasesT();
  const errorText = useErrorText();
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const missing = !note.trim();
  const submit = async () => {
    setTried(true);
    if (missing) return;
    setPending(true);
    setError(null);
    try {
      await onResolve(note.trim());
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={c("resolve.title", { ref: caseRecord.ref })}
      description={c("resolve.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void submit()} loading={pending}>
            {c("resolve.submit")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4">
        <Textarea label={c("resolve.note")} required value={note} onChange={setNote} rows={3} maxLength={5000} placeholder={c("resolve.placeholder")} error={tried && missing ? c("resolve.required") : undefined} />
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
