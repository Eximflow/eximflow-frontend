"use client";

// DOC-03 Generate document
// Draft a document from a shipment's, order's, quotation's or purchase order's data: pick the type and the record,
// see the template and the language it prints in (the buyer's), and what's missing before drafting. The draft is
// proposed for finalising (an approval); nothing is sent. AI assist is the twin of drafting from records only.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { usePermission } from "@/lib/permissions";
import { cn } from "@/lib/cn";
import { isApiError } from "@/lib/api/core/errors";
import { useAiFeature } from "@/lib/api/me";
import { useDebounced } from "@/components/patterns";
import { AiLabel, AiMark } from "@/components/ai";
import { Button, Combobox, DateInput, Dialog, Select, Switch, type Option } from "@/components/ui";
import { IconAlert, IconArrowRight, IconCheckCircle, IconInfo } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import {
  useBuiltinTemplates,
  useDocumentPreview,
  useGenerateDocument,
  useGeneratedDocuments,
  useRecordBrief,
  useRecordOptions,
  useTemplateVariants,
  useTemplates,
  type ComposeDocType,
  type GenerateRequest,
  type RecordKind,
} from "@/lib/api/documents";
import { AD_LETTER_PURPOSES, COMPOSE_TYPES, PACK_REFUSALS, composeSubject, documentLocale, fixHref, offeredTypes, pickTemplate, purposeFor, typePurposes, variantFor } from "@/lib/api/documents/logic";
import { useWorkspace } from "@/lib/api/workspace/hooks"; // new document types
import { subjectHref } from "@/components/shell/subject-links";
import { HtmlSheet, useDocT, useErrorCopy, useTypeNames } from "./shared";

/** What the dialog shows when drafting or the preview is refused: the sentence, whether something is missing, and the API's code. */
interface Problem {
  text: string;
  missing: boolean;
  code?: string;
  purposes?: string[];
}

function problemOf(e: unknown, errorText: (e: unknown) => string): Problem {
  const code = isApiError(e) ? e.code : undefined;
  const list = isApiError(e) ? e.problem.details?.purposes : undefined;
  const purposes = Array.isArray(list) ? list.filter((p): p is string => typeof p === "string") : undefined;
  return { text: errorText(e), missing: isApiError(e, "validation") || isApiError(e, "conflict"), code, ...(purposes?.length ? { purposes } : {}) };
}

const SUBJECT_PARAM: Record<RecordKind, keyof Pick<GenerateRequest, "shipment_id" | "sales_order_id" | "quotation_id" | "purchase_order_id">> = {
  shipment: "shipment_id",
  sales_order: "sales_order_id",
  quotation: "quotation_id",
  purchase_order: "purchase_order_id",
};

/** "pt-BR" → "Portuguese (Brazil)" in the viewer's language. */
export function useLanguageName(): (locale: string) => string {
  return useMemo(() => {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames(undefined, { type: "language" });
    } catch {
      names = null;
    }
    return (locale: string) => {
      try {
        return names?.of(locale) ?? locale;
      } catch {
        return locale;
      }
    };
  }, []);
}

export function GenerateDialog({ open, onClose, initial }: { open: boolean; onClose: () => void; initial: { type?: string | null; kind?: string | null; recordId?: string | null } }) {
  const t = useDocT();
  const router = useRouter();
  const toast = useToast();
  const errorText = useErrorCopy();
  const typeName = useTypeNames();
  const languageName = useLanguageName();
  const drafting = useAiFeature("document_drafting");
  const generate = useGenerateDocument();

  const initialType = (COMPOSE_TYPES.some((c) => c.type === initial.type) ? initial.type : "CI") as ComposeDocType;
  const [type, setType] = useState<ComposeDocType>(initialType);
  const kind = composeSubject(type) as RecordKind;
  const initialKind = initial.kind ?? "shipment";
  const [recordId, setRecordId] = useState<string>(initialKind === kind ? (initial.recordId ?? "") : "");
  const [recordQ, setRecordQ] = useState("");
  // Drafting is separate from managing the workspace template catalogue.
  const canManageTemplates = usePermission("settings:manage");
  const canReadTrade = usePermission("trade:read");
  const [selectedTemplate, setTemplateId] = useState("");
  const templateId = canManageTemplates ? selectedTemplate : "";
  const [docDate, setDocDate] = useState<string | null>(null);
  const [aiAssist, setAiAssist] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  // new document types: what an AD bank letter is for, and the purposes the API named when it refused ours
  const [purpose, setPurpose] = useState("");
  const [apiPurposes, setApiPurposes] = useState<string[] | null>(null);
  const changeType = (next: ComposeDocType) => {
    setType(next);
    setPurpose("");
    setApiPurposes(null);
    setProblem(null);
  };

  // A different kind of record when the type changes (CI → shipment, PI → sales order).
  const [lastKind, setLastKind] = useState(kind);
  if (kind !== lastKind) {
    setLastKind(kind);
    setRecordId("");
    setTemplateId("");
    setProblem(null);
  }

  const records = useRecordOptions(kind, recordQ, { enabled: open });
  const brief = useRecordBrief(kind, recordId || null);
  const templates = useTemplates(type, { enabled: open && canManageTemplates });
  const builtins = useBuiltinTemplates(open && canManageTemplates);
  const catalogue = canManageTemplates ? builtins.data : undefined;
  const variants = useTemplateVariants(open && canReadTrade ? type : null);
  // The generated row does not say which purpose a letter to the AD bank was for, so none is offered as the latest.
  const existing = useGeneratedDocuments({ type, [SUBJECT_PARAM[kind]]: recordId || undefined }, { enabled: open && !!recordId && type !== "AD_LETTER", limit: 20 });
  const country = useWorkspace().data?.country; // new document types: the pack documents follow the home country
  const purposes = typePurposes(type, apiPurposes ? { purposes: apiPurposes } : null);

  const variant = variantFor(variants.data ?? [], type, brief.data?.party_id);
  const locale = documentLocale({ variant, buyerLanguage: brief.data?.party_language });
  const picked = pickTemplate(canManageTemplates ? templates.items : [], catalogue ?? [], type, { locale, variant: variant ? null : undefined, templateId: templateId || null });
  const printedLocale = picked.kind === "workspace" ? picked.template.locale : (picked.template?.locale ?? "en");

  const latest = type === "AD_LETTER" ? undefined : existing.items.find((g) => g.status !== "superseded");
  const finalised = latest && latest.status === "issued";

  const request = useMemo<GenerateRequest | null>(
    () => {
      if (!recordId || (type === "AD_LETTER" && !purpose)) return null;
      const chosen = purposeFor(type, purpose);
      return { type, [SUBJECT_PARAM[kind]]: recordId, template_id: templateId || null, doc_date: docDate, ai_assist: false, ...(chosen ? { purpose: chosen } : {}) };
    },
    [type, kind, recordId, templateId, docDate, purpose],
  );
  const debounced = useDebounced(request, 350);
  const preview = useDocumentPreview(debounced, { enabled: open && !!debounced });
  // What the preview says is missing shows until the person changes the request; a failed draft says why.
  const previewProblem = preview.error ? problemOf(preview.error, errorText) : null;
  // A refused purpose in the preview also brings the API's own list.
  if (previewProblem?.purposes && previewProblem.purposes.join() !== apiPurposes?.join()) setApiPurposes(previewProblem.purposes);
  const shown = problem ?? previewProblem;
  // The API's own list of purposes replaces ours, and the field says what is wrong.
  const purposeProblem = shown && (shown.code === "purpose_required" || shown.code === "purpose_unknown") ? shown : null;
  const purposeList = purposeProblem?.purposes ?? apiPurposes ?? purposes;

  const typeOptions = useMemo<Option[]>(
    () => offeredTypes(COMPOSE_TYPES, catalogue, country).map((c) => ({ value: c.type, label: typeName(c.type), hint: c.type, group: t(`generate.groups.${c.subject}`) })),
    [typeName, t, catalogue, country],
  );
  const recordOptions = useMemo<Option[]>(() => {
    const list = (records.data ?? []).map((r) => ({ value: r.id, label: r.ref, hint: r.party_name ?? undefined }));
    if (brief.data && !list.some((o) => o.value === brief.data!.id)) list.unshift({ value: brief.data.id, label: brief.data.ref, hint: brief.data.party_name ?? undefined });
    return list;
  }, [records.data, brief.data]);
  const templateOptions: Option[] = [
    { value: "", label: t("generate.templateAuto"), description: t("generate.templateAutoHint", { language: languageName(locale) }) },
    ...templates.items.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name, hint: x.locale.toUpperCase(), description: x.variant !== "standard" ? x.variant : undefined })),
  ];

  const draft = async () => {
    if (!request) return;
    setProblem(null);
    try {
      const gen = await generate.mutateAsync({ ...request, ai_assist: drafting.enabled && aiAssist });
      toast(t("generate.done", { title: `${typeName(gen.document_type_code)} ${gen.doc_number}`, version: gen.document_version }), {
        tone: "ok",
        description: gen.status === "blocked" ? t("generate.doneBlocked") : t("generate.doneProposed"),
      });
      onClose();
      router.push(`/documents/${gen.document_id}/edit`);
    } catch (e) {
      const next = problemOf(e, errorText);
      if (next.purposes) setApiPurposes(next.purposes);
      setProblem(next);
    }
  };

  const recordHref = recordId ? subjectHref(kind, recordId) : null;
  const purposeLabel = (p: string) => (AD_LETTER_PURPOSES.includes(p) ? t(`generate.purpose.options.${p}` as "generate.purpose.options.bill_submission") : p.replace(/_/g, " "));
  // new document types: the screen that fixes what the refusal names
  const fix = shown?.code ? PACK_REFUSALS[shown.code] : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      dismissible={!generate.isPending}
      title={t("generate.title")}
      description={t("generate.description")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={generate.isPending}>
            {t("common.cancel")}
          </Button>
          {finalised && latest ? (
            <Button variant="primary" onClick={() => router.push(`/documents/${latest.document_id}?revise=1`)} iconEnd={<IconArrowRight size={14} className="rtl:-scale-x-100" />}>
              {t("generate.revise", { number: latest.doc_number })}
            </Button>
          ) : (
            <Button variant="primary" onClick={draft} loading={generate.isPending} disabled={!request}>
              {latest ? t("generate.submitNext", { title: typeName(type), version: latest.document_version + 1 }) : t("generate.submit", { title: typeName(type) })}
            </Button>
          )}
        </>
      }
    >
      <div className="grid min-h-0 gap-5 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <form
          noValidate
          className="flex min-w-0 flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void draft();
          }}
        >
          <Select label={t("generate.type")} value={type} onChange={(v) => changeType(v as ComposeDocType)} options={typeOptions} />
          {type === "AD_LETTER" && (
            <Select
              label={t("generate.purpose.label")}
              required
              value={purpose}
              onChange={(v) => {
                setPurpose(v);
                setProblem(null);
              }}
              options={purposeList.map((p) => ({ value: p, label: purposeLabel(p) }))}
              placeholder={t("generate.purpose.placeholder")}
              hint={t("generate.purpose.hint")}
              error={purposeProblem?.text}
            />
          )}
          <Combobox
            label={t(`generate.record.${kind}`)}
            value={recordId}
            onChange={(v) => setRecordId(v)}
            options={recordOptions}
            onQueryChange={setRecordQ}
            serverFiltered
            loading={records.isFetching}
            placeholder={t("generate.recordPlaceholder")}
            emptyText={t("generate.recordEmpty")}
            hint={t(`generate.recordHint.${kind}`)}
          />
          <div className="grid gap-4 md:grid-cols-2">
            {canManageTemplates ? (
              <Select label={t("generate.template")} value={templateId} onChange={setTemplateId} options={templateOptions} />
            ) : (
              <span className="self-center text-[13px] text-ink-2">{t("generate.template")} · {t("generate.templateAuto")}</span>
            )}
            <DateInput label={t("generate.date")} value={docDate} onChange={setDocDate} hint={t("generate.dateHint")} />
          </div>

          {recordId && canManageTemplates && (
            <div className="flex flex-col gap-1 rounded-card border border-line-soft bg-subtle px-3.5 py-3 text-[13px] text-ink-2">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-ink-4">{t("generate.printsIn")}</span>
                <span className="font-medium text-ink">{languageName(printedLocale)}</span>
              </span>
              <span className="text-[12.5px] leading-[18px] text-ink-4">
                {variant ? t("generate.languageVariant", { party: variant.party_name }) : brief.data?.party_language ? t("generate.languageBuyer", { party: brief.data.party_name ?? "" }) : t("generate.languageWorkspace")}
                {" · "}
                {picked.kind === "workspace" ? t("generate.templateWorkspace", { name: picked.template.name }) : t("generate.templateBuiltin")}
              </span>
            </div>
          )}

          {latest && (
            <p className={cn("m-0 flex items-start gap-2 rounded-control px-3 py-2 text-[13px] leading-[18px]", finalised ? "bg-warn-tint text-warn-ink" : "bg-subtle text-ink-3")}>
              <IconInfo size={14} className="mt-0.5 shrink-0" />
              <span>
                {finalised ? t("generate.existsFinal", { number: latest.doc_number, version: latest.document_version }) : t("generate.exists", { number: latest.doc_number, version: latest.document_version, next: latest.document_version + 1 })}{" "}
                <Link href={`/documents/${latest.document_id}${finalised ? "" : "/edit"}`} className="font-medium text-action hover:underline">
                  {t("generate.openExisting")}
                </Link>
              </span>
            </p>
          )}

          <div className={cn("flex flex-col gap-1 rounded-card border px-3.5 py-3", drafting.enabled ? "border-hairline bg-panel" : "border-line-soft bg-subtle")}>
            {drafting.enabled ? (
              <>
                <Switch checked={aiAssist} onChange={setAiAssist} label={<AiLabel>{t("generate.aiAssist")}</AiLabel>} description={t("generate.aiAssistHint")} />
              </>
            ) : (
              <p className="m-0 text-[12.5px] leading-[18px] text-ink-4">{t("generate.aiOff")}</p>
            )}
          </div>

          {shown && !purposeProblem && (
            <div role="alert" className={cn("flex flex-col gap-2 rounded-card border px-3.5 py-3 text-[13px]", shown.missing ? "border-warn-line bg-warn-tint text-warn-ink" : "border-block-line bg-block-tint text-block-ink")}>
              <span className="flex items-center gap-2 font-medium">
                <IconAlert size={14} />
                {shown.missing ? t("generate.missingTitle") : t("generate.failedTitle")}
              </span>
              <span className="leading-[18px]">{shown.text}</span>
              {shown.missing && fix && recordId && (
                <Link href={fixHref(fix, recordId)} className="inline-flex items-center gap-1 self-start font-medium text-action hover:underline">
                  {t(`generate.fix.${fix}`)}
                  <IconArrowRight size={13} className="rtl:-scale-x-100" />
                </Link>
              )}
              {shown.missing && !fix && recordHref && (
                <Link href={recordHref} className="inline-flex items-center gap-1 self-start font-medium text-action hover:underline">
                  {t(`generate.fixIn.${kind}`)}
                  <IconArrowRight size={13} className="rtl:-scale-x-100" />
                </Link>
              )}
            </div>
          )}
        </form>

        <aside aria-label={t("generate.previewLabel")} className="flex min-w-0 flex-col gap-2 max-lg:hidden">
          <span className="eyebrow">{t("generate.preview")}</span>
          <div className="overflow-hidden rounded-card border border-hairline bg-sunken p-3">
            {recordId ? (
              <HtmlSheet html={shown ? null : preview.data} title={t("generate.previewLabel")} loading={preview.isFetching} stale={preview.isFetching} error={null} toolbar={false} />
            ) : (
              <div className="flex aspect-[794/1123] flex-col items-center justify-center gap-2 rounded-[2px] bg-paper px-6 text-center text-[12.5px] text-ink-4 ring-1 ring-hairline">
                <IconCheckCircle size={18} className="text-ink-5" />
                {t("generate.previewEmpty")}
              </div>
            )}
          </div>
          {drafting.enabled && aiAssist && (
            <p className="m-0 flex items-start gap-1.5 text-[12px] leading-[17px] text-ink-4">
              <AiMark size={12} className="mt-0.5 shrink-0" />
              {t("generate.aiPreviewNote")}
            </p>
          )}
        </aside>
      </div>
    </Dialog>
  );
}
