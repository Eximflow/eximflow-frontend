"use client";

// HOM-04 "Shipment profit" card (#246): its own read (`GET /dashboards/owner/profit`), its own loading and error.
import { isApiError } from "@/lib/api/core/errors";
import { useOwnerProfit } from "@/lib/api/owner-dashboard/hooks";
import type { OwnerProfit, ShipmentProfitRow } from "@/lib/api/owner-dashboard/types";
import { cn } from "@/lib/cn";
import * as D from "@/lib/api/payments/decimal";
import { formatNumber } from "@/lib/format";
import { ErrorPanel, HiddenForRole, NotStated } from "@/components/patterns";
import { Tag } from "@/components/ui";
import { Tile } from "@/components/operations/shared";
import { formatFigureAmount } from "./money-figure";
import { EmptyLine, Fact, RowLink, toneInk } from "./shared";
import { useOwnerPeriod } from "./use-owner-period";
import { useOwnerT, type OwnerT } from "./use-owner-t";

const isNegative = D.isNegative;

/** The server's percentage ("12.6600" on the wire) shown to 2 places like the shipment margin screen, with a "%"; never recomputed. */
function pctText(pct: string): string {
  return `${formatNumber(pct, 2)}%`;
}

/** A margin amount in the base currency; a negative one reads in `block` tone with a minus sign. */
function MarginText({ amount, currency, className }: { amount: string | null; currency: string; className?: string }) {
  if (amount === null) return <NotStated />;
  return <span data-negative={isNegative(amount) ? "" : undefined} className={cn("mono tabular break-words", isNegative(amount) ? toneInk.block : "text-ink", className)}>{formatFigureAmount(amount, currency)}</span>;
}

function PctText({ pct }: { pct: string | null }) {
  if (pct === null) return <NotStated />;
  return <span className={cn("tabular", isNegative(pct) ? toneInk.block : "text-ink-3")}>{pctText(pct)}</span>;
}

function RowList({ title, rows, currency, t, kind }: { title: string; rows: ShipmentProfitRow[]; currency: string; t: OwnerT; kind: "best" | "worst" }) {
  if (rows.length === 0) return null;
  return (
    <div data-profit-list={kind} className="flex min-w-0 flex-col">
      <h3 className="m-0 text-[12.5px] font-medium text-ink-3">{title}</h3>
      <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
        {rows.slice(0, 5).map((r) => (
          <li key={r.shipment_id} data-profit-row={r.ref}>
            <RowLink href={r.href} className="items-start">
              <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-[13.5px] font-medium">
                <span className="break-words">{r.ref}</span>
                {r.provisional && <Tag>{t("profit.provisional")}</Tag>}
              </span>
              <span className="flex min-w-0 flex-col items-end gap-0.5 max-md:items-start">
                <MarginText amount={r.actual_margin} currency={currency} className="text-[13px]" />
                <span className="text-[12.5px]">
                  <PctText pct={r.actual_margin_pct} />
                </span>
              </span>
            </RowLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProfitBody({ d, t }: { d: OwnerProfit; t: OwnerT }) {
  // Without the amounts the backend sends null for both counts: say only how many shipments there are.
  const provisional = d.provisional;
  const excluded = d.excluded ?? 0;
  const empty = d.shipments === 0 && d.best.length === 0 && d.worst.length === 0;
  return (
    <div className="flex flex-col gap-4">
      {empty ? (
        <EmptyLine>{t(`profit.empty.${d.period}`)}</EmptyLine>
      ) : (
        <>
          <div data-profit-totals="" className="flex flex-col gap-3">
            <Fact label={t("profit.margin")}>
              {d.amounts_visible ? <MarginText amount={d.actual_margin} currency={d.currency} className="text-[20px] font-semibold leading-7 tracking-[-0.01em]" /> : <HiddenForRole permission="finance:read" />}
            </Fact>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-1 wide:grid-cols-2">
              <Fact label={t("profit.revenue")}>
                {d.amounts_visible ? d.revenue === null ? <NotStated /> : <span className="mono tabular break-words text-[14px] text-ink">{formatFigureAmount(d.revenue, d.currency)}</span> : <HiddenForRole permission="finance:read" />}
              </Fact>
              <Fact label={t("profit.marginPct")}>{d.amounts_visible ? <PctText pct={d.margin_pct} /> : <HiddenForRole permission="finance:read" />}</Fact>
            </div>
            <p data-profit-counts="" className="m-0 text-[13px] text-ink-3">
              {provisional === null ? t("profit.shipments", { shipments: d.shipments }) : t("profit.counts", { shipments: d.shipments, provisional })}
            </p>
          </div>
          {d.amounts_visible ? (
            <>
              <RowList title={t("profit.best")} rows={d.best} currency={d.currency} t={t} kind="best" />
              <RowList title={t("profit.worst")} rows={d.worst} currency={d.currency} t={t} kind="worst" />
            </>
          ) : (
            <EmptyLine>{t("profit.hiddenList")}</EmptyLine>
          )}
        </>
      )}
      {excluded > 0 && (
        <p data-profit-excluded="" className="m-0 text-[12.5px] text-ink-3">
          {t("profit.excluded", { count: excluded })}
        </p>
      )}
      {d.truncated && (
        <p data-profit-truncated="" className="m-0 text-[12.5px] text-ink-3">
          {t("profit.truncated")}
        </p>
      )}
    </div>
  );
}

/**
 * The owner dashboard's shipment profit for the dashboard's period: revenue, actual margin and margin % in the base
 * currency, the counts, and the five best and five worst shipments (each a link to its money tab). Everything shown is
 * the server's; nothing is added or recomputed. A 403 leaves the card out; other errors stay inside the card.
 */
export function ProfitCard({ className }: { className?: string }) {
  const t = useOwnerT();
  const [period] = useOwnerPeriod();
  const q = useOwnerProfit(period);
  if (q.isError && isApiError(q.error, "forbidden")) return null;
  return (
    <Tile title={t("profit.title")} aside={q.data ? <span className="text-[12.5px] text-ink-3">{q.data.period_label}</span> : undefined} className={className} data-block="profit">
      {q.isError ? (
        <ErrorPanel error={q.error} onRetry={() => void q.refetch()} compact />
      ) : !q.data ? (
        <div role="status" aria-busy="true" aria-label={t("profit.loading")} className="flex flex-col gap-3" data-profit-loading="">
          <span className="skeleton h-7 w-40" />
          <span className="skeleton h-4 w-full" />
          <span className="skeleton h-9 w-full" />
          <span className="skeleton h-9 w-full" />
        </div>
      ) : (
        <ProfitBody d={q.data} t={t} />
      )}
    </Tile>
  );
}
