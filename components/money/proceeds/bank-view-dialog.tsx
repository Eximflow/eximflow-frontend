"use client";

// #488 "Record the bank's view": what the bank shows (open or closed), the day it was checked and a note. The first answer is
// saved without If-Match; a new answer carries the recorded version. There is no delete: earlier answers stay in the history.
import { useState } from "react";
import { ErrorPanel } from "@/components/patterns";
import { Button, Callout, DateInput, Segmented, Skeleton, Textarea, useToast } from "@/components/ui";
import { ApiError } from "@/lib/api/core/errors";
import type { BankProceedsStatus, ProceedsBankConfirmation } from "@/lib/api/proceeds/api";
import { useBankConfirmation, usePutBankConfirmation } from "@/lib/api/proceeds/hooks";
import { useErrorText } from "@/lib/i18n/errors";
import { Dialog, useProceedsT, useWorkspaceDay } from "../shared";

export interface BankViewTarget {
  declaration_id: string;
  shipping_bill_number: string;
  bank_confirmation?: ProceedsBankConfirmation | null;
}

export function BankViewDialog({ target, onClose }: { target: BankViewTarget | null; onClose: () => void }) {
  return target ? <Inner key={target.declaration_id} target={target} onClose={onClose} /> : null;
}

function Inner({ target, onClose }: { target: BankViewTarget; onClose: () => void }) {
  const t = useProceedsT();
  const toast = useToast();
  const errorText = useErrorText();
  const { today } = useWorkspaceDay();
  const id = target.declaration_id;
  // A recorded answer is read again so the version sent as If-Match is the latest one.
  const known = target.bank_confirmation ?? null;
  const latest = useBankConfirmation(id, { enabled: !!known });
  const put = usePutBankConfirmation();
  const current = latest.data ?? (known && !latest.isPending ? known : null);
  const [seeded, setSeeded] = useState<string | null>(null);
  const [status, setStatus] = useState<BankProceedsStatus>("open");
  const [date, setDate] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);

  const ready = !known || !latest.isPending;
  const seedKey = ready ? (current ? `${current.version}` : "new") : null;
  if (seedKey && seedKey !== seeded) {
    setSeeded(seedKey);
    setStatus(current?.bank_status ?? "open");
    setDate(current?.confirmed_on ?? today);
    setNote(current?.note ?? "");
  }
  const future = !!date && date > today;
  const dateProblem = touched && (!date ? t("countdown.bankView.dateRequired") : future ? t("countdown.bankView.futureDate") : undefined);

  async function submit() {
    setTouched(true);
    setError(null);
    setDateError(null);
    if (!date || future) return;
    try {
      await put.mutateAsync({ id, version: current?.version, body: { bank_status: status, confirmed_on: date, note: note.trim() || null } });
      toast(t("countdown.bankView.saved", { number: target.shipping_bill_number }), { tone: "ok" });
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 404 && e.code === "shipping_bill_not_found") {
        toast(t("countdown.unavailable"), { tone: "warn" });
        onClose();
      } else if (e instanceof ApiError && e.status === 422 && e.code === "bank_confirmation_date") {
        setDateError(t("countdown.bankView.futureDate"));
      } else if (e instanceof ApiError && (e.status === 412 || e.status === 428)) {
        // Someone saved first (412, or 428 when the first answer was recorded meanwhile): show the latest and ask for another look.
        await latest.refetch();
        setSeeded(null);
        setError(t("countdown.bankView.changed"));
      } else {
        setError(errorText(e));
      }
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={t("countdown.bankView.record")}
      description={t("countdown.bankView.description", { number: target.shipping_bill_number })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={put.isPending} disabled={!ready}>
            {t("countdown.bankView.save")}
          </Button>
        </>
      }
    >
      {latest.error && known ? (
        <ErrorPanel error={latest.error} onRetry={() => latest.refetch()} compact />
      ) : !ready ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <form noValidate className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), void submit())}>
          <Segmented
            label={t("countdown.bankView.statusLabel")}
            value={status}
            onChange={setStatus}
            className="max-md:w-full"
            items={[
              { key: "open", label: t("countdown.bankView.statusOpen") },
              { key: "closed", label: t("countdown.bankView.statusClosed") },
            ]}
          />
          <DateInput label={t("countdown.bankView.checkedOn")} required value={date} onChange={setDate} max={today} error={dateError ?? dateProblem} />
          <Textarea label={t("countdown.bankView.note")} optional value={note} onChange={setNote} maxLength={500} />
          <p className="m-0 text-[12px] text-ink-3">{t("countdown.bankView.history")}</p>
          {error && <Callout tone="warn">{error}</Callout>}
        </form>
      )}
    </Dialog>
  );
}
