"use client";

// GRN-01 Goods receipts (the list the nav's "Goods receipts" opens; the receipt itself is the GRN-01 dialog)
import { useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { DataTable, DateText, ListPage, StatusText, useListState, type FilterField, type TableColumn } from "@/components/patterns";
import { RefChip } from "@/components/ui";
import { useShortcut } from "@/components/shell/shortcuts";
import { useT } from "@/lib/i18n";
import { placeName, type GoodsReceipt, type GoodsReceiptStatus } from "@/lib/api/stock";
import { useGoodsReceipts, useLocationNames } from "@/lib/api/stock/hooks";
import { useLooseT, usePermSet } from "@/components/products/shared";
import { ReceiptDialog } from "./receipt-dialog";

export function GoodsReceiptsScreen() {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const params = useSearchParams();
  const { perms } = usePermSet();
  const canWrite = perms.has("trade:write");
  const [receiving, setReceiving] = useState(params.get("new") === "1");
  const names = useLocationNames();
  const place = useCallback((r: GoodsReceipt) => placeName(r.location_id, r.location_label, names.data) || r.container_number || "", [names.data]);
  // Status and search go to the server; the received-on filter and the sort work on the loaded pages.
  const fields = useMemo<FilterField<GoodsReceipt>[]>(
    () => [
      { id: "status", label: t("grnList.status"), type: "enum", options: ["posted", "reversed"].map((s) => ({ value: s, label: lt(`receipt.${s}`) })), value: (r) => r.status },
      { id: "received_on", label: t("grn.receivedOn"), type: "date", value: (r) => r.received_on },
    ],
    [t, lt],
  );
  const list = useListState<GoodsReceipt>({ page: "goods-receipts", fields, defaults: { sort: [{ id: "received_on", desc: true }] }, sortToQuery: () => ({}) });
  const statusClause = list.clauses.find((c) => c.field === "status" && c.op === "in");
  const receipts = useGoodsReceipts({ status: statusClause?.values as GoodsReceiptStatus[] | undefined, q: list.q.trim().slice(0, 100) || undefined });
  // The server's search covers the receipt number and the delivery reference only.
  const rows = useMemo(() => list.apply(receipts.items, { search: (r) => `${r.ref} ${r.delivery_reference ?? ""}` }), [list, receipts.items]);
  useShortcut(canWrite ? { id: "grn-new", keys: "n", group: "lists", label: t("grnList.new"), run: () => setReceiving(true) } : null);

  const columns = useMemo<TableColumn<GoodsReceipt>[]>(
    () => [
      { id: "ref", header: t("grnList.ref"), kind: "ref", width: 140, hideable: false, value: (r) => r.ref, cell: (r) => <span className="mono text-[13px] font-medium text-ink">{r.ref}</span>, card: "title" },
      { id: "received_on", header: t("grn.receivedOn"), kind: "date", width: 130, value: (r) => r.received_on, cell: (r) => <DateText value={r.received_on} />, card: "meta" },
      { id: "po", header: t("grnList.po"), width: 140, value: (r) => r.purchase_order_ref, cell: (r) => (r.purchase_order_ref ? <RefChip value={r.purchase_order_ref} href={`/purchasing/orders/${r.purchase_order_id}?tab=receipts`} size="sm" /> : <span className="text-ink-5">—</span>), card: "subtitle" },
      { id: "supplier", header: t("list.supplier"), minWidth: 200, value: (r) => r.supplier_name, cell: (r) => r.supplier_name ?? <span className="text-ink-5">—</span>, card: "subtitle" },
      { id: "place", header: t("grnList.place"), width: 200, value: (r) => place(r), cell: (r) => place(r) || <span className="text-ink-5">—</span>, card: "hidden" },
      { id: "status", header: t("grnList.status"), width: 110, value: (r) => r.status, cell: (r) => (
          <span className="flex flex-col">
            <StatusText tone={r.status === "posted" ? "ok" : "neutral"}>{lt(`receipt.${r.status}`)}</StatusText>
            {r.reversal_reason && <span className="text-[12px] text-ink-4">{r.reversal_reason}</span>}
          </span>
        ), card: "badge" },
    ],
    [t, lt, place],
  );

  return (
    <>
      <ListPage
        list={list}
        screen="GRN-01"
        title={t("grnList.title")}
        noun={t("grnList.noun")}
        count={rows.length}
        primaryAction={canWrite ? { label: t("grnList.new"), onClick: () => setReceiving(true), shortcut: "N" } : null}
        archivable={false}
        sortOptions={[{ id: "received_on", label: t("grn.receivedOn") }, { id: "ref", label: t("grnList.ref") }]}
        searchPlaceholder={t("grnList.searchRef")}
        loading={receipts.query.isLoading}
        error={receipts.query.error}
        onRetry={() => void receipts.query.refetch()}
        isEmpty={rows.length === 0}
        empty={{ title: t("grnList.emptyTitle"), body: t("grnList.emptyBody") }}
      >
        <DataTable
          label={t("grnList.title")}
          list={list}
          rows={rows}
          columns={columns}
          getRowId={(r) => r.id}
          sorting="client"
          rowHref={(r) => `/purchasing/orders/${r.purchase_order_id}?tab=receipts`}
          rowMuted={(r) => r.status === "reversed"}
          hasMore={receipts.hasMore}
          loadingMore={receipts.isLoadingMore}
          onLoadMore={() => void receipts.loadMore()}
          persistKey="goods-receipts"
          renderCard={(r) => (
            <span className="flex min-w-0 flex-col gap-1">
              <span className="flex items-center justify-between gap-2">
                <span className="mono text-[12px] font-medium text-ink-3">{r.ref}</span>
                <StatusText tone={r.status === "posted" ? "ok" : "neutral"}>{lt(`receipt.${r.status}`)}</StatusText>
              </span>
              <span className="truncate text-[14px] font-medium text-ink">{r.supplier_name ?? "—"}</span>
              <span className="text-[12.5px] text-ink-3">
                {r.purchase_order_ref} · <DateText value={r.received_on} /> · {place(r) || "—"}
                {r.reversal_reason ? ` · ${r.reversal_reason}` : ""}
              </span>
            </span>
          )}
        />
      </ListPage>
      {receiving && <ReceiptDialog onClose={() => setReceiving(false)} />}
    </>
  );
}
