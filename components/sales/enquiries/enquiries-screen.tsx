"use client";

// ENQ-01 Enquiries — every buyer requirement (RFQ) and where it stands.
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Board, type BoardColumn } from "@/components/views";
import { ListPage, DataTable, DateText, NotStated, useListState, type BulkAction, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { AiMark } from "@/components/ai";
import { Button, EmptyState, IconArchive, Tooltip, useToast } from "@/components/ui";
import { useShortcut } from "@/components/shell/shortcuts";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { useErrorText } from "@/lib/i18n/errors";
import { REQUIREMENT_ARCHIVABLE, SALES_ROUTES, statusTone, type RequirementRow } from "@/lib/api/sales";
import { ownerState, useArchiveEnquiry, useEnquiries, useEnquiryBoard } from "@/lib/api/enquiries";
import { useMe } from "@/lib/api/me";
import { useMembers } from "@/lib/api/reference";
import { NewEnquiryDialog } from "./new-enquiry-dialog";
import { loadBuyerOptions, serverQuery } from "../list-query";
import { useStageMoves } from "../stage-moves";
import { BuyerChip, PlaceName, SalesStatus, useSalesAccess, useSalesT, useSalesTx, useToday } from "../shared";

const STATUSES = ["new", "analysing", "quoted", "won", "lost", "cancelled"] as const;
const SOURCES = ["email", "whatsapp", "phone", "portal", "manual"] as const;

/** AI state of a row from its per-field analysis: needs review when a field is missing or under 85% confident. */
export function aiState(r: Pick<RequirementRow, "analysis">): "none" | "read" | "review" {
  const fields = Object.values((r.analysis ?? {}) as Record<string, { status?: string; confidence?: string | null }>);
  if (!fields.length) return "none";
  const weak = fields.some((f) => f.status === "missing" || f.status === "needs_review" || f.status === "inferred" || (f.confidence !== null && f.confidence !== undefined && Number(f.confidence) < 0.85));
  return weak ? "review" : "read";
}

/** The one `owner` the server is asked for: "me", "none" (is empty) or a member's id (several choices filter the loaded rows only). */
function ownerQuery(list: { clauses: { field: string; op: string; values: string[] }[] }): string | undefined {
  const empty = list.clauses.find((x) => x.field === "owner" && x.op === "empty");
  if (empty) return "none";
  const c = list.clauses.find((x) => x.field === "owner" && (x.op === "in" || x.op === "eq"));
  return c?.values.length === 1 ? c.values[0] : undefined;
}

export function EnquiriesScreen() {
  const t = useSalesT();
  const tx = useSalesTx();
  const toast = useToast();
  const errorText = useErrorText();
  const params = useSearchParams();
  const access = useSalesAccess();
  const today = useToday();
  const [creating, setCreating] = useState(params.get("new") === "1");
  const moves = useStageMoves();
  const archive = useArchiveEnquiry();
  const aiOn = access.aiAnalysis.enabled;
  const me = useMe();
  const members = useMembers();

  const fields = useMemo<FilterField<RequirementRow>[]>(
    () => [
      { id: "status", label: t("cols.status"), type: "enum", options: STATUSES.map((s) => ({ value: s, label: tx(`status.${s}`), tone: statusTone(s) })), value: (r) => r.status },
      { id: "buyer", label: t("fields.buyer"), type: "ref", param: "customer_id", loadOptions: loadBuyerOptions, value: (r) => r.customer_id },
      {
        id: "owner",
        label: t("enquiry.owner.label"),
        type: "user",
        options: (members.data ?? []).filter((m) => m.status === "active").map((m) => ({ value: m.user_id, label: m.full_name })),
        value: (r) => r.owner_user_id ?? null,
      },
      { id: "source", label: t("fields.source"), type: "enum", options: SOURCES.map((s) => ({ value: s, label: tx(`source.${s}`) })), value: (r) => r.source_channel },
      { id: "ai", label: t("cols.ai"), type: "enum", options: [{ value: "review", label: t("ai.analysisNeedsReview") }, { value: "read", label: t("ai.readByAi") }, { value: "none", label: t("ai.notAnalysed") }], value: (r) => aiState(r) },
      { id: "received", label: t("cols.received"), type: "date", value: (r) => r.received_at.slice(0, 10), group: t("filters.dates") },
      { id: "required_by", label: t("fields.requiredBy"), type: "date", value: (r) => r.delivery_to, group: t("filters.dates") },
      { id: "incoterm", label: t("fields.incoterm"), type: "text", value: (r) => r.incoterm },
      { id: "destination", label: t("fields.destinationCountry"), type: "text", value: (r) => r.destination_country },
    ],
    [t, tx, members.data],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "new_today", label: t("quick.newToday"), clauses: [{ field: "received", op: "on", values: [today] }] },
      ...(aiOn ? [{ id: "needs_review", label: t("quick.needsReview"), clauses: [{ field: "ai", op: "in" as const, values: ["review"] }] }] : []),
      { id: "open", label: t("quick.open"), clauses: [{ field: "status", op: "in", values: ["new", "analysing", "quoted"] }] },
      { id: "mine", label: t("enquiry.owner.mine"), clauses: [{ field: "owner", op: "in", values: ["me"] }] },
      { id: "unassigned", label: t("enquiry.owner.unassigned"), clauses: [{ field: "owner", op: "empty", values: [] }] },
    ],
    [t, today, aiOn],
  );
  const list = useListState<RequirementRow>({ page: "sales-enquiries", fields, quickFilters: quick, defaults: { sort: [{ id: "received", desc: true }] }, sortToQuery: () => ({}) });
  const sq = serverQuery(list);
  const isBoard = list.view === "board";
  const owner = ownerQuery(list);
  const rows = useEnquiries({ ...sq, status: sq.status as RequirementRow["status"][] | undefined, customer_id: sq.customer_id ?? null, ...(owner ? { owner } : {}), limit: 50 }, { enabled: !isBoard });
  const board = useEnquiryBoard({ q: sq.q ?? null, customer_id: sq.customer_id ?? null, ...(owner ? { owner } : {}), group_by: "stage", show_empty: true }, { enabled: isBoard });
  const shown = useMemo(() => list.apply(rows.items.filter((r) => !r.archived_at), { search: (r) => `${r.ref} ${r.customer_name ?? ""} ${r.notes ?? ""}` }), [rows.items, list]);

  const newEnquiry = () => setCreating(true);
  useShortcut(access.canWrite ? { id: "sales-new-enquiry", keys: "c", group: "lists", label: t("actions.newEnquiry"), run: newEnquiry } : null);
  usePaletteAction(access.canWrite ? { id: "sales-new-enquiry", label: t("actions.newEnquiry"), keywords: t("palette.newEnquiryKw"), icon: "plus", run: newEnquiry } : null);

  const columns: TableColumn<RequirementRow>[] = [
    { id: "ref", header: t("cols.ref"), kind: "ref", value: (r) => r.ref, cell: (r) => <span className="mono text-[12.5px] font-medium text-ink">{r.ref}</span>, card: "title", hideable: false },
    { id: "buyer", header: t("fields.buyer"), kind: "party", value: (r) => r.customer_name, cell: (r) => <BuyerChip id={r.customer_id} name={r.customer_name} size="sm" />, card: "subtitle" },
    { id: "status", header: t("cols.status"), kind: "status", value: (r) => r.status, cell: (r) => <SalesStatus status={r.status} />, card: "badge" },
    { id: "source", header: t("fields.source"), value: (r) => r.source_channel, cell: (r) => <span className="text-[12.5px] text-ink-3">{tx(`source.${r.source_channel}`)}</span>, card: "hidden" },
    { id: "received", label: t("cols.received"), type: "date", value: (r) => r.received_at.slice(0, 10), group: t("filters.dates") },
      { id: "required_by", label: t("fields.requiredBy"), type: "date", value: (r) => r.delivery_to, group: t("filters.dates") },
      { id: "incoterm", label: t("fields.incoterm"), type: "text", value: (r) => r.incoterm },
      { id: "destination", label: t("fields.destinationCountry"), type: "text", value: (r) => r.destination_country },
    ],
    [t, tx, members.data],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "new_today", label: t("quick.newToday"), clauses: [{ field: "received", op: "on", values: [today] }] },
      ...(aiOn ? [{ id: "needs_review", label: t("quick.needsReview"), clauses: [{ field: "ai", op: "in" as const, values: ["review"] }] }] : []),
      { id: "open", label: t("quick.open"), clauses: [{ field: "status", op: "in", values: ["new", "analysing", "quoted"] }] },
      { id: "mine", label: t("enquiry.owner.mine"), clauses: [{ field: "owner", op: "in", values: ["me"] }] },
      { id: "unassigned", label: t("enquiry.owner.unassigned"), clauses: [{ field: "owner", op: "empty", values: [] }] },
    ],
    [t, today, aiOn],
  );
  const list = useListState<RequirementRow>({ page: "sales-enquiries", fields, quickFilters: quick, defaults: { sort: [{ id: "received", desc: true }] }, sortToQuery: () => ({}) });
  const sq = serverQuery(list);
  const isBoard = list.view === "board";
  const owner = ownerQuery(list);
  const rows = useEnquiries({ ...sq, status: sq.status as RequirementRow["status"][] | undefined, customer_id: sq.customer_id ?? null, ...(owner ? { owner } : {}), limit: 50 }, { enabled: !isBoard });
  const board = useEnquiryBoard({ q: sq.q ?? null, customer_id: sq.customer_id ?? null, ...(owner ? { owner } : {}), group_by: "stage", show_empty: true }, { enabled: isBoard });
  const shown = useMemo(() => list.apply(rows.items.filter((r) => !r.archived_at), { search: (r) => `${r.ref} ${r.customer_name ?? ""} ${r.notes ?? ""}` }), [rows.items, list]);

  const newEnquiry = () => setCreating(true);
  useShortcut(access.canWrite ? { id: "sales-new-enquiry", keys: "c", group: "lists", label: t("actions.newEnquiry"), run: newEnquiry } : null);
  usePaletteAction(access.canWrite ? { id: "sales-new-enquiry", label: t("actions.newEnquiry"), keywords: t("palette.newEnquiryKw"), icon: "plus", run: newEnquiry } : null);

  const columns: TableColumn<RequirementRow>[] = [
    { id: "ref", header: t("cols.ref"), kind: "ref", value: (r) => r.ref, cell: (r) => <span className="mono text-[12.5px] font-medium text-ink">{r.ref}</span>, card: "title", hideable: false },
    { id: "buyer", header: t("fields.buyer"), kind: "party", value: (r) => r.customer_name, cell: (r) => <BuyerChip id={r.customer_id} name={r.customer_name} size="sm" />, card: "subtitle" },
    { id: "status", header: t("cols.status"), kind: "status", value: (r) => r.status, cell: (r) => <SalesStatus status={r.status} />, card: "badge" },
    { id: "source", header: t("fields.source"), value: (r) => r.source_channel, cell: (r) => <span className="text-[12.5px] text-ink-3">{tx(`source.${r.source_channel}`)}</span>, card: "meta" },
    {
      id: "owner",
      header: t("enquiry.owner.label"),
      kind: "party",
      value: (r) => ownerState(r).name ?? "",
      cell: (r) => {
        const o = ownerState(r);
        return o.kind === "member" ? <span className="text-[12.5px] text-ink-2">{o.name}</span> : <span className="text-[12.5px] text-ink-4">{o.kind === "former" ? t("enquiry.owner.former") : t("enquiry.owner.unassigned")}</span>;
      },
      card: "meta",
    },
    { id: "received", header: t("cols.received"), kind: "date", value: (r) => r.received_at, cell: (r) => <DateText value={r.received_at} mode="relative" />, card: "meta" },
    { id: "terms", header: t("cols.terms"), value: (r) => r.incoterm, cell: (r) => (r.incoterm ? <span className="text-[12.5px]">{[r.incoterm, r.incoterm_place].filter(Boolean).join(" ")}</span> : <NotStated />), card: "hidden" },
    { id: "destination", header: t("fields.destinationCountry"), value: (r) => r.destination_port ?? r.destination_country, cell: (r) => <PlaceName port={r.destination_port} country={r.destination_country} className="text-[12.5px] text-ink-3" />, card: "hidden" },
    { id: "required_by", header: t("fields.requiredBy"), kind: "date", value: (r) => r.delivery_to, cell: (r) => (r.delivery_to ? <DateText value={r.delivery_to} /> : <NotStated />), card: "hidden" },
    ...(aiOn
      ? [
          {
            id: "ai",
            header: t("cols.ai"),
            value: (r: RequirementRow) => aiState(r),
            cell: (r: RequirementRow) => {
              const s = aiState(r);
              if (s === "none") return <span className="text-[12.5px] text-ink-5">—</span>;
              return (
                <span className={s === "review" ? "inline-flex items-center gap-1.5 text-[12.5px] font-medium text-warn-ink" : "inline-flex items-center gap-1.5 text-[12.5px] text-ink-3"}>
                  <AiMark size={13} />
                  {s === "review" ? t("ai.analysisNeedsReview") : t("ai.readByAi")}
                </span>
              );
            },
            card: "meta" as const,
          },
        ]
      : []),
  ];

  const bulkActions: BulkAction<RequirementRow>[] = access.canWrite
    ? [
        {
          id: "archive",
          label: t("actions.archive"),
          icon: <IconArchive size={14} />,
          tone: "danger",
          disabledReason: (sel) => (sel.some((r) => !REQUIREMENT_ARCHIVABLE.has(r.status) || r.archived_at) ? t("enquiry.archiveOnlyOpen") : null),
          run: async (sel, clear) => {
            let done = 0;
            for (const r of sel) {
              try {
                await archive.mutateAsync({ id: r.id, version: r.version });
                done++;
              } catch (err) {
                toast(`${r.ref}: ${errorText(err)}`, { tone: "block" });
              }
            }
            if (done) toast(t("enquiry.archivedCount", { count: done }), { tone: "ok" });
            clear();
          },
        },
      ]
    : [];

  const boardColumns = useMemo<BoardColumn<RequirementRow>[]>(
    () =>
      (board.data?.groups ?? [])
        .filter((g) => list.isFiltered || g.count > 0 || ["new", "analysing", "quoted"].includes(g.key))
        .map((g) => ({
          key: g.key,
          label: tx(`status.${g.key}`),
          items: list.apply(g.items, { search: (r) => `${r.ref} ${r.customer_name ?? ""}` }),
          glyph: <span aria-hidden="true" className={statusTone(g.key) === "ok" ? "size-2 rounded-full bg-ok" : statusTone(g.key) === "block" ? "size-2 rounded-full bg-block" : statusTone(g.key) === "info" ? "size-2 rounded-full bg-action" : "size-2 rounded-full bg-ink-5"} />,
          meta: <span className="text-[11.5px] tabular-nums text-ink-4">{g.count}</span>,
        })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nonce resets cancelled drops
    [board.data, list, tx, moves.nonce],
  );

  const loading = isBoard ? board.isLoading : rows.query.isLoading || (list.quick.includes("mine") && me.isLoading);
  const error = isBoard ? board.error : rows.query.error;
  // "My enquiries" with nothing in it: say so and offer the whole list (the generic empty state would say "no matches").
  const noneMine = !isBoard && !loading && !error && shown.length === 0 && list.quick.includes("mine") && !list.q.trim() && list.clauses.length === 1;

  return (
    <>
      <ListPage
        list={list}
        screen="ENQ-01"
        title={t("titles.enquiries")}
        noun={t("nouns.enquiries")}
        count={isBoard ? (board.data?.groups.reduce((n, g) => n + g.count, 0) ?? null) : shown.length}
        views={["list", "board"]}
        primaryAction={access.canWrite ? { label: t("actions.newEnquiry"), onClick: newEnquiry, shortcut: "C" } : null}
        importAction={access.canWrite ? { href: "/import?kind=requirements" } : null}
        // Enquiries aren't an export resource (ExportResource) and list_requirements has no include_archived.
        archivable={false}
        sortOptions={[
          { id: "received", label: t("cols.received") },
          { id: "required_by", label: t("fields.requiredBy") },
          { id: "ref", label: t("cols.ref") },
        ]}
        loading={loading}
        error={error}
        onRetry={() => (isBoard ? board.refetch() : rows.query.refetch())}
        isEmpty={!noneMine && !loading && (isBoard ? (board.data?.groups.every((g) => g.count === 0) ?? false) : shown.length === 0)}
        empty={{ title: t("enquiry.emptyTitle"), body: t("empty.enquiries"), primary: access.canWrite ? { label: t("actions.newEnquiry"), onClick: newEnquiry } : null }}
      >
        {(view) =>
          view === "board" ? (
            <Board
              label={t("titles.enquiries")}
              columns={boardColumns}
              getId={(r) => r.id}
              getLabel={(r) => `${r.ref} · ${r.customer_name ?? t("common.prospect")}`}
              href={(r) => SALES_ROUTES.enquiry(r.id)}
              move={moves.canMove ? { check: (r, from, to) => moves.check({ kind: "requirement", id: r.id, ref: r.ref, version: r.version }, from, to), onMove: (r, from, to) => moves.onMove({ kind: "requirement", id: r.id, ref: r.ref, version: r.version }, from, to) } : undefined}
              lockedReason={moves.canMove ? undefined : t("common.readOnlyRole")}
              emptyText={t("pipeline.emptyColumn")}
              renderCard={(r) => (
                <>
                  <span className="flex items-center justify-between gap-2">
                    <span className="mono text-[12px] font-medium text-ink-3">{r.ref}</span>
                    {aiOn && aiState(r) !== "none" && (
                      <Tooltip content={aiState(r) === "review" ? t("ai.analysisNeedsReview") : t("ai.readByAi")}>
                        <span>
                          <AiMark size={13} />
                        </span>
                      </Tooltip>
                    )}
                  </span>
                  <span className="line-clamp-2 text-[13px] font-medium leading-tight">{r.customer_name ?? t("common.prospect")}</span>
                  <span className="flex items-center justify-between gap-2 text-[12px] text-ink-4">
                    <span>{tx(`source.${r.source_channel}`)}</span>
                    <DateText value={r.received_at} mode="relative" />
                  </span>
                </>
              )}
            />
          ) : noneMine ? (
            <EmptyState
              drawing="doc"
              title={t("enquiry.owner.emptyTitle")}
              action={
                <Button size="sm" onClick={() => list.toggleQuick("mine")}>
                  {t("enquiry.owner.showAll")}
                </Button>
              }
            >
              {t("enquiry.owner.emptyBody")}
            </EmptyState>
          ) : (
            <DataTable
              label={t("titles.enquiries")}
              list={list}
              rows={shown}
              columns={columns}
              getRowId={(r) => r.id}
              sorting="client"
              rowHref={(r) => SALES_ROUTES.enquiry(r.id)}
              rowActions={(r) => [
                { id: "open", label: t("common.open"), href: SALES_ROUTES.enquiry(r.id) },
                ...(access.canWrite && REQUIREMENT_ARCHIVABLE.has(r.status) && !r.archived_at
                  ? [{ id: "archive", label: t("actions.archive"), tone: "danger" as const, separator: true, onSelect: () => void archive.mutateAsync({ id: r.id, version: r.version }).then(() => toast(t("enquiry.archived", { ref: r.ref }), { tone: "ok" })).catch((err) => toast(errorText(err), { tone: "block" })) }]
                  : []),
              ]}
              bulkActions={bulkActions}
              hasMore={rows.hasMore}
              loadingMore={rows.isLoadingMore}
              onLoadMore={() => void rows.loadMore()}
              persistKey="sales-enquiries"
            />
          )
        }
      </ListPage>
      <NewEnquiryDialog open={creating} onClose={() => setCreating(false)} />
      {moves.dialog}
    </>
  );
}
