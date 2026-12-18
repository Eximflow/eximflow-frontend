"use client";

// RCP-02 Record receipt — money received, as the bank reported it. AI twin: a bank advice email pre-fills it.
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { AiLabel, Confidence } from "@/components/ai";
import { Button, Callout, Combobox, DateInput, MoneyInput, Select, Switch, TextInput, useToast } from "@/components/ui";
import { isApiError } from "@/lib/api/core/errors";
import { useAiFeature } from "@/lib/api/me";
import { useBankAccounts, useCustomers } from "@/lib/api/payments";
import * as D from "@/lib/api/payments/decimal";
import { receiptProblem, suggestConverted, usePaymentAdvice, useRecordReceipt, useUndoAllocation, type PaymentCreate, type PaymentDetail } from "@/lib/api/receipts";
import { useErrorText } from "@/lib/i18n/errors";
import { formatMoney } from "@/lib/format";
import { Drawer, useHomePack, useMoneyT, useRuleText, useWorkspaceDay } from "../shared";

interface Draft {
  value_date: string | null;
  bank_account_id: string;
  payer_party_id: string;
  remitter_text: string;
  amount: string;
  currency: string;
  bank_charges: string;
  converted: boolean;
  converted_amount: string;
  converted_currency: string;
  fx_rate: string;
  fx_rate_date: string | null;
  bank_reference: string;
}

const blank = (today: string, currency: string): Draft => ({
  value_date: today,
  bank_account_id: "",
  payer_party_id: "",
  remitter_text: "",
  amount: "",
  currency,
  bank_charges: "",
  converted: false,
  converted_amount: "",
  converted_currency: "",
  fx_rate: "",
  fx_rate_date: today,
  bank_reference: "",
});

export function toPaymentBody(d: Draft, source: PaymentCreate["source"] = "manual", sourceDocumentId?: string | null, customers: readonly { id: string; name: string }[] = []): PaymentCreate {
  return {
    value_date: d.value_date ?? "",
    bank_account_id: d.bank_account_id || null,
    payer_party_id: d.payer_party_id || null,
    payer_name: customers.find((customer) => customer.id === d.payer_party_id)?.name ?? null,
    remitter_text: d.remitter_text.trim() || null,
    amount: d.amount,
    currency: d.currency,
    bank_charges: d.bank_charges ? d.bank_charges : null,
    converted_amount: d.converted ? d.converted_amount || null : null,
    converted_currency: d.converted ? d.converted_currency || null : null,
    fx_rate: d.converted ? d.fx_rate || null : null,
    fx_rate_date: d.converted ? d.fx_rate_date || null : null,
    bank_reference: d.bank_reference.trim() || null,
    source,
    source_document_id: sourceDocumentId ?? null,
  };
}

interface ReceiptDrawerProps {
  open: boolean;
  onClose: () => void;
  onRecorded?: (p: PaymentDetail) => void;
  /** Bank advice email to read with AI (feature `smart_inbox`). */
  adviceMessageId?: string | null;
  defaults?: Partial<Draft>;
}

export function RecordReceiptDrawer(props: ReceiptDrawerProps) {
  const ai = useAiFeature("smart_inbox");
  const key = props.adviceMessageId ? `advice:${props.adviceMessageId}:${ai.enabled}` : "manual";
  return <ReceiptForm key={key} {...props} aiEnabled={ai.enabled} />;
}

function ReceiptForm({
  open, onClose, onRecorded, adviceMessageId, defaults, aiEnabled,
}: ReceiptDrawerProps & { aiEnabled: boolean }) {
  const t = useMoneyT();
  const { today, baseCurrency } = useWorkspaceDay();
  const [draft, setDraft] = useState<Draft>(() => ({ ...blank(today, "USD"), ...defaults }));
  const [touched, setTouched] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [wasOpen, setWasOpen] = useState(open);
  const [appliedAdvice, setAppliedAdvice] = useState<string | null>(null);
  const customers = useCustomers();
  const accounts = useBankAccounts();
  const pack = useHomePack();
  const record = useRecordReceipt();
  const undo = useUndoAllocation();
  const toast = useToast();
  const router = useRouter();
  const errorText = useErrorText();
  const ruleText = useRuleText();
  const advice = usePaymentAdvice(adviceMessageId, aiEnabled && open);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDraft({ ...blank(today, "USD"), ...defaults });
      setTouched(false);
      setServerError(null);
      setFieldErrors({});
      setAppliedAdvice(null);
    }
  }

  // Pre-fill once from the AI reading of the bank advice; the person checks and saves.
  const reading = open && aiEnabled && adviceMessageId && !advice.isError && advice.data?.message_id === adviceMessageId ? advice.data : null;
  const suggestion = reading?.is_payment_advice ? reading : null;
  if (suggestion?.payment && appliedAdvice !== suggestion.message_id) {
    setAppliedAdvice(suggestion.message_id);
    const p = suggestion.payment;
    setDraft((d) => ({
      ...d,
      amount: String(p.amount),
      bank_charges: p.bank_charges == null ? "" : String(p.bank_charges),
      currency: p.currency,
      value_date: p.value_date ?? d.value_date,
      bank_reference: p.bank_reference ?? "",
      payer_party_id: p.payer_party_id ?? "",
      remitter_text: p.remitter_text ?? "",
    }));
  }
  const evidence = (field: string) => suggestion?.evidence.find((e) => e.field === field && e.found)?.quote ?? null;

  const set = (patch: Partial<Draft>) => {
    setDraft((d) => {
      const next = { ...d, ...patch };
      // Propose the converted amount from amount × rate (rounded once); the person can correct it.
      const moved = (k: keyof Draft) => k in patch && patch[k] !== d[k];
      if (next.converted && !("converted_amount" in patch && moved("converted_amount")) && (moved("fx_rate") || moved("amount") || moved("converted_currency")) && next.converted_currency) {
        const c = suggestConverted(next.amount, next.fx_rate, next.converted_currency);
        if (c) next.converted_amount = c;
      }
      return next;
    });
    setServerError(null);
  };

  const body = toPaymentBody(draft, adviceMessageId ? "advice_email" : "manual", null, customers.data);
  const problem = draft.amount ? receiptProblem(body) : { key: "amount_not_positive" as const, field: "amount" };
  const err = (field: string) => fieldErrors[field] ?? (touched && problem?.field === field ? ruleText(problem) : null) ?? undefined;

  const accountOptions = useMemo(
    () => (accounts.data ?? []).map((a) => ({ value: a.id, label: a.name, hint: a.currency, disabled: a.currency !== draft.currency && a.currency !== draft.converted_currency })),
    [accounts.data, draft.currency, draft.converted_currency],
  );
  const payerOptions = useMemo(() => (customers.data ?? []).map((c) => ({ value: c.id, label: c.name, hint: c.country ?? undefined })), [customers.data]);

  async function submit() {
    setTouched(true);
    if (problem) return;
    try {
      const p = await record.mutateAsync(body);
      const auto = p.allocations.find((a) => a.method === "auto" && !a.reversed_at);
      onRecorded?.(p);
      onClose();
      if (auto) {
        toast(t("receipt.matchedForYouToast", { invoice: auto.invoice_ref ?? "" }), {
          tone: "ok",
          undo: () => undo.mutateAsync({ id: p.id, allocationId: auto.id, version: p.version, reason: t("receipt.undoAutoReason") }),
        });
      } else {
        toast(t("receipt.recorded"), {
          tone: "ok",
          action: pack.remittance ? { label: t("receipt.recordRemittance", { label: pack.remittance.short_name }), onClick: () => router.push(`/payments/realisation/irm?new=1&payment=${p.id}`) } : undefined,
        });
      }
      // ADR 0063: finance chooses allocations separately in the matching drawer.
    } catch (e) {
      if (isApiError(e, "validation")) setFieldErrors(e.fieldErrors ?? {});
      setServerError(errorText(e));
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="sm"
      title={t("receipt.record")}
      description={t("receipt.recordHint")}
      footer={
        <div className="flex w-full items-center justify-end gap-2 max-md:flex-col-reverse max-md:items-stretch">
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={record.isPending}>
            {draft.amount && D.isPositiveAmount(draft.amount) ? t("receipt.recordAmount", { amount: formatMoney({ amount: draft.amount, currency: draft.currency }, { display: "code" }) }) : t("receipt.record")}
          </Button>
        </div>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            void submit();
          }
        }}
      >
        {adviceMessageId && aiEnabled && advice.isError && <Callout tone="block">{errorText(advice.error)}</Callout>}
        {reading?.warnings.map((warning) => (
          <Callout key={warning.code} tone="warn">{warning.message}</Callout>
        ))}
        {suggestion?.payment && (
          <Callout tone="info" title={<AiLabel>{t("receipt.readFromAdvice")}</AiLabel>}>
            <span className="flex flex-wrap items-center gap-2">
              {suggestion.confidence && <Confidence value={Number(suggestion.confidence)} />}
              {!suggestion.warnings.some((warning) => warning.message === suggestion.next_step) && <span>{suggestion.next_step}</span>}
            </span>
          </Callout>
        )}
        {adviceMessageId && !aiEnabled && <Callout tone="info">{t("receipt.adviceAiOff")}</Callout>}
        {serverError && <Callout tone="block">{serverError}</Callout>}

        <MoneyInput
          label={t("receipt.amount")}
          required
          value={{ amount: draft.amount, currency: draft.currency }}
          onChange={(m) => set({ amount: m.amount, currency: m.currency })}
          error={err("amount") ?? err("currency")}
          hint={evidence("amount") ? t("receipt.evidence", { quote: evidence("amount")! }) : undefined}
        />
        <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
          <DateInput label={t("receipt.valueDate")} required value={draft.value_date} onChange={(v) => set({ value_date: v })} max={today} error={err("value_date")} />
          <Select
            label={t("receipt.bankAccount")}
            optional
            value={draft.bank_account_id}
            onChange={(v) => set({ bank_account_id: v })}
            options={accountOptions}
            placeholder={t("receipt.chooseAccount")}
            error={err("bank_account_id")}
          />
        </div>
        <Combobox
          label={t("receipt.payer")}
          optional
          value={draft.payer_party_id}
          onChange={(v) => set({ payer_party_id: v })}
          options={payerOptions}
          placeholder={t("receipt.payerPlaceholder")}
          clearable
          loading={customers.isLoading}
          hint={t("receipt.payerHint")}
        />
        <TextInput label={t("receipt.remitter")} optional value={draft.remitter_text} onChange={(v) => set({ remitter_text: v })} maxLength={240} />
        <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
          <TextInput
            label={t("receipt.bankReference")}
            optional
            mono
            value={draft.bank_reference}
            onChange={(v) => set({ bank_reference: v })}
            hint={evidence("bank_reference") ? t("receipt.evidence", { quote: evidence("bank_reference")! }) : t("receipt.bankReferenceHint")}
          />
          <MoneyInput
            label={t("receipt.bankCharges")}
            optional
            currencyLocked
            value={{ amount: draft.bank_charges, currency: draft.currency }}
            onChange={(m) => set({ bank_charges: m.amount })}
            error={err("bank_charges")}
          />
        </div>

        <div className="rounded-card border border-line-soft bg-subtle/60 p-3">
          <Switch
            checked={draft.converted}
            onChange={(on) => set({ converted: on, converted_currency: on ? draft.converted_currency || (baseCurrency !== draft.currency ? baseCurrency : "") : "" })}
            label={t("receipt.convertedSwitch")}
          />
          {draft.converted && (
            <div className="mt-3 grid grid-cols-2 gap-3 max-sm:grid-cols-1">
              <TextInput
                label={t("receipt.rate")}
                required
                mono
                inputMode="decimal"
                value={draft.fx_rate}
                onChange={(v) => set({ fx_rate: v.replace(/[^\d.]/g, "") })}
                hint={draft.converted_currency ? t("receipt.rateHint", { from: draft.currency, to: draft.converted_currency }) : undefined}
                error={err("fx_rate")}
              />
              <DateInput label={t("receipt.rateDate")} required value={draft.fx_rate_date} onChange={(v) => set({ fx_rate_date: v })} />
              <MoneyInput
                className="col-span-2 max-sm:col-span-1"
                label={t("receipt.converted")}
                required
                value={{ amount: draft.converted_amount, currency: draft.converted_currency || baseCurrency }}
                onChange={(m) => set({ converted_amount: m.amount, converted_currency: m.currency })}
                error={err("converted_amount") ?? err("converted_currency")}
                hint={t("receipt.convertedHint")}
              />
            </div>
          )}
        </div>
      </form>
    </Drawer>
  );
}
