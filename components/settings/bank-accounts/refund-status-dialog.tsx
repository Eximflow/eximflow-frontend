"use client";

// SET-04 (#366): record what you saw on the refund authority's portal for one bank account.
import { useRef, useState } from "react";
import { Button, Callout, DateInput, Dialog, Segmented, Textarea, useToast } from "@/components/ui";
import type { BankAccount } from "@/lib/api/bank-accounts/logic";
import { refundErrorField, REFUND_STATUSES, type RefundAccountRule, type RefundAccountStatus } from "@/lib/api/bank-accounts/refund";
import { useSetRefundStatus } from "@/lib/api/bank-accounts/hooks";
import { isApiError } from "@/lib/api/core/errors";
import { dayKey } from "@/lib/dates";
import { useErrorText } from "@/lib/i18n/errors";
import { useSettingsT } from "../kit";

const NOTE_MAX = 500;

export function RefundStatusDialog({ account, rule, onClose }: { account: BankAccount; rule: RefundAccountRule; onClose: () => void }) {
  const { t, tx } = useSettingsT();
  const errorText = useErrorText();
  const toast = useToast();
  const save = useSetRefundStatus();
  const [today] = useState(() => dayKey(Date.now()));
  const [status, setStatus] = useState<RefundAccountStatus>(account.refund_account_status);
  const dateRef = useRef<HTMLDivElement>(null);
  const [dateTouched, setDateTouched] = useState(false);
  const [checkedOn, setCheckedOn] = useState<string | null>(account.refund_account_checked_on ?? today);
  const [note, setNote] = useState(account.refund_account_note ?? "");
  const [errors, setErrors] = useState<{ status?: string; checked_on?: string; form?: string }>({});
  const checked = status !== "none";

  async function submit() {
    setErrors({});
    if (checked && checkedOn && checkedOn > today) {
      dateRef.current?.querySelector("input")?.focus(); // the field already says why; take the person there
      return;
    }
    // Today is the default only for a status that is new; an untouched save sends what is stored, so it changes nothing.
    const sent = !checked ? null : dateTouched ? checkedOn : status !== account.refund_account_status ? today : (account.refund_account_checked_on ?? null);
    try {
      await save.mutateAsync({ account, body: { status, checked_on: sent, note: checked && note.trim() ? note.trim() : null } });
      toast(t("bank.refund.saved", { name: account.label }), { tone: "ok" });
      onClose();
    } catch (e) {
      if (isApiError(e, "precondition_failed")) return setErrors({ form: t("bank.refund.changed") });
      const field = isApiError(e) ? refundErrorField(e.code) : null;
      if (field) setErrors({ [field]: errorText(e) });
      else setErrors({ form: errorText(e) });
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      dismissible={!save.isPending}
      title={t("bank.refund.title", { name: account.label })}
      description={rule.label}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} className="max-md:min-h-11">
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={save.isPending} className="max-md:min-h-11">
            {t("bank.refund.save")}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), void submit())}>
        {errors.form && <Callout tone="block">{errors.form}</Callout>}
        <div className="flex flex-col gap-1.5">
          <span className="text-[12.5px] font-medium text-ink-2">{t("bank.refund.status")}</span>
          <Segmented<RefundAccountStatus> label={t("bank.refund.status")} value={status} onChange={setStatus} items={REFUND_STATUSES.map((s) => ({ key: s, label: tx(`bank.refund.option.${s}`) }))} className="w-full" />
          {errors.status && (
            <p role="alert" className="m-0 text-[12.5px] text-block-ink">
              {errors.status}
            </p>
          )}
        </div>
        {checked && (
          <>
            <div ref={dateRef}>
              <DateInput label={t("bank.refund.checkedOn")} value={checkedOn} onChange={(v) => (setDateTouched(true), setCheckedOn(v))} max={today} error={errors.checked_on} />
            </div>
            <Textarea label={t("bank.refund.note")} optional value={note} onChange={setNote} maxLength={NOTE_MAX} hint={t("bank.refund.noteHint")} />
          </>
        )}
        <div className="flex flex-col gap-1.5 rounded-card border border-line-soft bg-subtle/50 p-3 text-[12.5px] text-ink-3">
          <p className="m-0">
            <span className="font-medium text-ink-2">{t("bank.refund.whereToCheck")}</span> {rule.where_to_check}
          </p>
          {rule.sources.length > 0 && (
            <div>
              <span className="font-medium text-ink-2">{t("bank.refund.sources")}</span>
              <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
                {rule.sources.map((s) => (
                  <li key={s} className="min-w-0 break-words">
                    {/^https?:\/\//.test(s) ? (
                      <a href={s} target="_blank" rel="noreferrer noopener" className="hit-y text-action hover:underline">
                        {s}
                      </a>
                    ) : (
                      s
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!rule.verified && <p className="m-0 text-warn-ink">{t("bank.refund.unverified")}</p>}
        </div>
      </form>
    </Dialog>
  );
}
