"use client";

// TPL-02 Template settings
// The templates of one document type, per language and variant: name, language, default and active switches,
// letterhead lines, logo and letterhead images, the template source (with the line of any error while typing),
// and a live preview on sample data. Making one the default clears the other default of that language. Buyer
// variants (TPL-03) sit below. TPL-04 (the designer) opens the same source full screen.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { formatRelative } from "@/lib/format";
import { isApiError } from "@/lib/api/core/errors";
import { usePermission } from "@/lib/permissions";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { ArchiveDialog, ErrorPanel, useDebounced } from "@/components/patterns";
import { Button, ButtonLink, ConfirmDialog, FileDrop, Select, Switch, TextInput, Textarea, type Option } from "@/components/ui";
import { IconAlert, IconCheckCircle, IconCopy, IconPlus } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import {
  useArchiveTemplate,
  useBrand,
  useBuiltinTemplates,
  useCreateTemplate,
  useTemplate,
  useTemplateLayoutSchema,
  useTemplatePreview,
  useTemplateVariants,
  useTemplates,
  useUpdateTemplate,
  useUploadBrandImage,
  type BuiltinTemplate,
  type ComposeDocType,
  type DocumentTemplate,
  type TemplateLayoutSchema,
} from "@/lib/api/documents";
import { LETTERHEAD_MAX_LINES, addBlock, baseLanguage, catalogueOf, defaultCatalogue, layoutOfTemplate, readLayout, sameLayout, templateErrorLine, toWire, unknownItems, updateBlock, validateLetterhead, validateTemplate, type BlockKind, type Layout, type LayoutCatalogue } from "@/lib/api/documents/logic";
import { sampleContext, templateView } from "@/lib/api/documents/mock/compose";
import { SHIPMENTS } from "@/lib/api/documents/mock/world";
import { FromSampleEntry } from "./from-sample-dialog"; // #238
import { useLanguageName } from "./generate-dialog";
import { HtmlSheet, Panel, useDocT, useErrorCopy, useTypeNames } from "./shared";
import { VariantDialog } from "./variant-dialog";

export const TEMPLATE_LOCALES = ["en", "es", "pt", "pt-BR", "fr", "de", "it", "nl", "ar", "zh", "ja", "vi", "tr", "id", "ru"];

/** Sample data the source is checked against while typing (the API checks it again on save). */
function sampleScope(type: ComposeDocType) {
  return templateView(sampleContext(type, SHIPMENTS[0])) as Record<string, unknown>;
}

export function TemplateTypeScreen({ type }: { type: ComposeDocType }) {
  const t = useDocT();
  const search = useSearchParams();
  const router = useRouter();
  const typeName = useTypeNames();
  const templates = useTemplates(type);
  const builtins = useBuiltinTemplates();
  const variants = useTemplateVariants(type);
  const canManage = usePermission("settings:manage");
  const languageName = useLanguageName();
  const [variantDialog, setVariantDialog] = useState<string | null>(null);
  useBreadcrumb(typeName(type));

  const list = templates.items.filter((x) => !x.archived_at);
  const selected = search.get("template");
  const newFrom = search.get("new");
  const firstId = list.find((x) => x.is_default && baseLanguage(x.locale) === "en")?.id ?? list.find((x) => x.is_default)?.id ?? list[0]?.id ?? null;
  const activeId = selected ?? (newFrom ? null : firstId);
  const typeBuiltins = (builtins.data ?? []).filter((b) => b.document_type_code === type);
  const go = (q: string) => router.replace(`/settings/templates/${type}${q}`, { scroll: false });

  return (
    <div data-screen="TPL-02">
      <PageHeader
        title={t("templates.typeTitle", { type: typeName(type) })}
        crumbs={[{ label: t("templates.settings"), href: "/settings" }, { label: t("templates.title"), href: "/settings/templates" }, { label: typeName(type) }]}
        actions={
          <>
            <ButtonLink href={`/settings/templates/${type}/design${activeId ? `?template=${activeId}` : ""}`} variant="ghost">
              {t("templates.openDesigner")}
            </ButtonLink>
            {canManage && (
              <Button variant="secondary" icon={<IconPlus size={14} />} onClick={() => go("?new=blank")}>
                {t("templates.new")}
              </Button>
            )}
            {/* #238 template from a sample: the button, or the manual line while drafting is off */}
            <FromSampleEntry type={type} showManual />
          </>
        }
      />
      <PageBody>
        <div className="flex min-w-0 flex-col gap-4">
          {templates.query.isLoading ? (
            <span aria-hidden="true" className="skeleton h-[60px] w-full max-w-[420px] rounded-control" />
          ) : list.length || newFrom ? (
            <nav aria-label={t("templates.list")} className="flex min-w-0 flex-wrap items-end gap-3">
              <Select
                label={t("templates.picker")}
                value={activeId ?? (newFrom ? `std:${newFrom}` : "")}
                onChange={(v) => go(v.startsWith("std:") ? `?new=${encodeURIComponent(v.slice(4))}` : `?template=${v}`)}
                options={[
                  ...list.map((x) => ({ value: x.id, label: x.name, hint: x.locale.toUpperCase(), group: t("templates.yours"), description: [x.variant !== "standard" ? x.variant : null, x.source_generated ? t("templates.designed") : null, x.is_default ? t("templates.default") : null, !x.is_active ? t("templates.off") : null].filter(Boolean).join(" · ") || undefined })),
                  ...(newFrom === "blank" ? [{ value: "std:blank", label: t("templates.newTitle"), group: t("templates.yours") }] : []),
                  ...(canManage ? typeBuiltins.map((b) => ({ value: `std:${b.ref}`, label: t("templates.copyStandard", { language: languageName(b.locale) }), hint: baseLanguage(b.locale).toUpperCase(), group: t("templates.standards") })) : []),
                ]}
                placeholder={templates.query.isLoading ? t("templates.loading") : t("templates.noneYet")}
                className="w-full max-w-[420px]"
              />
              <p className="m-0 pb-2 text-[12.5px] text-ink-4">{list.length ? t("templates.count", { count: list.length, languages: [...new Set(list.map((x) => baseLanguage(x.locale)))].length }) : t("templates.noneYet")}</p>
            </nav>
          ) : null}
          <div className="flex min-w-0 flex-col gap-4">
            {activeId ? (
              <ExistingTemplate key={activeId} id={activeId} type={type} all={list} />
            ) : newFrom ? (
              <TemplateEditor key={newFrom} type={type} template={null} builtin={typeBuiltins.find((b) => b.ref === newFrom) ?? null} all={list} onCreated={(id) => go(`?template=${id}`)} />
            ) : templates.query.isLoading ? (
              <span className="skeleton h-[480px] rounded-card" />
            ) : (
              <Panel>
                <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
                  <p className="m-0 max-w-md text-[13.5px] text-ink-3">{t("templates.usingStandard")}</p>
                  {canManage && typeBuiltins.length > 0 && (
                    <div className="flex flex-wrap justify-center gap-2">
                      {typeBuiltins.map((b, i) => (
                        <Button key={b.ref} variant={i === 0 ? "primary" : "secondary"} icon={i === 0 ? <IconCopy size={14} /> : undefined} onClick={() => go(`?new=${encodeURIComponent(b.ref)}`)}>
                          {typeBuiltins.length > 1 ? t("templates.copyStandard", { language: languageName(b.locale) }) : t("templates.customise")}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              </Panel>
            )}

            <Panel
              id="variants"
              title={t("variants.title")}
              meta={t("variants.meta")}
              actions={
                canManage ? (
                  <Button size="sm" variant="secondary" icon={<IconPlus size={13} />} onClick={() => setVariantDialog("new")}>
                    {t("variants.add")}
                  </Button>
                ) : null
              }
            >
              {variants.error ? (
                <ErrorPanel error={variants.error} onRetry={() => variants.refetch()} compact />
              ) : !variants.data ? (
                <span className="skeleton m-4 block h-16 rounded-control" />
              ) : variants.data.filter((v) => !v.archived_at).length === 0 ? (
                <p className="m-0 px-4 py-4 text-[13px] text-ink-4">{t("variants.empty")}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
                  {variants.data
                    .filter((v) => !v.archived_at)
                    .map((v) => (
                      <li key={v.id}>
                        <button type="button" onClick={() => setVariantDialog(v.id)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-start hover:bg-hover max-md:min-h-14">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-medium text-ink">{v.party_name}</span>
                            <span className="block truncate text-[12px] text-ink-4">{[v.party_country, languageName(v.locale), Object.values(v.wording).some(Boolean) ? t("variants.wordingCount", { count: Object.values(v.wording).filter(Boolean).length }) : null].filter(Boolean).join(" · ")}</span>
                          </span>
                          <span className="mono rounded-[5px] bg-subtle px-1.5 text-[11px] font-medium uppercase text-ink-3 ring-1 ring-inset ring-hairline">{v.locale}</span>
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      </PageBody>
      {variantDialog && <VariantDialog type={type} variantId={variantDialog === "new" ? null : variantDialog} templates={list} builtins={typeBuiltins} onClose={() => setVariantDialog(null)} />}
    </div>
  );
}

function ExistingTemplate({ id, type, all }: { id: string; type: ComposeDocType; all: DocumentTemplate[] }) {
  const tpl = useTemplate(id);
  if (tpl.error) return <ErrorPanel error={tpl.error} onRetry={() => tpl.refetch()} />;
  if (!tpl.data) return <span className="skeleton h-[480px] rounded-card" />;
  return <TemplateEditor type={type} template={tpl.data} builtin={null} all={all} />;
}

/** The template form, source editor and live preview (TPL-02, TPL-04). */
export function TemplateEditor(props: { type: ComposeDocType; template: DocumentTemplate | null; builtin: BuiltinTemplate | null; all: DocumentTemplate[]; onCreated?: (id: string) => void; tall?: boolean }) {
  // The layout is read with what the API says each block can print, so the form waits for that (a failed read falls back to the built-in list).
  const schema = useTemplateLayoutSchema();
  if (!schema.data && !schema.error) return <span className="skeleton h-[480px] rounded-card" />;
  return <TemplateForm {...props} schema={schema.data ?? null} />;
}

function TemplateForm({ type, template, builtin, all, onCreated, tall, schema }: { type: ComposeDocType; template: DocumentTemplate | null; builtin: BuiltinTemplate | null; all: DocumentTemplate[]; onCreated?: (id: string) => void; tall?: boolean; schema: TemplateLayoutSchema | null }) {
  const t = useDocT();
  const toast = useToast();
  const router = useRouter();
  const errorText = useErrorCopy();
  const typeName = useTypeNames();
  const languageName = useLanguageName();
  const canManage = usePermission("settings:manage");
  const create = useCreateTemplate();
  const update = useUpdateTemplate(template?.id ?? "");
  const archive = useArchiveTemplate();
  const brand = useBrand();
  const builtinList = useBuiltinTemplates();
  const builtinSources = useMemo(() => (builtinList.data ?? []).filter((b) => b.document_type_code === type).map((b) => b.source), [builtinList.data, type]);
  const logo = useUploadBrandImage("logo");
  const letterhead = useUploadBrandImage("letterhead");

  const [name, setName] = useState(template?.name ?? (builtin ? t("templates.copyName", { type: typeName(type), language: languageName(builtin.locale) }) : ""));
  const [locale, setLocale] = useState(template?.locale ?? builtin?.locale ?? "en");
  const [variant, setVariant] = useState(template?.variant ?? builtin?.variant ?? "standard");
  const [description, setDescription] = useState(template?.description ?? "");
  const [isDefault, setDefault] = useState(template?.is_default ?? !all.some((x) => baseLanguage(x.locale) === baseLanguage(builtin?.locale ?? "en") && x.is_default));
  const [isActive, setActive] = useState(template?.is_active ?? true);
  const [lines, setLines] = useState((template?.letterhead_lines ?? []).join("\n"));
  const [source, setSource] = useState(template?.source ?? builtin?.source ?? "");
  // A designed template keeps its layout as data; the source is what the server wrote from it (#333).
  const cat = useMemo(() => (schema ? catalogueOf(schema) : defaultCatalogue()), [schema]);
  const stored = useMemo(() => (template?.layout ? layoutOfTemplate(template.layout, template.locale, cat) : null), [template, cat]);
  const [layout, setLayout] = useState<Layout | null>(stored);
  const [discarding, setDiscarding] = useState(false);
  // The server rewrites a designed template's source when its layout is saved: show that source, not the one typed over.
  // Typed source is never overwritten: if the template changed elsewhere meanwhile, the person's text stays and a note says so.
  const [serverSource, setServerSource] = useState(template?.source);
  const [changedElsewhere, setChangedElsewhere] = useState(false);
  if (template?.source !== serverSource) {
    setServerSource(template?.source);
    if (source === serverSource) {
      setSource(template?.source ?? "");
      setChangedElsewhere(false);
    } else setChangedElsewhere(true);
  }
  const [dropping, setDropping] = useState(false);
  const [serverError, setServerError] = useState<{ text: string; line: number | null } | null>(null);
  const [archiving, setArchiving] = useState(false);
  const readOnly = !canManage || !!template?.archived_at;

  const letterheadLines = lines.split("\n").map((l) => l.trimEnd());
  while (letterheadLines.length && !letterheadLines[letterheadLines.length - 1]) letterheadLines.pop();
  const lhProblem = validateLetterhead(letterheadLines);
  const sample = useMemo(() => sampleScope(type), [type]);
  const debouncedSource = useDebounced(source, 300);
  const check = useMemo(() => validateTemplate(type, debouncedSource, sample), [type, debouncedSource, sample]);
  const lhKey = lhProblem ? "" : letterheadLines.join("\n");
  // Query keys hash by value, so a fresh object each render is the same request.
  // A designed template whose wording was changed here is previewed from its layout: the server writes the page.
  const handEdited = !!template?.layout && source !== template.source;
  const layoutChanged = !!layout && !!stored && !handEdited && !sameLayout(layout, stored, cat);
  const previewReq = layoutChanged && layout ? { document_type_code: type, layout: toWire(layout, cat), letterhead_lines: lhKey ? lhKey.split("\n") : [], locale } : { document_type_code: type, source: debouncedSource, letterhead_lines: lhKey ? lhKey.split("\n") : [] };
  const preview = useTemplatePreview(check.ok || check.error?.kind === "agreement" ? previewReq : null);

  // A source this screen cannot render is checked by the backend preview: its error (with the line) is shown before Save.
  const previewProblem = check.ok && preview.error && isApiError(preview.error) ? { text: errorText(preview.error), line: (preview.error.problem.details?.line as number | null | undefined) ?? null } : null;
  const errorLine = templateErrorLine(check, serverError?.line ?? null, previewProblem?.line ?? null);
  const dirty =
    !template ||
    name !== template.name ||
    locale !== template.locale ||
    variant !== template.variant ||
    (description || null) !== (template.description || null) ||
    isDefault !== template.is_default ||
    isActive !== template.is_active ||
    letterheadLines.join("\n") !== template.letterhead_lines.join("\n") ||
    layoutChanged ||
    source !== template.source;
  const clash = all.find((x) => x.id !== template?.id && x.document_type_code === type && x.variant === variant && baseLanguage(x.locale) === baseLanguage(locale));


  const save = async (discard = false, drop = false) => {
    setServerError(null);
    if (!name.trim()) return setServerError({ text: t("templates.nameRequired"), line: null });
    if (lhProblem) return setServerError({ text: t("templates.letterheadProblem"), line: null });
    if (!check.ok) return setServerError({ text: check.error!.message, line: check.error!.line });
    // A hand-written source replaces the designed layout: say so before it goes (#333).
    if (handEdited && !discard) return setDiscarding(true);
    // Values the API no longer prints go from the layout only after the person has seen which.
    if (layoutChanged && layout && !drop && unknownItems(layout).length) return setDropping(true);
    try {
      if (template) {
        // A designed template is saved by its layout, or by its source once that was hand-edited; never both (the API refuses both).
        // Sending the unchanged source along would drop the layout, so it stays out.
        const content = !template.layout ? { source } : handEdited ? { source } : layoutChanged && layout ? { layout: toWire(layout, cat) } : {};
        await update.mutateAsync({ body: { name: name.trim(), description: description.trim() || null, is_default: isDefault, is_active: isActive, letterhead_lines: letterheadLines, ...content }, version: template.version });
        toast(t("templates.saved", { name: name.trim() }), { tone: "ok" });
      } else {
        const created = await create.mutateAsync({ document_type_code: type, name: name.trim(), locale, variant: variant.trim() || "standard", description: description.trim() || null, is_default: isDefault, is_active: isActive, letterhead_lines: letterheadLines, source, logo_document_id: null });
        toast(t("templates.created", { name: created.name }), { tone: "ok" });
        onCreated?.(created.id);
      }
    } catch (e) {
      setServerError({ text: errorText(e), line: isApiError(e) ? ((e.problem.details?.line as number | null | undefined) ?? null) : null });
    }
  };

  const languageOptions = useMemo<Option[]>(() => [...new Set([locale, ...TEMPLATE_LOCALES])].map((l) => ({ value: l, label: languageName(l), hint: l })), [locale, languageName]);

  return (
    <>
      <div className={cn("grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]")}>
        <Panel
          title={template ? template.name : t("templates.newTitle")}
          meta={template ? t("templates.version", { version: template.version, when: formatRelative(template.updated_at) }) : builtin ? t("templates.fromStandard", { language: languageName(builtin.locale) }) : undefined}
          actions={
            template && !readOnly ? (
              <Button size="sm" variant="ghost" onClick={() => setArchiving(true)}>
                {t("templates.archive")}
              </Button>
            ) : null
          }
          bodyClassName="flex flex-col gap-4 p-4"
        >
          <div className="grid gap-4 md:grid-cols-2">
            <TextInput label={t("templates.name")} value={name} onChange={setName} disabled={readOnly} />
            <Select label={t("templates.language")} value={locale} onChange={setLocale} options={languageOptions} disabled={readOnly || !!template} hint={template ? t("templates.languageFixed") : undefined} />
            <TextInput label={t("templates.variant")} value={variant} onChange={setVariant} disabled={readOnly || !!template} hint={t("templates.variantHint")} mono />
            <TextInput label={t("templates.description")} value={description} onChange={setDescription} disabled={readOnly} />
          </div>
          {clash && !template && <p className="m-0 rounded-control bg-warn-tint px-3 py-2 text-[12.5px] text-warn-ink">{t("templates.clash", { name: clash.name })}</p>}
          <div className="flex flex-col gap-2 rounded-card border border-line-soft bg-subtle px-3.5 py-3">
            <Switch checked={isDefault} onChange={setDefault} disabled={readOnly} label={t("templates.makeDefault", { language: languageName(locale) })} description={t("templates.makeDefaultHint")} />
            <Switch checked={isActive} onChange={setActive} disabled={readOnly} label={t("templates.active")} description={t("templates.activeHint")} />
          </div>
          <Textarea
            label={t("templates.letterhead")}
            value={lines}
            onChange={setLines}
            rows={4}
            disabled={readOnly}
            hint={t("templates.letterheadHint", { lines: LETTERHEAD_MAX_LINES })}
            error={lhProblem === "too_many" ? t("templates.letterheadTooMany", { lines: LETTERHEAD_MAX_LINES }) : lhProblem ? t("templates.letterheadLine", { line: lhProblem[0].index + 1 }) : undefined}
          />
          <BrandImages brand={brand.data ?? null} readOnly={readOnly} onLogo={(f) => logo.mutate(f, { onSuccess: () => toast(t("templates.logoSaved")), onError: (e) => toast(errorText(e), { tone: "block" }) })} onLetterhead={(f) => letterhead.mutate(f, { onSuccess: () => toast(t("templates.letterheadSaved")), onError: (e) => toast(errorText(e), { tone: "block" }) })} busy={logo.isPending || letterhead.isPending} />
          <LayoutWording layout={stored && !handEdited ? layout : null} cat={cat} source={source} handEdited={handEdited} type={type} standard={!!builtinSources?.includes(source)} readOnly={readOnly} designHref={`/settings/templates/${type.toLowerCase()}/design${template ? `?template=${template.id}` : ""}`} onChange={(l) => (setLayout(l), setServerError(null))} />
          {changedElsewhere && !!template && source !== template.source && (
            <p role="status" className="m-0 rounded-control bg-warn-tint px-3 py-2 text-[12.5px] text-warn-ink">
              {t("templates.sourceChangedElsewhere")}
            </p>
          )}
          <SourceEditor value={source} onChange={(v) => (setSource(v), setServerError(null))} readOnly={readOnly} errorLine={errorLine} />
          <TemplateStatus check={check} serverError={serverError} previewProblem={previewProblem} />
          {!readOnly && (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-soft pt-3">
              <Button variant="primary" onClick={() => void save()} loading={create.isPending || update.isPending} disabled={!dirty}>
                {template ? t("templates.save") : t("templates.create")}
              </Button>
            </div>
          )}
        </Panel>
        <div className="flex min-w-0 flex-col gap-2 xl:sticky xl:top-16 xl:self-start">
          <HtmlSheet title={t("templates.previewTitle")} html={preview.data} loading={preview.isFetching} stale={preview.isFetching || debouncedSource !== source} error={preview.error} onRetry={() => preview.refetch()} className={tall ? "min-h-[720px]" : "min-h-[620px]"} status={t("templates.previewStatus")} />
        </div>
      </div>
      <ConfirmDialog
        open={dropping}
        onClose={() => setDropping(false)}
        onConfirm={() => {
          setDropping(false);
          void save(false, true);
        }}
        title={t("designer.unknown.confirmTitle")}
        confirmLabel={t("designer.unknown.confirm")}
      >
        <p className="m-0 text-[13px] text-ink-3">{t("designer.unknown.confirmBody", { names: (layout ? unknownItems(layout) : []).map((g) => g.label).join(", ") })}</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={discarding}
        onClose={() => setDiscarding(false)}
        onConfirm={() => {
          setDiscarding(false);
          void save(true, false);
        }}
        title={t("templates.handEdit.title")}
        confirmLabel={t("templates.handEdit.confirm")}
      >
        <p className="m-0 text-[13px] text-ink-3">{t("templates.handEdit.body")}</p>
      </ConfirmDialog>
      {archiving && template && (
        <ArchiveDialog
          open
          onClose={() => setArchiving(false)}
          label={template.name}
          noun={t("templates.noun")}
          onConfirm={async () => {
            await archive.mutateAsync({ id: template.id, version: template.version });
            toast(t("templates.archivedOne", { name: template.name }));
          }}
          onDone={() => router.replace(`/settings/templates/${type}`)}
        />
      )}
    </>
  );
}

function TemplateStatus({ check, serverError, previewProblem }: { check: ReturnType<typeof validateTemplate>; serverError: { text: string; line: number | null } | null; previewProblem: { text: string; line: number | null } | null }) {
  const t = useDocT();
  const problem = serverError ?? previewProblem;
  if (problem)
    return (
      <p role="alert" className="m-0 flex items-start gap-2 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
        <IconAlert size={14} className="mt-0.5 shrink-0" />
        {problem.line ? t("templates.errorAtLine", { line: problem.line, message: problem.text }) : problem.text}
      </p>
    );
  if (check.deferred)
    return (
      <p role="status" className="m-0 text-[12.5px] text-ink-3">
        {t("templates.checkedByPreview")}
      </p>
    );
  if (check.ok)
    return (
      <p className="m-0 flex items-center gap-2 text-[12.5px] text-ok-ink">
        <IconCheckCircle size={14} />
        {t("templates.valid")}
      </p>
    );
  const e = check.error!;
  return (
    <p role="status" className={cn("m-0 flex items-start gap-2 rounded-control px-3 py-2 text-[13px]", e.kind === "agreement" ? "bg-warn-tint text-warn-ink" : "bg-block-tint text-block-ink")}>
      <IconAlert size={14} className="mt-0.5 shrink-0" />
      {e.kind === "agreement" ? t("templates.mustPrint", { fields: e.fields.join(", ") }) : e.line ? t("templates.errorAtLine", { line: e.line, message: e.message }) : e.message}
    </p>
  );
}

/** A code area with line numbers; the line with an error is marked. */
export function SourceEditor({ value, onChange, readOnly, errorLine, rows = 18 }: { value: string; onChange: (v: string) => void; readOnly?: boolean; errorLine: number | null; rows?: number }) {
  const t = useDocT();
  const area = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const count = Math.max(rows, value.split("\n").length);
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="template-source" className="flex items-baseline justify-between gap-2 text-[13px] font-medium text-ink-2">
        {t("templates.source")}
        <span className="text-[12px] font-normal text-ink-4">{t("templates.sourceHint")}</span>
      </label>
      <div className="focus-ring flex max-h-[520px] min-h-[280px] overflow-hidden rounded-control border border-control bg-panel">
        <div ref={gutter} aria-hidden="true" className="mono w-11 shrink-0 select-none overflow-hidden border-e border-line-soft bg-subtle py-2 text-end text-[11.5px] leading-[19px] text-ink-4">
          {Array.from({ length: count }, (_, i) => (
            <div key={i} className={cn("pe-2", errorLine === i + 1 && "bg-block-tint font-medium text-block-ink")}>
              {i + 1}
            </div>
          ))}
        </div>
        <textarea
          id="template-source"
          ref={area}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onScroll={(e) => {
            if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop;
          }}
          readOnly={readOnly}
          spellCheck={false}
          wrap="off"
          aria-invalid={errorLine ? true : undefined}
          className="mono min-w-0 flex-1 resize-none bg-transparent px-3 py-2 text-[12.5px] leading-[19px] text-ink outline-none"
          onKeyDown={(e) => {
            if (e.key !== "Tab" || readOnly) return;
            e.preventDefault();
            const el = e.currentTarget;
            const { selectionStart: s, selectionEnd: en } = el;
            onChange(`${value.slice(0, s)}  ${value.slice(en)}`);
            requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2));
          }}
        />
      </div>
    </div>
  );
}

/**
 * The wording a designer layout prints at the foot of the page: declaration, footer, and the stamp box. A designed
 * template keeps its layout as data, so edits change the layout and Save sends it (the server writes the page).
 * Templates written by hand, edited by hand after designing, or saved by the old designer point to the designer instead.
 */
function LayoutWording({ layout, cat, source, handEdited, type, standard, readOnly, designHref, onChange }: { layout: Layout | null; cat: LayoutCatalogue; source: string; handEdited: boolean; type: ComposeDocType; standard: boolean; readOnly: boolean; designHref: string; onChange: (layout: Layout) => void }) {
  const t = useDocT();
  const old = useMemo(() => (layout ? null : readLayout(source).state), [layout, source]);
  if (!layout) {
    return (
      <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-card border border-line-soft bg-subtle px-3.5 py-2.5 text-[12.5px] text-ink-3">
        {!source.trim() ? t("templates.wording.empty") : handEdited || old === "edited" ? t("templates.wording.edited") : old === "layout" ? t("templates.wording.legacy") : standard ? t("templates.wording.standard") : t("templates.wording.byHand")}
        <Link href={designHref} className="hit-y font-medium text-action hover:underline">
          {t("templates.openDesigner")}
        </Link>
      </p>
    );
  }
  const set = onChange;
  const find = (k: BlockKind) => layout.blocks.find((b) => b.kind === k);
  const declaration = find("declaration");
  const footer = find("footer");
  const signature = find("signature");
  const add = (k: BlockKind) => {
    const at = k === "footer" ? layout.blocks.length : signature ? layout.blocks.indexOf(signature) : layout.blocks.length;
    set(addBlock(layout, k, at, type, cat).layout);
  };
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-3 rounded-card border border-line-soft px-3.5 pb-3.5 pt-2.5">
      <legend className="px-1 text-[13px] font-medium text-ink-2">{t("templates.wording.title")}</legend>
      <p className="-mt-1 mb-0 text-[12px] text-ink-4">
        {t("templates.wording.hint")}{" "}
        <Link href={designHref} className="font-medium text-action hover:underline">
          {t("templates.wording.designerLink")}
        </Link>
      </p>
      {declaration ? (
        <Textarea label={declaration.heading?.trim() || t("templates.wording.declaration")} value={declaration.text ?? ""} onChange={(v) => set(updateBlock(layout, declaration.id, { text: v.slice(0, 1200) }))} rows={3} disabled={readOnly} />
      ) : (
        !readOnly && (
          <Button size="sm" variant="dashed" icon={<IconPlus size={13} />} onClick={() => add("declaration")} className="self-start">
            {t("templates.wording.addDeclaration")}
          </Button>
        )
      )}
      {footer ? (
        <Textarea label={t("templates.wording.footer")} value={footer.text ?? ""} onChange={(v) => set(updateBlock(layout, footer.id, { text: v.slice(0, 1200) }))} rows={2} disabled={readOnly} />
      ) : (
        !readOnly && (
          <Button size="sm" variant="dashed" icon={<IconPlus size={13} />} onClick={() => add("footer")} className="self-start">
            {t("templates.wording.addFooter")}
          </Button>
        )
      )}
      {signature && <Switch checked={!!signature.stamp} onChange={(v) => set(updateBlock(layout, signature.id, { stamp: v }))} disabled={readOnly} label={t("templates.wording.stamp")} description={t("templates.wording.stampHint")} />}
    </fieldset>
  );
}

function BrandImages({ brand, readOnly, onLogo, onLetterhead, busy }: { brand: { logo: { url: string } | null; letterhead: { url: string } | null } | null; readOnly: boolean; onLogo: (f: File) => void; onLetterhead: (f: File) => void; busy: boolean }) {
  const t = useDocT();
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {(["logo", "letterhead"] as const).map((k) => {
        const img = brand?.[k];
        return (
          <div key={k} className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink-2">{t(`templates.brand.${k}`)}</span>
            {img && (
              <div className="flex h-16 items-center justify-center overflow-hidden rounded-control border border-line-soft bg-paper p-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- workspace brand images are uploaded files served by the API */}
                <img src={img.url} alt={t(`templates.brand.${k}Alt`)} className="max-h-full max-w-full object-contain" />
              </div>
            )}
            {!readOnly && <FileDrop compact multiple={false} accept="image/png,image/jpeg" maxSize={k === "logo" ? 512 * 1024 : 2 * 1024 * 1024} disabled={busy} title={img ? t("templates.brand.replace") : t("templates.brand.upload")} hint={t(`templates.brand.${k}Hint`)} onFiles={(fs) => fs[0] && (k === "logo" ? onLogo(fs[0]) : onLetterhead(fs[0]))} />}
          </div>
        );
      })}
    </div>
  );
}
