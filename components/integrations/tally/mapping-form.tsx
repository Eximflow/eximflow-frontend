"use client";

// TLY-01 mapping: ledgers, voucher types and the customer group picked from the Tally masters (or typed),
// saved with If-Match; the per-record overrides go back unchanged.
import { useState, type ReactNode } from "react";
import { companyOptions, mappingClientErrors, mappingUpdateBody, masterOptions, type MappingsRead, type MappingsUpdate, type MasterName, type RateSource, type TallyStatus } from "@/lib/api/tally";
import { useRefreshTallyMasters, useSaveTallyMappings, useTallyMappings } from "@/lib/api/tally/hooks";
import { isApiError, isConflictError } from "@/lib/api/core/errors";
import { useOp } from "@/lib/api/core/hooks";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Callout, Combobox, DateInput, NumberInput, Select, Switch, TextInput } from "@/components/ui";
import { IconRefresh } from "@/components/ui/icons";
import { formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { Panel, PanelHead, QueryGate, useRun, type Tx } from "@/components/settings/kit";

type Ledger = "sales_ledger" | "credit_note_ledger" | "debit_note_ledger" | "bank_ledger" | "bank_charges_ledger" | "forex_gain_loss_ledger" | "round_off_ledger" | "tax_ledger" | "purchase_ledger" | "expense_ledger" | "input_tax_ledger" | "input_igst_ledger" | "input_cgst_ledger" | "input_sgst_ledger";
type VoucherType = "sales_voucher_type" | "receipt_voucher_type" | "credit_note_voucher_type" | "debit_note_voucher_type" | "purchase_voucher_type" | "payment_voucher_type";
const RATE_SOURCES: RateSource[] = ["any", "reference", "bank", "manual"];

function useMapT() {
  const t = useT("data");
  return { t, tx: t as unknown as Tx };
}

export function TallyMappingPanel({ status, canWrite, canRefresh }: { status: TallyStatus | undefined; canWrite: boolean; canRefresh: boolean }) {
  const { t } = useMapT();
  const q = useTallyMappings();
  const refresh = useRefreshTallyMasters();
  const run = useRun();
  const m = q.data;
  const noNames = !!m && m.tally.ledgers.length === 0;
  const refreshButton = canRefresh ? (
    <Button size="sm" variant="secondary" icon={<IconRefresh size={12} />} loading={refresh.isPending} onClick={() => run(() => refresh.mutateAsync(), { success: t("tally.map.refreshed") })}>
      {t("tally.map.refresh")}
    </Button>
  ) : null;
  return (
    <Panel as="section" aria-labelledby="tally-map-h" className="min-w-0">
      <PanelHead
        title={<span id="tally-map-h">{t("tally.map.title")}</span>}
        meta={m?.masters_synced_at ? t("tally.map.namesRead", { when: formatRelative(m.masters_synced_at) }) : t("tally.map.meta")}
        actions={!noNames ? refreshButton : null}
      />
      <div className="flex flex-col gap-4 p-4">
        {noNames && (
          <Callout tone="info" action={refreshButton}>
            {t("tally.map.noNames")}
          </Callout>
        )}
        <QueryGate query={q} fields={8}>
          {() => <MappingForm key={m!.version} m={m!} companies={companyOptions(status)} canWrite={canWrite} onReload={() => q.refetch()} />}
        </QueryGate>
      </div>
    </Panel>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="m-0 grid min-w-0 gap-3 border-0 p-0 md:grid-cols-2">
      <legend className="mb-2 p-0 text-[13px] font-semibold text-ink">{title}</legend>
      {children}
    </fieldset>
  );
}

/** A Tally name: pick from the masters, or type one when the list is empty or lacks it. */
function NameField({ label, value, names, onChange, disabled, error, required }: { label: string; value: string | null | undefined; names: readonly MasterName[]; onChange: (v: string | null) => void; disabled: boolean; error?: string; required?: boolean }) {
  const { t } = useMapT();
  const options = masterOptions(names, value).map((n) => ({ value: n, label: n }));
  return (
    <Combobox
      label={label}
      value={value ?? ""}
      options={options}
      onChange={(v) => onChange(v || null)}
      create={{ label: (q) => t("tally.map.typed", { name: q }), onCreate: (q) => onChange(q) }}
      clearable={!required}
      disabled={disabled}
      error={error}
    />
  );
}

function MappingForm({ m, companies, canWrite, onReload }: { m: MappingsRead; companies: string[]; canWrite: boolean; onReload: () => void }) {
  const { t, tx } = useMapT();
  const save = useSaveTallyMappings();
  const run = useRun();
  // India posts input tax as IGST, CGST and SGST; every other country has one input tax ledger.
  const indian = useOp("me", undefined, { staleTime: 5 * 60_000 }).data?.tenant?.country === "IN";
  const errorText = useErrorText();
  const [v, setV] = useState<MappingsUpdate>(() => mappingUpdateBody(m));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const dirty = JSON.stringify(v) !== JSON.stringify(mappingUpdateBody(m));
  const ro = !canWrite;
  const set = <K extends keyof MappingsUpdate>(k: K, x: MappingsUpdate[K]) => setV((s) => ({ ...s, [k]: x }));
  const ledger = (k: Ledger, label: string) => <NameField key={k} label={label} value={v[k]} names={m.tally.ledgers} onChange={(x) => set(k, x)} disabled={ro} error={errors[k]} />;
  const voucher = (k: VoucherType, label: string) => <NameField key={k} label={label} value={v[k]} names={m.tally.voucher_types} onChange={(x) => set(k, x ?? "")} disabled={ro} error={errors[k]} required />;
  const banks = Object.keys(m.bank_ledgers ?? {}).length;
  const parties = Object.keys(m.party_ledgers ?? {}).length;
  return (
    <form
      noValidate
      aria-label={t("tally.map.title")}
      className="flex min-w-0 flex-col gap-6"
      onSubmit={async (e) => {
        e.preventDefault();
        if (ro) return;
        setFormError(null);
        setConflict(false);
        const client = mappingClientErrors(v);
        if (client.company_name) {
          setErrors({ company_name: t("tally.map.companyRequired") });
          return;
        }
        setErrors({});
        try {
          await save.mutateAsync({ body: mappingUpdateBody(v), version: m.version });
          await run(async () => undefined, { success: t("tally.map.saved") });
        } catch (err) {
          if (isConflictError(err)) {
            setConflict(true);
            return;
          }
          const field = isApiError(err) ? err.problem.details?.field : undefined;
          if (isApiError(err) && err.status === 422 && typeof field === "string") setErrors({ [field]: err.problem.detail ?? errorText(err) });
          else setFormError(errorText(err));
        }
      }}
    >
      <Group title={t("tally.map.groups.company")}>
        <div className="md:col-span-2">
          <Switch checked={v.enabled} onChange={(x) => set("enabled", x)} disabled={ro} label={t("tally.map.enabled")} description={t("tally.map.enabledHelp")} />
        </div>
        <NameField label={t("tally.map.company")} value={v.company_name} names={companies.map((name) => ({ name }))} onChange={(x) => set("company_name", x)} disabled={ro} error={errors.company_name} />
        <DateInput label={t("tally.map.syncFrom")} hint={t("tally.map.syncFromHelp")} value={v.sync_from ?? null} onChange={(x) => set("sync_from", x)} disabled={ro} error={errors.sync_from} />
      </Group>
      <Group title={t("tally.map.groups.sales")}>
        {ledger("sales_ledger", t("tally.map.salesLedger"))}
        {voucher("sales_voucher_type", t("tally.map.salesVoucher"))}
        {ledger("credit_note_ledger", t("tally.map.creditNoteLedger"))}
        {voucher("credit_note_voucher_type", t("tally.map.creditNoteVoucher"))}
        {ledger("debit_note_ledger", t("tally.map.debitNoteLedger"))}
        {voucher("debit_note_voucher_type", t("tally.map.debitNoteVoucher"))}
      </Group>
      <Group title={t("tally.map.groups.receipts")}>
        {ledger("bank_ledger", t("tally.map.bankLedger"))}
        {voucher("receipt_voucher_type", t("tally.map.receiptVoucher"))}
        {ledger("bank_charges_ledger", t("tally.map.bankCharges"))}
        {ledger("forex_gain_loss_ledger", t("tally.map.forex"))}
      </Group>
      <Group title={t("tally.map.groups.tax")}>
        {ledger("tax_ledger", m.tax_label)}
        {ledger("round_off_ledger", t("tally.map.roundOff"))}
      </Group>
      <Group title={t("tally.map.purchases.title")}>
        {ledger("purchase_ledger", t("tally.map.purchases.purchaseLedger"))}
        {ledger("expense_ledger", t("tally.map.purchases.expenseLedger"))}
        {indian ? (
          <>
            {ledger("input_igst_ledger", t("tally.map.purchases.inputIgst"))}
            {ledger("input_cgst_ledger", t("tally.map.purchases.inputCgst"))}
            {ledger("input_sgst_ledger", t("tally.map.purchases.inputSgst"))}
          </>
        ) : (
          ledger("input_tax_ledger", t("tally.map.purchases.inputTax"))
        )}
        <NameField label={t("tally.map.purchases.supplierGroup")} value={v.supplier_group} names={m.tally.groups} onChange={(x) => set("supplier_group", x ?? "")} disabled={ro} error={errors.supplier_group} required />
        {voucher("purchase_voucher_type", t("tally.map.purchases.purchaseVoucher"))}
        {voucher("payment_voucher_type", t("tally.map.purchases.paymentVoucher"))}
      </Group>
      <Group title={t("tally.map.groups.customers")}>
        <NameField label={t("tally.map.customerGroup")} value={v.customer_group} names={m.tally.groups} onChange={(x) => set("customer_group", x ?? "")} disabled={ro} error={errors.customer_group} required />
        <TextInput label={t("tally.map.template")} hint={t("tally.map.templateHelp")} value={v.party_ledger_template} onChange={(x) => set("party_ledger_template", x)} disabled={ro} error={errors.party_ledger_template} mono />
        {(banks > 0 || parties > 0) && <p className="m-0 text-[12.5px] text-ink-4 md:col-span-2">{t("tally.map.overrides", { banks, parties })}</p>}
      </Group>
      <Group title={t("tally.map.groups.rates")}>
        <Select label={t("tally.map.rateSource")} value={v.rate_source} onChange={(x) => set("rate_source", x as RateSource)} options={RATE_SOURCES.map((r) => ({ value: r, label: tx(`tally.map.rateSources.${r}`) }))} disabled={ro} error={errors.rate_source} />
        <NumberInput label={t("tally.map.rateMaxAge")} value={String(v.rate_max_age_days)} onChange={(x) => set("rate_max_age_days", x === "" ? 0 : Math.trunc(Number(x)))} min="0" max="366" scale={0} suffix={t("tally.map.days")} disabled={ro} error={errors.rate_max_age_days} />
        <p className="m-0 text-[12.5px] text-ink-4 md:col-span-2">{t("tally.map.currency", { currency: m.base_currency })}</p>
      </Group>
      {conflict && (
        <Callout
          tone="block"
          action={
            <Button size="sm" variant="secondary" onClick={onReload}>
              {t("tally.map.reload")}
            </Button>
          }
        >
          <span role="alert">{t("tally.map.conflict")}</span>
        </Callout>
      )}
      {formError && (
        <p role="alert" className="m-0 text-[12.5px] text-block-ink">
          {formError}
        </p>
      )}
      {canWrite && (
        <div className="flex flex-wrap justify-end gap-2">
          {dirty && (
            <Button
              variant="secondary"
              onClick={() => {
                setV(mappingUpdateBody(m));
                setErrors({});
              }}
            >
              {t("tally.map.discard")}
            </Button>
          )}
          <Button type="submit" variant="primary" disabled={!dirty} loading={save.isPending}>
            {t("tally.map.save")}
          </Button>
        </div>
      )}
    </form>
  );
}
