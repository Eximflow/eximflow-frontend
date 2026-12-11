"use client";

// RET-01 Returns — goods a buyer sent back or rejected, with where each one stands. Returns are opened from a shipment.
import { useMemo } from "react";
import { DataTable, DateText, ListPage, StatusText, useListState, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { MoneyText } from "@/components/ui";
import { RETURN_STATUSES, returnTone, useReturns, type TradeReturn } from "@/lib/api/returns";
import { useReturnsT } from "./i18n";

/** The backend's saved-view pages (`ViewPage`) don't list returns yet: no saved views or remembered layout until it does. */
const LIST_PAGE = "returns";

export function ReturnsScreen() {
  const t = useReturnsT();
  useBreadcrumb(t("returns.title"));
  const q = useReturns();

  const fields = useMemo<FilterField<TradeReturn>[]>(() => {
    const buyers = [...new Map(q.items.map((r) => [r.buyer_id, r.buyer_name ?? r.buyer_id])).entries()];
    const shipments = [...new Map(q.items.map((r) => [r.shipment_id, r.shipment_ref ?? r.shipment_id])).entries()];
    return [
      { id: "status", label: t("returns.cols.status"), type: "enum", options: RETURN_STATUSES.map((s) => ({ value: s, label: t(`returns.status.${s}`), tone: returnTone(s) })), value: (r) => r.status },
      { id: "buyer", label: t("returns.cols.buyer"), type: "enum", options: buyers.map(([value, label]) => ({ value, label })), value: (r) => r.buyer_id },
      { id: "shipment", label: t("returns.cols.shipment"), type: "enum", options: shipments.map(([value, label]) => ({ value, label })), value: (r) => r.shipment_id },
    ];
  }, [t, q.items]);
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "open", label: t("returns.quick.open"), clauses: [{ field: "status", op: "in", values: ["open", "agreed", "in_transit", "received"] }] },
      { id: "coming", label: t("returns.quick.coming"), clauses: [{ field: "status", op: "in", values: ["agreed", "in_transit"] }] },
    ],
    [t],
  );
  const list = useListState<TradeReturn>({ page: LIST_PAGE, fields, quickFilters: quick, defaults: { sort: [{ id: "created_at", desc: true }] } });
  const rows = useMemo(() => list.apply(q.items, { search: (r) => [r.ref, r.buyer_name, r.shipment_ref, r.credit_note_number].filter(Boolean).join(" ") }), [list, q.items]);

  const columns = useMemo<TableColumn<TradeReturn>[]>(
    () => [
      { id: "ref", header: t("returns.cols.ref"), kind: "ref", width: 150, hideable: false, value: (r) => r.ref, cell: (r) => <span className="mono text-[12.5px] font-medium">{r.ref}</span>, card: "title" },
      { id: "buyer", header: t("returns.cols.buyer"), width: 220, value: (r) => r.buyer_name ?? "", card: "subtitle" },
      { id: "shipment", header: t("returns.cols.shipment"), width: 130, value: (r) => r.shipment_ref ?? "", cell: (r) => <span className="mono text-[12.5px]">{r.shipment_ref ?? "—"}</span>, card: "meta" },
      { id: "resolution", header: t("returns.cols.resolution"), width: 190, value: (r) => r.resolution, cell: (r) => t(`returns.resolution.${r.resolution}`), card: "meta" },
      {
        id: "value",
        header: t("returns.cols.value"),
        kind: "money",
        width: 130,
        value: (r) => r.totals.value ?? "",
        cell: (r) => (r.totals.value && r.totals.currency ? <MoneyText amount={r.totals.value} currency={r.totals.currency} /> : <span className="text-ink-5">—</span>),
        card: "meta",
      },
      { id: "created_at", header: t("returns.cols.created"), kind: "date", width: 120, value: (r) => r.created_at, cell: (r) => <DateText value={r.created_at} />, card: "hidden" },
      { id: "status", header: t("returns.cols.status"), kind: "status", width: 130, value: (r) => r.status, cell: (r) => <StatusText tone={returnTone(r.status)}>{t(`returns.status.${r.status}`)}</StatusText>, card: "badge" },
    ],
    [t],
  );

  return (
    <ListPage
      list={list}
      screen="RET-01"
      title={t("returns.title")}
      noun={t("returns.noun")}
      count={rows.length}
      archivable={false}
      savedViews={false}
      rememberView={false}
      sortOptions={[{ id: "created_at", label: t("returns.cols.created") }]}
      loading={q.query.isLoading}
      error={q.query.error}
      onRetry={() => q.query.refetch()}
      isEmpty={rows.length === 0}
      empty={{ title: t("returns.emptyTitle"), body: t("returns.emptyBody"), primary: { label: t("returns.emptyAction"), href: "/shipments" } }}
    >
      <DataTable
        label={t("returns.title")}
        list={list}
        rows={rows}
        columns={columns}
        getRowId={(r) => r.id}
        sorting="client"
        rowHref={(r) => `/returns/${r.id}`}
        hasMore={q.hasMore}
        loadingMore={q.isLoadingMore}
        onLoadMore={q.loadMore}
        persistKey="returns"
      />
    </ListPage>
  );
}
