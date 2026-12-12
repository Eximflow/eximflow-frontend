"use client";

// SET-18 Inter-company trades: sales order / purchase order pairs between the group's entities.
import { useState } from "react";
import Link from "next/link";
import { useEntities, useIntercompanyLinks } from "@/lib/api/entities/hooks";
import type { IntercompanyLink } from "@/lib/api/entities";
import { formatDate, formatMoney } from "@/lib/format";
import { DataTable, ErrorPanel, type TableColumn } from "@/components/patterns";
import { EmptyState, Select } from "@/components/ui";
import { IconArrowRight } from "@/components/ui/icons";
import { Panel } from "../kit";
import { useEntitiesT } from "./t";

const ALL = "__all__";

export function IntercompanyTab() {
  const { t } = useEntitiesT();
  const entities = useEntities({ includeArchived: false });
  const [entityId, setEntityId] = useState(ALL);
  const q = useIntercompanyLinks(entityId === ALL ? undefined : entityId);
  const columns: TableColumn<IntercompanyLink>[] = [
    {
      id: "trade",
      header: t("intercompany.col.trade"),
      value: (l) => `${l.seller_entity_code} ${l.buyer_entity_code}`,
      width: 260,
      card: "title",
      cell: (l) => (
        <span className="mono inline-flex items-center gap-1.5 text-ink">
          {l.seller_entity_code}
          <IconArrowRight size={12} className="text-ink-4 rtl:-scale-x-100" aria-hidden="true" />
          {l.buyer_entity_code}
        </span>
      ),
    },
    {
      id: "so",
      header: t("intercompany.col.salesOrder"),
      value: (l) => l.sales_order_ref,
      width: 170,
      card: "subtitle",
      cell: (l) => (
        <Link href={`/sales/orders/${l.sales_order_id}`} className="mono text-action hover:underline" aria-label={t("intercompany.openSalesOrder", { ref: l.sales_order_ref })}>
          {l.sales_order_ref}
        </Link>
      ),
    },
    {
      id: "po",
      header: t("intercompany.col.purchaseOrder"),
      value: (l) => l.purchase_order_ref,
      width: 170,
      card: "meta",
      cell: (l) => (
        <Link href={`/purchasing/orders/${l.purchase_order_id}`} className="mono text-action hover:underline" aria-label={t("intercompany.openPurchaseOrder", { ref: l.purchase_order_ref })}>
          {l.purchase_order_ref}
        </Link>
      ),
    },
    { id: "total", header: t("intercompany.col.total"), value: (l) => l.total_amount ?? "", width: 150, align: "end", card: "badge", cell: (l) => (l.total_amount ? <span className="mono">{formatMoney({ amount: l.total_amount, currency: l.currency })}</span> : <span className="text-ink-4">{t("intercompany.noTotal")}</span>) },
    { id: "created", header: t("intercompany.col.created"), value: (l) => l.created_at, width: 130, card: "hidden", cell: (l) => <span className="text-ink-3">{formatDate(l.created_at)}</span> },
  ];
  if (q.query.error) return <ErrorPanel error={q.query.error} onRetry={() => void q.query.refetch()} />;
  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft px-4 py-2.5">
        <Select
          size="sm"
          label={t("intercompany.filter")}
          labelHidden
          value={entityId}
          onChange={setEntityId}
          options={[{ value: ALL, label: t("intercompany.allEntities") }, ...(entities.data?.items ?? []).map((e) => ({ value: e.id, label: e.code }))]}
        />
        <p className="m-0 text-[12.5px] text-ink-4">{t("intercompany.hint")}</p>
      </div>
      <DataTable
        label={t("tabs.intercompany")}
        rows={q.items}
        columns={columns}
        getRowId={(l) => l.id}
        loading={q.query.isPending}
        fill={false}
        hasMore={q.hasMore}
        loadingMore={q.isLoadingMore}
        onLoadMore={() => q.loadMore()}
        empty={
          <EmptyState title={t("intercompany.empty.title")} drawing="doc">
            {t("intercompany.empty.body")}
          </EmptyState>
        }
      />
    </Panel>
  );
}
