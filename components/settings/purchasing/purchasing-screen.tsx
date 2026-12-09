"use client";

// SET-01 › Purchasing settings: matching tolerances, default match type, over-receipt and expiry alerts.
import { useState } from "react";
import { blankFields, formOf, MATCH_TYPES, updateOf, type MatchType, type PurchasingForm, type PurchasingSettings } from "@/lib/api/purchasing-settings";
import { usePurchasingSettings, useSavePurchasingSettings } from "@/lib/api/purchasing-settings/hooks";
import { isConflictError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { useT } from "@/lib/i18n";
import { Button, Callout, NumberInput, PercentInput, Segmented } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { Panel, QueryGate, ReadOnlyNote, SettingsPage, useHas } from "../kit";

export function PurchasingScreen() {
  const t = useT("purchasing-settings");
  const has = useHas();
  const q = usePurchasingSettings();
  return (
    <SettingsPage screen="SET-01" title={t("title")} description={t("intro")} width="narrow">
      {!has("settings:manage") && <ReadOnlyNote>{t("readOnly")}</ReadOnlyNote>}
      <QueryGate query={q} fields={6}>
        {() => <SettingsForm key={q.data!.version} settings={q.data!} canEdit={has("settings:manage")} onReload={() => void q.refetch()} />}
      </QueryGate>
    </SettingsPage>
  );
}

type Errors = Partial<Record<keyof PurchasingForm, string>>;

function SettingsForm({ settings, canEdit, onReload }: { settings: PurchasingSettings; canEdit: boolean; onReload: () => void }) {
  const t = useT("purchasing-settings");
  const tx = t as unknown as (key: string) => string;
  const toast = useToast();
  const errorText = useErrorText();
  const save = useSavePurchasingSettings();
  const [form, setForm] = useState<PurchasingForm>(() => formOf(settings));
  const [errors, setErrors] = useState<Errors>({});
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof PurchasingForm>(k: K, v: PurchasingForm[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const submit = async () => {
    setError(null);
    setConflict(false);
    const blanks = blankFields(form);
    if (blanks.length) {
      setErrors(Object.fromEntries(blanks.map((k) => [k, t("required")])));
      return;
    }
    try {
      await save.save(settings, updateOf(form));
      toast(t("saved"), { tone: "ok" });
    } catch (err) {
      if (isConflictError(err)) return setConflict(true);
      const fields = (err as { fieldErrors?: Record<string, string> }).fieldErrors ?? {};
      const mine = Object.fromEntries(Object.entries(fields).filter(([k]) => k in form)) as Errors;
      if (Object.keys(mine).length) setErrors(mine);
      // Anything the form can't show on a field still reaches the person.
      if (!Object.keys(mine).length || Object.keys(fields).some((k) => !(k in form))) setError(errorText(err));
    }
  };

  const K = { price: "price_tolerance_pct", quantity: "quantity_tolerance_pct", amount: "amount_tolerance_pct", overReceipt: "over_receipt_pct" } as const;
  const pct = (k: "price_tolerance_pct" | "quantity_tolerance_pct" | "amount_tolerance_pct" | "over_receipt_pct", label: string, help: string) => (
    <PercentInput label={label} value={form[k]} onChange={(v) => set(k, v)} scale={4} hint={help} error={errors[k]} disabled={!canEdit} />
  );

  return (
    <form
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Panel className="flex flex-col gap-4 p-5">
        <h2 className="eyebrow m-0">{t("matching")}</h2>
        {pct("price_tolerance_pct", t("fields.price"), t("help.price", { value: form[K.price] || "0" }))}
        {pct("quantity_tolerance_pct", t("fields.quantity"), t("help.quantity", { value: form[K.quantity] || "0" }))}
        {pct("amount_tolerance_pct", t("fields.amount"), t("help.amount", { value: form[K.amount] || "0" }))}
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-ink">{t("fields.matchType")}</span>
          <Segmented<MatchType>
            label={t("fields.matchType")}
            value={form.default_match_type}
            onChange={(v) => canEdit && set("default_match_type", v)}
            items={MATCH_TYPES.map((m) => ({ key: m, label: tx(`matchType.${m}`), disabled: !canEdit && m !== form.default_match_type }))}
          />
          <p className="m-0 text-[12.5px] text-ink-3">
            {t("help.matchType")} {tx(`matchHelp.${form.default_match_type}`)}
          </p>
        </div>
      </Panel>
      <Panel className="flex flex-col gap-4 p-5">
        <h2 className="eyebrow m-0">{t("receiving")}</h2>
        {pct("over_receipt_pct", t("fields.overReceipt"), t("help.overReceipt", { value: form[K.overReceipt] || "0" }))}
        <NumberInput label={t("fields.expiryDays")} value={form.expiry_alert_days} onChange={(v) => set("expiry_alert_days", v)} scale={0} min="0" max="365" suffix={t("days")} hint={t("help.expiryDays")} error={errors.expiry_alert_days} disabled={!canEdit} />
      </Panel>
      {conflict && (
        <Callout tone="warn">
          {t("conflict")}{" "}
          <Button variant="secondary" size="sm" onClick={onReload}>
            {t("reload")}
          </Button>
        </Callout>
      )}
      {error && <Callout tone="block">{error}</Callout>}
      {canEdit && (
        <div>
          <Button variant="primary" type="submit" loading={save.isPending}>
            {t("save")}
          </Button>
        </div>
      )}
    </form>
  );
}
