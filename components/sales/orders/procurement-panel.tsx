"use client";

// SO-07 Procurement on the sales order's Purchasing tab: how much of the order's components purchase orders cover, and the rows behind it.
import Link from "next/link";
import { useMemo, useState } from "react";
import { Pill, Skeleton } from "@/components/ui";
import { DateText, ErrorPanel } from "@/components/patterns";
import { Qty } from "@/components/stock/common";
import { DemandReviewDialog } from "@/components/purchasing/demand-review-dialog";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import type { DemandRow } from "@/lib/api/purchasing/demand";
import { useOpenDemand, useSalesOrderProcurement } from "@/lib/api/purchasing/hooks";
import { formatNumber } from "@/lib/format";
import { useLooseT, usePermSet } from "@/components/products/shared";

const GRID = "grid grid-cols-2 gap-x-4 gap-y-2 md:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,0.7fr))_minmax(0,0.9fr)_minmax(0,1.2fr)] md:items-center";

export function ProcurementPanel({ soId }: { soId: string }) {
  const t = useT("sales");
  const lt = useLooseT("purchasing");
  const { perms } = usePermSet();
  const canWrite = perms.has("trade:write");
  const proc = useSalesOrderProcurement(soId);
  // The order's rows don't name their component; the demand list does (best effort: the SKU of the finished product stands in).
  const names = useOpenDemand({ sales_order_id: soId, include_covered: true, limit: 200 }, { enabled: proc.isSuccess && (proc.data?.rows.length ?? 0) > 0 });
  const componentOf = useMemo(() => {
    const m = new Map<string, { sku: string; name: string }>();
    for (const c of names.items) for (const r of c.rows) m.set(r.id, { sku: c.component_sku, name: c.component_name });
    return m;
  }, [names.items]);
  const [reviewing, setReviewing] = useState<DemandRow | null>(null);

  if (proc.isLoading) return <Skeleton rounded="card" className="m-4 h-24 w-[calc(100%-2rem)]" />;
  if (proc.error) return <ErrorPanel compact error={proc.error} onRetry={() => void proc.refetch()} />;
  const data = proc.data;
  if (!data) return null;
  const pct = data.coverage_pct;
  const ratio = pct === null ? 0 : Math.max(0, Math.min(100, Number(pct)));
  return (
    <div className="flex flex-col gap-3 border-b border-line-soft px-4 py-3 md:px-5" data-testid="procurement-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {pct === null ? (
          <p className="m-0 text-[13px] text-ink-4">{t("procurement.none")}</p>
        ) : (
          <div className="flex min-w-[220px] flex-1 flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink">{t("procurement.coverage", { pct: formatNumber(pct, 1) })}</span>
            <div className="h-1.5 max-w-sm overflow-hidden rounded-full bg-sunken ring-1 ring-inset ring-hairline" role="meter" aria-label={t("procurement.coverageLabel")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={ratio} aria-valuetext={`${formatNumber(pct, 1)}%`}>
              <div className="h-full rounded-full bg-action" style={{ width: `${ratio}%` }} />
            </div>
          </div>
        )}
        <Link href={`/purchasing/demand?sales_order_id=${soId}`} className="text-[13px] text-action hover:underline max-md:flex max-md:min-h-11 max-md:items-center">
          {t("procurement.openDemand")}
        </Link>
      </div>
      {data.rows.length > 0 && (
        <div className="min-w-0">
          <div className={cn(GRID, "max-md:hidden border-b border-line-soft pb-2 text-[11.5px] font-medium uppercase tracking-wide text-ink-4")} aria-hidden="true">
            <span>{t("procurement.component")}</span>
            <span className="text-end">{t("procurement.required")}</span>
            <span className="text-end">{t("procurement.covered")}</span>
            <span className="text-end">{t("procurement.open")}</span>
            <span>{t("procurement.needBy")}</span>
            <span />
          </div>
          <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0" aria-label={t("procurement.rows")}>
            {data.rows.map((r) => {
              const comp = componentOf.get(r.id);
              const num = (label: string, v: string) => (
                <span className="flex flex-col md:items-end">
                  <span className="text-[11.5px] text-ink-4 md:hidden">{label}</span>
                  <Qty value={v} unit={r.unit} muted={Number(v) === 0} />
                </span>
              );
              return (
                <li key={r.id} className={cn(GRID, "py-3")}>
                  <span className="col-span-2 flex min-w-0 flex-col text-[12.5px] md:col-span-1">
                    <span className="mono font-medium text-ink">{comp ? comp.sku : t("procurement.componentFor", { sku: r.product_sku })}</span>
                    <span className="truncate text-ink-4">{comp ? comp.name : t("procurement.line", { n: r.line_no ?? 0 })}</span>
                  </span>
                  {num(t("procurement.required"), r.required_qty)}
                  {num(t("procurement.covered"), r.covered_qty)}
                  {num(t("procurement.open"), r.open_qty)}
                  <span className="flex flex-col text-[12.5px]">
                    <span className="text-[11.5px] text-ink-4 md:hidden">{t("procurement.needBy")}</span>
                    {r.need_by ? <DateText value={r.need_by} /> : <span className="text-ink-4">{t("procurement.noShipDate")}</span>}
                  </span>
                  <span className="col-span-2 flex flex-wrap items-center gap-2 md:col-span-1 md:justify-end">
                    {r.needs_review && <Pill tone="warn">{r.review_reason ? lt(`demand.reason.${r.review_reason}`) : lt("demand.filterReview")}</Pill>}
                    {canWrite && r.needs_review && (
                      <button type="button" onClick={() => setReviewing(r)} className="text-[12.5px] text-action hover:underline max-md:min-h-11">
                        {t("procurement.markReviewed")}
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {reviewing && <DemandReviewDialog row={reviewing} onClose={() => setReviewing(null)} />}
    </div>
  );
}
