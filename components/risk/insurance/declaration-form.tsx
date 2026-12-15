"use client";

// INS-01 Declare a shipment under an open cover (create / edit a draft). Figures recalculate as you type with
// the same rules as the server (CIF/CIP from the Incoterm, uplift, rate, minimum premium) and every limit is
// checked before saving.
import { useMemo, useState } from "react";
import { Button, Combobox, DateInput, Drawer, MoneyInput, PercentInput, Pill, Select, TextInput, useToast, type Option } from "@/components/ui";
import { DraftWithAiButton } from "@/components/ai";
import { usePhone } from "@/components/patterns";
import { useT } from "@/lib/i18n";
import { formatMoney } from "@/lib/format";
import { useCreateDeclaration, useDeclarations, useUpdateDeclaration, type DeclarationCreate, type InsuranceDeclaration, type InsurancePolicy, type Money, type TransportMode } from "@/lib/api/risk";
import { declarationFigures, incotermBasis, validateDeclaration } from "@/lib/api/risk/logic";
import { subMoney } from "@/lib/api/risk/decimal";
import { registerRiskDraftFixtures } from "@/lib/api/claims/drafts";
import { useShipmentSearch, type ShipmentOption } from "@/lib/api/risk/lookups";
import { CalcRow, fieldErrorsOf, useResetOnOpen } from "../kit";
import { useInsuranceError } from "./errors";

registerRiskDraftFixtures();

const INCOTERMS = ["EXW", "FCA", "FAS", "FOB", "CFR", "CPT", "CIF", "CIP", "DAP", "DPU", "DDP"];
const MODES: TransportMode[] = ["sea", "air", "road", "rail", "multimodal"];

interface Form {
  policy_id: string;
  shipment: { id: string; ref: string } | null;
  buyer_name: string;
  origin: string;
  destination: string;
  mode: TransportMode;
  departure_date: string | null;
  goods: string;
  incoterm: string;
  invoice: string;
  freight: string;
  uplift: string;
}

function fromDecl(d: InsuranceDeclaration | null, policyId: string): Form {
  return {
    policy_id: d?.policy_id ?? policyId,
    shipment: d ? { id: d.shipment_id, ref: d.shipment_ref } : null,
    buyer_name: d?.buyer_name ?? "",
    origin: d?.origin ?? "",
    destination: d?.destination ?? "",
    mode: d?.mode ?? "sea",
    departure_date: d?.departure_date ?? null,
    goods: d?.goods_description ?? "",
    incoterm: d?.incoterm ?? "CIF",
    invoice: d?.invoice_value.amount ?? "",
    freight: d?.freight?.amount ?? "",
    uplift: d?.uplift_pct ?? "",
  };
}

export function DeclarationForm({ open, onClose, declaration, policies, initialPolicyId, onSaved }: { open: boolean; onClose: () => void; declaration: InsuranceDeclaration | null; policies: InsurancePolicy[]; initialPolicyId?: string; onSaved?: (d: InsuranceDeclaration) => void }) {
  const t = useT("risk");
  const toast = useToast();
  const ie = useInsuranceError();
  const phone = usePhone();
  const open_covers = policies.filter((p) => p.kind === "marine_open" && !p.archived_at && p.status !== "expired");
  const [f, setF] = useState<Form>(() => fromDecl(declaration, initialPolicyId ?? open_covers[0]?.id ?? ""));
  const [shipQ, setShipQ] = useState("");
  const ships = useShipmentSearch(shipQ);
  const create = useCreateDeclaration();
  const update = useUpdateDeclaration(declaration?.id ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const busy = create.isPending || update.isPending;
  useResetOnOpen(open, () => {
      setF(fromDecl(declaration, initialPolicyId ?? open_covers[0]?.id ?? ""));
      setErrors({});
      setSummary(null);
      setStale(false);
  });
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }));
  const policy = policies.find((p) => p.id === f.policy_id) ?? null;
  const cur = policy?.currency ?? "USD";
  const existing = useDeclarations({ policy_id: f.policy_id || undefined, shipment_id: f.shipment?.id }, { enabled: open && !!f.policy_id && !!f.shipment });

  const body = (): Partial<DeclarationCreate> => ({
    policy_id: f.policy_id,
    shipment_id: f.shipment?.id ?? "",
    buyer_name: f.buyer_name.trim(),
    origin: f.origin.trim(),
    destination: f.destination.trim(),
    mode: f.mode,
    departure_date: f.departure_date ?? "",
    goods_description: f.goods.trim(),
    incoterm: f.incoterm,
    invoice_value: { amount: f.invoice, currency: cur },
    freight: f.freight && incotermBasis(f.incoterm) === "excludes_freight" ? { amount: f.freight, currency: cur } : null,
    uplift_pct: f.uplift || null,
  });

  const declaredTotal: Money | undefined = policy ? (declaration && declaration.status !== "draft" && declaration.status !== "cancelled" ? subMoney(policy.declared_total, declaration.insured_value) : policy.declared_total) : undefined;
  const alreadyDeclared = existing.items.some((d) => d.id !== declaration?.id && d.status !== "cancelled");
  const allIssues = useMemo(() => (policy ? validateDeclaration(policy, body(), { declaredTotal, alreadyDeclared }) : []), [policy, f, declaredTotal, alreadyDeclared]); // eslint-disable-line react-hooks/exhaustive-deps
  // Over a limit is a warning, not a refusal: the server saves the declaration and flags it.
  const isLimit = (code: string) => code === "over_shipment_limit" || code === "over_annual_limit";
  const issues = allIssues.filter((i) => !isLimit(i.code));
  const limitWarning = allIssues.find((i) => i.code === "over_shipment_limit") ?? allIssues.find((i) => i.code === "over_annual_limit");
  const figures = useMemo(() => {
    if (!policy?.marine || !f.invoice || Number(f.invoice) <= 0) return null;
    if (incotermBasis(f.incoterm) === "excludes_freight" && !f.freight) return null;
    try {
      const b = body();
      return declarationFigures(policy, { incoterm: f.incoterm, invoice_value: b.invoice_value!, freight: b.freight ?? null, uplift_pct: b.uplift_pct ?? null });
    } catch {
      return null;
    }
  }, [policy, f]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickShipment = (id: string) => {
    const s: ShipmentOption | undefined = (ships.data ?? []).find((x) => x.id === id);
    if (!s) return set("shipment", null);
    setF((cur) => ({
      ...cur,
      shipment: { id: s.id, ref: s.ref },
      buyer_name: s.buyer_name ?? cur.buyer_name,
      origin: s.origin ?? cur.origin,
      destination: s.destination ?? cur.destination,
      mode: (s.mode as TransportMode) ?? cur.mode,
      departure_date: s.etd ?? cur.departure_date,
      goods: s.goods ?? cur.goods,
      incoterm: s.incoterm ?? cur.incoterm,
    }));
  };

  const text = (code: string) => t(`insurance.issues.declaration.${code as "goods_required"}`);
  const fieldError = (field: string) => {
    const i = issues.find((x) => x.field === field);
    return errors[field] ?? (i && (summary !== null || ["outside_validity", "mode_not_covered", "shipment_already_declared", "freight_required"].includes(i.code)) ? text(i.code) : undefined);
  };

  const submit = async () => {
    const b = body();
    const errs: Record<string, string> = {};
    if (!policy) errs.policy_id = text("policy_not_open");
    if (!f.shipment) errs.shipment_id = t("insurance.form.shipmentRequired");
    if (!f.departure_date) errs.departure_date = t("insurance.form.dateRequired");
    for (const i of issues) errs[i.field] = errs[i.field] ?? text(i.code);
    if (Object.keys(errs).length) {
      setErrors(errs);
      setSummary(t("kit.fixFields", { count: Object.keys(errs).length }));
      return;
    }
    setErrors({});
    setSummary(null);
    try {
      const saved = declaration
        ? await update.mutateAsync({ patch: { ...b, policy_id: undefined, shipment_id: undefined } as never, version: declaration.version })
        : await create.mutateAsync(b as DeclarationCreate);
      toast(declaration ? t("insurance.declaration.saved", { ref: saved.ref }) : t("insurance.declaration.created", { ref: saved.ref }), { tone: "ok" });
      onClose();
      onSaved?.(saved);
    } catch (err) {
      setErrors(fieldErrorsOf(err));
      setSummary(ie.text(err));
      setStale(ie.stale(err));
    }
  };

  const applyDraft = (v: Record<string, string>) =>
    setF((s) => ({ ...s, goods: v.goods_description ?? s.goods, incoterm: v.incoterm ?? s.incoterm, invoice: v.invoice_value ?? s.invoice, departure_date: v.departure_date ?? s.departure_date }));

  const shipOptions: Option[] = (ships.data ?? []).map((s) => ({ value: s.id, label: s.ref, hint: s.buyer_name ?? undefined, description: [s.origin, s.destination].filter(Boolean).join(" → ") }));
  const needsFreight = incotermBasis(f.incoterm) === "excludes_freight";

  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="md"
      title={declaration ? t("insurance.declaration.editTitle", { ref: declaration.ref }) : t("insurance.declaration.newTitle")}
      description={t("insurance.declaration.formHelp")}
      actions={!declaration ? <DraftWithAiButton formKind="insurance_declaration" size="sm" subject={f.shipment ? { type: "shipment", id: f.shipment.id } : undefined} current={{ goods_description: f.goods, invoice_value: f.invoice }} onApply={applyDraft} label={t("claims.actions.draftWithAi")} /> : undefined}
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
            {declaration ? t("insurance.form.save") : t("insurance.declaration.saveDraft")}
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
      >
        <Select
          label={t("insurance.declaration.policy")}
          value={f.policy_id}
          onChange={(v) => set("policy_id", v)}
          options={open_covers.map((p) => ({ value: p.id, label: `${p.policy_no} · ${p.insurer_name}`, hint: p.currency }))}
          disabled={!!declaration}
          required
          error={errors.policy_id}
        />
        <Combobox
          label={t("claims.col.shipment")}
          value={f.shipment?.id ?? ""}
          onChange={pickShipment}
          selectedOption={f.shipment ? { value: f.shipment.id, label: f.shipment.ref } : undefined}
          options={shipOptions}
          onQueryChange={setShipQ}
          serverFiltered
          loading={ships.isFetching}
          required
          disabled={!!declaration}
          error={errors.shipment_id ?? fieldError("shipment_id")}
          listMinWidth={340}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput label={t("insurance.declaration.buyer")} value={f.buyer_name} onChange={(v) => set("buyer_name", v)} />
          <Select label={t("insurance.declaration.mode")} value={f.mode} onChange={(v) => set("mode", v as TransportMode)} options={MODES.map((m) => ({ value: m, label: t(`insurance.mode.${m}`) }))} error={fieldError("mode")} />
          <TextInput label={t("insurance.declaration.origin")} value={f.origin} onChange={(v) => set("origin", v)} />
          <TextInput label={t("insurance.declaration.destination")} value={f.destination} onChange={(v) => set("destination", v)} />
          <DateInput label={t("insurance.declaration.departure")} value={f.departure_date} onChange={(v) => set("departure_date", v)} required error={errors.departure_date ?? fieldError("departure_date")} />
          <Select label={t("insurance.declaration.incoterm")} value={f.incoterm} onChange={(v) => set("incoterm", v)} options={INCOTERMS.map((i) => ({ value: i, label: i }))} />
        </div>
        <TextInput label={t("insurance.declaration.goods")} value={f.goods} onChange={(v) => set("goods", v)} required error={errors.goods_description} />
        <div className="grid gap-4 sm:grid-cols-2">
          <MoneyInput label={t("insurance.declaration.invoiceValue")} value={{ amount: f.invoice, currency: cur }} onChange={(m) => set("invoice", m.amount)} currencyLocked required hint={t("insurance.declaration.currencyHint", { currency: cur })} error={errors["invoice_value.amount"] ?? fieldError("invoice_value.amount")} />
          {needsFreight && <MoneyInput label={t("insurance.declaration.freight")} value={{ amount: f.freight, currency: cur }} onChange={(m) => set("freight", m.amount)} currencyLocked required error={errors["freight.amount"] ?? fieldError("freight.amount")} />}
          <PercentInput label={t("insurance.fields.uplift")} value={f.uplift} onChange={(v) => set("uplift", v)} scale={2} placeholder={policy?.marine?.uplift_pct} hint={t("insurance.declaration.upliftHint", { pct: policy?.marine?.uplift_pct ?? "10" })} error={errors.uplift_pct} />
        </div>
        <section aria-label={t("insurance.declaration.calcTitle")} className="rounded-card border border-hairline bg-subtle px-4 py-3">
          <h3 className="eyebrow m-0 mb-1 flex items-center gap-2 text-ink-4">
            {t("insurance.declaration.calcTitle")}
            <Pill tone="info">{t("insurance.estimate")}</Pill>
          </h3>
          <p className="m-0 mb-1 text-[12.5px] text-ink-4">{t("insurance.estimateNote")}</p>
          {limitWarning && (
            <p role="status" className="m-0 mb-2 text-[12.5px] text-warn-ink">
              {text(limitWarning.code)}
            </p>
          )}
          {figures && policy?.marine ? (
            <Calculation invoice={{ amount: f.invoice, currency: cur }} freight={needsFreight ? { amount: f.freight, currency: cur } : null} incoterm={f.incoterm} figures={figures} minPremium={policy.marine.min_premium} />
          ) : (
            <p className="m-0 py-1 text-[13px] text-ink-4">{policy ? t("insurance.declaration.calcEmpty") : text("policy_not_open")}</p>
          )}
        </section>
      </form>
    </Drawer>
  );
}

/** Invoice (+ freight) → CIF/CIP → × (1 + uplift) = insured value → × rate = premium. */
export function Calculation({ invoice, freight, incoterm, figures, minPremium }: { invoice: Money; freight: Money | null; incoterm: string; figures: { cif_value: Money; uplift_pct: string; insured_value: Money; rate_pct: string; premium: Money }; minPremium: Money | null }) {
  const t = useT("risk");
  const basis = incotermBasis(incoterm);
  const minApplied = !!minPremium && minPremium.amount === figures.premium.amount;
  return (
    <div className="flex flex-col">
      <CalcRow label={t("insurance.declaration.invoiceValue")} note={incoterm} value={formatMoney(invoice)} />
      {freight && freight.amount && <CalcRow label={t("insurance.declaration.plusFreight")} value={formatMoney(freight)} />}
      <CalcRow label={t("insurance.fields.cifValue")} note={basis === "includes_insurance" ? t("insurance.declaration.cifSame") : t("insurance.declaration.cifFormula")} value={formatMoney(figures.cif_value)} />
      <CalcRow strong label={t("insurance.fields.insuredValue")} note={t("insurance.declaration.timesUplift", { pct: figures.uplift_pct })} value={formatMoney(figures.insured_value)} />
      <CalcRow strong label={t("insurance.declaration.premiumAt", { rate: figures.rate_pct })} note={minApplied ? t("insurance.declaration.minApplied") : undefined} value={formatMoney(figures.premium)} />
    </div>
  );
}
