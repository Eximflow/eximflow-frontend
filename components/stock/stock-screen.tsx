"use client";

// STK-01 Stock (opens GRN-01, STK-03 and opening stock)
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { DataTable, ListPage, useListState, type FilterField, type TableColumn } from "@/components/patterns";
import { RefChip, Segmented, unitLabel } from "@/components/ui";
import { useShortcut } from "@/components/shell/shortcuts";
import { useT } from "@/lib/i18n";
import { cmp } from "@/lib/api/products/decimal";
import { placeName, type Lot, type LotStatus, type StockRow } from "@/lib/api/stock";
import { useLocationNames, useLots, useStock, useWarehouses } from "@/lib/api/stock/hooks";
import { useLooseT, usePermSet } from "@/components/products/shared";
import { ExpiryText, LotStatusPill, Qty, qtyText } from "./common";
import { ReceiptDialog } from "./receipt-dialog";
import { AllocateDialog } from "./allocate-dialog";
import { OpeningStockDialog } from "./opening-stock-dialog";

const STATUSES: LotStatus[] = ["available", "on_hold", "reversed"];

export function StockScreen() {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const params = useSearchParams();
  const { perms } = usePermSet();
  const canWrite = perms.has("trade:write");
  const [by, setBy] = useState<"product" | "lot">(params.get("by") === "lot" ? "lot" : "product");
  const [dialog, setDialog] = useState<null | "receive" | "opening" | { allocate: string | null }>(null);
  const warehouses = useWarehouses();
  const names = useLocationNames();

  // By product, only what GET /stock can filter is offered: one warehouse (location_id) and "expiring within N days".
  // By lot, the rest is applied to the loaded lots in the browser.
  const fields = useMemo<FilterField<Lot>[]>(() => {
    const warehouse = (operators?: FilterField<Lot>["operators"]): FilterField<Lot> => ({ id: "warehouse", label: t("stock.warehouse"), type: "enum", options: (warehouses.data ?? []).map((w) => ({ value: w.id, label: w.name })), value: (r) => r.location_id, operators });
    if (by === "product") return [warehouse(["eq"]), { id: "expiry", label: t("stock.expiry"), type: "date", operators: ["next_days"] }];
    return [
      warehouse(),
      { id: "status", label: t("stock.status"), type: "enum", options: STATUSES.map((s) => ({ value: s, label: lt(`lotStatus.${s}`) })), value: (r) => r.status },
      { id: "expiry", label: t("stock.expiry"), type: "date", value: (r) => r.expires_on },
    ];
  }, [t, lt, warehouses.data, by]);
  const list = useListState<Lot>({
    page: "stock",
    fields,
    quickFilters: [
      { id: "expiring", label: t("stock.quickExpiring"), clauses: [{ field: "expiry", op: "next_days", values: ["90"] }] },
      ...(by === "lot"
        ? [
            { id: "on_hold", label: lt("lotStatus.on_hold"), clauses: [{ field: "status", op: "in" as const, values: ["on_hold"] }] },
            { id: "available", label: lt("lotStatus.available"), clauses: [{ field: "status", op: "in" as const, values: ["available"] }] },
          ]
        : []),
    ],
    defaults: { sort: [{ id: "product", desc: false }] },
    sortToQuery: () => ({}),
  });
  // One value of a filter goes to the server (the rest of the filtering runs on the loaded rows).
  const single = (id: string): string | undefined => {
    const c = list.clauses.find((x) => x.field === id && (x.op === "in" || x.op === "eq"));
    return c && c.values.length === 1 ? c.values[0] : undefined;
  };
  const locationId = single("warehouse");
  const status = single("status") as LotStatus | undefined;
  const expiryDays = Number(list.clauses.find((c) => c.field === "expiry" && c.op === "next_days")?.values[0]);

  const searchLots = by === "product" && !!list.q.trim();
  const lots = useLots({ q: list.q.trim() || undefined, location_id: locationId, status: by === "lot" ? status : undefined, include_empty: list.archived, limit: 200 }, { enabled: by === "lot" || searchLots });
  const stock = useStock({ group_by: "product", location_id: locationId, expiring_within_days: Number.isFinite(expiryDays) ? expiryDays : undefined, include_empty: list.archived, limit: 200 }, { enabled: by === "product" });
  const lotRows = useMemo(() => list.apply(lots.items, { search: (r) => `${r.ref} ${r.batch_number ?? ""} ${r.product_sku ?? ""} ${r.product_name ?? ""}` }), [list, lots.items]);
  // Match lot and batch references by product ID. Display /stock balances, never a partial sum of matching lots.
  const productRows = useMemo(() => {
    const needle = list.q.trim().toLowerCase();
    if (!needle) return stock.items;
    const matches = new Set(lots.items.map((l) => l.product_id));
    return stock.items.filter((r) => matches.has(r.product_id) || `${r.product_sku ?? ""} ${r.product_name ?? ""}`.toLowerCase().includes(needle));
  }, [list.q, stock.items, lots.items]);
  const place = (l: Pick<Lot, "location_id" | "location_label">) => placeName(l.location_id, l.location_label, names.data) || "—";
  const active = by === "lot" ? lots : stock;

  useShortcut(canWrite ? { id: "stock-receive", keys: "r", group: "lists", label: t("stock.receive"), run: () => setDialog("receive") } : null);

  const productColumns = useMemo<TableColumn<StockRow>[]>(
    () => [
      { id: "sku", header: t("stock.sku"), kind: "ref", width: 140, hideable: false, value: (r) => r.product_sku, cell: (r) => <RefChip value={r.product_sku ?? ""} href={`/products/${r.product_id}`} size="sm" />, card: "title" },
      { id: "product", header: t("stock.product"), minWidth: 200, value: (r) => r.product_name, card: "subtitle" },
      { id: "on_hand", header: t("stock.onHand"), width: 120, align: "end", value: (r) => r.on_hand, cell: (r) => <Qty value={r.on_hand} unit={r.unit} />, card: "meta" },
      { id: "allocated", header: t("stock.allocated"), width: 110, align: "end", value: (r) => r.allocated, cell: (r) => <Qty value={r.allocated} unit={r.unit} muted={cmp(r.allocated, 0) === 0} />, card: "hidden" },
      { id: "available", header: t("stock.available"), width: 120, align: "end", value: (r) => r.available, cell: (r) => <Qty value={r.available} unit={r.unit} strong />, card: "badge" },
      { id: "lots", header: t("stock.lots"), width: 60, align: "end", value: (r) => r.lots, cell: (r) => <span className="mono tabular text-ink-3">{r.lots}</span>, card: "hidden" },
      { id: "expiry", header: t("stock.earliestExpiry"), width: 160, value: (r) => r.expires_on, cell: (r) => <ExpiryText date={r.expires_on} state={r.expiry_state} />, card: "meta" },
      { id: "blocked", header: t("stock.blocked"), width: 130, align: "end", value: (r) => r.blocked, cell: (r) => (cmp(r.blocked, 0) > 0 ? <span className="text-warn-ink"><Qty value={r.blocked} unit={r.unit} /></span> : <span className="text-ink-5">—</span>), card: "hidden" },
    ],
    [t],
  );

  const lotColumns = useMemo<TableColumn<Lot>[]>(
    () => [
      { id: "lot", header: t("stock.lot"), kind: "ref", width: 150, hideable: false, value: (r) => r.ref, cell: (r) => <RefChip value={r.ref} href={`/stock/lots/${r.id}`} size="sm" />, card: "title" },
      { id: "product", header: t("stock.product"), minWidth: 220, value: (r) => r.product_name, cell: (r) => (<span className="flex min-w-0 flex-col"><span className="truncate">{r.product_name}</span><span className="mono text-[11.5px] text-ink-4">{r.product_sku}</span></span>), card: "subtitle" },
      { id: "warehouse", header: t("stock.warehouse"), width: 170, value: (r) => place(r), card: "hidden" },
      { id: "on_hand", header: t("stock.onHand"), width: 130, align: "end", value: (r) => r.on_hand_qty, cell: (r) => <Qty value={r.on_hand_qty} unit={r.unit} />, card: "meta" },
      { id: "allocated", header: t("stock.allocated"), width: 116, hidden: true, align: "end", value: (r) => r.allocated_qty, cell: (r) => <Qty value={r.allocated_qty} unit={r.unit} muted={cmp(r.allocated_qty, 0) === 0} />, card: "hidden" },
      { id: "available", header: t("stock.available"), width: 130, align: "end", value: (r) => r.available_qty, cell: (r) => <Qty value={r.available_qty} unit={r.unit} strong />, card: "hidden" },
      { id: "mfg", header: t("stock.mfg"), width: 110, hidden: true, value: (r) => r.manufactured_on, cell: (r) => <span className="text-ink-3">{r.manufactured_on ?? "—"}</span>, card: "hidden" },
      { id: "expiry", header: t("stock.expiry"), width: 170, value: (r) => r.expires_on, cell: (r) => <ExpiryText date={r.expires_on} state={r.expiry_state} />, card: "meta" },
      { id: "status", header: t("stock.status"), width: 130, value: (r) => r.status, cell: (r) => <LotStatusPill status={r.status} label={r.status_label} />, card: "badge" },
      {
        id: "receipt", header: t("stock.receipt"), width: 150,
        value: (r) => r.source === "job_work" ? t("jobWork.title") : r.goods_receipt_ref,
        cell: (r) => {
          if (r.source === "job_work" && r.job_work_order_id && r.job_work_receipt_id) {
            return <Link className="text-action underline" href={`/purchasing/job-work/${r.job_work_order_id}#receipt-${r.job_work_receipt_id}`}>{t("jobWork.title")}</Link>;
          }
          return <span className="mono text-[12.5px] text-ink-3">{r.source === "job_work" ? t("jobWork.title") : r.source === "opening" ? t("stock.opening") : r.goods_receipt_ref ?? "—"}</span>;
        },
        card: "meta",
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- place() reads the loaded names
    [t, names.data],
  );

  return (
    <>
      <ListPage
        list={list}
        screen="STK-01"
        title={t("stock.title")}
        noun={by === "lot" ? t("stock.nounLots") : t("stock.nounProducts")}
        count={by === "lot" ? lotRows.length : productRows.length}
        meta={t(by === "lot" ? "stock.metaHold" : "stock.metaBlocked", by === "lot" ? { expiring: lotRows.filter((l) => l.expiry_state === "expiring").length, held: lotRows.filter((l) => l.status === "on_hold").length } : { expiring: productRows.filter((r) => r.expiry_state === "expiring").length, blocked: productRows.filter((r) => cmp(r.blocked, 0) > 0).length })}
        primaryAction={canWrite ? { label: t("stock.receive"), onClick: () => setDialog("receive"), shortcut: "R" } : null}
        moreActions={canWrite ? [{ id: "opening", label: t("stock.opening"), onSelect: () => setDialog("opening") }, { id: "allocate", label: t("stock.allocate"), onSelect: () => setDialog({ allocate: null }) }] : []}
        archivable={false}
        searchPlaceholder={t("stock.search")}
        toolbarExtra={
          <Segmented
            size="sm"
            label={t("stock.view")}
            value={by}
            onChange={setBy}
            items={[
              { key: "product", label: t("stock.byProduct") },
              { key: "lot", label: t("stock.byLot") },
            ]}
          />
        }
        loading={active.query.isLoading || (searchLots && lots.query.isLoading)}
        error={active.query.error ?? (searchLots ? lots.query.error : null)}
        onRetry={() => {
          void active.query.refetch();
          if (searchLots) void lots.query.refetch();
        }}
        isEmpty={by === "lot" ? lotRows.length === 0 : productRows.length === 0}
        empty={{ title: t("stock.emptyTitle"), body: t("stock.emptyBody") }}
      >
        {by === "lot" ? (
          <DataTable
            label={t("stock.byLot")}
            rows={lotRows}
            columns={lotColumns}
            getRowId={(r) => r.id}
            sorting="client"
            list={list}
            rowHref={(r) => `/stock/lots/${r.id}`}
            rowActions={(r) => [
              { id: "open", label: t("stock.openLot"), href: `/stock/lots/${r.id}` },
              ...(canWrite && r.status === "available" ? [{ id: "allocate", label: t("stock.allocate"), onSelect: () => setDialog({ allocate: r.product_id }) }] : []),
            ]}
            persistKey="stock-lots"
            renderCard={(r) => (
              <span className="flex min-w-0 flex-col gap-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="mono text-[12px] font-medium text-ink-3">{r.ref}</span>
                  <LotStatusPill status={r.status} label={r.status_label} />
                </span>
                <span className="truncate text-[14px] font-medium text-ink">{r.product_name}</span>
                <span className="flex items-center justify-between gap-2 text-[12.5px] text-ink-3">
                  <Qty value={r.available_qty} unit={r.unit} strong />
                  <ExpiryText date={r.expires_on} state={r.expiry_state} />
                </span>
              </span>
            )}
          />
        ) : (
          <DataTable
            label={t("stock.byProduct")}
            rows={productRows}
            columns={productColumns}
            getRowId={(r) => r.product_id}
            sorting="client"
            rowHref={(r) => `/stock?by=lot&q=${encodeURIComponent(r.product_sku ?? "")}`}
            rowActions={(r) => [
              { id: "lots", label: t("stock.showLots"), href: `/stock?by=lot&q=${encodeURIComponent(r.product_sku ?? "")}` },
              ...(canWrite && cmp(r.available, 0) > 0 ? [{ id: "allocate", label: t("stock.allocate"), onSelect: () => setDialog({ allocate: r.product_id }) }] : []),
            ]}
            persistKey="stock-products"
            renderCard={(r) => (
              <span className="flex min-w-0 flex-col gap-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="mono text-[12px] font-medium text-ink-3">{r.product_sku}</span>
                  <Qty value={r.available} unit={r.unit} strong />
                </span>
                <span className="truncate text-[14px] font-medium text-ink">{r.product_name}</span>
                <span className="flex items-center justify-between gap-2 text-[12.5px] text-ink-3">
                  <span>{t("stock.cardOnHand", { qty: qtyText(r.on_hand), unit: unitLabel(r.unit), lots: r.lots })}</span>
                  <ExpiryText date={r.expires_on} state={r.expiry_state} />
                </span>
              </span>
            )}
          />
        )}
      </ListPage>
      {dialog === "receive" && <ReceiptDialog onClose={() => setDialog(null)} />}
      {dialog === "opening" && <OpeningStockDialog onClose={() => setDialog(null)} />}
      {dialog && typeof dialog === "object" && <AllocateDialog productId={dialog.allocate} onClose={() => setDialog(null)} />}
    </>
  );
}
