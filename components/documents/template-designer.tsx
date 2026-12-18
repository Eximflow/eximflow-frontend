"use client";

// TPL-04 Template designer (P2)
// Lay a document out from blocks: drag blocks from the palette onto the page, drag them into order (or ⌥↑/⌥↓, or the
// arrow buttons), pick one to change what it prints, its labels in the template's language, alignment, a
// declaration, a stamp box or a footer. The live preview renders the template the layout writes on sample data,
// with the picked block outlined. Saving sends the layout as data (update_template / create_template `layout`); the
// server writes the template source from it (#333), and what each block may print comes from the layout schema it
// publishes. A template saved by the old designer (layout in a source comment) opens as a layout with an offer to
// convert it; a template written by hand opens with a choice instead of being overwritten silently. Blocks that
// print what the document type must print can't be removed.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useReducer, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { isApiError } from "@/lib/api/core/errors";
import { usePermission } from "@/lib/permissions";
import { FocusBar, type SaveState } from "@/components/shell/focus-shell";
import { useShortcut } from "@/components/shell/shortcuts";
import { useUnsavedWork } from "@/components/shell/system-banners";
import { ErrorPanel, useDebounced, useMediaQuery } from "@/components/patterns";
import { Button, ButtonLink, Checkbox, ConfirmDialog, IconButton, Segmented, Sheet, Switch, TextInput, Textarea, Tooltip } from "@/components/ui";
import {
  IconAlert,
  IconArrowDown,
  IconArrowUp,
  IconCheckCircle,
  IconColumns,
  IconDoc,
  IconDrag,
  IconEdit,
  IconLock,
  IconPlus,
  IconRedo,
  IconRows,
  IconTrash,
  IconUndo,
} from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { AiLabel } from "@/components/ai";
import { useQueryClient } from "@tanstack/react-query";
import { documentsApi, documentsKeys, useBuiltinTemplates, useCreateTemplate, useTemplate, useTemplateLayoutSchema, useTemplatePreview, useTemplates, useUpdateTemplate, type BuiltinTemplate, type ComposeDocType, type DocumentTemplate } from "@/lib/api/documents";
import {
  BLOCK_GROUPS,
  BLOCK_KINDS,
  BLOCK_SPECS,
  addBlock,
  availableKinds,
  baseLanguage,
  canHideItem,
  canRemoveBlock,
  catalogueOf,
  defaultLayout,
  layoutIssues,
  layoutOfTemplate,
  missingRequired,
  moveBlock,
  moveLayoutItem,
  offeredKinds,
  readLayout,
  removeBlock,
  sameLayout,
  shownItems,
  toWire,
  unknownItems,
  updateBlock,
  type Align,
  type BlockKind,
  type Layout,
  type LayoutBlock,
  type LayoutCatalogue,
  type LayoutIssue,
  type LayoutItem,
} from "@/lib/api/documents/logic";
import { FromSampleEntry } from "./from-sample-dialog"; // #238 template from a sample
import { useLanguageName } from "./generate-dialog";
import { SampleUnmappedPanel } from "./sample-unmapped-panel"; // #238
import { HtmlSheet, useDocT, useErrorCopy, useTypeNames, type DocT } from "./shared";
import { VariantDialog } from "./variant-dialog"; // #238 save as a buyer variant

const DRAG_TYPE = "application/x-eximflow-block";

/** The plain name of a value a block prints ("buyer", "HS code"), for labels and reasons. */
const itemName = (t: DocT, key: string) => t(`designer.items.${key as "number"}`);

export function TemplateDesignerScreen({ type }: { type: ComposeDocType }) {
  const t = useDocT();
  const typeName = useTypeNames();
  const search = useSearchParams();
  const templates = useTemplates(type);
  const builtins = useBuiltinTemplates();
  const languageName = useLanguageName();
  const list = templates.items.filter((x) => !x.archived_at);
  // The English default first: other languages are one pick away in template settings.
  const id = search.get("template") ?? list.find((x) => x.is_default && baseLanguage(x.locale) === "en")?.id ?? list.find((x) => x.is_default)?.id ?? list[0]?.id ?? null;
  const tpl = useTemplate(id);
  const cache = useQueryClient();
  const [revision, setRevision] = useState(0);
  const schema = useTemplateLayoutSchema();
  const cat = useMemo(() => (schema.data ? catalogueOf(schema.data) : null), [schema.data]);
  const typeBuiltins = (builtins.data ?? []).filter((b) => b.document_type_code === type);
  const lang = search.get("lang");
  const sampleRun = search.get("sample_run"); // #238 a template drafted from a sample
  const builtin = typeBuiltins.find((b) => lang && baseLanguage(b.locale) === baseLanguage(lang)) ?? typeBuiltins.find((b) => b.locale === "en") ?? typeBuiltins[0] ?? null;
  const loading = templates.query.isLoading || (!cat && !schema.error) || (id ? !tpl.data && !tpl.error : !builtins.data && !builtins.error);
  const error = schema.error ?? tpl.error ?? (id ? null : builtins.error);
  const backHref = `/settings/templates/${type.toLowerCase()}${id ? `?template=${id}` : ""}`;

  return (
    <div data-screen="TPL-04" className="flex min-h-dvh flex-col bg-canvas">
      {error ? (
        <>
          <FocusBar title={t("designer.title", { type: typeName(type) })} doneHref={backHref} />
          <main className="p-4">
            <ErrorPanel error={error} onRetry={() => (schema.error ? schema.refetch() : id ? tpl.refetch() : builtins.refetch())} />
          </main>
        </>
      ) : loading ? (
        <>
          <FocusBar title={t("designer.title", { type: typeName(type) })} doneHref={backHref} />
          <main aria-busy="true" className="grid flex-1 gap-3 p-3 lg:grid-cols-[216px_minmax(0,1fr)_minmax(0,1fr)]">
            <span className="skeleton h-[480px] rounded-card max-lg:hidden" />
            <span className="skeleton h-[640px] rounded-card" />
            <span className="skeleton h-[640px] rounded-card max-lg:hidden" />
          </main>
        </>
      ) : (
        <Designer
          onReload={async () => {
            if (!id) return;
            // Keep the current draft mounted if the replacement cannot be downloaded.
            const fresh = await documentsApi.template(id);
            cache.setQueryData(documentsKeys.templates.detail(id), fresh);
            setRevision((n) => n + 1);
          }}
          key={tpl.data ? `${tpl.data.id}:${revision}` : `std:${builtin?.ref ?? "none"}`}
          type={type}
          cat={cat!}
          template={tpl.data ?? null}
          builtin={tpl.data ? null : builtin}
          standardSources={typeBuiltins.map((b) => b.source)}
          all={list}
          builtins={typeBuiltins}
          sampleRun={tpl.data ? sampleRun : null}
          backHref={backHref}
          subtitle={tpl.data ? tpl.data.name : builtin ? t("designer.standardSubtitle", { language: languageName(builtin.locale) }) : undefined}
        />
      )}
    </div>
  );
}

/* ---------------- history ---------------- */

interface History {
  past: Layout[];
  present: Layout | null;
  future: Layout[];
  /** Typing into one field merges into one undo step. */
  mergeKey: string | null;
}

type HistoryAction = { kind: "set"; layout: Layout; mergeKey?: string } | { kind: "undo" } | { kind: "redo" } | { kind: "reset"; layout: Layout | null } | { kind: "insertItem"; blockId: string; item: LayoutItem }; // #238 insertItem: a value mapped from a sample, one undo step

function historyReducer(h: History, a: HistoryAction): History {
  switch (a.kind) {
    case "set":
      if (!h.present) return { past: [], present: a.layout, future: [], mergeKey: null };
      if (a.mergeKey && a.mergeKey === h.mergeKey) return { ...h, present: a.layout, future: [] };
      return { past: [...h.past.slice(-79), h.present], present: a.layout, future: [], mergeKey: a.mergeKey ?? null };
    case "undo":
      if (!h.past.length || !h.present) return h;
      return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], mergeKey: null };
    case "redo":
      if (!h.future.length || !h.present) return h;
      return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), mergeKey: null };
    case "reset":
      return { past: h.present && a.layout ? [...h.past, h.present] : [], present: a.layout, future: [], mergeKey: null };
    case "insertItem": {
      if (!h.present) return h;
      const block = h.present.blocks.find((b) => b.id === a.blockId);
      const items = block?.items ?? [];
      if (!block || items.some((i) => i.key === a.item.key && i.on)) return h;
      // A value the block lists but has switched off is switched on under the sample's wording; otherwise it is added at the end.
      const next = items.some((i) => i.key === a.item.key) ? items.map((i) => (i.key === a.item.key ? a.item : i)) : [...items, a.item];
      return { past: [...h.past.slice(-79), h.present], present: updateBlock(h.present, a.blockId, { items: next }), future: [], mergeKey: null };
    }
  }
}

/* ---------------- the designer ---------------- */

type Pane = "page" | "block" | "preview";

function Designer({
  type,
  cat,
  template,
  builtin,
  onReload,
  standardSources,
  all,
  builtins,
  sampleRun,
  backHref,
  subtitle,
}: {
  type: ComposeDocType;
  /** What each block may print, from the layout schema the API publishes. */
  cat: LayoutCatalogue;
  onReload: () => Promise<void>;
  template: DocumentTemplate | null;
  builtin: BuiltinTemplate | null;
  /** The EximFlow standard sources of this type: a template still on one of them has no hand edits to lose. */
  standardSources: string[];
  all: DocumentTemplate[];
  /** The EximFlow standards of this type (the buyer variant dialog lists them). */
  builtins: BuiltinTemplate[];
  /** The sample run this template was drafted from (`?sample_run=`), when it was. */
  sampleRun: string | null;
  backHref: string;
  subtitle?: string;
}) {
  const t = useDocT();
  const toast = useToast();
  const router = useRouter();
  const qc = useQueryClient();
  const errorText = useErrorCopy();
  const typeName = useTypeNames();
  const languageName = useLanguageName();
  const canManage = usePermission("settings:manage");
  const create = useCreateTemplate();
  const update = useUpdateTemplate(template?.id ?? "");
  const readOnly = !canManage || !!template?.archived_at;
  const locale = template?.locale ?? builtin?.locale ?? "en";

  // The stored layout when there is one; otherwise an old save (layout in a source comment) is read once, for conversion.
  const saved = useMemo(() => (template?.layout ? layoutOfTemplate(template.layout, locale, cat) : null), [template, locale, cat]);
  const opened = useMemo(() => (saved ? ({ state: "layout", layout: saved } as const) : readLayout(template?.source ?? builtin?.source ?? "", type, cat)), [saved, template, builtin, type, cat]);
  const legacy = !!template && !saved && opened.state === "layout";
  // The EximFlow standard has no layout in it, but the default layout is the same page: start there.
  const onStandard = !template || standardSources.includes(template.source);
  const initial = opened.state === "layout" ? opened.layout : opened.state === "none" && onStandard ? defaultLayout(type, locale, cat) : null;
  const [history, dispatch] = useReducer(historyReducer, { past: [], present: initial, future: [], mergeKey: null });
  const layout = history.present;
  const [selected, setSelected] = useState<string | null>(null);
  const [pane, setPane] = useState<Pane>("page");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [restart, setRestart] = useState(false);
  const [dropOpen, setDropOpen] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const wide = useMediaQuery("(min-width: 64rem)");
  const ultra = useMediaQuery("(min-width: 105rem)");
  // Phones: the bar keeps the title; the Save button alone says whether there is something to save.
  const phone = useMediaQuery("(max-width: 47.99rem)");
  // A cache refresh must never advance the version of a locally edited layout.
  const [baseVersion, setBaseVersion] = useState(template?.version);
  const [layoutConflict, setLayoutConflict] = useState(false);
  const [reloading, setReloading] = useState(false);
  const discardAndReload = async () => {
    setReloading(true);
    try {
      await onReload();
    } catch (e) {
      setSaveError(errorText(e));
    } finally {
      setReloading(false);
    }
  };
  const [saveError, setSaveError] = useState<string | null>(null);
  const [issues, setIssues] = useState<LayoutIssue[]>([]);

  const gone = useMemo(() => (layout ? unknownItems(layout) : []), [layout]);
  const missing = useMemo(() => (layout ? missingRequired(layout, type) : []), [layout, type]);
  // Not saved as this layout yet: no stored layout (a new or old-format template), values to drop, or an edit.
  const dirty = !!layout && (!saved || gone.length > 0 || !sameLayout(layout, saved, cat));
  // What the server is asked to render: the layout itself (the preview endpoint takes it), no source.
  const wire = useMemo(() => (layout ? JSON.stringify(toWire(layout, cat)) : null), [layout, cat]);
  const debounced = useDebounced(wire, 250);
  const letterhead = template?.letterhead_lines;
  const previewRequest = useMemo(() => (debounced ? { document_type_code: type, layout: JSON.parse(debounced) as ReturnType<typeof toWire>, letterhead_lines: letterhead ?? [], locale } : null), [debounced, type, letterhead, locale]);
  const preview = useTemplatePreview(previewRequest);
  // Opening an old-format template is not work to lose; changing it is.
  useUnsavedWork(`template-layout-${template?.id ?? builtin?.ref ?? type}`, dirty && (!legacy || history.past.length > 0) ? layout : null);

  const set = useCallback((next: Layout, mergeKey?: string) => {
    setSaveError(null);
    setIssues([]);
    dispatch({ kind: "set", layout: next, mergeKey });
  }, []);
  const block = layout?.blocks.find((b) => b.id === selected) ?? null;

  const select = (id: string | null) => setSelected(id);

  const add = (kind: BlockKind, at?: number) => {
    if (!layout || readOnly) return;
    const index = at ?? (block ? layout.blocks.indexOf(block) + 1 : layout.blocks.length);
    const r = addBlock(layout, kind, index, type, cat);
    set(r.layout);
    setSelected(r.id);
    setPaletteOpen(false);
    toast(t("designer.added", { block: t(`designer.blocks.${kind}.name`) }));
  };

  const remove = (b: LayoutBlock) => {
    if (!layout || readOnly || !canRemoveBlock(b, type).ok) return;
    const i = layout.blocks.indexOf(b);
    set(removeBlock(layout, b.id));
    const next = layout.blocks[i + 1] ?? layout.blocks[i - 1];
    setSelected(next && next.id !== b.id ? next.id : null);
    toast(t("designer.removed", { block: t(`designer.blocks.${b.kind}.name`) }), { action: { label: t("designer.undo"), onClick: () => dispatch({ kind: "undo" }) } });
  };

  /** The layout the server refused: its issues on the blocks they are about, the edits kept. */
  const refused = (e: unknown) => {
    // The server doesn't know a value we offered: our copy of the schema is out of date, so read it again.
    if (isApiError(e) && e.code === "layout_key_unknown") void qc.invalidateQueries({ queryKey: documentsKeys.templateLayoutSchema });
    const found = isApiError(e) && e.status === 422 && layout ? layoutIssues(e.problem, layout, cat) : [];
    setIssues(found);
    const first = found.find((i) => i.blockId);
    if (first?.blockId) {
      setSelected(first.blockId);
      if (!wide) setPane("block");
    }
    setSaveError(found.length ? found.map((i) => i.message).join(" · ") : errorText(e));
  };

  const save = async (dropGone = false) => {
    if (!layout || readOnly || !dirty || layoutConflict) return;
    setSaveError(null);
    setIssues([]);
    if (missing.length) return setSaveError(t("templates.mustPrint", { fields: missing.join(", ") }));
    // Values the server no longer prints go only after the person has seen which.
    if (gone.length && !dropGone) return setDropOpen(true);
    const body = toWire(layout, cat);
    try {
      if (template) {
        const next = await update.mutateAsync({ body: { layout: body }, version: baseVersion ?? template.version });
        setBaseVersion(next.version);
        // What is stored no longer holds the dropped values: show that, not the edits that held them.
        if (gone.length && next.layout) dispatch({ kind: "reset", layout: layoutOfTemplate(next.layout, locale, cat) });
        toast(t("templates.saved", { name: template.name }), { tone: "ok" });
      } else {
        const lang = baseLanguage(locale);
        const created = await create.mutateAsync({
          document_type_code: type,
          name: t("templates.copyName", { type: typeName(type), language: languageName(locale) }),
          locale,
          variant: "standard",
          description: t("designer.createdDescription"),
          is_default: !all.some((x) => baseLanguage(x.locale) === lang && x.is_default),
          is_active: true,
          letterhead_lines: [],
          layout: body,
          logo_document_id: null,
        });
        toast(t("templates.created", { name: created.name }), { tone: "ok" });
        router.replace(`/settings/templates/${type.toLowerCase()}/design?template=${created.id}`, { scroll: false });
      }
      setSavedAt(Date.now());
    } catch (e) {
      if (isApiError(e) && e.status === 412) setLayoutConflict(true);
      refused(e);
    }
  };

  useShortcut(readOnly || !layout ? null : { id: "templates-designer-save", keys: "mod+s", group: "records", label: t("designer.saveShortcut"), allowInInput: true, run: () => void save() });
  useShortcut(readOnly || !layout ? null : { id: "templates-designer-undo", keys: "mod+z", group: "records", label: t("designer.undo"), run: () => dispatch({ kind: "undo" }) });
  useShortcut(readOnly || !layout ? null : { id: "templates-designer-redo", keys: "mod+shift+z", group: "records", label: t("designer.redo"), run: () => dispatch({ kind: "redo" }) });

  const busy = create.isPending || update.isPending;
  const saveState: SaveState = busy ? { status: "saving" } : layoutConflict ? { status: "dirty" } : saveError ? { status: "error", retry: () => void save() } : dirty ? { status: "dirty" } : savedAt ? { status: "saved", at: savedAt } : template ? { status: "saved", at: template.updated_at } : { status: "idle" };
  const previewHtml = preview.data && selected ? `${preview.data}<style>[data-block="${selected}"]{outline:2px solid var(--color-action);outline-offset:3px;border-radius:2px}</style>` : preview.data;

  // #238 A template drafted from a sample is switched off until the person turns it on (here, or as a buyer variant).
  const draftedFromSample = !!sampleRun && !!template && !template.is_active && !template.archived_at;
  const [makeDefault, setMakeDefault] = useState(false);
  const [variantOpen, setVariantOpen] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  /** Someone else changed the template: read it again (the version it is turned on from) and clear the message. */
  const reload = async () => {
    if (!template) return;
    await Promise.all([qc.invalidateQueries({ queryKey: documentsKeys.templates.detail(template.id) }), qc.invalidateQueries({ queryKey: documentsKeys.templates.all })]);
    setStale(false);
    setPublishError(null);
  };
  const turnOn = async () => {
    if (!template || readOnly || dirty || update.isPending) return;
    setPublishError(null);
    setStale(false);
    try {
      const published = await update.mutateAsync({ body: { is_active: true, ...(makeDefault ? { is_default: true } : {}) }, version: template.version });
      setBaseVersion(published.version);
      toast(t("fromSample.publish.turnedOn", { name: template.name }), { tone: "ok" });
    } catch (e) {
      const conflict = isApiError(e) && e.status === 412;
      setStale(conflict);
      setPublishError(conflict ? t("fromSample.publish.conflict") : errorText(e));
      // The newer version is read right away, so "Turn on" can go through from it once the person has looked.
      if (conflict) void qc.invalidateQueries({ queryKey: documentsKeys.templates.detail(template.id) });
    }
  };

  const bar = (
    <FocusBar
      title={t("designer.title", { type: typeName(type) })}
      subtitle={subtitle}
      save={layout && !readOnly && !phone ? saveState : undefined}
      doneHref={backHref}
      actions={
        layout && !readOnly ? (
          <>
            <span className="flex items-center max-md:hidden">
              <IconButton label={t("designer.undo")} shortcut="mod+z" icon={<IconUndo size={15} />} onClick={() => dispatch({ kind: "undo" })} disabled={!history.past.length} />
              <IconButton label={t("designer.redo")} shortcut="mod+shift+z" icon={<IconRedo size={15} />} onClick={() => dispatch({ kind: "redo" })} disabled={!history.future.length} />
            </span>
            <Button variant="action" onClick={() => void save()} loading={busy} disabled={!dirty || busy || layoutConflict} className="touch:h-11">
              {phone ? t("designer.saveShort") : template ? t("designer.save") : t("designer.saveNew")}
            </Button>
          </>
        ) : null
      }
    />
  );

  if (!layout) {
    return (
      <>
        {bar}
        <StartChoice
          type={type}
          locale={locale}
          state={opened.state === "edited" ? "edited" : "none"}
          readOnly={readOnly}
          settingsHref={backHref}
          onOpenLayout={opened.state === "edited" ? () => dispatch({ kind: "reset", layout: opened.layout }) : undefined}
          onStandard={() => dispatch({ kind: "reset", layout: defaultLayout(type, locale, cat) })}
          source={template?.source ?? ""}
        />
      </>
    );
  }

  const status = <DesignStatus missing={missing} gone={gone.length} saveError={saveError} dirty={dirty} />;
  const palette = <Palette layout={layout} cat={cat} readOnly={readOnly} onAdd={(k) => add(k)} />;
  const inspector = block ? (
    <Inspector key={block.id} block={block} type={type} cat={cat} issues={issues.filter((i) => i.blockId === block.id)} readOnly={readOnly} settingsHref={backHref} onChange={(patch, mergeKey) => set(updateBlock(layout, block.id, patch), mergeKey)} onRemove={() => remove(block)} onClose={() => setSelected(null)} />
  ) : (
    <PageSummary layout={layout} type={type} locale={locale} readOnly={readOnly} onRestart={() => setRestart(true)} />
  );
  const previewPane = (
    <HtmlSheet
      title={t("templates.previewTitle")}
      html={previewHtml}
      loading={preview.isFetching}
      stale={preview.isFetching || debounced !== wire}
      error={preview.error}
      onRetry={() => preview.refetch()}
      status={t("designer.previewStatus")}
      className="h-full min-h-[560px]"
    />
  );

  return (
    <>
      {bar}
      {layoutConflict && (
        <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-line-soft bg-subtle px-4 py-2 text-sm">
          <span>{t("fromSample.publish.conflict")}</span>
          <Button size="sm" variant="secondary" onClick={() => void discardAndReload()} loading={reloading}>
            {t("legalisation.steps.reset")} · {t("fromSample.publish.reload")}
          </Button>
        </div>
      )}
      {draftedFromSample && template && (
        <div role="note" className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line-soft bg-subtle px-4 py-2 text-[12.5px] text-ink-3">
          <span className="flex min-w-0 flex-1 basis-64 flex-col gap-0.5">
            <AiLabel>{t("fromSample.banner.title")}</AiLabel>
            <span>{t("fromSample.banner.body")}</span>
          </span>
          {!readOnly && (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Checkbox checked={makeDefault} onChange={setMakeDefault} label={t("fromSample.publish.makeDefault", { language: languageName(locale) })} disabled={dirty || update.isPending} />
              <Button size="sm" variant="primary" onClick={() => void turnOn()} loading={update.isPending} disabled={dirty || update.isPending} className="touch:h-11">
                {t("fromSample.publish.turnOn")}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setVariantOpen(true)} disabled={dirty || update.isPending} className="touch:h-11">
                {t("fromSample.publish.saveVariant")}
              </Button>
              {dirty && <span className="text-ink-4">{t("fromSample.publish.saveFirst")}</span>}
            </span>
          )}
          {publishError && (
            <span role="alert" className="flex basis-full flex-wrap items-center gap-2 text-block-ink">
              {publishError}
              {stale && (
                <Button size="sm" variant="secondary" onClick={() => void reload()} className="touch:h-11">
                  {t("fromSample.publish.reload")}
                </Button>
              )}
            </span>
          )}
        </div>
      )}
      {sampleRun && template && (
        <SampleUnmappedPanel runId={sampleRun} layout={layout} cat={cat} readOnly={readOnly} compact={!wide} onAdd={(blockId, item) => dispatch({ kind: "insertItem", blockId, item })} />
      )}
      {readOnly && (
        <p role="note" className="m-0 flex items-center gap-2 border-b border-line-soft bg-subtle px-4 py-2 text-[12.5px] text-ink-3">
          <IconLock size={13} className="shrink-0 text-ink-4" />
          {template?.archived_at ? t("designer.archivedNote") : t("designer.readOnlyNote")}
        </p>
      )}
      {legacy && !readOnly && (
        <p role="note" className="m-0 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line-soft bg-subtle px-4 py-2 text-[12.5px] text-ink-3">
          <IconAlert size={13} className="shrink-0 text-ink-3" />
          <span className="min-w-0 flex-1">{t("designer.convert.note")}</span>
          <Button size="sm" variant="secondary" onClick={() => void save()} loading={busy} disabled={layoutConflict} className="touch:h-11">
            {t("designer.convert.action")}
          </Button>
        </p>
      )}
      {/* Phones and tablets: one pane at a time. */}
      {!wide && (
      <div className="sticky top-12 z-30 flex items-center gap-2 border-b border-line-soft bg-panel/85 px-3 py-2 backdrop-blur-xl backdrop-saturate-150 max-md:top-14">
        <Segmented
          label={t("designer.panes")}
          value={pane}
          onChange={setPane}
          items={[
            { key: "page", label: t("designer.pane.page"), icon: <IconRows size={13} /> },
            { key: "block", label: t("designer.pane.block"), icon: <IconEdit size={13} />, disabled: !block },
            { key: "preview", label: t("designer.pane.preview"), icon: <IconDoc size={13} /> },
          ]}
        />
        {!readOnly && pane === "page" && (
          <Button size="sm" variant="secondary" icon={<IconPlus size={13} />} onClick={() => setPaletteOpen(true)} className="ms-auto touch:h-11">
            {t("designer.addBlock")}
          </Button>
        )}
      </div>
      )}
      <main className={cn("grid min-h-0 flex-1 gap-3 p-3", wide && "h-[calc(100dvh-3rem)] grid-cols-[216px_minmax(0,1fr)_minmax(0,1fr)]", ultra && "grid-cols-[232px_minmax(0,1fr)_360px_minmax(0,1.15fr)]")}>
        {wide && (
          <aside aria-label={t("designer.palette")} className="min-h-0 overflow-y-auto rounded-card border border-hairline bg-panel shadow-raise">
            {palette}
          </aside>
        )}
        {(wide || pane === "page") && (
          <section aria-label={t("designer.page")} className="flex min-h-0 flex-col overflow-hidden rounded-card border border-hairline bg-sunken">
            <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-soft bg-panel px-3 py-2">
              <h2 className="m-0 text-[13.5px] font-semibold text-ink">{t("designer.page")}</h2>
              <span className="text-[12px] text-ink-4">{t("designer.blockCount", { count: layout.blocks.length })}</span>
              <span className="ms-auto min-w-0 max-w-full">{status}</span>
            </div>
            <Canvas layout={layout} type={type} issues={issues} selected={selected} readOnly={readOnly} onSelect={(id) => (select(id), !wide && id && setPane("block"))} onChange={(l) => set(l)} onAdd={add} onRemove={remove} />
          </section>
        )}
        {ultra ? (
          <>
            <section aria-label={block ? t("designer.pane.block") : t("designer.pane.pageSettings")} className="min-h-0 overflow-y-auto rounded-card border border-hairline bg-panel shadow-raise">
              {inspector}
            </section>
            <div className="min-h-0">{previewPane}</div>
          </>
        ) : wide ? (
          <RightColumn inspector={inspector} preview={previewPane} hasBlock={!!block} />
        ) : pane === "block" ? (
          <section aria-label={t("designer.pane.block")} className="rounded-card border border-hairline bg-panel shadow-raise">
            {inspector}
          </section>
        ) : pane === "preview" ? (
          <div className="h-[calc(100dvh-8.5rem)] min-h-[480px]">{previewPane}</div>
        ) : null}
      </main>
      <Sheet open={paletteOpen} onClose={() => setPaletteOpen(false)} title={t("designer.addBlock")} width={420}>
        {palette}
      </Sheet>
      <ConfirmDialog
        open={dropOpen}
        onClose={() => setDropOpen(false)}
        onConfirm={() => {
          setDropOpen(false);
          void save(true);
        }}
        title={t("designer.unknown.confirmTitle")}
        confirmLabel={t("designer.unknown.confirm")}
      >
        <p className="m-0 text-[13px] text-ink-3">{t("designer.unknown.confirmBody", { names: gone.map((g) => g.label).join(", ") })}</p>
      </ConfirmDialog>
      {variantOpen && template && <VariantDialog type={type} variantId={null} templates={all} builtins={builtins} initialTemplateId={template.id} onClose={() => setVariantOpen(false)} />}
      <ConfirmDialog
        open={restart}
        onClose={() => setRestart(false)}
        onConfirm={() => {
          dispatch({ kind: "reset", layout: defaultLayout(type, locale, cat) });
          setSelected(null);
          setRestart(false);
        }}
        title={t("designer.restartTitle")}
        confirmLabel={t("designer.restartConfirm")}
      >
        <p className="m-0 text-[13px] text-ink-3">{t("designer.restartBody")}</p>
      </ConfirmDialog>
    </>
  );
}

/** Laptop widths: the picked block above, the preview below, switched by tabs. */
function RightColumn({ inspector, preview, hasBlock, className }: { inspector: ReactNode; preview: ReactNode; hasBlock: boolean; className?: string }) {
  const t = useDocT();
  const [tab, setTab] = useState<"block" | "preview">("preview");
  // Picking a block shows it; the preview is one click away.
  const [prevHasBlock, setPrevHasBlock] = useState(hasBlock);
  if (hasBlock !== prevHasBlock) {
    setPrevHasBlock(hasBlock);
    setTab(hasBlock ? "block" : "preview");
  }
  return (
    <div className={cn("flex min-h-0 flex-col gap-2", className)}>
      <Segmented
        label={t("designer.panes")}
        value={tab}
        onChange={setTab}
        className="self-start"
        items={[
          { key: "block", label: hasBlock ? t("designer.pane.block") : t("designer.pane.pageSettings"), icon: <IconEdit size={13} /> },
          { key: "preview", label: t("designer.pane.preview"), icon: <IconDoc size={13} /> },
        ]}
      />
      <div className="min-h-0 flex-1">{tab === "block" ? <div className="h-full overflow-y-auto rounded-card border border-hairline bg-panel shadow-raise">{inspector}</div> : preview}</div>
    </div>
  );
}

/* ---------------- start: a template with no layout in it ---------------- */

function StartChoice({ type, locale, state, readOnly, settingsHref, onOpenLayout, onStandard, source }: { type: ComposeDocType; locale: string; state: "none" | "edited"; readOnly: boolean; settingsHref: string; onOpenLayout?: () => void; onStandard: () => void; source: string }) {
  const t = useDocT();
  const lines = source.split("\n").length;
  return (
    <main className="flex flex-1 items-start justify-center p-4 md:p-10">
      <section aria-labelledby="designer-start" className="w-full max-w-[560px] rounded-card border border-hairline bg-panel p-6 shadow-raise">
        <span className="mb-4 flex size-10 items-center justify-center rounded-[10px] bg-subtle text-ink-3 ring-1 ring-inset ring-hairline">
          <IconColumns size={18} />
        </span>
        <h2 id="designer-start" className="m-0 text-[17px] font-semibold tracking-[-0.01em] text-ink">
          {state === "edited" ? t("designer.start.editedTitle") : t("designer.start.handTitle")}
        </h2>
        <p className="mb-0 mt-2 text-[13.5px] leading-[21px] text-ink-3">{state === "edited" ? t("designer.start.editedBody") : t("designer.start.handBody", { lines })}</p>
        <div className="mt-5 flex flex-col gap-2">
          {onOpenLayout && (
            <Button variant="primary" onClick={onOpenLayout} className="justify-center touch:h-11">
              {t("designer.start.openLayout")}
            </Button>
          )}
          {!readOnly && (
            <Button variant={onOpenLayout ? "secondary" : "primary"} onClick={onStandard} className="justify-center touch:h-11">
              {t("designer.start.standard")}
            </Button>
          )}
          {!readOnly && <FromSampleEntry type={type} locale={locale} className="justify-center touch:h-11" />}
          <ButtonLink href={settingsHref} variant="ghost" className="justify-center touch:h-11">
            {t("designer.start.keepSource")}
          </ButtonLink>
        </div>
        <p className="mb-0 mt-4 text-[12px] leading-[18px] text-ink-4">{t("designer.start.footnote")}</p>
      </section>
    </main>
  );
}

/* ---------------- status ---------------- */

function DesignStatus({ missing, gone, saveError, dirty }: { missing: string[]; gone: number; saveError: string | null; dirty: boolean }) {
  const t = useDocT();
  if (saveError)
    return (
      <span role="alert" className="flex items-center gap-1.5 text-[12.5px] text-block-ink">
        <IconAlert size={13} className="shrink-0" />
        <span className="truncate">{saveError}</span>
      </span>
    );
  if (missing.length)
    return (
      <span role="status" className="flex items-center gap-1.5 text-[12.5px] text-warn-ink">
        <IconAlert size={13} className="shrink-0" />
        <span className="truncate">{t("templates.mustPrint", { fields: missing.join(", ") })}</span>
      </span>
    );
  if (gone)
    return (
      <span role="status" className="flex items-center gap-1.5 text-[12.5px] text-warn-ink">
        <IconAlert size={13} className="shrink-0" />
        <span className="truncate">{t("designer.unknown.status", { count: gone })}</span>
      </span>
    );
  return (
    <span role="status" className="flex items-center gap-1.5 text-[12.5px] text-ok-ink">
      <IconCheckCircle size={13} className="shrink-0" />
      <span className="truncate">{dirty ? t("designer.validUnsaved") : t("templates.valid")}</span>
    </span>
  );
}

/* ---------------- palette ---------------- */

function Palette({ layout, cat, readOnly, onAdd }: { layout: Layout; cat: LayoutCatalogue; readOnly: boolean; onAdd: (k: BlockKind) => void }) {
  const t = useDocT();
  const free = new Set(availableKinds(layout, cat));
  const offered = offeredKinds(cat);
  return (
    <div className="flex flex-col gap-4 p-3">
      <p className="m-0 px-1 text-[12px] leading-[17px] text-ink-4">{readOnly ? t("designer.paletteReadOnly") : t("designer.paletteHint")}</p>
      {BLOCK_GROUPS.map((g) => (
        <div key={g} className="flex flex-col gap-1">
          <h3 className="m-0 px-1 pb-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t(`designer.groups.${g}`)}</h3>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {offered.filter((k) => BLOCK_SPECS[k].group === g).map((k) => {
              const on = !free.has(k);
              const disabled = readOnly || on;
              return (
                <li key={k}>
                  <button
                    type="button"
                    draggable={!disabled}
                    title={on ? t(`designer.blocks.${k}.hint`) : undefined}
                    onDragStart={(e) => {
                      e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ kind: k }));
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    onClick={() => onAdd(k)}
                    disabled={disabled}
                    aria-label={on ? t("designer.onPage", { block: t(`designer.blocks.${k}.name`) }) : t("designer.addNamed", { block: t(`designer.blocks.${k}.name`) })}
                    className={cn(
                      "group flex w-full items-start gap-2.5 rounded-control border px-2.5 py-2 text-start transition-[border-color,background-color,box-shadow] duration-150 ease-out-expo max-md:min-h-14",
                      disabled ? "cursor-default border-transparent opacity-55" : "cursor-grab border-hairline bg-panel hover:border-ink-6 hover:shadow-raise active:cursor-grabbing",
                    )}
                  >
                    <BlockGlyph kind={k} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink">
                        {t(`designer.blocks.${k}.name`)}
                        {on && <IconCheckCircle size={12} className="text-ok" aria-hidden="true" />}
                      </span>
                      {!on && <span className="block text-[11.5px] leading-[15px] text-ink-4">{t(`designer.blocks.${k}.hint`)}</span>}
                    </span>
                    {!disabled && <IconPlus size={13} className="mt-0.5 shrink-0 text-ink-5 transition-colors group-hover:text-ink-3" aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** A tiny wireframe of the block, so the palette reads at a glance. */
function BlockGlyph({ kind }: { kind: BlockKind }) {
  const bar = "block rounded-[1px] bg-ink-6";
  const inner: Record<BlockKind, ReactNode> = {
    letterhead: (
      <>
        <span className={cn(bar, "h-[3px] w-3/4")} />
        <span className={cn(bar, "h-[2px] w-1/2 opacity-70")} />
      </>
    ),
    title: <span className={cn(bar, "h-[5px] w-2/3 bg-ink-4")} />,
    meta: (
      <span className="flex gap-1">
        <span className={cn(bar, "h-[3px] w-1/3")} />
        <span className={cn(bar, "h-[3px] w-1/3")} />
      </span>
    ),
    parties: (
      <span className="grid grid-cols-2 gap-[3px]">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={cn(bar, "h-[5px]")} />
        ))}
      </span>
    ),
    references: (
      <span className="flex flex-wrap gap-[3px]">
        {[0, 1, 2].map((i) => (
          <span key={i} className={cn(bar, "h-[3px] w-[5px]")} />
        ))}
      </span>
    ),
    route: (
      <span className="flex items-center gap-[3px]">
        <span className="size-[4px] rounded-full bg-ink-5" />
        <span className={cn(bar, "h-px flex-1")} />
        <span className="size-[4px] rounded-full bg-ink-5" />
      </span>
    ),
    goods: (
      <>
        <span className={cn(bar, "h-[2px] w-full")} />
        <span className={cn(bar, "h-[2px] w-4/5")} />
      </>
    ),
    lines: (
      <span className="flex flex-col gap-[2px]">
        <span className={cn(bar, "h-[3px] bg-ink-5")} />
        <span className={cn(bar, "h-[2px]")} />
        <span className={cn(bar, "h-[2px]")} />
      </span>
    ),
    totals: (
      <span className="flex flex-col items-end gap-[2px]">
        <span className={cn(bar, "h-[2px] w-1/2")} />
        <span className={cn(bar, "h-[3px] w-1/2 bg-ink-4")} />
      </span>
    ),
    packing: (
      <span className="flex gap-[3px]">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-[5px] rounded-[1px] border border-ink-5" />
        ))}
      </span>
    ),
    terms: <span className={cn(bar, "h-[2px] w-3/4")} />,
    declaration: <span className="block h-[9px] rounded-[1px] border border-ink-5" />,
    note: (
      <>
        <span className={cn(bar, "h-[2px] w-1/3 bg-ink-5")} />
        <span className={cn(bar, "h-[2px] w-full")} />
      </>
    ),
    signature: (
      <span className="flex flex-col items-end gap-[2px]">
        <span className="h-[6px] w-1/2 rounded-[1px] border border-dashed border-ink-5" />
        <span className={cn(bar, "h-[2px] w-1/2")} />
      </span>
    ),
    footer: <span className={cn(bar, "mx-auto mt-auto h-[2px] w-2/3")} />,
  };
  return (
    <span aria-hidden="true" className="flex h-[30px] w-[24px] shrink-0 flex-col justify-center gap-[3px] rounded-[3px] border border-hairline bg-panel px-[3px] py-[4px] shadow-raise">
      {inner[kind]}
    </span>
  );
}

/* ---------------- canvas ---------------- */

function Canvas({
  layout,
  type,
  issues,
  selected,
  readOnly,
  onSelect,
  onChange,
  onAdd,
  onRemove,
}: {
  layout: Layout;
  type: ComposeDocType;
  issues: LayoutIssue[];
  selected: string | null;
  readOnly: boolean;
  onSelect: (id: string | null) => void;
  onChange: (l: Layout) => void;
  onAdd: (k: BlockKind, at: number) => void;
  onRemove: (b: LayoutBlock) => void;
}) {
  const t = useDocT();
  const typeName = useTypeNames()(type);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const n = layout.blocks.length;

  const focusBlock = (i: number) => requestAnimationFrame(() => list.current?.querySelectorAll<HTMLElement>("[data-block-button]")[i]?.focus());
  const move = (from: number, to: number) => {
    if (to < 0 || to >= n) return;
    onChange(moveBlock(layout, from, to));
    focusBlock(to);
  };

  const over = (e: DragEvent, i: number) => {
    if (readOnly || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setDropAt(e.clientY < r.top + r.height / 2 ? i : i + 1);
  };
  const drop = (e: DragEvent) => {
    if (readOnly) return;
    const raw = e.dataTransfer.getData(DRAG_TYPE);
    const at = dropAt;
    setDropAt(null);
    setDragging(null);
    if (!raw || at === null) return;
    e.preventDefault();
    const data = JSON.parse(raw) as { kind?: BlockKind; id?: string };
    if (data.kind) return onAdd(data.kind, at);
    const from = layout.blocks.findIndex((b) => b.id === data.id);
    if (from < 0) return;
    onChange(moveBlock(layout, from, at > from ? at - 1 : at));
  };

  const keys = (e: KeyboardEvent, b: LayoutBlock, i: number) => {
    if (readOnly) return;
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      move(i, e.key === "ArrowUp" ? i - 1 : i + 1);
    } else if (!e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      focusBlock(Math.max(0, Math.min(n - 1, e.key === "ArrowUp" ? i - 1 : i + 1)));
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      onRemove(b);
      focusBlock(Math.min(i, n - 2));
    } else if (e.key === "Escape" && selected) {
      e.preventDefault();
      onSelect(null);
    }
  };

  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto p-3 md:p-5"
      onDragOver={(e) => {
        if (readOnly || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        if (e.target === e.currentTarget) setDropAt(n);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null);
      }}
      onDrop={drop}
      onClick={(e) => e.target === e.currentTarget && onSelect(null)}
    >
      <div className="mx-auto w-full max-w-[640px] rounded-[4px] bg-panel px-3 py-4 shadow-lift ring-1 ring-hairline sm:px-6 sm:py-7">
        {n === 0 ? (
          <p className={cn("m-0 rounded-card border border-dashed px-4 py-14 text-center text-[13px] text-ink-4", dropAt !== null ? "border-action bg-action-tint" : "border-line")}>{t("designer.emptyPage")}</p>
        ) : (
          <ol ref={list} aria-label={t("designer.blocksOnPage")} className="m-0 flex list-none flex-col p-0">
            {layout.blocks.map((b, i) => {
              const removable = canRemoveBlock(b, type);
              const on = selected === b.id;
              const name = t(`designer.blocks.${b.kind}.name`);
              const problems = issues.filter((x) => x.blockId === b.id);
              return (
                <li
                  key={b.id}
                  draggable={!readOnly}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ id: b.id }));
                    e.dataTransfer.effectAllowed = "move";
                    setDragging(b.id);
                  }}
                  onDragEnd={() => (setDragging(null), setDropAt(null))}
                  onDragOver={(e) => over(e, i)}
                  className="relative py-[3px]"
                >
                  {dropAt === i && <DropLine />}
                  <div
                    className={cn(
                      "group relative flex items-stretch rounded-[6px] border transition-[border-color,box-shadow,opacity] duration-150 ease-out-expo",
                      problems.length ? "border-block-line bg-block-tint" : on ? "border-action shadow-[0_0_0_3px_var(--color-action-tint)]" : "border-transparent hover:border-hairline",
                      dragging === b.id && "opacity-40",
                    )}
                  >
                    {!readOnly && (
                      <span aria-hidden="true" className={cn("flex w-5 shrink-0 cursor-grab items-center justify-center text-ink-5 transition-opacity active:cursor-grabbing max-md:hidden", on ? "opacity-100" : "opacity-0 group-hover:opacity-100")}>
                        <IconDrag size={13} />
                      </span>
                    )}
                    <button
                      type="button"
                      data-block-button
                      aria-pressed={on}
                      aria-label={t("designer.blockLabel", { block: name, position: i + 1, count: n })}
                      aria-keyshortcuts={readOnly ? undefined : "Alt+ArrowUp Alt+ArrowDown Delete"}
                      onClick={() => onSelect(on ? null : b.id)}
                      onKeyDown={(e) => keys(e, b, i)}
                      className="min-w-0 flex-1 rounded-[5px] px-2 py-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-action/50 md:ps-0"
                    >
                      <Sketch block={b} typeName={typeName} />
                    </button>
                    {!readOnly && (
                      <span className={cn("flex shrink-0 flex-col items-center justify-center gap-0.5 pe-1 transition-opacity md:flex-row", on ? "opacity-100" : "opacity-100 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100")}>
                        <IconButton size="sm" label={t("designer.moveUp", { block: name })} icon={<IconArrowUp size={13} />} onClick={() => move(i, i - 1)} disabled={i === 0} className="touch:size-11" />
                        <IconButton size="sm" label={t("designer.moveDown", { block: name })} icon={<IconArrowDown size={13} />} onClick={() => move(i, i + 1)} disabled={i === n - 1} className="touch:size-11" />
                        {removable.ok ? (
                          <IconButton size="sm" label={t("designer.remove", { block: name })} icon={<IconTrash size={13} />} onClick={() => onRemove(b)} className="max-md:hidden" />
                        ) : (
                          <Tooltip content={t("designer.required", { item: itemName(t, removable.item) })}>
                            <span role="img" tabIndex={0} aria-label={t("designer.required", { item: itemName(t, removable.item) })} className="flex size-7 items-center justify-center rounded-[7px] text-ink-5 outline-none focus-visible:ring-2 focus-visible:ring-action/50 max-md:hidden">
                              <IconLock size={12} />
                            </span>
                          </Tooltip>
                        )}
                      </span>
                    )}
                  </div>
                  {problems.map((x, k) => (
                    <p key={k} role="alert" className="m-0 flex items-start gap-1.5 px-2 pb-1 pt-1.5 text-[12px] leading-4 text-block-ink">
                      <IconAlert size={12} className="mt-px shrink-0" />
                      {x.message}
                    </p>
                  ))}
                  {dropAt === n && i === n - 1 && <DropLine bottom />}
                </li>
              );
            })}
          </ol>
        )}
      </div>
      {!readOnly && (
        <p className="mx-auto mb-0 mt-3 max-w-[640px] text-center text-[11.5px] text-ink-4 max-md:hidden">{t("designer.canvasKeys")}</p>
      )}
    </div>
  );
}

function DropLine({ bottom }: { bottom?: boolean }) {
  return (
    <span aria-hidden="true" className={cn("pointer-events-none absolute inset-x-0 z-10 flex items-center", bottom ? "-bottom-[2px]" : "-top-[2px]")}>
      <span className="size-[7px] rounded-full border-2 border-action bg-panel" />
      <span className="h-[2px] flex-1 rounded-full bg-action" />
    </span>
  );
}

/** What the block will look like, drawn with its real labels (a sketch; the preview shows the real page). */
function Sketch({ block: b, typeName }: { block: LayoutBlock; typeName: string }) {
  const t = useDocT();
  const shown = shownItems(b);
  const align = b.align === "center" ? "text-center items-center" : b.align === "end" ? "text-end items-end" : "";
  const label = "text-[9.5px] font-semibold uppercase tracking-[0.06em] text-ink-4";
  const line = "block h-[5px] rounded-full bg-line";
  const tag = (
    <span className="mb-1 block text-[10.5px] font-medium text-ink-4">
      {t(`designer.blocks.${b.kind}.name`)}
    </span>
  );
  switch (b.kind) {
    case "letterhead":
      return (
        <span className={cn("flex flex-col gap-1", align)}>
          {tag}
          <span className={cn(line, "h-[7px] w-1/2 bg-ink-5/50")} />
          <span className={cn(line, "w-2/3")} />
          <span className={cn(line, "w-5/12")} />
        </span>
      );
    case "title":
      return (
        <span className={cn("flex flex-col", align)}>
          {tag}
          <span className="text-[17px] font-semibold leading-6 text-ink">{b.text?.trim() || typeName}</span>
        </span>
      );
    case "parties":
      return (
        <span className="block">
          {tag}
          <span className={cn("grid gap-x-4 gap-y-2.5", b.columns === 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2")}>
            {shown.map((i) => (
              <span key={i.key} className="flex min-w-0 flex-col gap-1">
                <span className={cn(label, "truncate")}>{i.label}</span>
                <span className={cn(line, "w-4/5")} />
                <span className={cn(line, "w-3/5")} />
              </span>
            ))}
          </span>
        </span>
      );
    case "lines":
      return (
        <span className="block">
          {tag}
          <span className="flex min-w-0 gap-2 border-b border-line pb-1">
            {shown.map((i, n) => (
              <span key={i.key} className={cn(label, "min-w-0 truncate", n === 0 ? "flex-[2]" : "flex-1 text-end")}>
                {i.label}
              </span>
            ))}
          </span>
          {[0, 1, 2].map((r) => (
            <span key={r} className="flex gap-2 border-b border-line-soft py-1.5">
              {shown.map((i, n) => (
                <span key={i.key} className={cn("flex min-w-0", n === 0 ? "flex-[2]" : "flex-1 justify-end")}>
                  <span className={cn(line, n === 0 ? "w-4/5" : "w-1/2")} />
                </span>
              ))}
            </span>
          ))}
        </span>
      );
    case "totals":
      return (
        <span className="flex flex-col items-end">
          {tag}
          {shown.map((i) => (
            <span key={i.key} className={cn("flex w-1/2 min-w-[180px] items-center justify-between gap-3 py-0.5 text-[11px]", i.key === "total" ? "font-semibold text-ink" : "text-ink-4")}>
              {i.label}
              <span className={cn(line, "w-14", i.key === "total" && "bg-ink-5/50")} />
            </span>
          ))}
        </span>
      );
    case "meta":
    case "references":
    case "route":
    case "packing":
    case "terms":
      return (
        <span className="block">
          {tag}
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            {shown.map((i) => (
              <span key={i.key} className="inline-flex items-center gap-1.5">
                <span className={label}>{i.label}</span>
                <span className={cn(line, "w-12")} />
              </span>
            ))}
            {!shown.length && <span className="text-[11px] text-ink-4">{t("designer.sketch.nothing")}</span>}
          </span>
        </span>
      );
    case "goods":
      return (
        <span className="block">
          {tag}
          {b.heading?.trim() && <span className={cn(label, "mb-1 block")}>{b.heading}</span>}
          <span className="flex flex-col gap-1">
            <span className={cn(line, "w-full")} />
            <span className={cn(line, "w-3/4")} />
          </span>
          <span className="mt-1 block text-[10.5px] italic text-ink-4">{t("designer.sketch.goodsWhen")}</span>
        </span>
      );
    case "declaration":
    case "note":
      return (
        <span className={cn("block", b.kind === "declaration" && "rounded-[3px] border border-line px-2 py-1.5")}>
          {tag}
          {b.heading?.trim() && <span className={cn(label, "block")}>{b.heading}</span>}
          <span className="mt-0.5 line-clamp-3 block whitespace-pre-line text-[11.5px] leading-4 text-ink-2">{b.text?.trim() || t("designer.sketch.noText")}</span>
        </span>
      );
    case "signature":
      return (
        <span className={cn("flex flex-col", align || "items-end text-end")}>
          {tag}
          <span className="text-[11px] text-ink-2">{b.heading?.trim() ? `${b.heading} …` : "…"}</span>
          {b.stamp && <span className="my-1 block h-10 w-28 rounded-[3px] border border-dashed border-ink-5" />}
          <span className={cn(line, "mt-1 w-24")} />
        </span>
      );
    case "footer":
      return (
        <span className={cn("flex flex-col border-t border-line pt-1.5", align)}>
          {tag}
          <span className="line-clamp-2 whitespace-pre-line text-[10.5px] text-ink-4">{b.text?.trim() || t("designer.sketch.noText")}</span>
        </span>
      );
  }
}

/* ---------------- inspector ---------------- */

function Inspector({
  block: b,
  type,
  cat,
  issues,
  readOnly,
  settingsHref,
  onChange,
  onRemove,
  onClose,
}: {
  block: LayoutBlock;
  type: ComposeDocType;
  cat: LayoutCatalogue;
  /** What the server refused about this block. */
  issues: LayoutIssue[];
  readOnly: boolean;
  settingsHref: string;
  onChange: (patch: Partial<LayoutBlock>, mergeKey?: string) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const t = useDocT();
  const kc = cat.kinds[b.kind];
  const takes = (option: string) => !!kc?.options.includes(option);
  const removable = canRemoveBlock(b, type);
  const name = t(`designer.blocks.${b.kind}.name`);
  return (
    <div className="flex flex-col">
      <header className="flex items-start gap-3 border-b border-line-soft px-4 py-3">
        <BlockGlyph kind={b.kind} />
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-[14px] font-semibold text-ink">{name}</h2>
          <p className="m-0 text-[12px] leading-[17px] text-ink-4">{t(`designer.blocks.${b.kind}.hint`)}</p>
        </div>
        <Button size="sm" variant="ghost" onClick={onClose} className="touch:h-11">
          {t("designer.deselect")}
        </Button>
      </header>
      <div className="flex flex-col gap-4 p-4">
        {issues.length > 0 && (
          <ul role="alert" className="m-0 flex list-none flex-col gap-1 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[12.5px] leading-[18px] text-block-ink">
            {issues.map((x, n) => (
              <li key={n} className="flex items-start gap-1.5">
                <IconAlert size={13} className="mt-0.5 shrink-0" />
                {x.message}
              </li>
            ))}
          </ul>
        )}
        {b.kind === "letterhead" && (
          <p className="m-0 rounded-control bg-subtle px-3 py-2 text-[12.5px] leading-[18px] text-ink-3">
            {t("designer.letterheadNote")}{" "}
            <Link href={settingsHref} className="font-medium text-action hover:underline">
              {t("designer.letterheadLink")}
            </Link>
          </p>
        )}
        {b.kind === "goods" && <p className="m-0 rounded-control bg-subtle px-3 py-2 text-[12.5px] leading-[18px] text-ink-3">{t("designer.goodsNote")}</p>}
        {b.kind === "title" && <TextInput label={t("designer.fields.title")} value={b.text ?? ""} onChange={(v) => onChange({ text: v }, `${b.id}.text`)} hint={t("designer.fields.titleHint")} disabled={readOnly} maxLength={80} />}
        {takes("heading") && <TextInput label={b.kind === "signature" ? t("designer.fields.signedFor") : t("designer.fields.heading")} value={b.heading ?? ""} onChange={(v) => onChange({ heading: v }, `${b.id}.heading`)} disabled={readOnly} maxLength={80} />}
        {takes("text") && b.kind !== "title" && (
          <Textarea
            label={b.kind === "footer" ? t("designer.fields.footer") : t("designer.fields.text")}
            value={b.text ?? ""}
            onChange={(v) => onChange({ text: v.slice(0, 1200) }, `${b.id}.text`)}
            rows={b.kind === "footer" ? 2 : 4}
           
            hint={t("designer.fields.textHint")}
            disabled={readOnly}
          />
        )}
        {!!kc?.aligns.length && (
          <div className="flex flex-col gap-1.5">
            <span id={`${b.id}-align`} className="text-[13px] font-medium text-ink-2">
              {t("designer.fields.align")}
            </span>
            <Segmented
              label={t("designer.fields.align")}
              value={b.align ?? kc?.defaultAlign ?? "start"}
              onChange={(v: Align) => !readOnly && onChange({ align: v })}
              items={(kc?.aligns ?? []).map((a) => ({ key: a, label: t(`designer.align.${a}`), disabled: readOnly }))}
              className="self-start"
            />
          </div>
        )}
        {takes("columns") && (
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink-2">{t("designer.fields.columns")}</span>
            <Segmented
              label={t("designer.fields.columns")}
              value={String(b.columns ?? 2) as "2" | "4"}
              onChange={(v) => !readOnly && onChange({ columns: v === "4" ? 4 : 2 })}
              items={[
                { key: "2", label: t("designer.columns.two"), disabled: readOnly },
                { key: "4", label: t("designer.columns.four"), disabled: readOnly },
              ]}
              className="self-start"
            />
          </div>
        )}
        {takes("stamp") && <Switch checked={!!b.stamp} onChange={(v) => onChange({ stamp: v })} disabled={readOnly} label={t("designer.fields.stamp")} description={t("designer.fields.stampHint")} />}
        {b.items && <ItemsEditor block={b} type={type} issues={issues} readOnly={readOnly} onChange={(items, mergeKey) => onChange({ items }, mergeKey)} />}
        {!readOnly && (
          <div className="flex items-center justify-between gap-3 border-t border-line-soft pt-3">
            {removable.ok ? (
              <Button variant="danger" size="sm" icon={<IconTrash size={13} />} onClick={onRemove} className="touch:h-11">
                {t("designer.removeBlock")}
              </Button>
            ) : (
              <p className="m-0 flex items-center gap-1.5 text-[12px] text-ink-4">
                <IconLock size={12} className="shrink-0" />
                {t("designer.required", { item: itemName(t, removable.item) })}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ItemsEditor({ block: b, type, issues, readOnly, onChange }: { block: LayoutBlock; type: ComposeDocType; issues: LayoutIssue[]; readOnly: boolean; onChange: (items: LayoutItem[], mergeKey?: string) => void }) {
  const t = useDocT();
  const items = b.items ?? [];
  const [dragging, setDragging] = useState<number | null>(null);
  const move = (from: number, to: number) => to >= 0 && to < items.length && onChange(moveLayoutItem(items, from, to));
  const patch = (i: number, p: Partial<LayoutItem>, mergeKey?: string) => onChange(items.map((x, n) => (n === i ? { ...x, ...p } : x)), mergeKey);
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
      <legend className="mb-1.5 p-0 text-[13px] font-medium text-ink-2">
        {b.kind === "lines" ? t("designer.fields.columnsList") : t("designer.fields.items")}
        <span className="block text-[12px] font-normal text-ink-4">{t("designer.fields.itemsHint")}</span>
      </legend>
      <ol className="m-0 flex list-none flex-col gap-1 p-0">
        {items.map((it, i) => {
          if (it.unknown)
            return (
              <li key={it.key} className="flex items-center gap-2 rounded-control border border-dashed border-warn-line bg-warn-tint px-2 py-1.5 text-[12.5px] text-warn-ink">
                <IconAlert size={13} className="shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{it.label}</span>
                  <span className="block text-[11.5px]">
                    {t("designer.unknown.badge")} · {t("designer.unknown.hint")}
                  </span>
                </span>
              </li>
            );
          const locked = !canHideItem(b.kind, it.key, type);
          const name = itemName(t, it.key);
          const problem = issues.find((x) => x.item === it.key);
          return (
            <li
              key={it.key}
              draggable={!readOnly}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", it.key);
                setDragging(i);
              }}
              onDragOver={(e) => {
                if (dragging === null) return;
                e.preventDefault();
                if (dragging !== i) {
                  move(dragging, i);
                  setDragging(i);
                }
              }}
              onDragEnd={() => setDragging(null)}
              className={cn("flex flex-wrap items-center gap-2 rounded-control border bg-panel px-2 py-1.5 transition-shadow", problem ? "border-block-line" : dragging === i ? "border-action shadow-lift" : "border-hairline", !it.on && "bg-subtle")}
            >
              {!readOnly && <IconDrag size={13} className="shrink-0 cursor-grab text-ink-5 max-md:hidden" aria-hidden="true" />}
              {locked ? (
                <Tooltip content={t("designer.required", { item: name })}>
                  <span role="img" tabIndex={0} aria-label={t("designer.required", { item: name })} className="flex size-5 shrink-0 items-center justify-center text-ink-4 outline-none focus-visible:ring-2 focus-visible:ring-action/50 touch:size-11">
                    <IconLock size={12} />
                  </span>
                </Tooltip>
              ) : (
                <Checkbox checked={it.on} onChange={(v) => patch(i, { on: v })} ariaLabel={t("designer.showItem", { item: name })} disabled={readOnly} />
              )}
              <div className="min-w-0 flex-1">
                <TextInput
                  label={t("designer.itemLabel", { item: name })}
                  labelHidden
                  value={it.label}
                  onChange={(v) => patch(i, { label: v }, `${b.id}.${it.key}`)}
                  disabled={readOnly || !it.on}
                  maxLength={60}
                  boxClassName="h-7 touch:h-11"
                />
                {problem && <span className="mt-1 block text-[11.5px] text-block-ink">{problem.message}</span>}
              </div>
              {!readOnly && (
                <span className="flex shrink-0 items-center">
                  <IconButton size="sm" label={t("designer.moveUp", { block: name })} icon={<IconArrowUp size={12} />} onClick={() => move(i, i - 1)} disabled={i === 0} className="touch:size-11" />
                  <IconButton size="sm" label={t("designer.moveDown", { block: name })} icon={<IconArrowDown size={12} />} onClick={() => move(i, i + 1)} disabled={i === items.length - 1} className="touch:size-11" />
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </fieldset>
  );
}

/* ---------------- no block picked ---------------- */

function PageSummary({ layout, type, locale, readOnly, onRestart }: { layout: Layout; type: ComposeDocType; locale: string; readOnly: boolean; onRestart: () => void }) {
  const t = useDocT();
  const typeName = useTypeNames();
  const languageName = useLanguageName();
  const required = BLOCK_KINDS.filter((k) => layout.blocks.some((b) => b.kind === k && !canRemoveBlock(b, type).ok));
  return (
    <div className="flex flex-col gap-4 p-4">
      <div>
        <h2 className="m-0 text-[14px] font-semibold text-ink">{t("designer.summary.title")}</h2>
        <p className="m-0 mt-1 text-[12.5px] leading-[18px] text-ink-4">{readOnly ? t("designer.summary.hintReadOnly") : t("designer.summary.hint")}</p>
      </div>
      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-[13px]">
        <dt className="text-ink-4">{t("designer.summary.type")}</dt>
        <dd className="m-0 text-ink">{typeName(type)}</dd>
        <dt className="text-ink-4">{t("designer.summary.language")}</dt>
        <dd className="m-0 text-ink">{languageName(locale)}</dd>
        <dt className="text-ink-4">{t("designer.summary.blocks")}</dt>
        <dd className="m-0 text-ink tabular">{layout.blocks.length}</dd>
        <dt className="text-ink-4">{t("designer.summary.required")}</dt>
        <dd className="m-0 text-ink">{required.length ? required.map((k) => t(`designer.blocks.${k}.name`)).join(", ") : t("designer.summary.noneRequired")}</dd>
      </dl>
      <p className="m-0 text-[12px] leading-[18px] text-ink-4">{t("designer.summary.languageNote")}</p>
      {!readOnly && (
        <div className="border-t border-line-soft pt-3">
          <Button size="sm" variant="secondary" onClick={onRestart} className="touch:h-11">
            {t("designer.restart")}
          </Button>
        </div>
      )}
    </div>
  );
}
