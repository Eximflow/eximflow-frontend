"use client";

// PO-01 Open demand: per component what confirmed sales orders still need (from their bills of materials), net of
// stock and purchase orders, with a suggested quantity; select rows and raise one draft purchase order.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { Button, Checkbox, Pill, ProductPicker, Skeleton } from "@/components/ui";
import { ErrorPanel, ListEmpty } from "@/components/patterns";
import { DateText } from "@/components/patterns";
import { NoAccess } from "@/components/shell/states";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { Qty } from "@/components/stock/common";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import type { DemandComponent, DemandRow } from "@/lib/api/purchasing/demand";
import { isZero } from "@/lib/api/products/decimal";
import { useOpenDemand, useSupplierInfo } from "@/lib/api/purchasing/hooks";
import { useLooseT, usePermSet } from "@/components/products/shared";
import { DemandPoDialog } from "./demand-po-dialog";
import { DemandReviewDialog } from "./demand-review-dialog";

const GRID = "grid grid-cols-2 gap-x-4 gap-y-2 md:grid-cols-[28px_minmax(0,1.2fr)_minmax(0,1fr)_repeat(4,minmax(0,0.7fr))_minmax(0,0.9fr)_auto] md:items-center";

export function DemandScreen() {
  const t = useT("purchasing");
  const params = useSearchParams();
  const salesOrderId = params.get("sales_order_id") ?? "";
  const { perms, ready } = usePermSet();
  const canRead = perms.has("trade:read");
  const canWrite = perms.has("trade:write");
  const [needsReview, setNeedsReview] = useState(false);
  const [includeCovered, setIncludeCovered] = useState(false);
  const [component, setComponent] = useState("");
  const [picked, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [raising, setRaising] = useState(false);
  const [reviewing, setReviewing] = useState<DemandRow | null>(null);

  const demand = useOpenDemand(
    { needs_review: needsReview, include_covered: includeCovered, component_product_id: component || null, sales_order_id: salesOrderId || null },
    { enabled: !ready || canRead },
  );
  const components = demand.items;
  const rowIds = useMemo(() => new Set(components.flatMap((c) => c.rows.map((r) => r.id))), [components]);
  // A refetch can drop rows (covered now): selected rows that are gone are forgotten.
  const selected = useMemo<ReadonlySet<string>>(() => new Set([...picked].filter((id) => rowIds.has(id))), [picked, rowIds]);

  if (ready && !canRead) return <NoAccess permission="trade:read" what={t("demand.title")} />;

  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set([...s].filter((x) => rowIds.has(x)));
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const filterRef = salesOrderId ? components.flatMap((c) => c.rows).find((r) => r.sales_order_id === salesOrderId)?.sales_order_ref : null;

  return (
    <div data-screen="PO-01" className="flex min-w-0 flex-col">
      <PageHeader title={t("demand.title")} meta={t("demand.meta")} />
      <PageBody width="wide" className={cn(selected.size > 0 && "pb-28")}>
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3 max-md:flex-col max-md:items-stretch">
          <ProductPicker label={t("demand.component")} value={component} onChange={setComponent} placeholder={t("demand.componentAny")} className="min-w-[260px]" />
          <Checkbox checked={needsReview} onChange={setNeedsReview} label={t("demand.filterReview")} />
          <Checkbox checked={includeCovered} onChange={setIncludeCovered} label={t("demand.filterCovered")} />
          {salesOrderId && (
            <span className="inline-flex items-center gap-2 text-[13px] text-ink-3">
              {filterRef ? t("demand.onlyOrder", { ref: filterRef }) : t("demand.onlyOneOrder")}
              <Link href="/purchasing/demand" className="text-action hover:underline max-md:flex max-md:min-h-11 max-md:items-center">
                {t("demand.clearOrder")}
              </Link>
            </span>
          )}
        </div>

        {demand.query.isLoading ? (
          <div className="flex flex-col gap-3" aria-busy="true" aria-label={t("demand.loading")}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} rounded="card" className="h-28 w-full" />
            ))}
          </div>
        ) : demand.query.error ? (
          <ErrorPanel error={demand.query.error} onRetry={() => void demand.query.refetch()} />
        ) : components.length === 0 ? (
          <ListEmpty title={t("demand.emptyTitle")} body={t("demand.emptyBody")} />
        ) : (
          <>
            <ul className="m-0 flex list-none flex-col gap-4 p-0" aria-label={t("demand.title")}>
              {components.map((c) => (
                <ComponentCard key={c.component_product_id} c={c} canWrite={canWrite} selected={selected} onToggle={toggle} onReview={setReviewing} />
              ))}
            </ul>
            {demand.hasMore && (
              <div className="flex justify-center">
                <Button variant="secondary" loading={demand.isLoadingMore} onClick={() => void demand.loadMore()}>
                  {t("demand.loadMore")}
                </Button>
              </div>
            )}
          </>
        )}
      </PageBody>

      {canWrite && selected.size > 0 && (
        <div role="region" aria-label={t("demand.selectionBar")} className="fixed inset-x-0 bottom-0 z-20 flex flex-wrap items-center justify-between gap-2 border-t border-hairline bg-panel/95 px-4 py-3 shadow-raise backdrop-blur max-md:bottom-[calc(64px+env(safe-area-inset-bottom))] md:left-auto md:inset-x-auto md:bottom-4 md:right-6 md:rounded-card md:border">
          <span className="text-[13px] text-ink-2">{t("demand.selected", { count: selected.size })}</span>
          <span className="flex items-center gap-2">
            <Button variant="ghost" className="max-md:min-h-11" onClick={() => setSelected(new Set())}>
              {t("demand.clearSelection")}
            </Button>
            <Button variant="primary" className="max-md:min-h-11" onClick={() => setRaising(true)}>
              {t("demand.raise")}
            </Button>
          </span>
        </div>
      )}
      {raising && (
        <DemandPoDialog
          components={components}
          selected={selected}
          onClose={() => setRaising(false)}
          onRaised={() => {
            setSelected(new Set());
            setRaising(false);
          }}
        />
      )}
      {reviewing && <DemandReviewDialog row={reviewing} onClose={() => setReviewing(null)} />}
    </div>
  );
}

function ComponentCard({ c, canWrite, selected, onToggle, onReview }: { c: DemandComponent; canWrite: boolean; selected: ReadonlySet<string>; onToggle: (id: string, on: boolean) => void; onReview: (r: DemandRow) => void }) {
  const t = useT("purchasing");
  const supplier = useSupplierInfo(c.preferred_supplier_id);
  const stat = (label: string, node: ReactNode, strong = false) => (
    <span className="flex items-baseline gap-1.5 text-[12.5px]">
      <span className="text-ink-4">{label}</span>
      <span className={cn(strong && "font-semibold text-ink")}>{node}</span>
    </span>
  );
  return (
    <li className="min-w-0 rounded-card border border-hairline bg-panel">
      <header className="flex flex-col gap-2 border-b border-line-soft px-4 py-3 md:px-5">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="mono text-[13.5px] font-semibold text-ink">{c.component_sku}</span>
          <span className="text-[13.5px] text-ink-2">{c.component_name}</span>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          {stat(t("demand.open"), <Qty value={c.open_qty} unit={c.unit} />)}
          {stat(t("demand.available"), <Qty value={c.available} unit={c.unit} />)}
          {stat(t("demand.onOrder"), <Qty value={c.on_order} unit={c.unit} />)}
          {stat(t("demand.suggested"), <Qty value={c.suggested_qty} unit={c.unit} strong />, true)}
          {c.preferred_supplier_id && (supplier.isLoading || supplier.data) && stat(t("demand.preferredSupplier"), supplier.data ? supplier.data.name : <Skeleton className="inline-block h-3 w-24" />)}
        </div>
      </header>
      <div className="px-4 py-2 md:px-5">
        <div className={cn(GRID, "max-md:hidden border-b border-line-soft pb-2 text-[11.5px] font-medium uppercase tracking-wide text-ink-4")} aria-hidden="true">
          <span />
          <span>{t("demand.order")}</span>
          <span>{t("demand.product")}</span>
          <span className="text-end">{t("demand.required")}</span>
          <span className="text-end">{t("demand.covered")}</span>
          <span className="text-end">{t("demand.openRow")}</span>
          <span className="text-end">{t("demand.suggestedRow")}</span>
          <span>{t("demand.needBy")}</span>
          <span />
        </div>
        <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
          {c.rows.map((r) => (
            <RowItem key={r.id} r={r} canWrite={canWrite} on={selected.has(r.id)} onToggle={onToggle} onReview={onReview} />
          ))}
        </ul>
      </div>
    </li>
  );
}

function RowItem({ r, canWrite, on, onToggle, onReview }: { r: DemandRow; canWrite: boolean; on: boolean; onToggle: (id: string, on: boolean) => void; onReview: (r: DemandRow) => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const covered = isZero(r.open_qty);
  const lab = (text: string) => <span className="text-[11.5px] text-ink-4 md:hidden">{text}</span>;
  const num = (label: string, v: string, strong = false) => (
    <span className="flex flex-col md:items-end">
      {lab(label)}
      <Qty value={v} unit={r.unit} strong={strong} muted={isZero(v)} />
    </span>
  );
  return (
    <li className={cn(GRID, "py-3")} data-row={r.sales_order_ref}>
      <span className="col-span-2 flex items-center gap-2 md:col-span-1">
        {canWrite && <Checkbox checked={on} disabled={covered} onChange={(v) => onToggle(r.id, v)} ariaLabel={t("demand.selectRow", { order: r.sales_order_ref })} />}
      </span>
      <span className="col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1 md:col-span-1">
        <Link href={`/sales/orders/${r.sales_order_id}`} className="mono text-[13px] font-medium text-ink hover:text-action max-md:flex max-md:min-h-11 max-md:items-center">
          {r.sales_order_ref}
        </Link>
        {r.needs_review && <Pill tone="warn">{r.review_reason ? lt(`demand.reason.${r.review_reason}`) : t("demand.filterReview")}</Pill>}
      </span>
      <span className="col-span-2 flex flex-col text-[12.5px] md:col-span-1">
        <span className="mono text-ink-2">{r.product_sku}</span>
        <span className="text-ink-4">{t("demand.bomRevision", { revision: r.bom_revision })}</span>
      </span>
      {num(t("demand.required"), r.required_qty)}
      {num(t("demand.covered"), r.covered_qty)}
      {num(t("demand.openRow"), r.open_qty, true)}
      {num(t("demand.suggestedRow"), r.suggested_qty)}
      <span className="flex flex-col text-[12.5px]">
        {lab(t("demand.needBy"))}
        {r.need_by ? <DateText value={r.need_by} /> : <span className="text-ink-4">{t("demand.noShipDate")}</span>}
      </span>
      <span className="col-span-2 flex justify-end md:col-span-1">
        {canWrite && r.needs_review && (
          <Button size="sm" variant="secondary" className="max-md:min-h-11" onClick={() => onReview(r)}>
            {t("demand.markReviewed")}
          </Button>
        )}
      </span>
    </li>
  );
}
