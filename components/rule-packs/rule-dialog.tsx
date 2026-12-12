"use client";

// SET-12 Rule editor: which document a lane needs, when, from whom, and the conditions that switch it on.
import { useMemo, useState } from "react";
import { DOCUMENT_TYPE_NAMES, REGIONS, ruleErrors, ruleKeyFrom, STAGE_ORDER, type RuleConditions, type RuleSpec } from "@/lib/api/rule-packs";
import { Button, Checkbox, Dialog, DialogFooter, MultiSelect, NumberInput, Select, TextInput, Textarea } from "@/components/ui";
import { countryName } from "@/components/ui/display";
import { useCountries } from "@/lib/api/reference";
import { useSettingsT } from "@/components/settings/kit";

const PROVIDERS: RuleSpec["provider"][] = ["seller", "buyer", "supplier", "forwarder", "carrier", "broker", "authority", "inspection_agency", "insurer", "bank", "us"];
const INCOTERMS = ["EXW", "FCA", "FAS", "FOB", "CFR", "CIF", "CPT", "CIP", "DAP", "DPU", "DDP"] as const;
const PAYMENTS = ["advance", "lc_sight", "lc_usance", "dp", "da", "open_account", "mixed"] as const;
const MODES = ["sea", "air", "road", "rail", "multimodal"] as const;
const CATEGORIES = ["chemicals", "pharma", "textiles", "agri", "food", "engineering", "ceramics", "electronics", "other"] as const;
const FLAGS = ["dangerous_goods", "perishable", "organic", "plant_origin", "animal_origin", "food", "pharma_api", "childrens_product", "metal_scrap", "temperature_controlled"] as const;
const PACKING = ["wood", "non_wood", "mixed"] as const;

function useCountriesOptions() {
  const q = useCountries();
  return useMemo(() => (q.data ?? []).map((c) => ({ value: c.iso2, label: countryName(c.iso2), hint: c.iso2 })).sort((a, b) => a.label.localeCompare(b.label)), [q.data]);
}

export const blankRule = (): RuleSpec => ({ name: "", rule_key: "", document_type_code: "", needed_by_stage: "docs", provider: "seller", level: "mandatory", side: "any", is_active: true, priority: 100, lead_time_days: null, note: null, source_citation: null, conditions: {} });

type TriState = "any" | "yes" | "no";
const tri = (v: boolean | null | undefined): TriState => (v === true ? "yes" : v === false ? "no" : "any");
const fromTri = (v: TriState) => (v === "yes" ? true : v === "no" ? false : null);

export function RuleDialog({ open, rule, others, onClose, onSave, saving }: { open: boolean; rule: RuleSpec | null; others: RuleSpec[]; onClose: () => void; onSave: (r: RuleSpec) => Promise<unknown> | void; saving?: boolean }) {
  const { t } = useSettingsT();
  const isNew = !rule?.rule_key;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={rule?.name ? t("rulePacks.rule.editTitle", { name: rule.name }) : t("rulePacks.rule.newTitle")}
      description={t("rulePacks.rule.description")}
      size="xl"
      footer={
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="rule-form" variant="primary" loading={saving}>
            {t("rulePacks.rule.save")}
          </Button>
        </DialogFooter>
      }
    >
      {open && <RuleForm key={rule?.rule_key || "new"} initial={rule ?? blankRule()} isNew={isNew} others={others} onSave={onSave} />}
    </Dialog>
  );
}

function RuleForm({ initial, isNew, others, onSave }: { initial: RuleSpec; isNew: boolean; others: RuleSpec[]; onSave: (r: RuleSpec) => Promise<unknown> | void }) {
  const { t, tx } = useSettingsT();
  const countries = useCountriesOptions();
  const [r, setR] = useState<RuleSpec>(initial);
  const [keyTouched, setKeyTouched] = useState(!isNew);
  const [tried, setTried] = useState(false);
  const c = r.conditions ?? {};
  const setC = (patch: Partial<RuleConditions>) => setR((x) => ({ ...x, conditions: { ...(x.conditions ?? {}), ...patch } }));
  const otherRules = others.filter((o) => o.rule_key !== initial.rule_key);
  const errors = tried ? ruleErrors(r, otherRules) : {};
  const docs = useMemo(() => Object.entries(DOCUMENT_TYPE_NAMES).map(([code, name]) => ({ value: code, label: name, hint: code })).sort((a, b) => a.label.localeCompare(b.label)), []);
  const opts = (prefix: string, list: readonly string[]) => list.map((v) => ({ value: v, label: tx(`rulePacks.${prefix}.${v}`) }));
  const regions = Object.keys(REGIONS).map((r) => ({ value: r, label: r }));
  const err = (k: string) => (errors[k] ? tx(`rulePacks.rule.errors.${k}`) : undefined);

  return (
    <form
      id="rule-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        setTried(true);
        if (Object.keys(ruleErrors(r, otherRules)).length) return;
        await onSave({ ...r, name: r.name.trim() });
      }}
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-3.5">
          <TextInput
            label={t("rulePacks.rule.fields.name")}
            value={r.name}
            onChange={(name) => setR((x) => ({ ...x, name, rule_key: keyTouched ? x.rule_key : ruleKeyFrom(name, otherRules.map((o) => o.rule_key)) }))}
            error={err("name")}
            placeholder={t("rulePacks.rule.placeholders.name")}
          />
          <TextInput label={t("rulePacks.rule.fields.key")} value={r.rule_key} onChange={(rule_key) => (setKeyTouched(true), setR((x) => ({ ...x, rule_key })))} mono error={err("rule_key")} hint={t("rulePacks.rule.help.key")} disabled={!isNew} />
          <Select label={t("rulePacks.rule.fields.document")} value={r.document_type_code ?? ""} onChange={(document_type_code) => setR((x) => ({ ...x, document_type_code }))} options={docs} error={err("document_type_code")} placeholder={t("rulePacks.rule.chooseDocument")} />
          <div className="grid grid-cols-2 gap-3">
            <Select label={t("rulePacks.rule.fields.stage")} value={r.needed_by_stage} onChange={(v) => setR((x) => ({ ...x, needed_by_stage: v as RuleSpec["needed_by_stage"] }))} options={STAGE_ORDER.map((s) => ({ value: s, label: tx(`rulePacks.stages.${s}`) }))} />
            <Select label={t("rulePacks.rule.fields.provider")} value={r.provider} onChange={(v) => setR((x) => ({ ...x, provider: v as RuleSpec["provider"] }))} options={opts("providers", PROVIDERS)} />
            <Select label={t("rulePacks.rule.fields.level")} value={r.level ?? "mandatory"} onChange={(v) => setR((x) => ({ ...x, level: v as RuleSpec["level"] }))} options={opts("levels", ["mandatory", "conditional"])} />
            <Select label={t("rulePacks.rule.fields.side")} value={r.side ?? "any"} onChange={(v) => setR((x) => ({ ...x, side: v as RuleSpec["side"] }))} options={opts("sides", ["any", "origin", "destination"])} />
            <NumberInput label={t("rulePacks.rule.fields.lead")} value={r.lead_time_days == null ? "" : String(r.lead_time_days)} onChange={(v) => setR((x) => ({ ...x, lead_time_days: v === "" ? null : Number(v) }))} min="0" max="365" error={err("lead_time_days")} hint={t("rulePacks.rule.help.lead")} />
            <div className="flex items-end pb-2">
              <Checkbox checked={r.is_active !== false} onChange={(on) => setR((x) => ({ ...x, is_active: on === true }))} label={t("rulePacks.rule.fields.active")} />
            </div>
          </div>
          <Textarea label={t("rulePacks.rule.fields.note")} value={r.note ?? ""} onChange={(note) => setR((x) => ({ ...x, note: note || null }))} rows={2} />
          <TextInput label={t("rulePacks.rule.fields.source")} value={r.source_citation ?? ""} onChange={(s) => setR((x) => ({ ...x, source_citation: s || null }))} placeholder={t("rulePacks.rule.placeholders.source")} />
        </div>
        <fieldset className="m-0 flex flex-col gap-3.5 border-0 p-0">
          <legend className="mb-1 text-[13px] font-semibold text-ink">{t("rulePacks.rule.conditions")}</legend>
          <p className="m-0 -mt-2 text-[12.5px] text-ink-4">{t("rulePacks.rule.conditionsHelp")}</p>
          <MultiSelect label={t("rulePacks.rule.fields.directions")} value={c.trade_directions ?? []} onChange={(v) => setC({ trade_directions: v as RuleConditions["trade_directions"] })} options={opts("directions", ["export", "import"])} />
          <div className="grid grid-cols-2 gap-3">
            <MultiSelect label={t("rulePacks.rule.fields.destCountries")} value={c.destination_countries ?? []} onChange={(v) => setC({ destination_countries: v })} options={countries} />
            <MultiSelect label={t("rulePacks.rule.fields.destRegions")} value={c.destination_regions ?? []} onChange={(v) => setC({ destination_regions: v })} options={regions} />
            <MultiSelect label={t("rulePacks.rule.fields.originCountries")} value={c.origin_countries ?? []} onChange={(v) => setC({ origin_countries: v })} options={countries} />
            <MultiSelect label={t("rulePacks.rule.fields.originRegions")} value={c.origin_regions ?? []} onChange={(v) => setC({ origin_regions: v })} options={regions} />
          </div>
          <TextInput label={t("rulePacks.rule.fields.hs")} value={(c.hs_prefixes ?? []).join(", ")} onChange={(v) => setC({ hs_prefixes: v.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean) })} mono hint={t("rulePacks.rule.help.hs")} error={errors.conditions} />
          <div className="grid grid-cols-2 gap-3">
            <MultiSelect label={t("rulePacks.rule.fields.categories")} value={c.product_categories ?? []} onChange={(v) => setC({ product_categories: v as RuleConditions["product_categories"] })} options={opts("categories", CATEGORIES)} />
            <MultiSelect label={t("rulePacks.rule.fields.flagsAny")} value={c.product_flags_any ?? []} onChange={(v) => setC({ product_flags_any: v as RuleConditions["product_flags_any"] })} options={opts("flags", FLAGS)} />
            <MultiSelect label={t("rulePacks.rule.fields.incoterms")} value={c.incoterms ?? []} onChange={(v) => setC({ incoterms: v as RuleConditions["incoterms"] })} options={INCOTERMS.map((i) => ({ value: i, label: i }))} />
            <MultiSelect label={t("rulePacks.rule.fields.payments")} value={c.payment_methods ?? []} onChange={(v) => setC({ payment_methods: v as RuleConditions["payment_methods"] })} options={opts("payments", PAYMENTS)} />
            <MultiSelect label={t("rulePacks.rule.fields.modes")} value={c.transport_modes ?? []} onChange={(v) => setC({ transport_modes: v as RuleConditions["transport_modes"] })} options={opts("modes", MODES)} />
            <MultiSelect label={t("rulePacks.rule.fields.packing")} value={c.packing_materials ?? []} onChange={(v) => setC({ packing_materials: v as RuleConditions["packing_materials"] })} options={opts("packing", PACKING)} />
            <Select label={t("rulePacks.rule.fields.lc")} value={tri(c.lc_present)} onChange={(v) => setC({ lc_present: fromTri(v as TriState) })} options={opts("tri", ["any", "yes", "no"])} />
            <Select label={t("rulePacks.rule.fields.preference")} value={tri(c.preference_claimed)} onChange={(v) => setC({ preference_claimed: fromTri(v as TriState) })} options={opts("tri", ["any", "yes", "no"])} />
          </div>
        </fieldset>
      </div>
    </form>
  );
}
