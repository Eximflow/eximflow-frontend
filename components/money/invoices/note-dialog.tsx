"use client";

// INV-03 Credit or debit note — correct an issued invoice; credit lowers what the buyer owes, debit raises it.
import { useState } from "react";
import { useFormDraft } from "@/components/ai";
import { Button, Callout, DateInput, MoneyInput, Segmented, Textarea } from "@/components/ui";
import { useUiT } from "@/components/ui/i18n";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { balanceOf, noteProblem, notePreview, noteUpdateProblem, useCreateInvoiceNote, useUpdateInvoiceNote, type InvoiceDetail, type InvoiceNote } from "@/lib/api/invoices";
import * as D from "@/lib/api/payments/decimal";
import { useErrorText } from "@/lib/i18n/errors";
import { Dialog, Amount, useMoneyT, useRuleText, useWorkspaceDay } from "../shared";

type Kind = "credit" | "debit";

/** The note form's own fields a draft may fill (the kind is always set by the host). */
const NOTE_DRAFT_PATHS: readonly string[] = ["amount", "tax_amount", "reason", "note_date"];

// --- draft with AI part 2: a credit note opened from a receipt starts with the applied draft
export interface NotePrefill {
  kind?: Kind;
  amount?: string;
  tax_amount?: string;
  reason?: string;
  note_date?: string;
}
// --- end draft with AI part 2

export function NoteDialog({ invoice, kind: initialKind, note, open, onClose, prefill, onSaved }: { invoice: InvoiceDetail; kind: Kind; note?: InvoiceNote | null; open: boolean; onClose: () => void; prefill?: NotePrefill; onSaved?: (body: { kind: Kind; amount: string; tax_amount: string | null; note_date: string | null; reason: string }) => void }) {
  const t = useMoneyT();
  const ruleText = useRuleText();
  const errorText = useErrorText();
  const { today } = useWorkspaceDay();
  const [kind, setKind] = useState<Kind>(prefill?.kind ?? initialKind);
  const [amount, setAmount] = useState(prefill?.amount ?? "");
  const [tax, setTax] = useState(prefill?.tax_amount ?? "");
  const [date, setDate] = useState<string | null>(prefill?.note_date ?? today);
  const [reason, setReason] = useState(prefill?.reason ?? "");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  const ui = useUiT();
  const outcome = useDraftOutcome();
  // Amounts a draft read from the source stay marked until the person types over them.
  const [sourced, setSourced] = useState<readonly ("amount" | "tax_amount")[]>([]);
  const create = useCreateInvoiceNote(invoice.id);
  const update = useUpdateInvoiceNote(invoice.id);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setKind(note?.kind ?? prefill?.kind ?? initialKind);
      setAmount(note?.amount ?? prefill?.amount ?? "");
      setTax(note?.tax_amount ?? prefill?.tax_amount ?? "");
      setDate(note?.note_date ?? prefill?.note_date ?? today);
      setReason(note?.reason ?? prefill?.reason ?? "");
      setTouched(false);
      setError(null);
      setSourced([]);
    }
  }
  const balance = balanceOf(invoice);
  const body = { kind, amount, tax_amount: tax || null, note_date: date, reason };
  const p = !balance
    ? null
    : note
      ? noteUpdateProblem({ currency: invoice.currency, balance }, note, { amount, tax_amount: tax || null, note_date: date, reason })
      : noteProblem({ status: invoice.status, currency: invoice.currency, balance }, body);
  // Editing: take the note's current amount out first, so the preview shows it at the new amount.
  const base = balance && note ? (kind === "credit" ? { ...balance, credited: D.sub(balance.credited, note.amount) } : { ...balance, debited: D.sub(balance.debited, note.amount) }) : balance;
  const preview = base && amount && D.isDecimal(amount) ? notePreview(base, kind, amount, invoice.currency) : null;
  const fieldErr = (f: string) => (touched && p?.field === f ? (ruleText(p) ?? undefined) : undefined);
  const busy = create.isPending || update.isPending;

  // The source and review dialogs render beside this dialog, not inside it: a dialog nested in a dialog closes its parent.
  // The button follows the kinds list (the role's draft permission), not this form's saving permission.
  const draft = useFormDraft({
    kind: "credit_note",
    subject: { type: "invoice", id: invoice.id },
    outcome,
    only: (path) => NOTE_DRAFT_PATHS.includes(path),
    current: () => ({ kind, ...(amount ? { amount } : {}), ...(tax ? { tax_amount: tax } : {}), ...(reason.trim() ? { reason } : {}), ...(date && date !== today ? { note_date: date } : {}) }),
    apply: (picked) => {
      const applied = picked.filter((f) => NOTE_DRAFT_PATHS.includes(f.path));
      for (const f of applied) {
        if (f.path === "amount") setAmount(f.value);
        else if (f.path === "tax_amount") setTax(f.value);
        else if (f.path === "reason") setReason(f.value);
        else setDate(f.value);
      }
      setSourced((prev) => [...prev.filter((p) => !applied.some((f) => f.path === p)), ...applied.filter((f) => f.from_source && (f.path === "amount" || f.path === "tax_amount")).map((f) => f.path as "amount" | "tax_amount")]);
      return applied;
    },
  });
  const close = () => {
    outcome.discarded();
    onClose();
  };
  const fromSource = (field: "amount" | "tax_amount") => (sourced.includes(field) ? <span className="text-warn-ink">{ui("ai.draft.fromSourceNote")}</span> : undefined);

  async function submit() {
    setTouched(true);
    if (p) return;
    setError(null);
    try {
      if (note) await update.mutateAsync({ noteId: note.id, version: note.version, body: { amount, tax_amount: tax || null, note_date: date, reason } });
      else await create.mutateAsync(body);
      outcome.saved(body);
      if (!note) onSaved?.(body); // draft with AI part 2
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <>
    <Dialog
      open={open}
      onClose={close}
      size="md"
      dismissible={!busy}
      title={note ? t("note.editTitle", { ref: note.ref }) : t("note.title", { kind })}
      description={t("note.description", { invoice: invoice.ref ?? "" })}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={busy}>
            {note ? t("note.save") : t("note.issueKind", { kind })}
          </Button>
        </>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {!note && draft.available && (
          <Button variant="ai" className="max-md:min-h-11 max-md:w-full md:self-start" onClick={draft.open} loading={draft.pending}>
            {ui("ai.draft.button")}
          </Button>
        )}
        {!note && (
          <Segmented
            label={t("note.kindLabel")}
            value={kind}
            onChange={setKind}
            items={[
              { key: "credit", label: t("note.credit") },
              { key: "debit", label: t("note.debit") },
            ]}
          />
        )}
        <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
          <MoneyInput label={t("note.amount")} required currencyLocked value={{ amount, currency: invoice.currency }} onChange={(m) => { setAmount(m.amount); setSourced((s) => s.filter((x) => x !== "amount")); }} error={fieldErr("amount")} hint={fromSource("amount")} />
          <MoneyInput label={t("note.tax")} optional currencyLocked value={{ amount: tax, currency: invoice.currency }} onChange={(m) => { setTax(m.amount); setSourced((s) => s.filter((x) => x !== "tax_amount")); }} error={fieldErr("tax_amount")} hint={fromSource("tax_amount") ?? t("note.taxHint")} />
        </div>
        <DateInput label={t("note.date")} value={date} onChange={setDate} />
        <Textarea label={t("note.reason")} required value={reason} onChange={setReason} maxLength={500} error={fieldErr("reason")} placeholder={kind === "credit" ? t("note.reasonCreditPlaceholder") : t("note.reasonDebitPlaceholder")} />
        {preview && (
          <div className="grid grid-cols-2 gap-3 rounded-card border border-line-soft bg-subtle/60 p-3" aria-live="polite">
            <div className="flex flex-col gap-0.5">
              <span className="text-[12px] text-ink-4">{t("note.adjustedAfter")}</span>
              <Amount amount={preview.adjusted} currency={invoice.currency} className="font-semibold" />
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-[12px] text-ink-4">{t("note.outstandingAfter")}</span>
              <Amount amount={preview.outstanding} currency={invoice.currency} className="font-semibold" />
            </div>
          </div>
        )}
        {touched && p && !p.field && <Callout tone="block">{ruleText(p)}</Callout>}
        {error && <Callout tone="block">{error}</Callout>}
      </form>
    </Dialog>
    {draft.element}
    </>
  );
}

export function CancelNoteDialog({ invoice, note, open, onClose }: { invoice: InvoiceDetail; note: InvoiceNote; open: boolean; onClose: () => void }) {
  const t = useMoneyT();
  const ruleText = useRuleText();
  const errorText = useErrorText();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const update = useUpdateInvoiceNote(invoice.id);
  const balance = balanceOf(invoice);
  const p = balance ? noteUpdateProblem({ currency: invoice.currency, balance }, note, { status: "cancelled", cancel_reason: reason }) : null;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={t("note.cancelTitle", { ref: note.ref })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.keep")}
          </Button>
          <Button
            variant="dangerSolid"
            loading={update.isPending}
            disabled={!reason.trim() || !!p}
            onClick={async () => {
              try {
                await update.mutateAsync({ noteId: note.id, version: note.version, body: { status: "cancelled", cancel_reason: reason.trim() } });
                onClose();
              } catch (e) {
                setError(errorText(e));
              }
            }}
          >
            {t("note.cancel")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="m-0 text-[13px] text-ink-3">{t("note.cancelBody", { kind: note.kind })}</p>
        <Textarea label={t("note.cancelReason")} required value={reason} onChange={setReason} maxLength={300} />
        {p && <Callout tone="block">{ruleText(p)}</Callout>}
        {error && <Callout tone="block">{error}</Callout>}
      </div>
    </Dialog>
  );
}
