"use client";

// DOC-04 Document editor
// Change what a generated draft prints, with every change logged and checked, and see it live. Left: the data behind
// the document (master data, with the person's changes marked and a way back to master data; what can't change
// here says why). Right: the live preview. The document check re-runs on every save: a blocking finding disables
// Finalise (DOC-06) and links to its field. Versions (DOC-08) and the comparison with the previous version beside.
// A finalised document is read-only with Revise (DOC-07).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { formatDateTime, formatRelative } from "@/lib/format";
import { isApiError } from "@/lib/api/core/errors";
import { useAiFeature } from "@/lib/api/me";
import { FocusBar, type SaveState } from "@/components/shell/focus-shell";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { useShortcut } from "@/components/shell/shortcuts";
import { useUnsavedWork } from "@/components/shell/system-banners";
import { ErrorPanel } from "@/components/patterns";
import { AiMark, DraftWithAiButton } from "@/components/ai";
import { Button, Dialog, DiffView, DropdownMenu, IconButton, Segmented, TextInput, Textarea, Tooltip, type MenuEntry } from "@/components/ui";
import { IconDownload, IconEye, IconLock, IconMore, IconUndo } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import {
  useDocument,
  useDocumentData,
  useExportGenerated,
  useGeneratedDocument,
  useGeneratedHtml,
  useRecordBrief,
  useTemplate,
  useUpdateDocumentData,
  type DocumentData,
  type DocumentDetail,
  type FindingSummary,
  type Json,
} from "@/lib/api/documents";
import { EXPORTABLE, canEditData, canFinalize, canRevise, exists, jsonEqual, lockReason, pathLabel, valueAt, withOverride, withoutOverride, type Guard } from "@/lib/api/documents/logic";
import { FindingsList } from "./findings";
import { useLanguageName } from "./generate-dialog";
import { FinalizeDialog, ReviseDialog } from "./lifecycle-dialogs";
import { GeneratedStatusText, HtmlSheet, docTitle, guardText, useDocT, useErrorCopy, usePerms, useTypeNames, VersionChip } from "./shared";
import { VersionDiff, VersionHistory } from "./versions";
// #229 out-of-date
import { REISSUE_NOT_SUPPORTED } from "@/lib/api/documents/logic";
import { DroppedChangesNote, OutOfDateBanner, ReissueDialog } from "./out-of-date";
import { usePermission } from "@/lib/permissions";

type Kind = "text" | "lines" | "long" | "date" | "number";
interface FieldDef {
  path: string;
  label: string;
  kind: Kind;
  mono?: boolean;
}
interface SectionDef {
  id: string;
  title: string;
  fields: FieldDef[];
}

/** Canonical check field → the data path the person changes to fix it. */
const FINDING_PATH: Record<string, string> = {
  "consignee.text": "master.consignee_lines",
  "notify.text": "master.notify_lines",
  "buyer.name": "master.buyer.name",
  "goods.description": "goods_description",
  "goods.hs_code": "master.lines.0.hs_code",
  "goods.packages_count": "master.lines.0.packages_count",
  "goods.gross_weight": "master.lines.0.gross_weight",
  "goods.net_weight": "master.lines.0.net_weight",
  "goods.marks": "master.lines.0.marks",
  "invoice.buyer_po": "master.customer_po_number",
  "transport.port_of_loading": "master.pol_name",
  "transport.port_of_discharge": "master.pod_name",
  "transport.vessel": "master.booking.vessel_name",
  "terms.incoterm": "master.incoterm",
  "terms.payment": "master.payment_terms",
};

function display(v: Json | undefined): string {
  if (v === null || v === undefined) return "";
  if (Array.isArray(v)) return v.map((x) => display(x)).join("\n");
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function parse(kind: Kind, text: string, original: Json | undefined): Json {
  if (kind === "lines") return text.split("\n").map((l) => l.trimEnd()).filter((l, i, a) => l || i < a.length - 1);
  if (typeof original === "number") {
    const n = Number(text);
    return text.trim() === "" || Number.isNaN(n) ? original : n;
  }
  const s = text.trim();
  return s === "" && original === null ? null : s;
}

export function DocumentEditorScreen({ id }: { id: string }) {
  const t = useDocT();
  const doc = useDocument(id);
  const data = useDocumentData(id);
  const error = doc.error ?? data.error;
  if (error)
    return (
      <div className="flex min-h-dvh flex-col">
        <FocusBar title={t("editor.title")} doneHref={`/documents/${id}`} />
        <div className="mx-auto w-full max-w-xl p-6">
          <ErrorPanel error={error} onRetry={() => (doc.refetch(), data.refetch())} />
          {isApiError(error, "conflict") && (
            <p className="mt-3 text-center text-[13px] text-ink-3">
              <Link href={`/documents/${id}`} className="font-medium text-action hover:underline">
                {t("editor.openViewer")}
              </Link>
            </p>
          )}
        </div>
      </div>
    );
  if (!doc.data || !data.data) return <EditorSkeleton />;
  return <Editor doc={doc.data} data={data.data} />;
}

function EditorSkeleton() {
  return (
    <div className="flex h-dvh flex-col" aria-busy="true">
      <div className="h-12 border-b border-line bg-panel max-md:h-14" />
      <div className="h-14 border-b border-line-soft bg-panel" />
      <div className="grid min-h-0 flex-1 gap-3 p-3 xl:grid-cols-[minmax(420px,0.9fr)_minmax(0,1.1fr)]">
        <span className="skeleton rounded-card" />
        <span className="skeleton rounded-card max-xl:hidden" />
      </div>
    </div>
  );
}

function Editor({ doc, data }: { doc: DocumentDetail; data: DocumentData }) {
  const t = useDocT();
  const router = useRouter();
  const toast = useToast();
  const errorText = useErrorCopy();
  const perms = usePerms();
  const typeName = useTypeNames();
  const drafting = useAiFeature("document_drafting");
  const generated = useGeneratedDocument(data.generated_document_id);
  const html = useGeneratedHtml(data.generated_document_id);
  const shipment = useRecordBrief("shipment", doc.shipment_id);
  const save = useUpdateDocumentData(doc.id);
  const exportDoc = useExportGenerated();
  const title = docTitle(typeName(doc.document_type_code), doc);
  useBreadcrumb(title);

  const base = data.base as Record<string, Json>;
  const serverOverrides = useMemo(() => Object.fromEntries(data.overrides.map((o) => [o.path, o.value as Json])), [data.overrides]);
  const [overrides, setOverrides] = useState<Record<string, Json>>(serverOverrides);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState(false);
  const [tab, setTab] = useState<"edit" | "changes" | "versions" | "compare">("edit");
  const [pane, setPane] = useState<"data" | "preview">("data");
  const [dialog, setDialog] = useState<"finalize" | "revise" | "reissue" | null>(null);
  const [focusPath, setFocusPath] = useState<string | null>(null);
  const [aiSuggested, setAiSuggested] = useState<Record<string, string>>({});
  const form = useRef<HTMLDivElement>(null);

  // A newer server version (another tab, live update) replaces the form when nothing is pending here.
  const lastServer = useRef(data.version);
  const dirty = !jsonEqual(overrides as Json, serverOverrides as Json) || Object.keys(texts).length > 0;
  useEffect(() => {
    if (data.version !== lastServer.current && !dirty) {
      lastServer.current = data.version;
      setOverrides(serverOverrides);
    }
  }, [data.version, serverOverrides, dirty]);

  const editGuard = canEditData(doc, perms);
  const readOnly = !editGuard.ok;
  const finalizeGuard: Guard = canFinalize(doc, { generated: { findings: data.findings, status: data.status }, permissions: perms });
  const reviseGuard = canRevise(doc, perms);
  // #229 out-of-date start: Reissue is for any issued, current version (not labels); the banner needs the flag
  const canWriteDocs = usePermission("documents:write");
  const g229 = generated.data;
  const canReissue = canWriteDocs && !!g229 && g229.status === "issued" && doc.is_current && !doc.archived_at && !REISSUE_NOT_SUPPORTED.has(g229.document_type_code);
  const outOfDate = !!g229 && g229.out_of_date && g229.status === "issued" && doc.is_current;
  // #229 out-of-date end
  const blocking = data.findings.filter((f) => f.severity === "blocking");
  const changed = new Set(Object.keys(overrides));
  useUnsavedWork(`document-data-${doc.id}`, dirty ? { overrides, reason } : null);

  const current = useCallback((path: string): Json | undefined => (path in overrides ? overrides[path] : valueAt(base, path)), [overrides, base]);

  const sections = useMemo<SectionDef[]>(() => buildSections(t, base), [t, base]);

  const commit = useCallback(
    async (next: Record<string, Json>, opts: { reason?: string } = {}) => {
      setFieldErrors({});
      const sentReason = reason;
      try {
        await save.mutateAsync({ body: { overrides: next, reason: (opts.reason ?? reason).trim() || null }, version: data.version });
        lastServer.current = data.version + 1;
        setSavedAt(Date.now());
        // A reason typed while the save's refetch ran stays.
        setReason((r) => (r === sentReason ? "" : r));
      } catch (e) {
        if (isApiError(e, "precondition_failed")) setConflict(true);
        else if (isApiError(e, "validation")) {
          const paths = (e.problem.details?.paths as string[] | undefined) ?? [];
          setFieldErrors(Object.fromEntries(paths.map((p) => [p, errorText(e)])));
          toast(errorText(e), { tone: "block" });
        } else toast(errorText(e), { tone: "block", action: { label: t("common.retry"), onClick: () => void commit(next, opts) } });
      }
    },
    [save, data.version, reason, errorText, toast, t],
  );

  /** Fold typed text into the override map and save when something changed. */
  const flush = useCallback(() => {
    if (readOnly) return;
    let next = overrides;
    for (const [path, text] of Object.entries(texts)) {
      const def = sections.flatMap((s) => s.fields).find((f) => f.path === path);
      next = withOverride(base, next, path, parse(def?.kind ?? "text", text, valueAt(base, path)));
    }
    setTexts({});
    setOverrides(next);
    if (!jsonEqual(next as Json, serverOverrides as Json)) void commit(next);
  }, [readOnly, overrides, texts, sections, base, serverOverrides, commit]);

  useShortcut(readOnly ? null : { id: "documents-editor-save", keys: "mod+s", group: "records", label: t("editor.saveShortcut"), allowInInput: true, run: flush });

  const backToMaster = (path: string) => {
    const next = withoutOverride(overrides, path);
    setTexts((s) => {
      const c = { ...s };
      delete c[path];
      return c;
    });
    setOverrides(next);
    void commit(next, { reason: t("editor.backToMasterReason") });
  };

  const goToFinding = (f: FindingSummary) => {
    const path = FINDING_PATH[f.field_key];
    setTab("edit");
    setPane("data");
    if (!path) return;
    setFocusPath(path);
    requestAnimationFrame(() => {
      const el = form.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"] textarea, [data-path="${CSS.escape(path)}"] input`);
      el?.focus();
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  };

  const saveState: SaveState = save.isPending ? { status: "saving" } : dirty ? { status: "dirty" } : savedAt ? { status: "saved", at: savedAt } : { status: "idle" };
  const exportFormats = EXPORTABLE[data.document_type_code] ?? [];
  const more: MenuEntry[] = [
    { key: "viewer", label: t("editor.openViewer"), icon: <IconEye size={14} />, onSelect: () => router.push(`/documents/${doc.id}`) },
    // #229 out-of-date: in the menu unless the banner already offers it as the primary action
    ...(canReissue && !outOfDate ? [{ key: "reissue", label: t("outOfDate.reissue"), icon: <IconUndo size={14} />, onSelect: () => setDialog("reissue") }] : []),
    ...exportFormats.map((f) => ({
      key: f,
      label: t(`editor.export.${f}`),
      icon: <IconDownload size={14} />,
      onSelect: () =>
        exportDoc.mutate(
          { id: data.generated_document_id, format: f },
          {
            onSuccess: (blob) => {
              const url = URL.createObjectURL(blob);
              const a = Object.assign(document.createElement("a"), { href: url, download: `${(doc.doc_number ?? "document").replace(/[^\w.-]+/g, "-")}.${f}` });
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            },
            onError: (e) => toast(errorText(e), { tone: "block" }),
          },
        ),
    })),
  ];

  const lcGoods = display(valueAt(base, "master.lc.goods_description"));

  const dataPane = (
    <section aria-label={t("editor.data")} className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-card border border-hairline bg-panel shadow-raise">
      <div role="tablist" aria-label={t("editor.sections")} className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto border-b border-line-soft px-2">
        {(["edit", "changes", "versions", "compare"] as const).map((k) => (
          <button
            key={k}
            role="tab"
            type="button"
            aria-selected={tab === k}
            disabled={k === "compare" && doc.version < 2}
            onClick={() => setTab(k)}
            className={cn("relative flex h-10 shrink-0 items-center gap-1.5 px-2.5 text-[13px] disabled:opacity-40 touch:h-11", tab === k ? "font-medium text-ink after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-ink" : "text-ink-3 hover:text-ink")}
          >
            {t(`editor.tabs.${k}`)}
            {k === "changes" && data.overrides.length > 0 && <span className="rounded-full bg-subtle px-1.5 text-[11px] text-ink-3 ring-1 ring-inset ring-hairline">{data.overrides.length}</span>}
          </button>
        ))}
      </div>
      <div ref={form} className="min-h-0 flex-1 overflow-y-auto" role="tabpanel">
        {tab === "edit" && (
          <div className="flex flex-col gap-5 p-4 md:p-5">
            <FindingsBlock findings={data.findings} status={data.status} onFix={readOnly ? undefined : goToFinding} />
            {sections.map((s) => (
              <fieldset key={s.id} className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
                <legend className="eyebrow mb-1 p-0">{s.title}</legend>
                {s.fields.map((f) => {
                  const lock = lockReason(f.path);
                  const value = current(f.path);
                  const text = texts[f.path] ?? display(value);
                  const isChanged = changed.has(f.path);
                  const suggestion = aiSuggested[f.path];
                  return (
                    <div key={f.path} data-path={f.path} className={cn("flex min-w-0 flex-col gap-1 rounded-control transition-shadow", focusPath === f.path && "ring-2 ring-action/40 ring-offset-4 ring-offset-panel")}>
                      {lock || readOnly ? (
                        <LockedField label={f.label} value={display(value)} reason={lock ? t(`editor.locked.${lock}`) : null} mono={f.mono} />
                      ) : (
                        <EditableField
                          def={f}
                          text={text}
                          error={fieldErrors[f.path]}
                          onChange={(v) => setTexts((s2) => ({ ...s2, [f.path]: v }))}
                          onBlur={(e) => {
                            // Moving into the reason field keeps the change pending so it saves with the reason.
                            if ((e.relatedTarget as HTMLElement | null)?.closest("[data-change-reason]")) return;
                            flush();
                          }}
                        />
                      )}
                      {suggestion && !readOnly && (
                        <div className="flex flex-wrap items-center gap-2 rounded-control bg-ai-tint px-2.5 py-1.5 text-[12.5px] text-ink-2">
                          <AiMark size={12} />
                          <span className="min-w-0 flex-1">{t("editor.aiSuggestion", { value: suggestion })}</span>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              const next = withOverride(base, overrides, f.path, parse(f.kind, suggestion, valueAt(base, f.path)));
                              setOverrides(next);
                              setAiSuggested((s2) => {
                                const c = { ...s2 };
                                delete c[f.path];
                                return c;
                              });
                              void commit(next, { reason: t("editor.aiReason") });
                            }}
                          >
                            {t("editor.aiAccept")}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setAiSuggested((s2) => Object.fromEntries(Object.entries(s2).filter(([k]) => k !== f.path)))}>
                            {t("editor.aiReject")}
                          </Button>
                        </div>
                      )}
                      {isChanged && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-4">
                          <span className="inline-flex items-center gap-1 font-medium text-warn-ink">
                            <span aria-hidden="true" className="size-1.5 rounded-full bg-warn" />
                            {t("editor.changed")}
                          </span>
                          <span className="min-w-0 truncate" title={display(valueAt(base, f.path))}>
                            {t("editor.was", { value: display(valueAt(base, f.path)).replace(/\n/g, " / ") || t("editor.empty") })}
                          </span>
                          {!readOnly && (
                            <button type="button" onClick={() => backToMaster(f.path)} className="inline-flex items-center gap-1 font-medium text-action hover:underline touch:min-h-11">
                              <IconUndo size={12} />
                              {t("editor.backToMaster")}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </fieldset>
            ))}
          </div>
        )}
        {tab === "changes" && <ChangeLog data={data} />}
        {tab === "versions" && <VersionHistory documentId={doc.id} onOpenVersion={(v) => router.push(`/documents/${v}`)} />}
        {tab === "compare" && doc.version > 1 && (
          <div className="p-4">
            <VersionDiff id={doc.id} />
          </div>
        )}
      </div>
      {tab === "edit" && !readOnly && (
        <div data-change-reason className="flex shrink-0 flex-wrap items-end gap-2 border-t border-line-soft bg-subtle/60 px-4 py-2.5">
          <TextInput label={t("editor.reason")} value={reason} onChange={setReason} placeholder={t("editor.reasonPlaceholder")} className="min-w-[200px] flex-1" />
          <Button variant="secondary" onClick={flush} disabled={!dirty} loading={save.isPending}>
            {t("editor.save")}
          </Button>
        </div>
      )}
    </section>
  );

  const previewPane = (
    <HtmlSheet
      title={t("editor.previewOf", { title })}
      html={html.data}
      loading={html.isFetching}
      stale={save.isPending || html.isFetching || dirty}
      error={html.error}
      onRetry={() => html.refetch()}
      status={dirty ? t("editor.previewPending") : undefined}
      className="min-h-[560px] flex-1"
    />
  );

  return (
    <div data-screen="DOC-04" className="flex min-h-dvh flex-col xl:h-dvh">
      <FocusBar
        title={t("editor.barTitle", { title })}
        subtitle={[shipment.data?.ref, shipment.data?.party_name].filter(Boolean).join(" · ")}
        save={readOnly ? undefined : saveState}
        doneHref={`/documents/${doc.id}`}
        onDone={() => {
          if (dirty) flush();
          router.push(`/documents/${doc.id}`);
        }}
        actions={<DropdownMenu label={t("viewer.more")} items={more} trigger={<IconButton label={t("viewer.more")} icon={<IconMore size={16} />} />} />}
      />
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft bg-panel px-4 py-2.5 md:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
          <VersionChip version={doc.version} />
          <GeneratedStatusText status={data.status} />
          {blocking.length > 0 && <span className="text-[12.5px] font-medium text-block-ink">{t("editor.blocking", { count: blocking.length })}</span>}
          {generated.data && <TemplateLine locale={generated.data.locale} templateId={generated.data.template_id} />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && drafting.enabled && (
            <DraftWithAiButton
              formKind="document_data"
              feature="document_drafting"
              size="md"
              subject={{ type: "document", id: doc.id }}
              current={{ goods_description: display(current("goods_description")), lc_goods_description: lcGoods, type: data.document_type_code }}
              onApply={(values) => setAiSuggested((s) => ({ ...s, ...values }))}
            />
          )}
          {doc.locked_at ? (
            reviseGuard.ok && (
              <Button variant="primary" onClick={() => setDialog("revise")}>
                {t("viewer.revise")}
              </Button>
            )
          ) : (
            !doc.archived_at &&
            doc.is_current &&
            perms?.includes("documents:finalize") !== false && (
              <Tooltip content={guardText(t, finalizeGuard) ?? t("editor.finalizeHint")}>
                <span>
                  <Button
                    variant="primary"
                    icon={<IconLock size={14} />}
                    onClick={() => {
                      if (dirty) flush();
                      setDialog("finalize");
                    }}
                    disabled={!finalizeGuard.ok || save.isPending}
                  >
                    {t("viewer.finalize")}
                  </Button>
                </span>
              </Tooltip>
            )
          )}
        </div>
      </div>
      {(doc.locked_at || doc.archived_at || !doc.is_current) && (
        <div role="status" className={cn("flex flex-wrap items-center gap-2 border-b px-4 py-2 text-[13px] md:px-5", doc.locked_at ? "border-ok-line bg-ok-tint text-ok-ink" : "border-warn-line bg-warn-tint text-warn-ink")}>
          <IconLock size={13} />
          {doc.archived_at ? t("guards.archived") : !doc.is_current ? t("guards.not_current") : t("viewer.lockedBanner", { when: formatDateTime(doc.locked_at!) })}
          {!doc.is_current && doc.current_version_id && (
            <Link href={`/documents/${doc.current_version_id}/edit`} className="font-medium text-action hover:underline">
              {t("viewer.openLatest")}
            </Link>
          )}
        </div>
      )}
      {/* #229 out-of-date start */}
      {outOfDate && g229 && <OutOfDateBanner generated={g229} onReissue={canReissue ? () => setDialog("reissue") : undefined} />}
      <DroppedChangesNote key={doc.id} documentId={doc.id} />
      {/* #229 out-of-date end */}
      {generated.data?.ai_explanation && (
        <p className="m-0 flex items-start gap-2 border-b border-line-soft bg-ai-tint px-4 py-2 text-[12.5px] leading-[18px] text-ink-2 md:px-5">
          <AiMark size={13} className="mt-0.5 shrink-0" />
          {generated.data.ai_explanation}
        </p>
      )}
      <div className="flex justify-center border-b border-line-soft bg-panel px-4 py-2 xl:hidden">
        <Segmented<"data" | "preview">
          value={pane}
          onChange={setPane}
          label={t("editor.pane")}
          items={[
            { key: "data", label: t("editor.data") },
            { key: "preview", label: t("editor.preview") },
          ]}
        />
      </div>
      <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-3 bg-canvas p-3 max-xl:min-h-[70dvh] xl:grid-cols-[minmax(420px,0.85fr)_minmax(0,1.15fr)]">
        <div className={cn("flex min-h-0 min-w-0 flex-col", pane !== "data" && "max-xl:hidden")}>{dataPane}</div>
        <div className={cn("flex min-h-0 min-w-0 flex-col", pane !== "preview" && "max-xl:hidden")}>{previewPane}</div>
      </main>

      {dialog === "finalize" && <FinalizeDialog doc={doc} title={title} guard={finalizeGuard} onClose={() => setDialog(null)} onDone={() => router.push(`/documents/${doc.id}`)} onShowFindings={() => setTab("edit")} />}
      {dialog === "revise" && <ReviseDialog doc={doc} title={title} onClose={() => setDialog(null)} />}
      {/* #229 out-of-date */}
      {dialog === "reissue" && g229 && <ReissueDialog generated={g229} title={title} onClose={() => setDialog(null)} />}
      {conflict && (
        <Dialog
          open
          onClose={() => setConflict(false)}
          size="md"
          title={t("editor.conflictTitle")}
          description={t("editor.conflictBody")}
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  setConflict(false);
                  setTexts({});
                  setOverrides(serverOverrides);
                }}
              >
                {t("editor.takeTheirs")}
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  setConflict(false);
                  void commit(overrides);
                }}
              >
                {t("editor.keepMine")}
              </Button>
            </>
          }
        >
          <div className="px-5 py-4">
            <DiffView
              changes={[...new Set([...Object.keys(overrides), ...Object.keys(serverOverrides)])]
                .filter((p) => !jsonEqual(overrides[p], serverOverrides[p]))
                .map((p) => ({ field: p, label: pathLabel(p), before: display(serverOverrides[p] ?? valueAt(base, p)), after: display(overrides[p] ?? valueAt(base, p)) }))}
            />
          </div>
        </Dialog>
      )}
    </div>
  );
}

function TemplateLine({ locale, templateId }: { locale: string; templateId: string | null }) {
  const t = useDocT();
  const languageName = useLanguageName();
  const canManageTemplates = usePermission("settings:manage");
  const tpl = useTemplate(canManageTemplates ? templateId : null);
  // A workspace template with an unreadable name is not a built-in template.
  if (templateId && (!canManageTemplates || !tpl.data)) {
    return <span className="text-ink-4">{t("generate.printsIn")} {languageName(locale)}</span>;
  }
  return <span className="text-ink-4">{t("editor.language", { language: languageName(locale), template: tpl.data?.name ?? t("generate.templateBuiltin") })}</span>;
}

function FindingsBlock({ findings, status, onFix }: { findings: FindingSummary[]; status: DocumentData["status"]; onFix?: (f: FindingSummary) => void }) {
  const t = useDocT();
  return (
    <section aria-label={t("editor.findings")} className="flex flex-col gap-2">
      <h3 className="eyebrow m-0">{t("editor.findings")}</h3>
      <FindingsList findings={findings} onFix={onFix} />
      {status === "proposed" && findings.every((f) => f.severity !== "blocking") && <p className="m-0 text-[12.5px] text-ink-4">{t("editor.proposed")}</p>}
    </section>
  );
}

function LockedField({ label, value, reason, mono }: { label: string; value: string; reason: string | null; mono?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="flex items-center gap-1.5 text-[13px] font-medium text-ink-2">
        {label}
        {reason && <IconLock size={12} className="text-ink-4" aria-hidden="true" />}
      </span>
      <div className={cn("min-h-9 whitespace-pre-line rounded-control border border-line-soft bg-subtle px-3 py-2 text-[13.5px] leading-5 text-ink-2 [overflow-wrap:anywhere]", mono && "mono text-[13px]")}>{value || "—"}</div>
      {reason && <span className="text-[12px] leading-4 text-ink-4">{reason}</span>}
    </div>
  );
}

function EditableField({ def, text, error, onChange, onBlur }: { def: FieldDef; text: string; error?: string; onChange: (v: string) => void; onBlur: (e: React.FocusEvent) => void }) {
  if (def.kind === "lines" || def.kind === "long")
    return <Textarea label={def.label} value={text} onChange={onChange} onBlur={onBlur} rows={def.kind === "lines" ? Math.max(2, text.split("\n").length) : 3} error={error} />;
  return <TextInput label={def.label} value={text} onChange={onChange} onBlur={onBlur} mono={def.mono} error={error} inputMode={def.kind === "number" ? "decimal" : undefined} />;
}

function ChangeLog({ data }: { data: DocumentData }) {
  const t = useDocT();
  if (!data.history.length) return <p className="m-0 px-4 py-8 text-center text-[13px] text-ink-4">{t("editor.noChanges")}</p>;
  const rows = [...data.history].sort((a, b) => b.changed_at.localeCompare(a.changed_at));
  return (
    <ol className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
      {rows.map((h, i) => (
        <li key={i} className="flex flex-col gap-1.5 px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-[13px] font-medium text-ink">{pathLabel(h.path)}</span>
            <span className="text-[12px] text-ink-4" title={formatDateTime(h.changed_at)}>
              {formatRelative(h.changed_at)}
            </span>
          </div>
          <DiffView changes={[{ field: h.path, label: t("editor.value"), before: display(h.old_value as Json) || "—", after: display(h.new_value as Json) || "—" }]} />
          {h.reason && <p className="m-0 text-[12.5px] text-ink-3">{t("editor.because", { reason: h.reason })}</p>}
        </li>
      ))}
    </ol>
  );
}

function buildSections(t: ReturnType<typeof useDocT>, base: Record<string, Json>): SectionDef[] {
  const f = (path: string, label: string, kind: Kind = "text", mono = false): FieldDef => ({ path, label, kind, mono });
  const has = (p: string) => exists(base, p);
  const lines = (valueAt(base, "master.lines") as Json[] | undefined) ?? [];
  const sections: SectionDef[] = [
    {
      id: "parties",
      title: t("editor.sectionsList.parties"),
      fields: [
        f("master.buyer.name", t("editor.fields.buyer")),
        f("master.buyer.address.lines", t("editor.fields.buyerAddress"), "lines"),
        f("master.consignee_lines", t("editor.fields.consignee"), "lines"),
        f("master.notify_lines", t("editor.fields.notify"), "lines"),
        f("master.seller.name", t("editor.fields.seller")),
      ],
    },
    {
      id: "references",
      title: t("editor.sectionsList.references"),
      fields: [
        f("doc_number", t("editor.fields.docNumber"), "text", true),
        f("doc_date", t("editor.fields.docDate"), "date", true),
        f("master.customer_po_number", t("editor.fields.buyerPo"), "text", true),
        f("master.customer_po_date", t("editor.fields.buyerPoDate"), "date", true),
        f("master.pi_number", t("editor.fields.piNumber"), "text", true),
      ],
    },
    {
      id: "terms",
      title: t("editor.sectionsList.terms"),
      fields: [f("master.incoterm", t("editor.fields.incoterm"), "text", true), f("master.incoterm_place", t("editor.fields.incotermPlace")), f("master.payment_terms", t("editor.fields.paymentTerms")), f("master.currency", t("editor.fields.currency"), "text", true), f("master.totals.total", t("editor.fields.total"), "number", true)],
    },
    {
      id: "transport",
      title: t("editor.sectionsList.transport"),
      fields: [
        f("master.pol_name", t("editor.fields.pol")),
        f("master.pod_name", t("editor.fields.pod")),
        f("master.booking.vessel_name", t("editor.fields.vessel")),
        f("master.booking.voyage_no", t("editor.fields.voyage"), "text", true),
        f("master.origin_country", t("editor.fields.origin"), "text", true),
      ],
    },
    {
      id: "goods",
      title: t("editor.sectionsList.goods"),
      fields: [
        f("goods_description", t("editor.fields.goodsDescription"), "long"),
        ...lines.flatMap((_, i) => [
          f(`master.lines.${i}.description`, t("editor.fields.lineDescription", { n: i + 1 }), "long"),
          f(`master.lines.${i}.hs_code`, t("editor.fields.lineHs", { n: i + 1 }), "text", true),
          f(`master.lines.${i}.marks`, t("editor.fields.lineMarks", { n: i + 1 })),
          f(`master.lines.${i}.packages_count`, t("editor.fields.linePackages", { n: i + 1 }), "number", true),
          f(`master.lines.${i}.package_type`, t("editor.fields.linePackageType", { n: i + 1 })),
          f(`master.lines.${i}.net_weight`, t("editor.fields.lineNet", { n: i + 1 }), "number", true),
          f(`master.lines.${i}.gross_weight`, t("editor.fields.lineGross", { n: i + 1 }), "number", true),
          f(`master.lines.${i}.unit_price`, t("editor.fields.linePrice", { n: i + 1 }), "number", true),
          f(`master.lines.${i}.amount`, t("editor.fields.lineAmount", { n: i + 1 }), "number", true),
        ]),
      ],
    },
    {
      id: "lc",
      title: t("editor.sectionsList.lc"),
      fields: [f("master.lc.lc_number", t("editor.fields.lcNumber"), "text", true), f("master.lc.issuing_bank", t("editor.fields.lcBank")), f("master.lc.goods_description", t("editor.fields.lcGoods"), "long"), f("master.lc.latest_shipment_date", t("editor.fields.lcLatest"), "date", true)],
    },
    {
      id: "bank",
      title: t("editor.sectionsList.bank"),
      fields: [f("master.bank.bank_name", t("editor.fields.bankName")), f("master.bank.swift_bic", t("editor.fields.swift"), "text", true), f("master.bank.account_number", t("editor.fields.account"), "text", true)],
    },
  ];
  return sections.map((s) => ({ ...s, fields: s.fields.filter((x) => has(x.path) && valueAt(base, x.path) !== null) })).filter((s) => s.fields.length > 0);
}

export const __test = { buildSections, parse, display, FINDING_PATH };
