"use client";

// DOC-05 Document viewer
// One document: its pages with the evidence of every key field, the fields (typed by a person or read by AI),
// its check findings, versions, linked records and history; download, review (approve / send back with a
// reason), upload a new version, edit its details, archive. Generated documents open their editor, finalise and
// revise from here.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { formatDate, formatDateTime } from "@/lib/format";
import { isApiError } from "@/lib/api/core/errors";
import { useAiFeature } from "@/lib/api/me";
import { FocusBar } from "@/components/shell/focus-shell";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { ErrorPanel, HistoryList, NotStated } from "@/components/patterns";
import { AiMark } from "@/components/ai";
import { Button, ButtonLink, Combobox, DateInput, Dialog, Drawer, DropdownMenu, IconButton, PartyChip, RefChip, Segmented, Select, Textarea, TextInput, type MenuEntry, type Option } from "@/components/ui";
import { IconArchive, IconCopy, IconDownload, IconEdit, IconHistory, IconLock, IconMore, IconRefresh, IconSpark, IconUpload } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import {
  useDiscrepancies,
  useDocument,
  useDocumentData,
  useDocumentFields,
  useDocumentTypes,
  useDownloadDocument,
  useParties,
  useRecordBrief,
  useRecordOptions,
  useRenderDocument,
  useReviewDocument,
  useUpdateDocument,
  type DocumentDetail,
} from "@/lib/api/documents";
import { hasGeneratedData, canArchive, canEditData, canEditMetadata, canFinalize, canReview, canReviewFields, canRevise, evidenceBoxes, fieldIdOfBox, firstBoxId, allFields, fieldId } from "@/lib/api/documents/logic";
import { ArchiveDocumentDialog } from "./archive-dialog";
import { DiscrepancyCard } from "./discrepancies";
import { FieldReview } from "./field-review";
import { FinalizeDialog, ReviseDialog } from "./lifecycle-dialogs";
import { PageViewer } from "./page-viewer";
import { DocumentStatusText, docTitle, guardText, reviewHref, useDocT, useErrorCopy, usePerms, useTypeNames, useUrlDialogs, VersionChip } from "./shared";
import { UploadDialog } from "./upload-dialog";
import { VersionHistory, VersionsDrawer } from "./versions";
import { FindingsList } from "./findings";
import { SignaturesPanel } from "./signatures-panel";

type Tab = "fields" | "check" | "versions" | "linked" | "history";

export function DocumentViewerScreen({ id }: { id: string }) {
  const t = useDocT();
  const doc = useDocument(id);
  if (doc.error)
    return (
      <div className="flex min-h-dvh flex-col">
        <FocusBar title={t("viewer.title")} doneHref="/documents" />
        <div className="mx-auto w-full max-w-xl p-6">
          <ErrorPanel error={doc.error} onRetry={() => doc.refetch()} />
        </div>
      </div>
    );
  if (!doc.data) return <ViewerSkeleton />;
  return <Viewer key={doc.data.id} doc={doc.data} />;
}

export function ViewerSkeleton() {
  return (
    <div className="flex h-dvh flex-col" aria-busy="true">
      <div className="h-12 border-b border-line bg-panel max-md:h-14" />
      <div className="flex h-14 items-center gap-3 border-b border-line-soft bg-panel px-4">
        <span className="skeleton h-5 w-40 rounded" />
        <span className="skeleton h-5 w-20 rounded" />
      </div>
      <div className="grid min-h-0 flex-1 gap-3 p-3 lg:grid-cols-[minmax(0,1fr)_440px]">
        <span className="skeleton rounded-card" />
        <span className="skeleton rounded-card max-lg:hidden" />
      </div>
    </div>
  );
}

function Viewer({ doc }: { doc: DocumentDetail }) {
  const t = useDocT();
  const router = useRouter();
  const search = useSearchParams();
  const toast = useToast();
  const errorText = useErrorCopy();
  const perms = usePerms();
  const typeName = useTypeNames();
  const reading = useAiFeature("document_reading");
  const { write } = useUrlDialogs();
  const fields = useDocumentFields(doc.source === "generated" ? null : doc.id);
  const mergedSet = doc.document_type_code === "DOCUMENT_SET";
  const data = useDocumentData(hasGeneratedData(doc) ? doc.id : null);
  const discrepancies = useDiscrepancies({ shipment_id: doc.shipment_id }, { enabled: !!doc.shipment_id, limit: 100 });
  const shipment = useRecordBrief("shipment", doc.shipment_id);
  const download = useDownloadDocument();
  const render = useRenderDocument(doc.id);
  const review = useReviewDocument(doc.id);
  const [tab, setTab] = useState<Tab>(mergedSet ? "linked" : "fields");
  const [pane, setPane] = useState<"pages" | "details">("pages");
  const [active, setActive] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"archive" | "sendBack" | "finalize" | "details" | null>(null);

  const title = docTitle(typeName(doc.document_type_code), doc);
  useBreadcrumb(title);
  const generated = doc.source === "generated";

  const docDiscrepancies = useMemo(() => discrepancies.items.filter((d) => d.subject_document_id === doc.id || d.subject_document_id === doc.lineage_id), [discrepancies.items, doc.id, doc.lineage_id]);
  const openBlocking = docDiscrepancies.filter((d) => d.status === "open" && d.severity === "blocking");
  const fieldList = useMemo(() => (fields.data ? allFields(fields.data) : []), [fields.data]);
  const boxes = useMemo(() => evidenceBoxes(fieldList), [fieldList]);

  // ?box= from an evidence link until a field is selected; then the field's own box.
  const activeField = active ? fieldList.find((x) => fieldId(x) === active) : undefined;
  const activeBox = active ? (activeField ? firstBoxId(activeField) : null) : search.get("box");

  const editReason = guardText(t, canReviewFields(doc, perms));
  const metaGuard = canEditMetadata(doc, undefined, perms);
  const archiveGuard = canArchive(doc, perms);
  const approveGuard = canReview(doc, "approve", null, perms);
  const reviseGuard = canRevise(doc, perms);
  const dataGuard = canEditData(doc, perms);
  const finalizeGuard = canFinalize(doc, { generated: data.data ? { findings: data.data.findings, status: data.data.status } : null, openBlocking: generated ? undefined : openBlocking, permissions: perms });
  const reviewable = !generated && ["draft", "in_review", "discrepancy", "rejected"].includes(doc.status);

  const showRevise = search.get("revise") === "1" && reviseGuard.ok;
  const showVersions = search.get("versions") === "1";
  const showUpload = search.get("upload") === "1";

  const tabs: { key: Tab; label: string; count?: number }[] = [
    ...(!mergedSet ? [
      { key: "fields" as const, label: generated ? t("viewer.tabs.data") : t("viewer.tabs.fields"), count: generated ? undefined : fieldList.filter((f) => f.status === "needs_review").length || undefined },
      { key: "check" as const, label: t("viewer.tabs.check"), count: (generated ? data.data?.findings.length : docDiscrepancies.filter((d) => d.status === "open").length) || undefined },
    ] : []),
    { key: "versions", label: t("viewer.tabs.versions"), count: doc.versions.length > 1 ? doc.versions.length : undefined },
    { key: "linked", label: t("viewer.tabs.linked") },
    { key: "history", label: t("viewer.tabs.history") },
  ];

  const doDownload = () => download.mutate(doc.id, { onSuccess: (s) => window.open(s.url, "_blank", "noopener"), onError: (e) => toast(errorText(e), { tone: "block" }) });
  const approve = () =>
    review.mutate(
      { decision: "approve", reason: null },
      { onSuccess: () => toast(t("viewer.approved", { title }), { tone: "ok", description: doc.shipment_id ? t("viewer.approvedHint") : undefined }), onError: (e) => toast(errorText(e), { tone: "block" }) },
    );

  const more: MenuEntry[] = [
    { key: "details", label: t("viewer.editDetails"), icon: <IconEdit size={14} />, onSelect: () => setDialog("details"), disabled: !metaGuard.ok },
    { key: "versions", label: t("viewer.versions"), icon: <IconHistory size={14} />, onSelect: () => write({ versions: "1" }) },
    ...(!generated && doc.is_current && !doc.archived_at && perms?.includes("documents:write") === true ? [{ key: "upload", label: t("viewer.uploadVersion"), icon: <IconUpload size={14} />, onSelect: () => write({ upload: "1" }) }] : []),
    { key: "copy", label: t("viewer.copyLink"), icon: <IconCopy size={14} />, onSelect: () => void navigator.clipboard?.writeText(window.location.href.split("?")[0]).then(() => toast(t("viewer.linkCopied"))) },
    { key: "sep", kind: "separator" },
    { key: "archive", label: t("viewer.archive"), icon: <IconArchive size={14} />, tone: "danger", disabled: !archiveGuard.ok, hint: archiveGuard.ok ? undefined : guardText(t, archiveGuard), onSelect: () => setDialog("archive") },
  ];

  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      {!mergedSet && !doc.archived_at && doc.is_current && (
        <>
          {generated ? (
            doc.locked_at ? (
              reviseGuard.ok && (
                <Button variant="primary" onClick={() => write({ revise: "1" })}>
                  {t("viewer.revise")}
                </Button>
              )
            ) : (
              <>
                {dataGuard.ok && (
                  <ButtonLink href={`/documents/${doc.id}/edit`} variant="secondary" icon={<IconEdit size={14} />}>
                    {t("viewer.editData")}
                  </ButtonLink>
                )}
                {perms?.includes("documents:finalize") !== false && (
                  <Button variant="primary" icon={<IconLock size={14} />} onClick={() => setDialog("finalize")}>
                    {t("viewer.finalize")}
                  </Button>
                )}
              </>
            )
          ) : (
            <>
              {reading.enabled && !doc.locked_at && (
                <ButtonLink href={reviewHref(doc.id)} variant="ai" icon={<IconSpark size={14} />}>
                  {t("viewer.reviewAi")}
                </ButtonLink>
              )}
              {reviewable && approveGuard.ok && (
                <>
                  <Button variant="secondary" onClick={() => setDialog("sendBack")}>
                    {t("viewer.sendBack")}
                  </Button>
                  <Button variant="primary" onClick={approve} loading={review.isPending}>
                    {t("viewer.approve")}
                  </Button>
                </>
              )}
              {!reviewable && perms?.includes("documents:write") !== false && (
                <Button variant="secondary" icon={<IconUpload size={14} />} onClick={() => write({ upload: "1" })}>
                  {t("viewer.uploadVersion")}
                </Button>
              )}
            </>
          )}
        </>
      )}
    </div>
  );

  const banner = doc.archived_at
    ? { tone: "neutral", text: t("viewer.archivedBanner", { date: formatDate(doc.archived_at) }), link: null }
    : !doc.is_current
      ? { tone: "warn", text: t("guards.not_current"), link: doc.current_version_id ? { href: `/documents/${doc.current_version_id}`, label: t("viewer.openLatest") } : null }
      : doc.locked_at && !mergedSet
        ? { tone: "ok", text: t("viewer.lockedBanner", { when: formatDateTime(doc.locked_at) }), link: null }
        : null;

  const detailPanel = (
    <aside aria-label={t("viewer.details")} className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-card border border-hairline bg-panel shadow-raise">
      <div role="tablist" aria-label={t("viewer.details")} className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto border-b border-line-soft px-2">
        {tabs.map((x) => (
          <button
            key={x.key}
            role="tab"
            type="button"
            aria-selected={tab === x.key}
            onClick={() => setTab(x.key)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              const i = tabs.findIndex((y) => y.key === tab);
              const n = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
              setTab(n.key);
              (e.currentTarget.parentElement?.querySelectorAll("button")[tabs.indexOf(n)] as HTMLElement | undefined)?.focus();
            }}
            tabIndex={tab === x.key ? 0 : -1}
            className={cn("relative flex h-10 shrink-0 items-center gap-1.5 px-2.5 text-[13px] touch:h-11", tab === x.key ? "font-medium text-ink after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-ink" : "text-ink-4 hover:text-ink")}
          >
            {x.label}
            {x.count !== undefined && <span className="rounded-full bg-subtle px-1.5 text-[11px] text-ink-3 tabular ring-1 ring-inset ring-hairline">{x.count}</span>}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto" role="tabpanel">
        {tab === "fields" &&
          (generated ? (
            <GeneratedSummary doc={doc} data={data.data ?? null} loading={data.isLoading} canEdit={dataGuard.ok} />
          ) : fields.error ? (
            <ErrorPanel error={fields.error} onRetry={() => fields.refetch()} compact />
          ) : !fields.data ? (
            <div className="flex flex-col gap-2 p-4" aria-hidden="true">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <span key={i} className="skeleton h-12 rounded-control" />
              ))}
            </div>
          ) : (
            <FieldReview documentId={doc.id} fields={fields.data} readOnlyReason={editReason} ai={reading.enabled} mode="viewer" activeId={active} onActive={setActive} />
          ))}
        {tab === "check" && (
          <div className="flex flex-col gap-2 p-3">
            {generated ? (
              <FindingsList findings={data.data?.findings ?? []} loading={data.isLoading} editHref={dataGuard.ok ? `/documents/${doc.id}/edit` : null} />
            ) : docDiscrepancies.length === 0 ? (
              <p className="m-0 px-1 py-6 text-center text-[13px] text-ink-4">{doc.shipment_id ? t("viewer.noFindings") : t("viewer.noShipment")}</p>
            ) : (
              docDiscrepancies.map((d) => <DiscrepancyCard key={d.id} d={d} issuerPartyId={doc.issuer_party_id} />)
            )}
            {(doc.mime_type === "application/pdf" || doc.signed) && <SignaturesPanel documentId={doc.id} className="mt-2 border-t border-line-soft pt-3" />}
          </div>
        )}
        {tab === "versions" && <VersionHistory documentId={doc.id} onOpenVersion={(v) => router.push(`/documents/${v}`)} />}
        {tab === "linked" && <LinkedRecords doc={doc} />}
        {tab === "history" && <HistoryList subject={{ type: "document", id: doc.lineage_id }} className="p-3" />}
      </div>
    </aside>
  );

  const pages = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      {doc.render_status === "failed" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-card border border-hairline bg-sunken p-8 text-center">
          <p className="m-0 max-w-sm text-[13.5px] text-ink-2">{doc.render_error ?? t("viewer.renderFailed")}</p>
          <Button variant="secondary" icon={<IconRefresh size={14} />} loading={render.isPending} onClick={() => render.mutate(undefined, { onError: (e) => toast(errorText(e), { tone: "block" }) })}>
            {t("viewer.renderAgain")}
          </Button>
        </div>
      ) : (
        <PageViewer
          title={t("viewer.pagesOf", { title })}
          pages={doc.pages}
          loading={doc.render_status === "pending" || doc.render_status === "rendering"}
          boxes={reading.enabled || !generated ? boxes : []}
          activeBox={activeBox}
          onBoxClick={(b) => {
            setActive(fieldIdOfBox(b));
            setTab("fields");
            setPane("details");
          }}
          className="flex-1"
        />
      )}
    </div>
  );

  return (
    <div data-screen="DOC-05" className="flex min-h-dvh flex-col lg:h-dvh">
      <FocusBar
        title={title}
        subtitle={[shipment.data?.ref, shipment.data?.party_name].filter(Boolean).join(" · ") || doc.original_filename}
        doneHref={doc.shipment_id ? `/documents?shipment=${doc.shipment_id}` : "/documents"}
        actions={
          <span className="flex items-center gap-1">
            <IconButton label={t("viewer.download")} icon={<IconDownload size={16} />} onClick={doDownload} loading={download.isPending} />
            <DropdownMenu label={t("viewer.more")} items={more} trigger={<IconButton label={t("viewer.more")} icon={<IconMore size={16} />} />} />
          </span>
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft bg-panel px-4 py-2.5 md:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
          <VersionChip version={doc.version} />
          <DocumentStatusText status={doc.status} />
          <span className="inline-flex items-center gap-1.5 text-ink-3">
            {doc.source === "extracted" && reading.enabled && <AiMark size={13} />}
            {t(`source.${doc.source}`)}
          </span>
          {doc.issuer_name && <span className="text-ink-3">{t("viewer.issuedBy", { issuer: doc.issuer_name })}</span>}
          {doc.issued_on && <span className="text-ink-4">{t("viewer.issuedOn", { date: formatDate(doc.issued_on) })}</span>}
          {shipment.data && <RefChip value={shipment.data.ref} href={`/shipments/${shipment.data.id}`} size="sm" />}
        </div>
        {actions}
      </div>
      {banner && (
        <div role="status" className={cn("flex flex-wrap items-center gap-2 border-b px-4 py-2 text-[13px] md:px-5", banner.tone === "ok" ? "border-ok-line bg-ok-tint text-ok-ink" : banner.tone === "warn" ? "border-warn-line bg-warn-tint text-warn-ink" : "border-line bg-subtle text-ink-3")}>
          {banner.tone === "ok" ? <IconLock size={13} /> : <IconArchive size={13} />}
          {banner.text}
          {banner.link && (
            <Link href={banner.link.href} className="font-medium text-action hover:underline">
              {banner.link.label}
            </Link>
          )}
        </div>
      )}
      <div className="flex justify-center border-b border-line-soft bg-panel px-4 py-2 lg:hidden">
        <Segmented<"pages" | "details">
          value={pane}
          onChange={setPane}
          label={t("viewer.pane")}
          items={[
            { key: "pages", label: t("viewer.panePages") },
            { key: "details", label: t("viewer.paneDetails") },
          ]}
        />
      </div>
      <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-3 bg-canvas p-3 max-lg:min-h-[70dvh] lg:grid-cols-[minmax(0,1fr)_minmax(380px,460px)] ultra:grid-cols-[minmax(0,1fr)_540px]">
        <div className={cn("flex min-h-0 min-w-0", pane !== "pages" && "max-lg:hidden")}>{pages}</div>
        <div className={cn("flex min-h-0 min-w-0 flex-col", pane !== "details" && "max-lg:hidden")}>{detailPanel}</div>
      </main>

      {dialog === "archive" && <ArchiveDocumentDialog doc={doc} title={title} onClose={() => setDialog(null)} onDone={() => router.push("/documents")} />}
      {dialog === "sendBack" && <SendBackDialog docId={doc.id} title={title} onClose={() => setDialog(null)} />}
      {dialog === "finalize" && <FinalizeDialog doc={doc} title={title} guard={finalizeGuard} onClose={() => setDialog(null)} onShowFindings={() => setTab("check")} />}
      {dialog === "details" && <DetailsDrawer doc={doc} onClose={() => setDialog(null)} />}
      {showRevise && <ReviseDialog doc={doc} title={title} onClose={() => write({ revise: null })} />}
      {showVersions && <VersionsDrawer open documentId={doc.id} title={title} onClose={() => write({ versions: null })} />}
      {showUpload && <UploadDialog open replacesId={doc.id} onClose={() => write({ upload: null })} />}
    </div>
  );
}

function GeneratedSummary({ doc, data, loading, canEdit }: { doc: DocumentDetail; data: ReturnType<typeof useDocumentData>["data"] | null; loading: boolean; canEdit: boolean }) {
  const t = useDocT();
  if (loading) return <span className="skeleton m-4 block h-40 rounded-card" aria-hidden="true" />;
  const overrides = data?.overrides ?? [];
  return (
    <div className="flex flex-col gap-3 p-4">
      <p className="m-0 text-[13px] leading-5 text-ink-2">{overrides.length ? t("viewer.generatedChanges", { count: overrides.length }) : t("viewer.generatedMaster")}</p>
      {overrides.length > 0 && (
        <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-hairline p-0">
          {overrides.map((o) => (
            <li key={o.path} className="flex flex-col gap-0.5 px-3 py-2 text-[12.5px]">
              <span className="text-ink-3">{o.path}</span>
              <span className="mono text-ink">{Array.isArray(o.value) ? (o.value as unknown[]).join(" / ") : String(o.value ?? "")}</span>
            </li>
          ))}
        </ul>
      )}
      {canEdit && !doc.locked_at && (
        <ButtonLink href={`/documents/${doc.id}/edit`} variant="secondary" icon={<IconEdit size={14} />} className="self-start">
          {t("viewer.editData")}
        </ButtonLink>
      )}
    </div>
  );
}

function LinkedRecords({ doc }: { doc: DocumentDetail }) {
  const t = useDocT();
  const shipment = useRecordBrief("shipment", doc.shipment_id);
  const order = useRecordBrief("sales_order", doc.sales_order_id);
  const po = useRecordBrief("purchase_order", doc.purchase_order_id);
  const rows: { label: string; node: React.ReactNode }[] = [
    { label: t("viewer.linked.shipment"), node: shipment.data ? <RefChip value={shipment.data.ref} href={`/shipments/${shipment.data.id}`} size="sm" /> : <NotStated /> },
    ...(doc.sales_order_id ? [{ label: t("viewer.linked.salesOrder"), node: order.data ? <RefChip value={order.data.ref} href={`/sales/orders/${order.data.id}`} size="sm" /> : <NotStated /> }] : []),
    ...(doc.purchase_order_id ? [{ label: t("viewer.linked.purchaseOrder"), node: po.data ? <RefChip value={po.data.ref} href={`/purchasing/orders/${po.data.id}`} size="sm" /> : <NotStated /> }] : []),
    { label: t("viewer.linked.party"), node: shipment.data?.party_name ? <PartyChip name={shipment.data.party_name} country={shipment.data.party_country ?? undefined} size="sm" /> : <NotStated /> },
    { label: t("viewer.linked.issuer"), node: doc.issuer_name ? <span className="text-ink-2">{doc.issuer_name}</span> : <NotStated /> },
    ...(doc.received_via_message_id ? [{ label: t("viewer.linked.message"), node: <Link href={`/inbox?message=${doc.received_via_message_id}`} className="font-medium text-action hover:underline">{t("viewer.linked.openMessage")}</Link> }] : []),
    { label: t("viewer.linked.file"), node: <span className="mono truncate text-[12.5px] text-ink-3">{doc.original_filename}</span> },
    { label: t("viewer.linked.received"), node: doc.received_at ? <span className="text-ink-2">{formatDateTime(doc.received_at)}</span> : <NotStated /> },
  ];
  return (
    <dl className="m-0 flex flex-col p-0">
      {rows.map((r) => (
        <div key={r.label} className="flex min-h-11 items-center justify-between gap-3 border-b border-line-soft px-4 py-2 last:border-b-0">
          <dt className="shrink-0 text-[12.5px] text-ink-4">{r.label}</dt>
          <dd className="m-0 min-w-0 truncate text-end text-[13px]">{r.node}</dd>
        </div>
      ))}
    </dl>
  );
}

function SendBackDialog({ docId, title, onClose }: { docId: string; title: string; onClose: () => void }) {
  const t = useDocT();
  const toast = useToast();
  const errorText = useErrorCopy();
  const review = useReviewDocument(docId);
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const run = () => {
    setTouched(true);
    if (!reason.trim()) return;
    review.mutate({ decision: "reject", reason: reason.trim() }, { onSuccess: () => (toast(t("viewer.sentBack", { title })), onClose()), onError: (e) => toast(errorText(e), { tone: "block" }) });
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={t("viewer.sendBackTitle", { title })}
      description={t("viewer.sendBackDescription")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={run} loading={review.isPending}>
            {t("viewer.sendBackConfirm")}
          </Button>
        </>
      }
    >
      <form
        noValidate
        className="px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <Textarea label={t("viewer.sendBackReason")} value={reason} onChange={setReason} rows={3} autoFocus required maxLength={1000} error={touched && !reason.trim() ? t("guards.reason_required") : undefined} placeholder={t("viewer.sendBackPlaceholder")} />
      </form>
    </Dialog>
  );
}

function DetailsDrawer({ doc, onClose }: { doc: DocumentDetail; onClose: () => void }) {
  const t = useDocT();
  const toast = useToast();
  const errorText = useErrorCopy();
  const types = useDocumentTypes();
  const update = useUpdateDocument(doc.id);
  const generated = doc.source === "generated";
  const [type, setType] = useState(doc.document_type_code);
  const [number, setNumber] = useState(doc.doc_number ?? "");
  const [issued, setIssued] = useState<string | null>(doc.issued_on);
  const [issuer, setIssuer] = useState(doc.issuer_party_id ?? "");
  const [issuerName, setIssuerName] = useState(doc.issuer_name ?? "");
  const [q, setQ] = useState("");
  const parties = useParties(q);
  const [shipment, setShipment] = useState(doc.shipment_id ?? "");
  const [sq, setSq] = useState("");
  const shipments = useRecordOptions("shipment", sq);
  const current = useRecordBrief("shipment", doc.shipment_id);
  const [error, setError] = useState<{ text: string; conflict: boolean } | null>(null);

  const partyOptions = useMemo<Option[]>(() => (parties.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.country ?? undefined })), [parties.data]);
  const shipmentOptions = useMemo<Option[]>(() => {
    const l = (shipments.data ?? []).map((s) => ({ value: s.id, label: s.ref, hint: s.party_name ?? undefined }));
    if (current.data && !l.some((o) => o.value === current.data!.id)) l.unshift({ value: current.data.id, label: current.data.ref, hint: current.data.party_name ?? undefined });
    return l;
  }, [shipments.data, current.data]);

  const save = async () => {
    const body: Record<string, unknown> = {};
    if (!generated) {
      if (type !== doc.document_type_code) body.document_type_code = type;
      if ((number || null) !== doc.doc_number) body.doc_number = number.trim() || null;
      if (issued !== doc.issued_on) body.issued_on = issued;
      if ((shipment || null) !== doc.shipment_id) body.shipment_id = shipment || null;
    }
    if ((issuer || null) !== doc.issuer_party_id) body.issuer_party_id = issuer || null;
    if ((issuerName || null) !== doc.issuer_name) body.issuer_name = issuerName.trim() || null;
    if (!Object.keys(body).length) return onClose();
    setError(null);
    try {
      await update.mutateAsync({ body, doc });
      toast(t("details.saved"));
      onClose();
    } catch (e) {
      setError({ text: errorText(e), conflict: isApiError(e, "precondition_failed") });
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={t("details.title")}
      description={generated ? t("details.generatedNote") : undefined}
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={save} loading={update.isPending}>
            {t("common.save")}
          </Button>
        </div>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {!generated && (
          <>
            <Select label={t("upload.type")} value={type} onChange={setType} options={(types.data ?? []).map((x) => ({ value: x.code, label: x.name, hint: x.code }))} hint={t("details.typeHint")} />
            <TextInput label={t("upload.number")} value={number} onChange={setNumber} mono />
            <DateInput label={t("upload.issued")} value={issued} onChange={setIssued} />
            <Combobox label={t("upload.kinds.shipment")} value={shipment} onChange={(v) => setShipment(v)} options={shipmentOptions} onQueryChange={setSq} serverFiltered clearable hint={t("details.linkHint")} />
          </>
        )}
        <Combobox
          label={t("upload.issuer")}
          value={issuer}
          onChange={(v, o) => {
            setIssuer(v);
            if (o) setIssuerName(o.label);
          }}
          options={partyOptions}
          onQueryChange={setQ}
          serverFiltered
          clearable
          create={{ label: (x) => t("dispatch.useName", { name: x }), onCreate: (x) => (setIssuer(""), setIssuerName(x)) }}
          selectedOption={!issuer && issuerName ? { value: "", label: issuerName } : undefined}
        />
        {error && (
          <div role="alert" className="flex flex-col gap-2 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
            {error.text}
            {error.conflict && (
              <Button size="sm" variant="secondary" className="self-start" onClick={() => location.reload()}>
                {t("details.reload")}
              </Button>
            )}
          </div>
        )}
      </form>
    </Drawer>
  );
}
