"use client";

// TPL-03 Buyer variant
// Per-buyer settings for one document type: the language the buyer's documents print in (it wins over the
// party's language), the template it starts from, layout options (HS codes, net weight, origin per line, prices on
// the packing list, the buyer's PO, amount in words) and wording (declaration, payment note, marks, footer).
// One variant per buyer and type. The preview shows the template in the chosen language.
import { useMemo, useState } from "react";
import { ApiError } from "@/lib/api/core";
import { usePermission } from "@/lib/permissions";
import { useDebounced } from "@/components/patterns";
import { Button, Checkbox, Combobox, Dialog, Select, Textarea, type Option } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { useArchiveVariant, useCreateVariant, useParties, useTemplatePreview, useTemplateVariants, useUpdateVariant, type BuiltinTemplate, type ComposeDocType, type DocumentTemplate, type PartyRole, type VariantOptions, type VariantWordingSlot } from "@/lib/api/documents";
import { availableLanguages, defaultVariantOptions, pickTemplate } from "@/lib/api/documents/logic";
import { useLanguageName } from "./generate-dialog";
import { HtmlSheet, useDocT, useErrorCopy } from "./shared";

/** Languages the backend says compose can print (422 `language_unavailable`, `available`), from the problem body. */
function availableFrom(e: unknown): string[] {
  const p = e instanceof ApiError ? (e.problem as ApiError["problem"] & { available?: unknown }) : null;
  const list = p?.details?.available ?? p?.available;
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
}

const OPTIONS: (keyof VariantOptions)[] = ["show_hs_codes", "show_net_weight", "show_origin_per_line", "show_unit_prices", "show_buyer_po", "amount_in_words"];
/** Who can have a buyer variant (the backend accepts customers and consignees only). */
const BUYER_ROLES: PartyRole[] = ["customer", "consignee"];
const SLOTS: VariantWordingSlot[] = ["declaration", "payment_note", "marks_note", "footer"];

export function VariantDialog({ type, variantId, templates, builtins, onClose, initialTemplateId }: { type: ComposeDocType; variantId: string | null; templates: DocumentTemplate[]; builtins: BuiltinTemplate[]; onClose: () => void; /** The template a new variant starts on (a template just drafted from a sample). */ initialTemplateId?: string }) {
  const t = useDocT();
  const toast = useToast();
  const errorText = useErrorCopy();
  const languageName = useLanguageName();
  const canManage = usePermission("settings:manage");
  const variants = useTemplateVariants(type);
  const existing = variantId ? (variants.data ?? []).find((v) => v.id === variantId) ?? null : null;
  const create = useCreateVariant(type);
  const update = useUpdateVariant(type);
  const archive = useArchiveVariant(type);
  const [q, setQ] = useState("");
  const parties = useParties(q, { roles: BUYER_ROLES });

  const [party, setParty] = useState(existing?.party_id ?? "");
  const [locale, setLocale] = useState(existing?.locale ?? "");
  const [templateId, setTemplateId] = useState(existing?.template_id ?? initialTemplateId ?? "");
  const [options, setOptions] = useState<VariantOptions>(existing?.options ?? defaultVariantOptions(type));
  const [wording, setWording] = useState<Partial<Record<VariantWordingSlot, string>>>(() => Object.fromEntries(SLOTS.map((k) => [k, existing?.wording[k] ?? ""])));
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const readOnly = !canManage;

  const taken = useMemo(() => new Set((variants.data ?? []).filter((v) => !v.archived_at && v.id !== variantId).map((v) => v.party_id)), [variants.data, variantId]);
  const partyOptions = useMemo<Option[]>(() => (parties.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.country ?? undefined, disabled: taken.has(p.id), description: taken.has(p.id) ? t("variants.hasVariant") : p.language ? languageName(p.language) : undefined })), [parties.data, taken, t, languageName]);
  const chosenParty = (parties.data ?? []).find((p) => p.id === party);
  const effectiveLocale = locale || chosenParty?.language || "en";
  const langs = availableLanguages(templates, builtins, type);
  const langOptions = useMemo<Option[]>(() => [{ value: "", label: t("variants.partyLanguage", { language: chosenParty?.language ? languageName(chosenParty.language) : t("variants.workspaceLanguage") }) }, ...langs.map((l) => ({ value: l, label: languageName(l), hint: l }))], [langs, chosenParty, languageName, t]);
  const templateOptions = useMemo<Option[]>(() => [{ value: "", label: t("variants.defaultTemplate") }, ...templates.map((x) => ({ value: x.id, label: x.name, hint: x.locale.toUpperCase() }))], [templates, t]);
  const picked = pickTemplate(templates, builtins, type, { locale: effectiveLocale, templateId: templateId || null });
  const source = picked.kind === "workspace" ? picked.template.source : (picked.template?.source ?? "");
  const debounced = useDebounced(source, 250);
  const preview = useTemplatePreview(debounced ? { document_type_code: type, source: debounced, letterhead_lines: picked.kind === "workspace" ? picked.template.letterhead_lines : [] } : null);
  const languageAvailable = langs.includes(effectiveLocale.split("-")[0]);

  const failure = (e: unknown): string => {
    const code = e instanceof ApiError ? e.code : undefined;
    if (code === "language_unavailable") {
      const available = availableFrom(e);
      const wanted = languageName(locale || effectiveLocale);
      return available.length ? t("variants.errors.language_unavailable", { language: wanted, available: available.map(languageName).join(", ") }) : t("variants.errors.language_unavailableNone", { language: wanted });
    }
    if (code === "variant_party_invalid") return t("variants.errors.variant_party_invalid");
    if (code === "variant_exists") return t("variants.errors.variant_exists");
    if (code === "variant_wording_invalid") return t("variants.errors.variant_wording_invalid");
    if (code === "variant_template_mismatch") return t("variants.errors.variant_template_mismatch");
    return errorText(e);
  };

  const save = async () => {
    setError(null);
    if (!party) return setError(t("variants.partyRequired"));
    // The backend merges only the fields that are sent: an edit sends null for a cleared slot (and for the language
    // when it goes back to the buyer's own); a new variant just leaves unset ones out.
    const text = (k: VariantWordingSlot) => wording[k]?.trim() || null;
    const edited = Object.fromEntries(SLOTS.map((k) => [k, text(k)]));
    const created = Object.fromEntries(SLOTS.filter((k) => text(k)).map((k) => [k, text(k)]));
    try {
      if (existing) await update.mutateAsync({ id: existing.id, version: existing.version, body: { locale: locale || null, template_id: templateId || null, options, wording: edited, notes: notes.trim() || null } });
      else await create.mutateAsync({ party_id: party, locale: locale || undefined, template_id: templateId || null, options, wording: created, notes: notes.trim() || null });
      toast(existing ? t("variants.saved", { party: existing.party_name }) : t("variants.created", { party: chosenParty?.name ?? "" }), { tone: "ok" });
      onClose();
    } catch (e) {
      setError(failure(e));
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="xl"
      title={existing ? t("variants.editTitle", { party: existing.party_name }) : t("variants.newTitle")}
      description={t("variants.description")}
      footer={
        readOnly ? (
          <Button variant="secondary" onClick={onClose}>
            {t("common.close")}
          </Button>
        ) : (
          <>
            {existing && (
              <Button
                variant="ghost"
                className="me-auto"
                loading={archive.isPending}
                onClick={() => archive.mutate({ id: existing.id, version: existing.version }, { onSuccess: () => (toast(t("variants.archived", { party: existing.party_name })), onClose()), onError: (e) => setError(failure(e)) })}
              >
                {t("variants.archive")}
              </Button>
            )}
            <Button variant="secondary" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" onClick={save} loading={create.isPending || update.isPending}>
              {existing ? t("variants.save") : t("variants.create")}
            </Button>
          </>
        )
      }
    >
      <div className="grid gap-5 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <form
          noValidate
          className="flex min-w-0 flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <p className="m-0 text-[13px] leading-[19px] text-ink-3">{t("variants.helper")}</p>
          <Combobox label={t("variants.party")} value={party} onChange={(v) => setParty(v)} options={partyOptions} onQueryChange={setQ} serverFiltered disabled={!!existing || readOnly} selectedOption={existing && !partyOptions.some((o) => o.value === existing.party_id) ? { value: existing.party_id, label: existing.party_name } : undefined} placeholder={t("variants.partyPlaceholder")} />
          <div className="grid gap-4 md:grid-cols-2">
            <Select label={t("variants.language")} value={locale} onChange={setLocale} options={langOptions} disabled={readOnly} hint={languageAvailable ? t("variants.languageHint") : t("variants.languageMissing", { language: languageName(effectiveLocale) })} />
            <Select label={t("variants.template")} value={templateId} onChange={setTemplateId} options={templateOptions} disabled={readOnly} />
          </div>
          <fieldset className="m-0 grid gap-2 border-0 p-0 md:grid-cols-2">
            <legend className="mb-1.5 p-0 text-[13px] font-medium text-ink-2">{t("variants.layout")}</legend>
            {OPTIONS.map((k) => (
              <Checkbox key={k} checked={options[k]} onChange={(v) => setOptions((o) => ({ ...o, [k]: v }))} label={t(`variants.options.${k}`)} disabled={readOnly} />
            ))}
          </fieldset>
          <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
            <legend className="mb-1.5 p-0 text-[13px] font-medium text-ink-2">{t("variants.wording")}</legend>
            {SLOTS.map((s) => (
              <Textarea key={s} label={t(`variants.slots.${s}`)} value={wording[s] ?? ""} onChange={(v) => setWording((w) => ({ ...w, [s]: v }))} rows={2} disabled={readOnly} placeholder={t(`variants.placeholders.${s}`)} />
            ))}
          </fieldset>
          <Textarea label={t("variants.notes")} value={notes} onChange={setNotes} rows={2} disabled={readOnly} />
          {error && (
            <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
              {error}
            </p>
          )}
        </form>
        <aside className="flex min-w-0 flex-col gap-2 max-lg:hidden">
          <span className="eyebrow">{t("variants.printsIn", { language: languageName(picked.kind === "workspace" ? picked.template.locale : (picked.template?.locale ?? effectiveLocale)) })}</span>
          <div className="rounded-card border border-hairline bg-sunken p-3">
            <HtmlSheet title={t("variants.preview")} html={preview.data} loading={preview.isFetching} stale={preview.isFetching} error={preview.error} toolbar={false} />
          </div>
          <p className="m-0 text-[12px] leading-[17px] text-ink-4">{t("variants.previewNote")}</p>
        </aside>
      </div>
    </Dialog>
  );
}
