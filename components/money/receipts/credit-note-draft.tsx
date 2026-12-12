"use client";

// RCP-01 › "Draft credit note": the buyer's remittance advice or deduction note is the source, the receipt is the subject.
// The backend finds the one invoice the receipt is matched to; the amount is what is still outstanding on it (from the record,
// never from the text). Applying opens the credit note dialog (INV-03) on that invoice with the draft in it. Nothing is saved here.
import { useEffect, useState, type ReactNode } from "react";
import { useFormDraft } from "@/components/ai";
import { Button, Callout } from "@/components/ui";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import type { DraftField } from "@/lib/api/ai-drafts";
import { useInvoice } from "@/lib/api/invoices/hooks";
import { NoteDialog, type NotePrefill } from "../invoices/note-dialog";
import { useErrorText } from "@/lib/i18n/errors";
import { useMoneyAccess, useMoneyT } from "../shared";

const PATHS: readonly string[] = ["kind", "amount", "reason", "note_date"];

/** The invoice a draft's amount is outstanding on: the record behind that field. */
export function invoiceOfDraft(fields: readonly DraftField[]): string | null {
  const r = fields.find((f) => f.path === "amount")?.record;
  return r && r.type === "invoice" ? r.id : null;
}

export function useCreditNoteDraft(paymentId: string | null, onOpenMatching: () => void): { button: ReactNode; element: ReactNode; active: boolean } {
  const t = useMoneyT();
  const { canWrite } = useMoneyAccess();
  const outcome = useDraftOutcome();
  const [notice, setNotice] = useState<{ text: string; tone: "info" | "block" } | null>(null);
  const [open, setOpen] = useState<{ invoiceId: string; prefill: NotePrefill } | null>(null);
  const invoice = useInvoice(open?.invoiceId);
  const errorText = useErrorText();
  // The invoice could not be read: say so, report the draft as not used and let the drawer be modal again.
  const invoiceError = invoice.error;
  useEffect(() => {
    if (!invoiceError || !open) return;
    outcome.discarded();
    setOpen(null);
    setNotice({ text: errorText(invoiceError), tone: "block" });
  }, [invoiceError, open, outcome, errorText]);
  const draft = useFormDraft({
    kind: "credit_note",
    subject: { type: "payment", id: paymentId ?? "" },
    outcome,
    only: (path) => PATHS.includes(path),
    current: () => ({}),
    apply: (picked, d) => {
      setNotice(null);
      if (d.missing.some((m) => m.path === "amount" && m.reason === "no_short_payment")) {
        setNotice({ text: t("receipt.draft.nothingOutstanding"), tone: "info" });
        return [];
      }
      const invoiceId = invoiceOfDraft(d.fields);
      if (!invoiceId) return [];
      const applied = picked.filter((f) => PATHS.includes(f.path));
      const value = (path: string) => applied.find((f) => f.path === path)?.value;
      setOpen({ invoiceId, prefill: { kind: "credit", amount: value("amount"), reason: value("reason"), note_date: value("note_date") } });
      return applied;
    },
    errorAction: (code, close) =>
      code === "receipt_needs_one_invoice" ? (
        <Button
          variant="ghost"
          size="sm"
          className="max-md:min-h-11"
          onClick={() => {
            close();
            onOpenMatching();
          }}
        >
          {t("receipt.draft.openMatching")}
        </Button>
      ) : null,
  });
  const leave = () => {
    outcome.discarded();
    setOpen(null);
  };
  return {
    active: draft.active || !!open,
    button: !(canWrite && draft.available && paymentId) && !notice ? null : (
      <div className="flex flex-col gap-2">
        {canWrite && draft.available && paymentId && (
          <Button variant="ai" className="max-md:min-h-11 max-md:w-full md:self-start" onClick={draft.open} loading={draft.pending || (!!open && invoice.isLoading)}>
            {t("receipt.draft.button")}
          </Button>
        )}
        {notice && <Callout tone={notice.tone}>{notice.text}</Callout>}
      </div>
    ),
    element: (
      <>
        {draft.element}
        {open && invoice.data && <NoteDialog invoice={invoice.data} kind="credit" open prefill={open.prefill} onClose={leave} onSaved={(body) => { outcome.saved(body); setOpen(null); }} />}
      </>
    ),
  };
}
