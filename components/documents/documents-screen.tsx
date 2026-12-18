"use client";

// DOC-01 Documents
// Every document across records: what needs a person (to review, blocked by the check), what's ready, what's done.
// Table and board; filters in the URL; superseded versions hidden unless asked for. Hosts the URL-driven dialogs
// other screens link to: ?upload=1 (DOC-02), ?generate=1 (DOC-03), ?required=<shipment> (DOC-12),
// ?dispatch=new|<id> (DOC-11), each with &shipment=<id> for context.

import { useEffect, useMemo, useState } from "react";
import { useShipmentKey } from "@/lib/api/shipments/hooks";
import { cn } from "@/lib/cn";
import { usePermission } from "@/lib/permissions";
import { useAiFeature } from "@/lib/api/me";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { Board, type BoardColumn } from "@/components/views";
import { DataTable, DateText, ListPage, NotStated, useListState, useMediaQuery, type FilterField, type GroupDef, type QuickFilter, type TableColumn } from "@/components/patterns";
import { AiMark } from "@/components/ai";
import { ConfirmDialog, PartyChip, Switch } from "@/components/ui";
import { IconArchive, IconDoc, IconDownload, IconEdit, IconEye, IconHistory, IconSpark } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import {
  useDocuments,
  useDocumentTypes,
  useDownloadDocument,
  useFinalizeDocument,
  useReviewDocument,
  useShipmentBriefs,
  type DocumentRead,
  type RecordBrief,
} from "@/lib/api/documents";
import { BOARD_COLUMNS, DOCUMENT_STATUSES, boardColumn, sizeParts, type BoardColumn as DocBoardColumn } from "@/lib/api/documents/logic";
import { ArchiveDocumentDialog } from "./archive-dialog";
import { DispatchDialog } from "./dispatch-dialog";
import { GenerateDialog } from "./generate-dialog";
import { RequirementsDrawer } from "./requirements-drawer";
import { ShipmentStrip } from "./shipment-strip";
import { docHref, docTitle, DocumentStatusText, reviewHref, useDocT, useErrorCopy, usePerms, useTypeNames, useUrlDialogs, VersionChip } from "./shared";
import { UploadDialog } from "./upload-dialog";
// #229 out-of-date
import { OutOfDateBadge, OutOfDateChip, useOutOfDateFlags } from "./out-of-date";

export type DocRow = DocumentRead & { type_name: string; shipment_ref: string | null; party_name: string | null; party_country: string | null; out_of_date: boolean /* #229 out-of-date */ };

const SOURCE_KEYS = ["generated", "received", "extracted", "manual"] as const;

export function DocumentsScreen() {
  const t = useDocT();
  const [uploadClosed, setUploadClosed] = useState(false);
  const toast = useToast();
  const errorText = useErrorCopy();
  const perms = usePerms();
  const canWrite = usePermission("documents:write");
  const reading = useAiFeature("document_reading");
  const typeName = useTypeNames();
  const types = useDocumentTypes();
  const briefs = useShipmentBriefs();
  const { params, write } = useUrlDialogs();
  const upload = params.get("upload");
  if (!upload && uploadClosed) setUploadClosed(false);
  const [archiving, setArchiving] = useState<DocRow | null>(null);
  const download = useDownloadDocument();

  const shipmentById = useMemo(() => new Map((briefs.data ?? []).map((b) => [b.id, b])), [briefs.data]);
  const shipmentByRef = useMemo(() => new Map((briefs.data ?? []).map((b) => [b.ref, b])), [briefs.data]);

  const fields = useMemo<FilterField<DocRow>[]>(
    () => [
      { id: "type", label: t("list.fields.type"), type: "enum", param: "document_type_code", options: (types.data ?? []).map((x) => ({ value: x.code, label: x.name })), value: (r) => r.document_type_code },
      { id: "status", label: t("list.fields.status"), type: "enum", options: DOCUMENT_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) })), value: (r) => r.status },
      { id: "source", label: t("list.fields.source"), type: "enum", options: SOURCE_KEYS.filter((s) => s !== "extracted" || reading.enabled).map((s) => ({ value: s, label: t(`source.${s}`) })), value: (r) => r.source },
      { id: "shipment", label: t("list.fields.shipment"), type: "ref", param: "shipment_id", options: (briefs.data ?? []).map((b) => ({ value: b.id, label: b.ref, hint: b.party_name ?? undefined })), value: (r) => r.shipment_id },
      { id: "party", label: t("list.fields.party"), type: "text", value: (r) => r.party_name ?? r.issuer_name },
      { id: "received", label: t("list.fields.received"), type: "date", group: t("list.fields.dates"), value: (r) => r.received_at ?? r.created_at },
      { id: "issued", label: t("list.fields.issued"), type: "date", group: t("list.fields.dates"), value: (r) => r.issued_on },
    ],
    [t, types.data, briefs.data, reading.enabled],
  );

  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "review", label: t("list.quick.review"), clauses: [{ field: "status", op: "in", values: ["in_review", "draft"] }] },
      { id: "blocked", label: t("list.quick.blocked"), clauses: [{ field: "status", op: "in", values: ["discrepancy"] }] },
      { id: "week", label: t("list.quick.week"), clauses: [{ field: "received", op: "last_days", values: ["7"] }] },
      { id: "generated", label: t("list.quick.generated"), clauses: [{ field: "source", op: "in", values: ["generated"] }] },
    ],
    [t],
  );

  const list = useListState<DocRow>({ page: "documents", fields, quickFilters: quick, defaults: { sort: [{ id: "received", desc: true }] }, sortToQuery: () => ({}) });

  // `?shipment=<id|ref>` (links from a shipment) becomes the shipment filter.
  const shipmentParam = params.get("shipment");
  const dialogOpen = !!(params.get("upload") || params.get("generate") || params.get("required") || params.get("dispatch"));
  useEffect(() => {
    if (!shipmentParam || dialogOpen || !briefs.data) return;
    const b = shipmentById.get(shipmentParam) ?? shipmentByRef.get(shipmentParam);
    if (!b) return;
    const next = new URLSearchParams(params.toString());
    next.delete("shipment");
    next.append("f", `shipment:in:${b.id}`);
    window.history.replaceState(null, "", `/documents?${next.toString()}`);
  }, [shipmentParam, dialogOpen, briefs.data, shipmentById, shipmentByRef, params]);

  // Dialog links may name the shipment by reference (`?generate=1&shipment=EXP-0409`): pass its id on.
  const shipmentForDialogs = shipmentParam ? (shipmentByRef.get(shipmentParam)?.id ?? shipmentParam) : null;
  // The shipment checklist links with ?generate=SI&shipment_id=..., whereas
  // the library uses ?generate=1&type=SI&record=....
  const generateType = params.get("type") ?? params.get("generate");
  const source = params.get("record") ?? params.get("shipment_id") ?? shipmentParam;
  const isRef = !!source && /^[A-Z]{3}-\d+$/i.test(source) && (!params.get("kind") || params.get("kind") === "shipment");
  const knownId = source ? shipmentByRef.get(source)?.id : null;
  const lookup = useShipmentKey(isRef && !knownId && !briefs.isLoading ? source : "");
  const generateSource = isRef ? knownId ?? lookup.id : source;
  const requiredParam = params.get("required");
  const requiredShipment = requiredParam ? (shipmentByRef.get(requiredParam)?.id ?? requiredParam) : null;

  const shipmentClause = list.clauses.find((c) => c.field === "shipment" && c.op === "in" && c.values.length === 1);
  const shipmentFilter = shipmentClause?.values[0] ?? null;
  const showOlder = params.get("older") === "1";
  const compactToolbar = !useMediaQuery("(min-width: 64rem)");

  const docs = useDocuments({ shipment_id: shipmentFilter, include_archived: list.archived, include_superseded: showOlder }, { limit: 200 });
  // #229 out-of-date start: one extra query (generated documents flagged out of date); never blocks the list
  const canReadTrade = usePermission("trade:read");
  const { flags, loading: flagsLoading, error: flagsError, refetch: refetchFlags } = useOutOfDateFlags(shipmentFilter, canReadTrade);
  // without trade:read the flags can't be read: the filter is ignored (never an "empty" claim) and its chip is hidden
  const staleOnly = canReadTrade && params.get("stale") === "1";
  const staleFailed = staleOnly && !!flagsError;
  // #229 out-of-date end

  const rows = useMemo<DocRow[]>(
    () =>
      docs.items.map((d) => {
        const b: RecordBrief | undefined = d.shipment_id ? shipmentById.get(d.shipment_id) : undefined;
        return { ...d, type_name: typeName(d.document_type_code), shipment_ref: b?.ref ?? null, party_name: b?.party_name ?? null, party_country: b?.party_country ?? null, out_of_date: d.is_current && flags.has(d.id) };
      }),
    [docs.items, shipmentById, typeName, flags],
  );
  const applied = useMemo(() => list.apply(rows, { search: (r) => [r.type_name, r.doc_number, r.original_filename, r.shipment_ref, r.party_name, r.issuer_name].filter(Boolean).join(" ") }), [list, rows]);
  const visible = useMemo(() => (staleFailed ? [] : staleOnly ? applied.filter((r) => r.out_of_date) : applied), [applied, staleOnly, staleFailed]); // #229 out-of-date

  const groups = useMemo<GroupDef<DocRow>[]>(
    () => [
      { id: "status", label: t("list.fields.status"), value: (r) => r.status, labelOf: (k) => t(`status.${k as DocumentRead["status"]}`), order: DOCUMENT_STATUSES },
      { id: "type", label: t("list.fields.type"), value: (r) => r.document_type_code, labelOf: (_k, r) => r.type_name },
      { id: "shipment", label: t("list.fields.shipment"), value: (r) => r.shipment_id, labelOf: (_k, r) => [r.shipment_ref, r.party_name].filter(Boolean).join(" · ") },
      { id: "source", label: t("list.fields.source"), value: (r) => r.source, labelOf: (k) => t(`source.${k as DocumentRead["source"]}`) },
    ],
    [t],
  );

  const openDownload = (r: DocRow) =>
    download.mutate(r.id, {
      onSuccess: (s) => window.open(s.url, "_blank", "noopener"),
      onError: (e) => toast(errorText(e), { tone: "block" }),
    });

  const columns = useMemo<TableColumn<DocRow>[]>(
    () => [
      {
        id: "document",
        header: t("list.cols.document"),
        hideable: false,
        minWidth: 320,
        value: (r) => docTitle(r.type_name, r),
        cell: (r) => (
          <span className="flex min-w-0 items-center gap-2">
            <IconDoc size={15} className="shrink-0 text-ink-4" />
            <span className="min-w-0 truncate font-medium text-ink">{r.type_name}</span>
            {r.doc_number && <span className="mono truncate text-[12.5px] text-ink-3">{r.doc_number}</span>}
            {r.version > 1 && <VersionChip version={r.version} />}
            {r.out_of_date && <OutOfDateBadge />}
          </span>
        ),
        card: "title",
      },
      { id: "shipment", header: t("list.cols.shipment"), width: 130, value: (r) => r.shipment_ref, cell: (r) => (r.shipment_ref ? <span className="mono text-[12.5px] text-ink-2">{r.shipment_ref}</span> : <NotStated />), card: "subtitle" },
      { id: "party", header: t("list.cols.party"), minWidth: 170, value: (r) => r.party_name, cell: (r) => (r.party_name ? <PartyChip name={r.party_name} country={r.party_country ?? undefined} size="sm" /> : <NotStated />), card: "subtitle" },
      {
        id: "source",
        header: t("list.cols.source"),
        width: 150,
        value: (r) => r.source,
        cell: (r) => (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-3">
            {r.source === "extracted" && reading.enabled && <AiMark size={13} />}
            {t(`source.${r.source}`)}
          </span>
        ),
        card: "hidden",
      },
      { id: "status", header: t("list.cols.status"), width: 150, kind: "status", value: (r) => r.status, cell: (r) => <DocumentStatusText status={r.status} />, card: "badge" },
      { id: "issuer", header: t("list.cols.issuer"), minWidth: 160, value: (r) => r.issuer_name, cell: (r) => (r.issuer_name ? <span className="truncate text-ink-3">{r.issuer_name}</span> : <NotStated />), hidden: true, card: "hidden" },
      { id: "issued", header: t("list.cols.issued"), width: 120, kind: "date", value: (r) => r.issued_on, cell: (r) => <DateText value={r.issued_on} />, card: "hidden", hidden: true },
      { id: "received", header: t("list.cols.received"), width: 130, kind: "date", value: (r) => r.received_at ?? r.created_at, cell: (r) => <DateText value={r.received_at ?? r.created_at} mode="relative" className="text-ink-3" />, card: "meta" },
      {
        id: "size",
        header: t("list.cols.size"),
        width: 96,
        align: "end",
        value: (r) => r.size_bytes,
        cell: (r) => {
          const s = sizeParts(r.size_bytes);
          return <span className="mono text-[12.5px] text-ink-4 tabular">{t(`list.size.${s.unit}`, { value: s.value })}</span>;
        },
        hidden: true,
        card: "hidden",
      },
    ],
    [t, reading.enabled],
  );

  const rowActions = (r: DocRow) => [
    { id: "open", label: t("list.actions.open"), icon: <IconEye size={14} />, href: docHref(r) },
    ...(r.source !== "generated" && reading.enabled && !r.archived_at ? [{ id: "review", label: t("list.actions.review"), icon: <IconSpark size={14} />, href: reviewHref(r.id) }] : []),
    ...(r.source === "generated" && !r.locked_at && r.is_current && !r.archived_at && canWrite ? [{ id: "edit", label: t("list.actions.editData"), icon: <IconEdit size={14} />, href: `/documents/${r.id}/edit` }] : []),
    { id: "download", label: t("list.actions.download"), icon: <IconDownload size={14} />, onSelect: () => openDownload(r) },
    ...(canWrite && !r.archived_at ? [{ id: "archive", label: t("list.actions.archive"), icon: <IconArchive size={14} />, tone: "danger" as const, separator: true, disabled: !!r.locked_at, disabledReason: r.locked_at ? t("guards.locked") : undefined, onSelect: () => setArchiving(r) }] : []),
  ];

  usePaletteAction(canWrite ? { id: "documents-upload", label: t("list.upload"), keywords: t("list.uploadKeywords"), icon: "doc", run: () => write({ upload: "1" }) } : null);
  usePaletteAction(canWrite ? { id: "documents-generate", label: t("list.generate"), keywords: t("list.generateKeywords"), icon: "doc", run: () => write({ generate: "1" }) } : null);

  const counts = useMemo(() => {
    const review = rows.filter((r) => r.status === "in_review").length;
    const blocked = rows.filter((r) => r.status === "discrepancy").length;
    return { review, blocked };
  }, [rows]);

  const shipmentBrief = shipmentFilter ? shipmentById.get(shipmentFilter) : undefined;

  return (
    <>
      <ListPage
        list={list}
        screen="DOC-01"
        title={t("list.title")}
        noun={t("list.noun")}
        count={docs.query.isLoading ? null : visible.length}
        meta={rows.length ? t("list.meta", { review: counts.review, blocked: counts.blocked }) : undefined}
        views={["list", "board"]}
        primaryAction={canWrite ? { label: t("list.upload"), onClick: () => write({ upload: "1" }), shortcut: "U" } : null}
        moreActions={[
          ...(canWrite ? [{ id: "generate", label: t("list.generate"), icon: <IconDoc size={14} />, onSelect: () => write({ generate: "1" }) }] : []),
          // Below 1024 px the switch leaves the toolbar (the filter chips need the room) and lives here.
          ...(compactToolbar ? [{ id: "older", label: showOlder ? t("list.hideOlder") : t("list.showOlder"), icon: <IconHistory size={14} />, onSelect: () => write({ older: showOlder ? null : "1" }) }] : []),
        ]}
        groupOptions={groups.map((g) => ({ id: g.id, label: g.label }))}
        sortOptions={[
          { id: "received", label: t("list.cols.received") },
          { id: "issued", label: t("list.cols.issued") },
          { id: "type", label: t("list.cols.document") },
          { id: "status", label: t("list.cols.status") },
        ]}
        toolbarExtra={
          compactToolbar ? null : (
            <span className="flex items-center gap-3">
              <Switch size="sm" checked={showOlder} onChange={(v) => write({ older: v ? "1" : null })} label={t("list.showOlder")} />
            </span>
          )
        }
        loading={docs.query.isLoading || (staleOnly && flagsLoading)} /* #229 out-of-date: the filter waits for its flags */
        error={docs.query.error}
        onRetry={() => docs.query.refetch()}
        isEmpty={visible.length === 0}
        empty={
          staleFailed
            ? { title: t("outOfDate.checkFailed.title"), body: t("outOfDate.checkFailed.body"), primary: { label: t("common.retry"), onClick: () => void refetchFlags() } } // #229 out-of-date
            : staleOnly
            ? { title: t("outOfDate.empty.title"), body: t("outOfDate.empty.body"), primary: { label: t("outOfDate.showAll"), onClick: () => write({ stale: null }) } } // #229 out-of-date
            : {
                title: t("list.empty.title"),
                body: t("list.empty.body"),
                primary: canWrite ? { label: t("list.upload"), onClick: () => write({ upload: "1" }) } : null,
              }
        }
      >
        {(view) => (
          <div className="flex flex-col gap-4">
            {shipmentFilter && <ShipmentStrip shipmentId={shipmentFilter} brief={shipmentBrief} />}
            {/* #229 out-of-date */}
            {canReadTrade && <OutOfDateChip active={staleOnly} onToggle={() => write({ stale: staleOnly ? null : "1" })} />}
            {view === "board" ? (
              <DocumentsBoard rows={visible} canWrite={canWrite} perms={perms} />
            ) : (
              <DataTable
                label={t("list.title")}
                list={list}
                rows={visible}
                columns={columns}
                getRowId={(r) => r.id}
                groups={groups}
                sorting="client"
                rowHref={docHref}
                rowActions={rowActions}
                rowMuted={(r) => !!r.archived_at || !r.is_current}
                hasMore={docs.hasMore}
                loadingMore={docs.isLoadingMore}
                onLoadMore={docs.loadMore}
                persistKey="documents"
              />
            )}
          </div>
        )}
      </ListPage>

      {upload && !uploadClosed && (
        <UploadDialog
          key={shipmentForDialogs ?? "none"}
          open
          onClose={() => {
            setUploadClosed(true);
            write({ upload: null, replaces: null });
          }}
          shipmentId={shipmentForDialogs ?? shipmentFilter}
          replacesId={params.get("replaces")}
        />
      )}
      {params.get("generate") && !(isRef && !generateSource && (briefs.isLoading || lookup.isLoading)) && (
        <GenerateDialog
          key={JSON.stringify([generateType, generateSource])}
          open
          onClose={() => write({ generate: null, type: null, kind: null, record: null, shipment_id: null })}
          initial={{ type: generateType, kind: params.get("kind"), recordId: source ? generateSource : shipmentFilter }}
        />
      )}
      {requiredShipment && <RequirementsDrawer key={requiredShipment} open shipmentId={requiredShipment} onClose={() => write({ required: null })} />}
      {params.get("dispatch") && (
        <DispatchDialog key={shipmentForDialogs ?? "none"} open dispatchId={params.get("dispatch") === "new" ? null : params.get("dispatch")} shipmentId={shipmentForDialogs ?? shipmentFilter} onClose={() => write({ dispatch: null })} />
      )}
      {archiving && <ArchiveDocumentDialog doc={archiving} title={docTitle(archiving.type_name, archiving)} onClose={() => setArchiving(null)} />}
    </>
  );
}

/* ---------------- board ---------------- */

const COLUMN_GLYPH: Record<DocBoardColumn, string> = { to_do: "bg-ink-5", in_review: "bg-warn", discrepancy: "bg-block", ready: "bg-action", done: "bg-ok" };

function DocumentsBoard({ rows, canWrite, perms }: { rows: DocRow[]; canWrite: boolean; perms: ReturnType<typeof usePerms> }) {
  const t = useDocT();
  const columns = useMemo<BoardColumn<DocRow>[]>(
    () =>
      BOARD_COLUMNS.map((c) => ({
        key: c,
        label: t(`board.${c}`),
        items: rows.filter((r) => boardColumn(r.status) === c),
        glyph: <span aria-hidden="true" className={cn("size-2 rounded-full", COLUMN_GLYPH[c])} />,
      })),
    [rows, t],
  );
  const [moving, setMoving] = useState<{ row: DocRow; to: DocBoardColumn } | null>(null);

  return (
    <>
      <Board
        label={t("board.label")}
        columns={columns}
        getId={(r) => r.id}
        getLabel={(r) => [docTitle(r.type_name, r), r.shipment_ref].filter(Boolean).join(" · ")}
        href={docHref}
        emptyText={t("board.empty")}
        lockedReason={canWrite ? undefined : t("guards.permission")}
        move={
          canWrite
            ? {
                check: (r, _from, to) => {
                  if (r.archived_at) return t("guards.archived");
                  if (to === "ready" && r.source !== "generated" && (r.status === "in_review" || r.status === "draft" || r.status === "discrepancy")) return null;
                  if (to === "done" && r.source === "generated" && !r.locked_at) return perms && !perms.includes("documents:finalize") ? t("guards.permission") : null;
                  return t("board.refused");
                },
                onMove: (r, _from, to) =>
                  new Promise<void>((resolve, reject) => {
                    setMoving({ row: r, to: to as DocBoardColumn });
                    pendingMove = { resolve, reject };
                  }),
              }
            : undefined
        }
        renderCard={(r) => (
          <>
            <div className="flex items-start justify-between gap-2">
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium text-ink">{r.type_name}</span>
                {r.doc_number && <span className="mono block truncate text-[12px] text-ink-3">{r.doc_number}</span>}
              </span>
              {r.version > 1 && <VersionChip version={r.version} />}
            </div>
            {r.out_of_date && <OutOfDateBadge className="self-start" />}
            <div className="flex items-center justify-between gap-2 text-[12px] text-ink-4">
              <span className="min-w-0 truncate">{[r.shipment_ref, r.party_name].filter(Boolean).join(" · ")}</span>
              <DateText value={r.received_at ?? r.created_at} mode="relative" className="shrink-0 text-ink-4" />
            </div>
            <DocumentStatusText status={r.status} />
          </>
        )}
      />
      {moving && (
        <BoardMoveDialog
          row={moving.row}
          to={moving.to}
          onDone={(ok, err) => {
            setMoving(null);
            const p = pendingMove;
            pendingMove = null;
            if (ok) p?.resolve();
            else p?.reject(err ?? new Error(t("board.cancelled")));
          }}
        />
      )}
    </>
  );
}

let pendingMove: { resolve: () => void; reject: (e: unknown) => void } | null = null;

/** A drop on Ready approves (received); a drop on Done finalises (generated). Both are confirmed first. */
function BoardMoveDialog({ row, to, onDone }: { row: DocRow; to: DocBoardColumn; onDone: (ok: boolean, err?: unknown) => void }) {
  const t = useDocT();
  const review = useReviewDocument(row.id);
  const finalize = useFinalizeDocument(row.id);
  const title = docTitle(row.type_name, row);
  const approve = to === "ready";
  const busy = review.isPending || finalize.isPending;
  const run = async () => {
    try {
      if (approve) await review.mutateAsync({ decision: "approve", reason: null });
      else await finalize.mutateAsync();
      onDone(true);
    } catch (e) {
      onDone(false, e);
    }
  };
  return (
    <ConfirmMove
      title={approve ? t("board.approveTitle", { title }) : t("board.finalizeTitle", { title })}
      body={approve ? t("board.approveBody") : t("board.finalizeBody")}
      confirmLabel={approve ? t("board.approve") : t("board.finalize")}
      busy={busy}
      onConfirm={run}
      onCancel={() => onDone(false)}
    />
  );
}


function ConfirmMove({ title, body, confirmLabel, busy, onConfirm, onCancel }: { title: string; body: string; confirmLabel: string; busy: boolean; onConfirm: () => Promise<void>; onCancel: () => void }) {
  return (
    <ConfirmDialog open onClose={onCancel} onConfirm={onConfirm} title={title} confirmLabel={confirmLabel} busy={busy}>
      <p className="m-0 text-[13.5px] leading-5 text-ink-2">{body}</p>
    </ConfirmDialog>
  );
}
