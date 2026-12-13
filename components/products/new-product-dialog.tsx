"use client";

// PRD-02 New product
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button, Checkbox, CountryPicker, Dialog, HSCodePicker, NumberInput, Select, TextInput, UnitPicker, useToast } from "@/components/ui";
import { useFormDraft } from "@/components/ai";
import { useUiT } from "@/components/ui/i18n";
import type { DraftField } from "@/lib/api/ai-drafts";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { useT } from "@/lib/i18n";
import { checkProductDraft, normalizeCas, normalizeHs, productCreate, PRODUCT_CATEGORIES, type ProductCategory } from "@/lib/api/products";
import { useCreateProduct } from "@/lib/api/products/hooks";
import { applyProductDraft, productDraftCurrent, stillSuggested } from "./draft-adapters";
import { useApiFieldErrors, issuesByField, useApiErrorText, useIssueText, useLooseT } from "./shared";

interface Draft {
  sku: string;
  name: string;
  category: ProductCategory;
  unit: string;
  hs_code: string;
  hs_country: string;
  origin_country: string;
  cas_number: string;
  technical_name: string;
  grade: string;
  net_weight_per_unit: string;
  weight_unit: string;
  is_dg: boolean;
}

const blank = (): Draft => ({ sku: "", name: "", category: "other", unit: "", hs_code: "", hs_country: "", origin_country: "", cas_number: "", technical_name: "", grade: "", net_weight_per_unit: "", weight_unit: "KGM", is_dg: false });

const WEIGHT_UNITS = ["KGM", "GRM", "TNE", "LBR"];

export function NewProductDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT("products");
  const lt = useLooseT("products");
  const issueText = useIssueText("products");
  const errorText = useApiErrorText("products");
  const fieldErrorsOf = useApiFieldErrors("products");
  const ui = useUiT();
  const toast = useToast();
  const outcome = useDraftOutcome();
  const [drafted, setDrafted] = useState<DraftField[]>([]);
  const router = useRouter();
  const create = useCreateProduct();
  const [d, setD] = useState<Draft>(blank);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [manualHs, setManualHs] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  // The HS code row starts unticked only because the backend caps HS confidence at 0.7 (HS_MAX_CONFIDENCE) and the review
  // pre-ticks rows at >= LOW_CONFIDENCE (0.9): raise the cap or lower the threshold and the opt-in is gone.
  // The source and review dialogs render beside this dialog, not inside it: a dialog nested in a dialog closes its parent.
  const draft = useFormDraft({
    kind: "product",
    outcome,
    current: () => productDraftCurrent(d),
    apply: (picked, full) => {
      const r = applyProductDraft(picked, full.fields, d);
      setD((x) => ({ ...x, ...r.patch }));
      setDrafted((prev) => [...prev.filter((p) => !r.applied.some((a) => a.path === p.path)), ...r.applied]);
      return r.applied;
    },
  });

  const issues = useMemo(() => checkProductDraft(d), [d]);
  const errors = useMemo(() => ({ ...issuesByField(issues, issueText), ...server }), [issues, issueText, server]);
  const show = (f: string) => (submitted || touched[f] ? errors[f] : undefined);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setD((x) => ({ ...x, [k]: v }));
    setServer((s) => {
      if (!(k in s)) return s;
      const rest = { ...s };
      delete rest[k as string];
      return rest;
    });
  };
  const blur = (f: string) => setTouched((x) => ({ ...x, [f]: true }));
  const dirty = JSON.stringify(d) !== JSON.stringify(blank());

  const close = () => {
    if (dirty && !window.confirm(t("form.discardConfirm"))) return;
    outcome.discarded();
    setDrafted([]);
    setD(blank());
    setTouched({});
    setSubmitted(false);
    setServer({});
    setFormError(null);
    onClose();
  };

  const submit = async (another: boolean) => {
    setSubmitted(true);
    setFormError(null);
    if (issues.length) return;
    try {
      const body = productCreate({
        sku: d.sku.trim(),
        name: d.name.trim(),
        unit: d.unit,
        category: d.category,
        hs_code: d.hs_code ? normalizeHs(d.hs_code) : null,
        hs_country: d.hs_country || null,
        origin_country: d.origin_country || null,
        cas_number: d.cas_number ? (normalizeCas(d.cas_number) ?? d.cas_number) : null,
        technical_name: d.technical_name || null,
        grade: d.grade || null,
        net_weight_per_unit: d.net_weight_per_unit || null,
        weight_unit: d.net_weight_per_unit ? d.weight_unit : null,
        is_dg: d.is_dg,
      });
      const created = await create.mutateAsync(body);
      outcome.saved(body);
      setDrafted([]);
      toast(t("new.created", { sku: created.sku }), { tone: "ok", action: { label: t("new.open"), onClick: () => router.push(`/products/${created.id}`) } });
      if (another) {
        setD((x) => ({ ...blank(), category: x.category, unit: x.unit, origin_country: x.origin_country, hs_country: x.hs_country }));
        setTouched({});
        setSubmitted(false);
        return;
      }
      setD(blank());
      setTouched({});
      setSubmitted(false);
      onClose();
      if (created.is_dg) router.push(`/products/${created.id}/dg`);
    } catch (err) {
      const fields = fieldErrorsOf(err);
      const code = (err as { code?: string }).code;
      if (code === "sku_taken") fields.sku = errorText(err);
      setServer(fields);
      if (!Object.keys(fields).length) setFormError(errorText(err));
    }
  };

  const categoryOptions = PRODUCT_CATEGORIES.map((c) => ({ value: c, label: lt(`category.${c}`) }));

  return (
    <>
      <Dialog
        open={open}
        onClose={close}
        size="lg"
        title={t("new.title")}
        description={t("new.description")}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              {t("form.cancel")}
            </Button>
            <Button variant="secondary" onClick={() => void submit(true)} loading={create.isPending}>
              {t("new.createAnother")}
            </Button>
            <Button variant="primary" onClick={() => void submit(false)} loading={create.isPending}>
              {t("new.create")}
            </Button>
          </>
        }
      >
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void submit(false);
            }
          }}
          className="grid gap-x-4 gap-y-4 px-5 py-4 sm:grid-cols-2"
        >
          <div className="col-span-full flex flex-col gap-1.5 empty:hidden">
            {draft.available && (
              <Button variant="ai" className="max-md:min-h-11 max-md:w-full md:self-start" onClick={draft.open} loading={draft.pending}>
                {ui("ai.draft.button")}
              </Button>
            )}
            {stillSuggested(drafted, d).length > 0 && (
              <p data-testid="product-draft-suggested" className="m-0 text-[12.5px] text-ink-3">
                {ui("ai.suggestedValue", { value: stillSuggested(drafted, d).map((f) => f.label).join(", ") })}
              </p>
            )}
          </div>
          {formError && (
            <p role="alert" className="col-span-full m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
              {formError}
            </p>
          )}
          <TextInput label={t("fields.sku")} required mono value={d.sku} onChange={(v) => set("sku", v.toUpperCase())} onBlur={() => blur("sku")} error={show("sku")} hint={t("fields.skuHint")} autoFocus maxLength={64} />
          <TextInput label={t("fields.name")} required value={d.name} onChange={(v) => set("name", v)} onBlur={() => blur("name")} error={show("name")} />
          <Select label={t("fields.category")} value={d.category} onChange={(v) => set("category", v as ProductCategory)} options={categoryOptions} />
          <UnitPicker label={t("fields.unit")} required value={d.unit} onChange={(v) => { set("unit", v); blur("unit"); }} error={show("unit")} />
          <div className="flex min-w-0 flex-col gap-2">
            {manualHs ? (
              <TextInput label={t("fields.hs")} value={d.hs_code} onChange={(v) => set("hs_code", v)} onBlur={() => blur("hs_code")} error={show("hs_code")} hint={t("fields.hsHint")} />
            ) : (
              <HSCodePicker label={t("fields.hs")} value={d.hs_code} onChange={(v) => { set("hs_code", normalizeHs(v)); blur("hs_code"); }} country={d.hs_country || undefined} error={show("hs_code")} hint={t("fields.hsHint")} />
            )}
            <Checkbox label={t("fields.manualHs")} checked={manualHs} onChange={(on) => {
              if (!on) set("hs_code", normalizeHs(d.hs_code));
              setManualHs(on);
            }} />
          </div>
          <CountryPicker label={t("fields.hsCountry")} value={d.hs_country} onChange={(v) => set("hs_country", v)} optional />
          <CountryPicker label={t("fields.origin")} value={d.origin_country} onChange={(v) => set("origin_country", v)} optional />
          <TextInput
            label={t("fields.cas")}
            mono
            value={d.cas_number}
            onChange={(v) => set("cas_number", v)}
            onBlur={() => {
              blur("cas_number");
              const n = normalizeCas(d.cas_number);
              if (n) set("cas_number", n);
            }}
            error={show("cas_number")}
            optional
            placeholder="64-17-5"
          />
          <TextInput label={t("fields.technicalName")} value={d.technical_name} onChange={(v) => set("technical_name", v)} optional />
          <TextInput label={t("fields.grade")} value={d.grade} onChange={(v) => set("grade", v)} optional />
          <div className="grid grid-cols-[1fr_120px] gap-2">
            <NumberInput label={t("fields.netWeight")} value={d.net_weight_per_unit} onChange={(v) => set("net_weight_per_unit", v)} onBlur={() => blur("net_weight_per_unit")} scale={4} min="0" error={show("net_weight_per_unit")} optional />
            <Select label={t("fields.weightUnit")} value={d.weight_unit} onChange={(v) => set("weight_unit", v)} options={WEIGHT_UNITS.map((u) => ({ value: u, label: lt(`units.${u}`) }))} error={show("weight_unit")} />
          </div>
          <div className="flex items-end pb-1">
            <Checkbox checked={d.is_dg} onChange={(v) => set("is_dg", v)} label={t("fields.isDg")} description={t("new.dgNext")} />
          </div>
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
      </Dialog>
      {draft.element}
    </>
  );
}
