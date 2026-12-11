"use client";

// RET-01 Returns — goods a buyer sent back or rejected, with where each one stands. Returns are opened from a shipment.
import { useMemo } from "react";
import { clausesToQuery, DataTable, DateText, ListPage, StatusText, useListState, type FilterField, type FilterOption, type QuickFilter, type TableColumn } from "@/components/patterns";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { MoneyText } from "@/components/ui";
import { callOp } from "@/lib/api/core/ops";
import { RETURN_STATUSES, returnTone, useReturns, type ReturnQuery, type TradeReturn } from "@/lib/api/returns";
import { searchCustomers } from "@/lib/api/sales/directory";
import { useReturnsT } from "./i18n";

/** The backend's saved-view pages (`ViewPage`) don't list returns yet: no saved views or remembered layout until it does. */
const LIST_PAGE = "returns";

const loadBuyers = async (q: string): Promise<FilterOption[]> => (await searchCustomers(q)).map((c) => ({ value: c.id, label: c.name, hint: c.country }));
/** Shipments goods can come back from: the exports. */
const loadShipments = async (q: string): Promise<FilterOption[]> => {
  const page = await callOp("list_shipments", { query: { q: q.trim() || null, trade_direction: "export", limit: 20 } });
  return page.items.map((s) => ({ value: s.id, label: s.ref, hint: s.customer_name ?? undefined }));
};

/** `list_returns` takes one status, one buyer and one shipment: those go to the server, the rest (several statuses) is applied to the loaded rows. */
function serverQuery(params: Record<string, unknown>): ReturnQuery {
  const one = (v: unknown): string | undefined => (Array.isArray(v) ? (v.length === 1 ? String(v[0]) : undefined) : typeof v === "string" ? v : undefined);
  return { status: one(params.status) as ReturnQuery["status"], buyer_id: one(params.buyer_id), shipment_id: one(params.shipment_id) };
}

export function ReturnsScreen() {
  const t = useReturnsT();
  useBreadcrumb(t("returns.title"));

  const fields = useMemo<FilterField<TradeReturn>[]>(
    () => [
      { id: "status", label: t("returns.cols.status"), type: "enum", param: "status", options: RETURN_STATUSES.map((s) => ({ value: s, label: t(`returns.status.${s}`), tone: returnTone(s) })), value: (r) => r.status },
      { id: "buyer", label: t("returns.cols.buyer"), type: "ref", param: "buyer_id", loadOptions: loadBuyers, value: (r) => r.buyer_id },
      { id: "shipment", label: t("returns.cols.shipment"), type: "ref", param: "shipment_id", loadOptions: loadShipments, value: (r) => r.shipment_id },
    ],
    [t],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "open", label: t("returns.quick.open"), clauses: [{ field: "status", op: "in", values: ["open", "agreed", "in_transit", "received"] }] },
      { id: "coming", label: t("returns.quick.coming"), clauses: [{ field: "status", op: "in", values: ["agreed", "in_transit"] }] },
    ],
    [t],
  );
  const list = useListState<TradeReturn>({ page: LIST_PAGE, fields, quickFilters: quick, defaults: { sort: [{ id: "created_at", desc: true }] } });
  const sq = serverQuery(clausesToQuery(list.clauses, fields));
  const q = useReturns(sq);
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
