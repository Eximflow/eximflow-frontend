"use client";

// PO-04 Record acknowledgement · PO-05 Record advance to supplier · issue confirmation
import { useRef, useState } from "react";
import { DraftWithAiButton } from "@/components/ai";
import { Button, Callout, DateInput, Dialog, NumberInput, Segmented, Select, TextInput, Textarea, useToast } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { advanceIssue, advancesTotal, issueWarnings, minorUnits, type OutgoingPayment, type PurchaseOrderDetail } from "@/lib/api/purchasing";
import { useAcknowledgePurchaseOrder, useCreateSupplierPayment, useRecordSupplierPayment, useUpdateSupplierPayment } from "@/lib/api/purchasing/hooks";
import { useApiErrorText, useApiFieldErrors, useIssueText, useLooseT, useToday } from "@/components/products/shared";
import { useMissingText } from "./po-lines";
import "@/components/products/ai-fixtures";

export function AcknowledgeDialog({ po, onClose }: { po: PurchaseOrderDetail; onClose: () => void }) {
  const t = useT("purchasing");
  const today = useToday();
  const errorText = useApiErrorText("purchasing");
  const toast = useToast();
  const ack = useAcknowledgePurchaseOrder(po.id);
  const [on, setOn] = useState(po.acknowledged_on ?? today);
  const [cargo, setCargo] = useState(po.cargo_ready_date ?? "");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const future = on > today;
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("ack.title", { ref: po.ref })}
      description={t("ack.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={ack.isPending}
            disabled={!on || future}
            onClick={async () => {
              setError(null);
              try {
                await ack.mutateAsync({ body: { acknowledged_on: on, cargo_ready_date: cargo || null, ...(note.trim() ? { notes: [po.notes, note.trim()].filter(Boolean).join("\n") } : {}) }, version: po.version });
                toast(t("ack.done", { ref: po.ref }), { tone: "ok" });
                onClose();
              } catch (err) {
                setError(errorText(err));
              }
            }}
          >
            {po.status === "issued" ? t("ack.confirmMove") : t("ack.confirm")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        <div className="flex justify-end">
          <DraftWithAiButton
            formKind="purchase_order_acknowledgement"
            feature="document_reading"
            size="sm"
            label={t("ack.readWithAi")}
            subject={{ type: "purchase_order", id: po.id }}
            current={{ acknowledged_on: on, cargo_ready_date: cargo }}
            onApply={(v) => {
              if (v.acknowledged_on) setOn(v.acknowledged_on);
              if (v.cargo_ready_date) setCargo(v.cargo_ready_date);
            }}
          />
        </div>
        <DateInput label={t("ack.confirmedOn")} required value={on} onChange={(v) => setOn(v ?? today)} error={future ? t("ack.notFuture") : undefined} />
        <DateInput label={t("ack.cargoReady")} value={cargo} onChange={(v) => setCargo(v ?? "")} hint={t("ack.cargoHint")} optional />
        <Textarea label={t("ack.note")} value={note} onChange={setNote} maxLength={500} optional />
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

/** Issue a draft: shows what the API allows but the document would miss (prices, cargo-ready date). */
export function IssueDialog({ po, busy, onConfirm, onClose }: { po: PurchaseOrderDetail; busy: boolean; onConfirm: () => void; onClose: () => void }) {
  const t = useT("purchasing");
  const missingText = useMissingText();
  const warnings = issueWarnings(po);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("issue.title", { ref: po.ref })}
      description={t("issue.description", { supplier: po.supplier_name ?? "" })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" loading={busy} onClick={onConfirm}>
            {warnings.length ? t("issue.confirmAnyway") : t("issue.confirm")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4">
        {warnings.length === 0 ? (
          <p className="m-0 text-[13.5px] text-ink-2">{t("issue.ready")}</p>
        ) : (
          warnings.map((w) => (
            <Callout key={w.code} tone="warn">
              {w.code === "pricing_incomplete" ? t("issue.pricing", { missing: missingText(po.pricing_missing) }) : t("issue.noCargo")}
            </Callout>
          ))
        )}
        <p className="m-0 text-[12.5px] text-ink-4">{t("issue.after")}</p>
      </div>
    </Dialog>
  );
}

const METHODS = [
  ["bank_transfer", "methodBankTransfer"],
  ["cheque", "methodCheque"],
  ["card", "methodCard"],
  ["cash", "methodCash"],
  ["other", "methodOther"],
] as const;

/** PO-05: record an advance or payment made from the person's own bank. "Save draft" or "Record payment"; a draft opens again to edit. */
export function AdvanceDialog({ po, payments, payment, onClose }: { po: PurchaseOrderDetail; payments: OutgoingPayment[]; payment?: OutgoingPayment | null; onClose: () => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const issueText = useIssueText("purchasing");
  const errorText = useApiErrorText("purchasing");
  const fieldErrorsOf = useApiFieldErrors("purchasing");
  const toast = useToast();
  const today = useToday();
  const create = useCreateSupplierPayment(po.id);
  const update = useUpdateSupplierPayment(po.id);
  const record = useRecordSupplierPayment(po.id);
  // The latest saved version: a draft saved and then failing to record must retry with the new If-Match, not the stale one.
  const version = useRef(payment?.version ?? 0);
  const [kind, setKind] = useState<OutgoingPayment["kind"]>(payment?.kind ?? "advance");
  const [amount, setAmount] = useState(payment?.amount ?? "");
  const [paidOn, setPaidOn] = useState(payment?.payment_date ?? today);
  const [method, setMethod] = useState<OutgoingPayment["method"]>(payment?.method ?? "bank_transfer");
  const [reference, setReference] = useState(payment?.bank_reference ?? "");
  const [notes, setNotes] = useState(payment?.notes ?? "");
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const counted = advancesTotal(payments.filter((p) => p.id !== payment?.id), po.currency);
  const issue = advanceIssue({ amount, currency: po.currency }, po, counted);
  const future = paidOn > today;
  const errs: Record<string, string> = { ...(issue ? { [issue.field ?? "amount"]: issueText(issue) } : {}), ...server };
  const show = (k: string) => (submitted || (k === "amount" && amount) ? errs[k] : undefined);
  const busy = create.isPending || update.isPending || record.isPending;

  const submit = async (recordNow: boolean) => {
    setSubmitted(true);
    setError(null);
    setServer({});
    if (issue || !paidOn || (recordNow && future)) return;
    if (!po.supplier_id) return setError(t("errors.supplier_not_found"));
    const fields = { kind, amount, currency: po.currency, payment_date: paidOn, method, bank_reference: reference.trim() || null, notes: notes.trim() || null };
    try {
      let saved: OutgoingPayment;
      if (payment) {
        saved = await update.mutateAsync({ id: payment.id, body: fields, version: version.current });
        version.current = saved.version;
        if (recordNow) saved = await record.mutateAsync({ id: payment.id, version: version.current });
      } else {
        saved = await create.mutateAsync({ ...fields, payee_party_id: po.supplier_id, record: recordNow });
      }
      toast(recordNow ? t("advance.recorded", { ref: saved.ref }) : payment ? t("advance.updated", { ref: saved.ref }) : t("advance.saved", { ref: saved.ref }), { tone: "ok" });
      onClose();
    } catch (err) {
      const f = fieldErrorsOf(err);
      setServer(f);
      if (!Object.keys(f).length) setError(errorText(err));
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={payment ? t("advance.editTitle", { ref: payment.ref }) : t("advance.title", { ref: po.ref })}
      description={t("advance.description", { paid: counted, total: po.total_amount ?? "—", currency: po.currency })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => submit(false)}>
            {t("advance.saveDraft")}
          </Button>
          <Button variant="primary" loading={busy} onClick={() => submit(true)}>
            {t("advance.record")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        <p className="m-0 text-[12.5px] text-ink-3">{t("advance.hint")}</p>
        <Segmented
          label={t("advance.kind")}
          value={kind}
          onChange={setKind}
          items={[
            { key: "advance", label: t("advance.kindAdvance") },
            { key: "payment", label: t("advance.kindPayment") },
          ]}
        />
        <NumberInput label={t("advance.amount", { currency: po.currency })} required value={amount} onChange={setAmount} scale={minorUnits(po.currency) ?? 2} min="0" error={show("amount")} suffix={<span className="text-[12px] text-ink-4">{po.currency}</span>} autoFocus />
        <div className="grid gap-3 sm:grid-cols-2">
          <DateInput label={t("advance.paidOn")} required value={paidOn} onChange={(v) => setPaidOn(v ?? "")} error={submitted && future ? issueText({ code: "paid_on_future" }) : show("payment_date")} />
          <Select label={t("advance.method")} value={method} onChange={(v) => setMethod(v as OutgoingPayment["method"])} options={METHODS.map(([value, key]) => ({ value, label: lt(`advance.${key}`) }))} />
        </div>
        <TextInput label={t("advance.reference")} mono value={reference} onChange={setReference} error={show("bank_reference")} placeholder={t("advance.referencePlaceholder")} optional />
        <Textarea label={t("advance.notes")} value={notes} onChange={setNotes} maxLength={500} optional />
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
