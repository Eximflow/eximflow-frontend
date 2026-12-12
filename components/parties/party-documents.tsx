"use client";

// PTY-03f Document requirements — what this customer needs on every shipment (or only when…), by stage, and who
// provides it. Every change re-plans the customer's open shipments. PTY-08 Document rule.
import { useMemo, useState } from "react";
import { AiMark, FormDraftButton, LOW_CONFIDENCE } from "@/components/ai";
import type { DraftField } from "@/lib/api/ai-drafts";
import { useDraftOutcome } from "@/lib/api/ai-drafts/form-drafts";
import { DraftMarksSync, withMarks, type DraftMarks } from "@/components/settings/draft-marks";
import { applyDocumentRequirementDraft, ruleDraftCurrent, ruleDraftedValue, ruleDraftOverLimit } from "./draft-adapters";
import { Button, DropdownMenu, EmptyState, IconButton, MultiSelect, Skeleton, Switch, countryName, useToast } from "@/components/ui";
import { IconMore, IconPlus } from "@/components/ui/icons";
import { ErrorPanel, type FieldSpec, type FormValues } from "@/components/patterns";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import { useCountries } from "@/lib/api/reference";
import {
  useArchiveDocumentRequirement,
  useCreateDocumentRequirement,
  useDocumentRequirements,
  useUpdateDocumentRequirement,
  type DocumentRequirement,
  type DocumentRequirementCreate,
  type Legalisation,
  type PartyDetail,
  type RequirementLevel,
  type RequirementStage,
  type RuleConditions,
  type RuleProvider,
} from "@/lib/api/parties";
import { DOCUMENT_TYPES, LEGALISATIONS, PROVIDERS, STAGES, availableTypes, conditionCount, sortRules, validateRule } from "@/lib/api/parties/logic";
import { FormDrawer, Section, intOrNull, issuesToErrors, orNull, usePartiesT, type PartiesT } from "./shared";

const INCOTERMS = ["EXW", "FCA", "FAS", "FOB", "CFR", "CIF", "CPT", "CIP", "DAP", "DPU", "DDP"] as const;
const MODES = ["sea", "air", "road", "rail", "multimodal"] as const;
const PAYMENTS = ["advance", "lc_sight", "lc_usance", "dp", "da", "open_account", "mixed"] as const;
const CATEGORIES = ["chemicals", "pharma", "textiles", "agri", "food", "engineering", "ceramics", "electronics", "other"] as const;

export function documentName(t: PartiesT, code: string, override?: string | null): string {
  if (override?.trim()) return override.trim();
  return code in DOCUMENT_TYPES ? t(`documentTypes.${code as "CI"}`) : code;
}

const humanise = (code: string) => code.replace(/_/g, " ").toLowerCase();

/** Plain-language "when": Always, or "Only for CIF, CIP · to Germany · sea · under an LC". */
export function whenText(t: PartiesT, level: RequirementLevel, c: RuleConditions | Record<string, unknown>): string {
  if (level === "mandatory" || conditionCount(c) === 0) return t("documentRules.levels.mandatory");
  const x = c as RuleConditions;
  const parts: string[] = [];
  if (x.incoterms?.length) parts.push(t("documentRules.when.incoterms", { list: x.incoterms.join(", ") }));
  if (x.destination_countries?.length) parts.push(t("documentRules.when.to", { list: x.destination_countries.map((k) => countryName(k)).join(", ") }));
  if (x.origin_countries?.length) parts.push(t("documentRules.when.from", { list: x.origin_countries.map((k) => countryName(k)).join(", ") }));
  if (x.transport_modes?.length) parts.push(x.transport_modes.map((m) => t(`documentRules.modes.${m}`)).join(", "));
  if (x.payment_methods?.length) parts.push(t("documentRules.when.paidBy", { list: x.payment_methods.map((m) => t(`documentRules.payments.${m}`)).join(", ") }));
  if (x.hs_prefixes?.length) parts.push(t("documentRules.when.hs", { list: x.hs_prefixes.join(", ") }));
  if (x.product_categories?.length) parts.push(x.product_categories.map((m) => t(`documentRules.categories.${m}`)).join(", "));
  if (x.lc_present === true) parts.push(t("documentRules.when.lc"));
  if (x.lc_present === false) parts.push(t("documentRules.when.noLc"));
  if (x.preference_claimed === true) parts.push(t("documentRules.when.preference"));
  if (x.product_flags_any?.length) parts.push(t("documentRules.when.flags", { list: x.product_flags_any.map(humanise).join(", ") }));
  if (x.product_flags_none?.length) parts.push(t("documentRules.when.notFlags", { list: x.product_flags_none.map(humanise).join(", ") }));
  if (x.destination_regions?.length) parts.push(t("documentRules.when.to", { list: x.destination_regions.map(humanise).join(", ") }));
  if (x.origin_regions?.length) parts.push(t("documentRules.when.from", { list: x.origin_regions.map(humanise).join(", ") }));
  if (x.packing_materials?.length) parts.push(t("documentRules.when.packing", { list: x.packing_materials.map(humanise).join(", ") }));
  if (x.trade_directions?.length) parts.push(x.trade_directions.map(humanise).join(", "));
  return parts.length ? t("documentRules.when.only", { list: parts.join(" · ") }) : t("documentRules.levels.conditional");
}

function setsText(t: PartiesT, r: Pick<DocumentRequirement, "originals" | "copies">): string | null {
  const parts: string[] = [];
  if (r.originals) parts.push(t("documentRules.originals", { count: r.originals }));
  if (r.copies) parts.push(t("documentRules.copies", { count: r.copies }));
  return parts.length ? parts.join(" + ") : null;
}

const fromFact = (r: DocumentRequirement) => !!r.notes && /^From a learned fact/i.test(r.notes);

export function PartyDocuments({ party, readOnly }: { party: PartyDetail; readOnly: boolean }) {
  const t = usePartiesT();
  const toast = useToast();
  const errorText = useErrorText();
  const canSeeArchived = usePermission("records:archived");
  const [showArchived, setShowArchived] = useState(false);
  const rules = useDocumentRequirements(party.id, showArchived && canSeeArchived);
  const archive = useArchiveDocumentRequirement(party.id);
  const [editing, setEditing] = useState<DocumentRequirement | "new" | null>(null);
  const list = useMemo(() => sortRules(rules.data ?? []), [rules.data]);

  const remove = (r: DocumentRequirement) =>
    archive.mutate(r, {
      onSuccess: () => toast(t("documentRules.archivedToast", { name: documentName(t, r.document_type_code, r.name) }), { tone: "ok" }),
      onError: (e) => toast(errorText(e), { tone: "block" }),
    });

  return (
    <Section
      title={t("tabs.documents")}
      count={list.filter((r) => !r.archived_at).length || null}
      description={t("documentRules.description")}
      actions={
        <>
          {canSeeArchived && <Switch size="sm" checked={showArchived} onChange={setShowArchived} label={t("documentRules.showArchived")} />}
          {!readOnly && (
            <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={() => setEditing("new")}>
              {t("documentRules.add")}
            </Button>
          )}
        </>
      }
    >
      {rules.isLoading ? (
        <div className="flex flex-col gap-2 p-4 md:p-5">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : rules.error ? (
        <div className="p-4">
          <ErrorPanel error={rules.error} onRetry={() => void rules.refetch()} compact />
        </div>
      ) : list.length === 0 ? (
        <EmptyState compact drawing="doc" title={t("documentRules.emptyTitle")} action={!readOnly ? <Button size="sm" onClick={() => setEditing("new")}>{t("documentRules.add")}</Button> : undefined}>
          {t("documentRules.emptyBody")}
        </EmptyState>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0" aria-label={t("tabs.documents")}>
          {list.map((r) => {
            const name = documentName(t, r.document_type_code, r.name);
            const sets = setsText(t, r);
            const meta = [
              t(`documentRules.stages.${r.needed_by_stage}`),
              t(`documentRules.providers.${r.provider}`),
              r.lead_time_days !== null ? t("documentRules.leadTime", { count: r.lead_time_days }) : null,
              sets,
              r.legalisation && r.legalisation !== "none" ? t(`documentRules.legalisation.${r.legalisation}`) : null,
            ].filter(Boolean);
            return (
              <li key={r.id} aria-label={name} className={`flex items-start gap-3 px-4 py-3 md:px-5 ${r.archived_at ? "opacity-60" : ""}`}>
                <span className="mono mt-0.5 w-16 shrink-0 truncate rounded-chip bg-subtle px-1.5 py-0.5 text-center text-[11px] text-ink-3" title={r.document_type_code}>
                  {r.document_type_code}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-[13.5px] font-medium text-ink">{name}</span>
                    {fromFact(r) && (
                      <span className="inline-flex items-center gap-1 text-[11.5px] text-ink-4">
                        <AiMark size={11} />
                        {t("documentRules.fromFact")}
                      </span>
                    )}
                    {r.archived_at && <span className="text-[11.5px] text-ink-4">{t("status.archived")}</span>}
                  </span>
                  <span className={`text-[12.5px] ${r.level === "conditional" ? "text-ink-2" : "text-ink-3"}`}>{whenText(t, r.level, r.conditions)}</span>
                  <span className="text-[12.5px] text-ink-4">{meta.join(" · ")}</span>
                  {(r.wording || r.labelling) && (
                    <span className="mt-1 text-[12.5px] text-ink-3">
                      {r.wording && <span className="block">“{r.wording}”</span>}
                      {r.labelling && <span className="block">{t("documentRules.labelling", { text: r.labelling })}</span>}
                    </span>
                  )}
                </div>
                {!readOnly && !r.archived_at && (
                  <DropdownMenu
                    label={t("documentRules.actionsFor", { name })}
                    trigger={<IconButton label={t("documentRules.actionsFor", { name })} icon={<IconMore size={16} />} size="sm" noTooltip className="max-md:size-11" />}
                    items={[
                      { key: "edit", label: t("actions.edit"), onSelect: () => setEditing(r) },
                      { kind: "separator", key: "s" },
                      { key: "archive", label: t("documentRules.archive"), tone: "danger", onSelect: () => remove(r) },
                    ]}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <RuleDrawer party={party} rule={editing === "new" ? null : editing} live={list} open={editing !== null} onClose={() => setEditing(null)} />
    </Section>
  );
}

const csv = (v: FormValues[string]) => (typeof v === "string" && v ? v.split(",").filter(Boolean) : []);
const tri = (v: FormValues[string]): boolean | null => (v === "yes" ? true : v === "no" ? false : null);

/** PTY-08 Document rule — document, when (always / only when…), stage, provider, sets, legalisation, wording. */
export function RuleDrawer({ party, rule, live, open, onClose }: { party: PartyDetail; rule: DocumentRequirement | null; live: DocumentRequirement[]; open: boolean; onClose: () => void }) {
  const t = usePartiesT();
  const toast = useToast();
  const create = useCreateDocumentRequirement(party.id);
  const update = useUpdateDocumentRequirement(party.id);
  const countries = useCountries();
  // Draft with AI (a new rule only): what the draft put in the drawer shows "Suggested by AI" until it is saved.
  const outcome = useDraftOutcome();
  const [marks, setMarks] = useState<DraftMarks>({});
  const countryOptions = useMemo(() => (countries.data ?? []).map((c) => ({ value: c.iso2, label: countryName(c.iso2) })).sort((a, b) => a.label.localeCompare(b.label)), [countries.data]);
  const typeOptions = useMemo(() => {
    const free = new Set(availableTypes(live));
    return Object.keys(DOCUMENT_TYPES).map((code) => ({ value: code, label: `${documentName(t, code)} (${code})${free.has(code) || code === rule?.document_type_code ? "" : ` · ${t("documentRules.hasRule")}`}` }));
  }, [live, rule, t]);

  const fields = useMemo<FieldSpec[]>(() => {
    const doc = t("documentRules.sections.document");
    const when = t("documentRules.sections.when");
    const how = t("documentRules.sections.how");
    const cond = (v: FormValues) => v.level !== "conditional";
    const multi = (name: string, label: string, options: { value: string; label: string }[], span?: 2): FieldSpec => ({
      name,
      label,
      type: "custom",
      section: when,
      span,
      hidden: cond,
      render: (p) => <MultiSelect id={p.id} value={csv(p.value)} options={options} disabled={p.disabled} invalid={p.invalid} onChange={(v) => p.onChange(v.join(","))} />,
    });
    return [
      { name: "document_type_code", label: t("documentRules.fields.document"), type: "select", required: !rule, readOnly: !!rule, options: typeOptions, section: doc, span: 2 },
      { name: "name", label: t("documentRules.fields.customName"), type: "text", maxLength: 120, section: doc, help: t("documentRules.fields.customNameHelp") },
      { name: "level", label: t("documentRules.fields.level"), type: "select", required: true, options: (["mandatory", "conditional"] as const).map((l) => ({ value: l, label: t(`documentRules.levels.${l}`) })), section: when },
      multi("incoterms", t("documentRules.fields.incoterms"), INCOTERMS.map((x) => ({ value: x, label: x }))),
      multi("destination_countries", t("documentRules.fields.destinations"), countryOptions),
      multi("transport_modes", t("documentRules.fields.modes"), MODES.map((m) => ({ value: m, label: t(`documentRules.modes.${m}`) }))),
      multi("payment_methods", t("documentRules.fields.payments"), PAYMENTS.map((m) => ({ value: m, label: t(`documentRules.payments.${m}`) }))),
      multi("product_categories", t("documentRules.fields.categories"), CATEGORIES.map((m) => ({ value: m, label: t(`documentRules.categories.${m}`) }))),
      { name: "hs_prefixes", label: t("documentRules.fields.hs"), type: "text", section: when, hidden: cond, placeholder: "2933, 3204", pattern: { regex: "^\\s*\\d{2,10}(\\s*,\\s*\\d{2,10})*\\s*$", message: t("documentRules.fields.hsInvalid") } },
      { name: "lc_present", label: t("documentRules.fields.lc"), type: "select", section: when, hidden: cond, options: [{ value: "yes", label: t("documentRules.fields.lcYes") }, { value: "no", label: t("documentRules.fields.lcNo") }], placeholder: t("documentRules.fields.any") },
      { name: "preference_claimed", label: t("documentRules.fields.preference"), type: "checkbox", section: when, hidden: cond },
      { name: "needed_by_stage", label: t("documentRules.fields.stage"), type: "select", required: true, options: STAGES.map((s) => ({ value: s, label: t(`documentRules.stages.${s}`) })), section: how },
      { name: "provider", label: t("documentRules.fields.provider"), type: "select", required: true, options: PROVIDERS.map((s) => ({ value: s, label: t(`documentRules.providers.${s}`) })), section: how },
      { name: "lead_time_days", label: t("documentRules.fields.leadTime"), type: "number", min: "0", max: "365", unit: t("fields.days"), section: how },
      { name: "legalisation", label: t("documentRules.fields.legalisation"), type: "select", options: LEGALISATIONS.map((s) => ({ value: s, label: t(`documentRules.legalisation.${s}`) })), section: how },
      { name: "originals", label: t("documentRules.fields.originals"), type: "number", min: "0", max: "20", section: how },
      { name: "copies", label: t("documentRules.fields.copies"), type: "number", min: "0", max: "50", section: how },
      { name: "wording", label: t("documentRules.fields.wording"), type: "textarea", span: 2, maxLength: 1000, section: how, placeholder: t("documentRules.fields.wordingHint") },
      { name: "labelling", label: t("documentRules.fields.labelling"), type: "textarea", span: 2, maxLength: 1000, section: how },
      { name: "notes", label: t("documentRules.fields.notes"), type: "textarea", span: 2, maxLength: 1000, section: how },
    ];
  }, [t, rule, typeOptions, countryOptions]);

  const initial = useMemo<FormValues>(() => {
    if (!rule) return { level: "mandatory", needed_by_stage: "docs", provider: "seller", document_type_code: availableTypes(live)[0] ?? "" };
    const c = rule.conditions as RuleConditions;
    return {
      document_type_code: rule.document_type_code,
      name: rule.name ?? "",
      level: rule.level,
      incoterms: (c.incoterms ?? []).join(","),
      destination_countries: (c.destination_countries ?? []).join(","),
      transport_modes: (c.transport_modes ?? []).join(","),
      payment_methods: (c.payment_methods ?? []).join(","),
      product_categories: (c.product_categories ?? []).join(","),
      hs_prefixes: (c.hs_prefixes ?? []).join(", "),
      lc_present: c.lc_present === true ? "yes" : c.lc_present === false ? "no" : "",
      preference_claimed: c.preference_claimed === true,
      needed_by_stage: rule.needed_by_stage,
      provider: rule.provider,
      lead_time_days: rule.lead_time_days === null ? "" : String(rule.lead_time_days),
      legalisation: rule.legalisation ?? "",
      originals: rule.originals === null ? "" : String(rule.originals),
      copies: rule.copies === null ? "" : String(rule.copies),
      wording: rule.wording ?? "",
      labelling: rule.labelling ?? "",
      notes: rule.notes ?? "",
    };
  }, [rule, live]);

  const body = (v: FormValues): DocumentRequirementCreate => {
    const level = (v.level === "conditional" ? "conditional" : "mandatory") as RequirementLevel;
    const conditions: RuleConditions =
      level === "conditional"
        ? {
            incoterms: csv(v.incoterms) as RuleConditions["incoterms"],
            destination_countries: csv(v.destination_countries),
            transport_modes: csv(v.transport_modes) as RuleConditions["transport_modes"],
            payment_methods: csv(v.payment_methods) as RuleConditions["payment_methods"],
            product_categories: csv(v.product_categories) as RuleConditions["product_categories"],
            hs_prefixes: String(v.hs_prefixes ?? "").split(",").map((x) => x.trim()).filter(Boolean),
            lc_present: tri(v.lc_present),
            preference_claimed: v.preference_claimed === true ? true : null,
          }
        : {};
    const clean = Object.fromEntries(Object.entries(conditions).filter(([, x]) => (Array.isArray(x) ? x.length > 0 : x !== null && x !== undefined))) as RuleConditions;
    return {
      document_type_code: String(v.document_type_code ?? rule?.document_type_code ?? ""),
      name: orNull(v.name),
      level,
      conditions: clean,
      needed_by_stage: (orNull(v.needed_by_stage) ?? "docs") as RequirementStage,
      provider: (orNull(v.provider) ?? "seller") as RuleProvider,
      lead_time_days: intOrNull(v.lead_time_days),
      legalisation: orNull(v.legalisation) as Legalisation | null,
      originals: intOrNull(v.originals),
      copies: intOrNull(v.copies),
      wording: orNull(v.wording),
      labelling: orNull(v.labelling),
      notes: orNull(v.notes),
    };
  };

  return (
    <FormDrawer
      open={open}
      onClose={() => {
        outcome.discarded();
        setMarks({});
        onClose();
      }}
      screen="PTY-08"
      size="md"
      title={rule ? t("documentRules.editTitle", { name: documentName(t, rule.document_type_code, rule.name) }) : t("documentRules.addTitle")}
      description={t("documentRules.drawerDescription", { party: party.display_name ?? party.legal_name })}
      fields={withMarks(fields, marks)}
      initial={initial}
      submitLabel={rule ? t("form.saveChanges") : t("documentRules.add")}
      intro={
        rule
          ? undefined
          : (form) => (
              <div className="flex flex-wrap items-center gap-2 empty:hidden">
                <FormDraftButton
                  kind="party_document_requirements"
                  subject={{ type: "party", id: party.id }}
                  outcome={outcome}
                  size="sm"
                  className="max-md:min-h-11 max-md:w-full"
                  prepare={(d) => ({
                    ...d,
                    // Text longer than its field and counts past their limit are not ticked for you: the note says why, and the form's own check shows the error if you use them.
                    fields: d.fields.map((f) => {
                      const over = ruleDraftOverLimit(f);
                      return over ? { ...f, confidence: Math.min(f.confidence, LOW_CONFIDENCE - 0.01), reasoning: t(over.kind === "text" ? "documentRules.draftTooLong" : "documentRules.draftOverLimit", { max: over.max }) } : f;
                    }),
                  })}
                  current={() => ruleDraftCurrent(form.values, String(initial.document_type_code ?? ""))}
                  apply={(picked) => {
                    const applied = applyDocumentRequirementDraft(form, picked);
                    setMarks((prev) => ({ ...prev, ...Object.fromEntries(applied.map((f: DraftField) => [f.path, { confidence: f.confidence, value: ruleDraftedValue(f) }])) }));
                    return applied;
                  }}
                />
                <DraftMarksSync values={form.values} marks={marks} onChange={setMarks} />
              </div>
            )
      }
      check={(v) => issuesToErrors(validateRule(body(v), live, rule?.id), (i) => t(`documentRules.issues.${i.code}`), { conditions: "incoterms" })}
      onSubmit={async (v) => {
        const b = body(v);
        const patch: Partial<DocumentRequirementCreate> = { ...b };
        delete patch.document_type_code;
        const res = rule ? await update.mutateAsync({ rule, patch }) : await create.mutateAsync(b);
        outcome.saved(b);
        const refreshed = "shipments_refreshed" in res ? (res as { shipments_refreshed: number }).shipments_refreshed : 0;
        toast(rule ? t("documentRules.saved") : t("documentRules.added"), { tone: "ok", description: t("documentRules.refreshed", { count: refreshed }) });
      }}
    />
  );
}
