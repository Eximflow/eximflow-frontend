"use client";

// QUO-01 Quotations — every live quotation by status, buyer and validity; what's expiring.
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { AiMark } from "@/components/ai";
import dynamic from "next/dynamic";
import { ListPage, DataTable, DateText, NotStated, useListState, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { useShortcut } from "@/components/shell/shortcuts";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { SALES_ROUTES, statusTone, type QuotationRow } from "@/lib/api/sales";
import { useQuotationBoard, useQuotations } from "@/lib/api/quotations";
import { useParty } from "@/lib/api/parties/hooks";
import { isCustomer } from "@/lib/api/parties/logic";
import { NewQuotationDialog } from "./new-quotation-dialog";
import { loadBuyerOptions, serverQuery } from "../list-query";
import { Amount, BuyerChip, MarginText, SalesStatus, ValidityText, useSalesAccess, useSalesT, useSalesTx } from "../shared";

const STATUSES = ["draft", "sent", "accepted", "rejected", "expired", "superseded"] as const;
const QuotationBoardView = dynamic(() => import("./quotation-board"));

const refOf = (r: Pick<QuotationRow, "ref" | "revision">) => (r.revision > 1 ? `${r.ref} r${r.revision}` : r.ref);

export function QuotationsScreen() {
  const t = useSalesT();
  const tx = useSalesTx();
  const params = useSearchParams();
  const access = useSalesAccess();
  const [creating, setCreating] = useState(params.get("new") === "1");
  const source = useParty(creating && access.canWrite && params.get("new") === "1" ? params.get("customer_id") : null);
  const customer = source.data && isCustomer(source.data) ? source.data : undefined;

  const fields = useMemo<FilterField<QuotationRow>[]>(
    () => [
      { id: "status", label: t("cols.status"), type: "enum", options: STATUSES.map((s) => ({ value: s, label: tx(`status.${s}`), tone: statusTone(s) })), value: (r) => r.status },
      { id: "buyer", label: t("fields.buyer"), type: "ref", param: "customer_id", loadOptions: loadBuyerOptions, value: (r) => r.customer_id },
      { id: "currency", label: t("fields.currency"), type: "text", value: (r) => r.currency },
      { id: "incoterm", label: t("fields.incoterm"), type: "text", value: (r) => r.incoterm },
      { id: "total", label: t("fields.total"), type: "money", value: (r) => r.total_amount, group: t("filters.money") },
      { id: "valid_until", label: t("fields.validUntil"), type: "date", value: (r) => r.valid_until, group: t("filters.dates") },
      { id: "sent", label: t("cols.sent"), type: "date", value: (r) => r.sent_at?.slice(0, 10) ?? null, group: t("filters.dates") },
      { id: "margin_approval", label: t("cols.marginApproval"), type: "enum", options: (["requested", "approved", "rejected"] as const).map((s) => ({ value: s, label: tx(`margin.${s}`) })), value: (r) => r.margin_approval_status },
    ],
    [t, tx],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "expiring", label: t("quick.expiring"), clauses: [{ field: "status", op: "in", values: ["sent"] }, { field: "valid_until", op: "next_days", values: ["3"] }] },
      { id: "margin", label: t("quick.marginApproval"), clauses: [{ field: "margin_approval", op: "in", values: ["requested"] }] },
      { id: "drafts", label: t("quick.drafts"), clauses: [{ field: "status", op: "in", values: ["draft"] }] },
    ],
    [t],
  );
  const list = useListState<QuotationRow>({ page: "sales-quotations", fields, quickFilters: quick, defaults: { sort: [{ id: "updated", desc: true }] }, sortToQuery: () => ({}) });
  const sq = serverQuery(list);
  const isBoard = list.view === "board";
  const rows = useQuotations({ q: sq.q ?? null, status: sq.status as QuotationRow["status"][] | undefined, customer_id: sq.customer_id ?? null, limit: 50 }, { enabled: !isBoard });
  const board = useQuotationBoard({ q: sq.q ?? null, customer_id: sq.customer_id ?? null, group_by: "stage", show_empty: true }, { enabled: isBoard });
  const shown = useMemo(() => list.apply(rows.items, { search: (r) => `${r.ref} ${r.customer_name ?? ""}` }), [rows.items, list]);

  const newQuotation = () => setCreating(true);
  useShortcut(access.canWrite ? { id: "sales-new-quotation", keys: "c", group: "lists", label: t("actions.newQuotation"), run: newQuotation } : null);
  usePaletteAction(access.canWrite ? { id: "sales-new-quotation", label: t("actions.newQuotation"), keywords: t("palette.newQuotationKw"), icon: "plus", run: newQuotation } : null);

  const columns: TableColumn<QuotationRow>[] = [
    { id: "ref", header: t("cols.ref"), kind: "ref", value: (r) => r.ref, cell: (r) => (
        <span className="inline-flex items-center gap-1.5">
          <span className="mono text-[12.5px] font-medium text-ink">{refOf(r)}</span>
          {r.source_approval_id && <AiMark size={14} title={t("quotation.fromPurserMark")} />}
        </span>
      ), card: "title", hideable: false },
    { id: "buyer", header: t("fields.buyer"), kind: "party", value: (r) => r.customer_name, cell: (r) => <BuyerChip id={r.customer_id} name={r.customer_name} size="sm" />, card: "subtitle" },
    { id: "status", header: t("cols.status"), kind: "status", value: (r) => r.status, cell: (r) => <SalesStatus status={r.status} />, card: "badge" },
    { id: "total", header: t("fields.total"), kind: "money", value: (r) => r.total_amount, cell: (r) => (r.total_amount ? <Amount amount={r.total_amount} currency={r.currency} size="sm" /> : <span className="text-[12.5px] text-warn-ink">{t("quotation.pricingIncomplete")}</span>), card: "meta" },
    { id: "margin", header: t("fields.margin"), kind: "number", value: (r) => r.margin_pct, cell: (r) => <MarginText q={{ margin_pct: r.margin_pct, costs_visible: r.costs_visible, margin_approval: r.margin_approval_status ? { required: r.margin_approval_status === "requested", below_floor: true, status: r.margin_approval_status as never, approved_margin_pct: null, at: null, by: null, floor_pct: null, label: null, note: null } : null }} />, card: "hidden", hidden: !access.canSeeCosts },
    { id: "terms", header: t("cols.terms"), value: (r) => r.incoterm, cell: (r) => (r.incoterm ? <span className="text-[12.5px]">{[r.incoterm, r.incoterm_place].filter(Boolean).join(" ")}</span> : <NotStated />), card: "hidden" },
    { id: "valid_until", header: t("fields.validUntil"), kind: "date", value: (r) => r.valid_until, cell: (r) => <ValidityText q={r} />, card: "meta" },
    { id: "sent", header: t("cols.sent"), kind: "date", value: (r) => r.sent_at, cell: (r) => (r.sent_at ? <DateText value={r.sent_at} mode="relative" /> : <span className="text-ink-5">—</span>), card: "hidden" },
    { id: "updated", header: t("pipeline.updated"), kind: "date", value: (r) => r.updated_at, cell: (r) => <DateText value={r.updated_at} mode="relative" />, hidden: true, card: "hidden" },
  ];

  const loading = isBoard ? board.isLoading : rows.query.isLoading;
  return (
    <>
      <ListPage
        list={list}
        screen="QUO-01"
        title={t("titles.quotations")}
        noun={t("nouns.quotations")}
        count={isBoard ? (board.data?.groups.reduce((n, g) => n + g.count, 0) ?? null) : shown.length}
        views={["list", "board"]}
        primaryAction={access.canWrite ? { label: t("actions.newQuotation"), onClick: newQuotation, shortcut: "C" } : null}
        exportResource="quotations"
        exportColumns={[
          { key: "ref", label: t("cols.ref") },
          { key: "customer_name", label: t("fields.buyer") },
          { key: "status", label: t("cols.status") },
          { key: "total_amount", label: t("fields.total") },
          { key: "valid_until", label: t("fields.validUntil") },
        ]}
        archivable={false}
        sortOptions={[
          { id: "updated", label: t("pipeline.updated") },
          { id: "valid_until", label: t("fields.validUntil") },
          { id: "total", label: t("fields.total") },
          { id: "ref", label: t("cols.ref") },
        ]}
        loading={loading}
        error={isBoard ? board.error : rows.query.error}
        onRetry={() => (isBoard ? board.refetch() : rows.query.refetch())}
        isEmpty={!loading && (isBoard ? (board.data?.groups.every((g) => g.count === 0) ?? false) : shown.length === 0)}
        empty={{ title: t("quotation.emptyTitle"), body: t("empty.quotations"), primary: access.canWrite ? { label: t("actions.newQuotation"), onClick: newQuotation } : null }}
      >
        {(view) =>
          view === "board" ? (
            <QuotationBoardView data={board.data} list={list} />
          ) : (
            <DataTable
              label={t("titles.quotations")}
              list={list}
              rows={shown}
              columns={columns}
              getRowId={(r) => r.id}
              sorting="client"
              rowHref={(r) => SALES_ROUTES.quotation(r.id)}
              rowActions={(r) => [
                { id: "open", label: t("common.open"), href: SALES_ROUTES.quotation(r.id) },
                { id: "preview", label: t("actions.preview"), href: SALES_ROUTES.quotationPreview(r.id) },
              ]}
              hasMore={rows.hasMore}
              loadingMore={rows.isLoadingMore}
              onLoadMore={() => void rows.loadMore()}
              persistKey="sales-quotations"
            />
          )
        }
      </ListPage>
      {creating && access.canWrite && !source.isLoading && <NewQuotationDialog open initialBuyer={customer} onClose={() => setCreating(false)} />}
    </>
  );
}
