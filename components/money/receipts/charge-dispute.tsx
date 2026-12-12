"use client";

// RCP-01 › receipt › Bank charge dispute: the bank's answer (refunded with an amount, or declined). Answers can't be
// edited: withdraw one (If-Match) and record a new one. Money at risk reads the live answer on the server.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorPanel, formatAbsolute } from "@/components/patterns";
import { Button, Callout, ConfirmDialog, DateInput, Dialog, DialogBody, Pill, Segmented, Skeleton, TextInput, Textarea, useToast } from "@/components/ui";
import { ApiError } from "@/lib/api/core/errors";
import * as D from "@/lib/api/payments/decimal";
import { disputeBody, disputeIssues, type DisputeField, type DisputeFormValues, type DisputeOutcome } from "@/lib/api/receipts/disputes";
import { disputeKeys, useArchiveChargeDispute, useChargeDisputes, useCreateChargeDispute } from "@/lib/api/receipts/dispute-hooks";
import type { BankChargeDispute } from "@/lib/api/receipts/disputes";
import type { PaymentDetail } from "@/lib/api/receipts";
import { useErrorText } from "@/lib/i18n/errors";
import { formatMoney } from "@/lib/format";
import { useMoneyAccess, useMoneyT, useWorkspaceDay } from "../shared";

type Tx = (key: string, values?: Record<string, string | number>) => string;

export function ChargeDisputeSection({ payment }: { payment: PaymentDetail }) {
  const t = useMoneyT();
  const { canRead, canWrite } = useMoneyAccess();
  const charges = payment.bank_charges === null || payment.bank_charges === undefined ? null : String(payment.bank_charges);
  const visible = canRead && charges !== null && D.isPositive(charges);
  const q = useChargeDisputes(payment.id, { enabled: visible });
  const archive = useArchiveChargeDispute(payment.id);
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const [recording, setRecording] = useState(false);
  const [withdrawing, setWithdrawing] = useState<BankChargeDispute | null>(null);
  if (!visible || charges === null) return null;

  const live = (q.data ?? []).find((d) => !d.archived_at) ?? null;
  const refetch = () => void qc.invalidateQueries({ queryKey: disputeKeys.list(payment.id) });

  return (
    <section aria-labelledby="rcpt-dispute" data-testid="charge-dispute">
      <h3 id="rcpt-dispute" className="eyebrow m-0 mb-2">
        {t("receipt.dispute.title")}
      </h3>
      {q.error ? (
        <ErrorPanel error={q.error} onRetry={() => q.refetch()} compact />
      ) : q.isPending ? (
        <Skeleton className="h-12 w-full" />
      ) : live ? (
        <div className="flex flex-col gap-2 rounded-card border border-line-soft p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Pill tone={live.outcome === "refunded" ? "ok" : "block"}>
              {live.outcome === "refunded"
                ? t("receipt.dispute.refunded", { amount: formatMoney({ amount: live.refunded_amount ?? "0", currency: live.currency }, { display: "code" }), date: formatAbsolute(live.answered_on, false) })
                : t("receipt.dispute.declined", { date: formatAbsolute(live.answered_on, false) })}
            </Pill>
            {canWrite && (
              <Button size="sm" variant="ghost" className="max-md:min-h-11" onClick={() => setWithdrawing(live)}>
                {t("receipt.dispute.withdraw")}
              </Button>
            )}
          </div>
          {live.bank_reference && (
            <p className="m-0 text-[12.5px] text-ink-3">
              {t("receipt.dispute.referenceLine", { reference: live.bank_reference })}
            </p>
          )}
          {live.notes && <p className="m-0 text-[12.5px] text-ink-3">{live.notes}</p>}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="m-0 text-[13px] text-ink-4">{t("receipt.dispute.empty")}</p>
          {canWrite && (
            <Button size="sm" className="max-md:min-h-11" onClick={() => setRecording(true)}>
              {t("receipt.dispute.record")}
            </Button>
          )}
        </div>
      )}
      {recording && <RecordAnswerDialog payment={payment} charges={charges} onClose={() => setRecording(false)} onStale={refetch} />}
      <ConfirmDialog
        open={!!withdrawing}
        onClose={() => setWithdrawing(null)}
        tone="danger"
        title={t("receipt.dispute.withdrawTitle")}
        confirmLabel={t("receipt.dispute.withdrawConfirm")}
        busy={archive.isPending}
        onConfirm={async () => {
          const d = withdrawing!;
          setWithdrawing(null);
          try {
            await archive.mutateAsync(d);
            toast(t("receipt.dispute.withdrawn"), { tone: "ok" });
          } catch (e) {
            refetch();
            if (!(e instanceof ApiError && e.code === "already_archived")) toast(errorText(e), { tone: "block" });
          }
        }}
      >
        {t("receipt.dispute.withdrawBody")}
      </ConfirmDialog>
    </section>
  );
}

function RecordAnswerDialog({ payment, charges, onClose, onStale }: { payment: PaymentDetail; charges: string; onClose: () => void; onStale: () => void }) {
  const t = useMoneyT();
  const tx = t as unknown as Tx;
  const { today } = useWorkspaceDay();
  const create = useCreateChargeDispute(payment.id);
  const toast = useToast();
  const errorText = useErrorText();
  const [v, setV] = useState<DisputeFormValues>({ outcome: "refunded", refunded_amount: "", answered_on: null, bank_reference: "", notes: "" });
  const [touched, setTouched] = useState(false);
  const [server, setServer] = useState<Partial<Record<DisputeField, string>>>({});
  const [callout, setCallout] = useState<string | null>(null);
  const cap = formatMoney({ amount: charges, currency: payment.currency }, { display: "code" });
  const issues = disputeIssues(v, { charges, currency: payment.currency, today });
  const set = (patch: Partial<DisputeFormValues>) => {
    setV((x) => ({ ...x, ...patch }));
    setServer({});
    setCallout(null);
  };
  const err = (field: DisputeField): string | undefined => {
    if (server[field]) return server[field];
    const i = touched ? issues.find((x) => x.field === field) : undefined;
    return i ? tx(`receipt.dispute.issue.${i.key}`, { charges: cap, currency: payment.currency }) : undefined;
  };

  async function submit() {
    setTouched(true);
    if (issues.length) return;
    try {
      await create.mutateAsync(disputeBody(v));
      toast(t("receipt.dispute.recorded"), { tone: "ok" });
      onClose();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      if (code === "refund_above_charges" || code === "amount_precision") setServer({ refunded_amount: errorText(e) });
      else if (code === "dispute_exists") {
        setCallout(t("receipt.dispute.exists"));
        onStale();
      } else setCallout(errorText(e));
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={t("receipt.dispute.dialogTitle")}
      description={t("receipt.dispute.dialogBody")}
      footer={
        <div className="flex w-full items-center justify-end gap-2 max-md:flex-col-reverse max-md:items-stretch">
          <Button variant="ghost" className="max-md:min-h-11" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" className="max-md:min-h-11" loading={create.isPending} onClick={() => void submit()}>
            {t("receipt.dispute.submit")}
          </Button>
        </div>
      }
    >
      <DialogBody>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {callout && <Callout tone="block">{callout}</Callout>}
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink-2">{t("receipt.dispute.outcome")}</span>
            <Segmented<DisputeOutcome>
              label={t("receipt.dispute.outcome")}
              value={v.outcome}
              onChange={(outcome) => set({ outcome })}
              items={[
                { key: "refunded", label: t("receipt.dispute.optionRefunded") },
                { key: "declined", label: t("receipt.dispute.optionDeclined") },
              ]}
            />
          </div>
          {v.outcome === "refunded" && (
            <TextInput
              label={t("receipt.dispute.amount", { currency: payment.currency })}
              required
              mono
              inputMode="decimal"
              value={v.refunded_amount}
              onChange={(x) => set({ refunded_amount: x })}
              hint={t("receipt.dispute.upTo", { amount: cap })}
              error={err("refunded_amount")}
            />
          )}
          <DateInput label={t("receipt.dispute.answeredOn")} required value={v.answered_on} onChange={(x) => set({ answered_on: x })} max={today} error={err("answered_on")} />
          <TextInput label={t("receipt.dispute.reference")} optional mono value={v.bank_reference} onChange={(x) => set({ bank_reference: x })} maxLength={120} error={err("bank_reference")} />
          <Textarea label={t("receipt.dispute.notes")} optional value={v.notes} onChange={(x) => set({ notes: x })} maxLength={500} error={err("notes")} />
        </form>
      </DialogBody>
    </Dialog>
  );
}
