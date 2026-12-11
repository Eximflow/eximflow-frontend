"use client";

// INS-01 Add / edit a policy: kind first, then the terms that kind needs. Checked with the same rules as the
// server before saving.
import { useState, type ReactNode } from "react";
import { Button, Checkbox, Combobox, CurrencyPicker, DateInput, Drawer, Flag, MoneyInput, NumberInput, PercentInput, RadioGroup, Select, TextInput, Textarea, useToast, type Option } from "@/components/ui";
import { IconPlus, IconTrash } from "@/components/ui/icons";
import { usePhone } from "@/components/patterns";
import { useT } from "@/lib/i18n";
import { useCreatePolicy, useUpdatePolicy, type BuyerLimitStatus, type CoverClause, type InsurancePolicy, type PolicyCreate, type PolicyKind, type TransportMode } from "@/lib/api/risk";
import { validatePolicy } from "@/lib/api/risk/logic";
import { usePartySearch } from "@/lib/api/risk/lookups";
import { fieldErrorsOf, useResetOnOpen } from "../kit";
import { useInsuranceError } from "./errors";

const CLAUSES: CoverClause[] = ["icc_a", "icc_b", "icc_c", "icc_air", "war", "strikes"];
const MODES: TransportMode[] = ["sea", "air", "road", "rail", "multimodal"];
const LIMIT_STATUSES: BuyerLimitStatus[] = ["approved", "pending", "refused", "cancelled"];
const today = () => new Date().toISOString().slice(0, 10);
const inAYear = () => new Date(Date.now() + 364 * 86_400_000).toISOString().slice(0, 10);

interface Limit {
  party_id: string;
  party_name: string;
  country: string;
  amount: string;
  status: BuyerLimitStatus;
  valid_to: string | null;
}

interface Form {
  kind: PolicyKind;
  policy_no: string;
  insurer_name: string;
  broker_name: string;
  currency: string;
  valid_from: string | null;
  valid_to: string | null;
  notes: string;
  clauses: CoverClause[];
  modes: TransportMode[];
  per_shipment: string;
  annual: string;
  rate: string;
  min_premium: string;
  ded_kind: "amount" | "percent";
  ded_value: string;
  uplift: string;
  declare_within: string;
  notice_days: string;
  insured_pct: string;
  max_credit_days: string;
  notification_days: string;
  waiting_days: string;
  discretionary: string;
  limits: Limit[];
}

function fromPolicy(p: InsurancePolicy | null): Form {
  const m = p?.marine;
  const c = p?.credit;
  return {
    kind: p?.kind ?? "marine_open",
    policy_no: p?.policy_no ?? "",
    insurer_name: p?.insurer_name ?? "",
    broker_name: p?.broker_name ?? "",
    currency: p?.currency ?? "USD",
    valid_from: p?.valid_from ?? today(),
    valid_to: p?.valid_to ?? inAYear(),
    notes: p?.notes ?? "",
    clauses: m?.clauses ?? ["icc_a", "war", "strikes"],
    modes: m?.modes ?? (["sea", "air"] as TransportMode[]),
    per_shipment: m?.per_shipment_limit.amount ?? "",
    annual: m?.annual_limit?.amount ?? "",
    rate: m?.rate_pct ?? "0.075",
    min_premium: m?.min_premium?.amount ?? "",
    ded_kind: m?.deductible.kind ?? "amount",
    ded_value: m ? ((m.deductible.kind === "amount" ? m.deductible.amount : m.deductible.percent) ?? "") : "",
    uplift: m?.uplift_pct ?? "10",
    declare_within: String(m?.declare_within_days ?? 0),
    notice_days: String(m?.notice_days ?? 30),
    insured_pct: c?.insured_pct ?? "90",
    max_credit_days: String(c?.max_credit_days ?? 120),
    notification_days: String(c?.notification_days ?? 60),
    waiting_days: String(c?.waiting_days ?? 150),
    discretionary: c?.discretionary_limit?.amount ?? "",
    limits: (c?.buyer_limits ?? []).map((b) => ({ party_id: b.party_id, party_name: b.party_name, country: b.country, amount: b.limit.amount, status: b.status, valid_to: b.valid_to })),
  };
}

function toBody(f: Form): PolicyCreate {
  const cur = f.currency;
  const marine = f.kind !== "credit";
  return {
    kind: f.kind,
    policy_no: f.policy_no.trim(),
    insurer_name: f.insurer_name.trim(),
    broker_name: f.broker_name.trim() || null,
    currency: cur,
    valid_from: f.valid_from ?? "",
    valid_to: f.valid_to ?? "",
    notes: f.notes.trim() || null,
    marine: marine
      ? {
          clauses: f.clauses,
          modes: f.modes,
          per_shipment_limit: { amount: f.per_shipment || "0", currency: cur },
          annual_limit: f.kind === "marine_open" && f.annual ? { amount: f.annual, currency: cur } : null,
          rate_pct: f.rate || "0",
          min_premium: f.min_premium ? { amount: f.min_premium, currency: cur } : null,
          deductible: f.ded_kind === "amount" ? { kind: "amount", amount: f.ded_value || "0", percent: null } : { kind: "percent", amount: null, percent: f.ded_value || "0" },
          uplift_pct: f.uplift || "0",
          declare_within_days: Number(f.declare_within || 0),
          notice_days: Number(f.notice_days || 30),
        }
      : null,
    credit: marine
      ? null
      : {
          insured_pct: f.insured_pct || "0",
          max_credit_days: Number(f.max_credit_days || 0),
          notification_days: Number(f.notification_days || 0),
          waiting_days: Number(f.waiting_days || 0),
          discretionary_limit: f.discretionary ? { amount: f.discretionary, currency: cur } : null,
          buyer_limits: f.limits.filter((l) => l.party_id && l.amount).map((l) => ({ party_id: l.party_id, party_name: l.party_name, country: l.country, limit: { amount: l.amount, currency: cur }, status: l.status, valid_to: l.valid_to })),
        },
  };
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-4 border-0 border-t border-hairline p-0 pt-4">
      <legend className="eyebrow mb-1 px-0 text-ink-4">{title}</legend>
      {children}
    </fieldset>
  );
}

function LimitRow({ value, onChange, onRemove, currency, index }: { value: Limit; onChange: (l: Limit) => void; onRemove: () => void; currency: string; index: number }) {
  const t = useT("risk");
  const [q, setQ] = useState("");
  const parties = usePartySearch(q, "customer");
  const options: Option[] = (parties.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.country, leading: <Flag country={p.country} size={14} /> }));
  return (
    <div className="grid gap-2 rounded-control border border-hairline p-3 sm:grid-cols-[1fr_150px_130px_auto] sm:items-end">
      <Combobox
        label={t("insurance.form.buyer", { n: index + 1 })}
        value={value.party_id}
        onChange={(id, o) => {
          const p = (parties.data ?? []).find((x) => x.id === id);
          onChange({ ...value, party_id: id, party_name: p?.name ?? o?.label ?? "", country: p?.country ?? "" });
        }}
        selectedOption={value.party_id ? { value: value.party_id, label: value.party_name, hint: value.country } : undefined}
        options={options}
        onQueryChange={setQ}
        serverFiltered
        loading={parties.isFetching}
      />
      <MoneyInput label={t("insurance.form.limit")} value={{ amount: value.amount, currency }} onChange={(m) => onChange({ ...value, amount: m.amount })} currencyLocked />
      <Select label={t("insurance.form.limitStatus")} value={value.status} onChange={(s) => onChange({ ...value, status: s as BuyerLimitStatus })} options={LIMIT_STATUSES.map((s) => ({ value: s, label: t(`insurance.limitStatus.${s}`) }))} />
      <Button variant="ghost" icon={<IconTrash size={14} />} onClick={onRemove} aria-label={t("insurance.form.removeLimit", { n: index + 1 })} className="touch:h-11" />
    </div>
  );
}

export function PolicyDrawer({ open, onClose, policy }: { open: boolean; onClose: () => void; policy: InsurancePolicy | null }) {
  const t = useT("risk");
  const toast = useToast();
  const ie = useInsuranceError();
  const phone = usePhone();
  const create = useCreatePolicy();
  const update = useUpdatePolicy(policy?.id ?? "");
  const [f, setF] = useState<Form>(() => fromPolicy(policy));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const busy = create.isPending || update.isPending;
  useResetOnOpen(open, () => {
      setF(fromPolicy(policy));
      setErrors({});
      setSummary(null);
      setStale(false);
  });
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }));
  const toggle = <V extends string>(list: V[], v: V, on: boolean) => (on ? [...new Set([...list, v])] : list.filter((x) => x !== v));

  const submit = async () => {
    const body = toBody(f);
    const issues = validatePolicy(body);
    const errs: Record<string, string> = Object.fromEntries(issues.map((i) => [i.field, t(`insurance.issues.policy.${i.code}`)]));
    if (!body.valid_from) errs.valid_from = t("insurance.form.dateRequired");
    if (!body.valid_to) errs.valid_to = t("insurance.form.dateRequired");
    if (Object.keys(errs).length) {
      setErrors(errs);
      setSummary(t("kit.fixFields", { count: Object.keys(errs).length }));
      return;
    }
    setErrors({});
    setSummary(null);
    try {
      if (policy) {
        const { kind: _kind, ...patch } = body;
        void _kind;
        await update.mutateAsync({ patch, version: policy.version });
        toast(t("insurance.saved", { no: body.policy_no }), { tone: "ok" });
      } else {
        await create.mutateAsync(body);
        toast(t("insurance.added", { no: body.policy_no }), { tone: "ok" });
      }
      onClose();
    } catch (err) {
      setErrors(fieldErrorsOf(err));
      setSummary(ie.text(err));
      setStale(ie.stale(err));
    }
  };

  const marine = f.kind !== "credit";
  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="md"
      title={policy ? t("insurance.form.editTitle", { no: policy.policy_no }) : t("insurance.actions.addPolicy")}
      description={t("insurance.form.help")}
      footer={
        <div className="flex w-full items-center justify-end gap-2">
          {summary && (
            <span role="alert" className="me-auto text-[12.5px] text-block-ink">
              {summary}
            </span>
          )}
          {stale && (
            <Button
              variant="secondary"
              onClick={async () => {
                await ie.reload();
                onClose();
              }}
              size={phone ? "lg" : "md"}
            >
              {t("insurance.reload")}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose} disabled={busy} size={phone ? "lg" : "md"}>
            {t("kit.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={busy} size={phone ? "lg" : "md"}>
            {policy ? t("insurance.form.save") : t("insurance.actions.addPolicy")}
          </Button>
        </div>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void submit();
          }
        }}
      >
        {!policy && (
          <div className="flex flex-col gap-2">
          <span className="text-[12.5px] font-medium text-ink-2">{t("insurance.form.kind")}</span>
          <RadioGroup
            label={t("insurance.form.kind")}
            variant="cards"
            value={f.kind}
            onChange={(k) => set("kind", k as PolicyKind)}
            options={(["marine_open", "marine_single", "credit"] as PolicyKind[]).map((k) => ({ value: k, label: t(`insurance.kind.${k}`), description: t(`insurance.kindHelp.${k}`) }))}
          />
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput label={t("insurance.form.policyNo")} value={f.policy_no} onChange={(v) => set("policy_no", v)} required mono error={errors.policy_no} />
          <CurrencyPicker label={t("insurance.form.currency")} value={f.currency} onChange={(v) => set("currency", v)} required disabled={!!policy} hint={policy ? t("insurance.form.currencyLocked") : undefined} error={errors.currency} />
          <TextInput label={t("insurance.form.insurer")} value={f.insurer_name} onChange={(v) => set("insurer_name", v)} required error={errors.insurer_name} />
          <TextInput label={t("insurance.form.broker")} value={f.broker_name} onChange={(v) => set("broker_name", v)} optional />
          <DateInput label={t("insurance.form.validFrom")} value={f.valid_from} onChange={(v) => set("valid_from", v)} required error={errors.valid_from} />
          <DateInput label={t("insurance.form.validTo")} value={f.valid_to} onChange={(v) => set("valid_to", v)} required error={errors.valid_to} />
        </div>
        {marine ? (
          <>
            <Group title={t("insurance.form.cover")}>
              <div className="flex flex-col gap-2">
                <span className="text-[12.5px] font-medium text-ink-2">{t("insurance.form.clauses")}</span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {CLAUSES.map((c) => (
                    <Checkbox key={c} label={t(`insurance.clause.${c}`)} checked={f.clauses.includes(c)} onChange={(on) => set("clauses", toggle(f.clauses, c, on))} />
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <span className="text-[12.5px] font-medium text-ink-2">{t("insurance.form.modes")}</span>
                <div className="flex flex-wrap gap-4">
                  {MODES.map((m) => (
                    <Checkbox key={m} label={t(`insurance.mode.${m}`)} checked={f.modes.includes(m)} onChange={(on) => set("modes", toggle(f.modes, m, on))} />
                  ))}
                </div>
              </div>
            </Group>
            <Group title={t("insurance.form.limits")}>
              <div className="grid gap-4 sm:grid-cols-2">
                <MoneyInput label={t("insurance.fields.perShipmentLimit")} value={{ amount: f.per_shipment, currency: f.currency }} onChange={(m) => set("per_shipment", m.amount)} currencyLocked required error={errors["marine.per_shipment_limit.amount"]} />
                {f.kind === "marine_open" && <MoneyInput label={t("insurance.fields.annualLimit")} value={{ amount: f.annual, currency: f.currency }} onChange={(m) => set("annual", m.amount)} currencyLocked optional error={errors["marine.annual_limit.amount"]} />}
                <PercentInput label={t("insurance.fields.rate")} value={f.rate} onChange={(v) => set("rate", v)} scale={4} max="10" required error={errors["marine.rate_pct"]} />
                <MoneyInput label={t("insurance.form.minPremium")} value={{ amount: f.min_premium, currency: f.currency }} onChange={(m) => set("min_premium", m.amount)} currencyLocked optional />
                <PercentInput label={t("insurance.fields.uplift")} value={f.uplift} onChange={(v) => set("uplift", v)} scale={2} hint={t("insurance.form.upliftHelp")} error={errors["marine.uplift_pct"]} />
                <div className="grid grid-cols-[120px_1fr] gap-2">
                  <Select label={t("insurance.fields.deductible")} value={f.ded_kind} onChange={(k) => set("ded_kind", k as "amount" | "percent")} options={[{ value: "amount", label: t("insurance.form.dedAmount") }, { value: "percent", label: t("insurance.form.dedPercent") }]} />
                  {f.ded_kind === "amount" ? (
                    <MoneyInput label={t("insurance.form.dedValue")} labelHidden value={{ amount: f.ded_value, currency: f.currency }} onChange={(m) => set("ded_value", m.amount)} currencyLocked className="self-end" />
                  ) : (
                    <PercentInput label={t("insurance.form.dedValue")} labelHidden value={f.ded_value} onChange={(v) => set("ded_value", v)} scale={2} className="self-end" />
                  )}
                </div>
                <NumberInput label={t("insurance.form.declareWithin")} value={f.declare_within} onChange={(v) => set("declare_within", v)} min="0" max="90" suffix={t("insurance.form.days")} hint={t("insurance.form.declareWithinHelp")} />
                <NumberInput label={t("insurance.form.noticeDays")} value={f.notice_days} onChange={(v) => set("notice_days", v)} min="1" max="365" suffix={t("insurance.form.days")} />
              </div>
            </Group>
          </>
        ) : (
          <>
            <Group title={t("insurance.form.creditTerms")}>
              <div className="grid gap-4 sm:grid-cols-2">
                <PercentInput label={t("insurance.fields.insuredPct")} value={f.insured_pct} onChange={(v) => set("insured_pct", v)} scale={2} required error={errors["credit.insured_pct"]} />
                <NumberInput label={t("insurance.form.maxCreditDays")} value={f.max_credit_days} onChange={(v) => set("max_credit_days", v)} min="0" max="720" suffix={t("insurance.form.days")} />
                <NumberInput label={t("insurance.form.notificationDays")} value={f.notification_days} onChange={(v) => set("notification_days", v)} min="0" max="365" suffix={t("insurance.form.days")} hint={t("insurance.form.notificationHelp")} />
                <NumberInput label={t("insurance.form.waitingDays")} value={f.waiting_days} onChange={(v) => set("waiting_days", v)} min="0" max="720" suffix={t("insurance.form.days")} hint={t("insurance.form.waitingHelp")} />
                <MoneyInput label={t("insurance.fields.discretionaryLimit")} value={{ amount: f.discretionary, currency: f.currency }} onChange={(m) => set("discretionary", m.amount)} currencyLocked optional className="sm:col-span-2" />
              </div>
            </Group>
            <Group title={t("insurance.form.buyerLimits")}>
              {f.limits.map((l, i) => (
                <LimitRow key={i} index={i} value={l} currency={f.currency} onChange={(v) => set("limits", f.limits.map((x, j) => (j === i ? v : x)))} onRemove={() => set("limits", f.limits.filter((_, j) => j !== i))} />
              ))}
              <Button variant="dashed" icon={<IconPlus size={14} />} onClick={() => set("limits", [...f.limits, { party_id: "", party_name: "", country: "", amount: "", status: "pending", valid_to: null }])}>
                {t("insurance.form.addLimit")}
              </Button>
            </Group>
          </>
        )}
        <Textarea label={t("insurance.form.notes")} value={f.notes} onChange={(v) => set("notes", v)} rows={2} optional />
      </form>
    </Drawer>
  );
}
