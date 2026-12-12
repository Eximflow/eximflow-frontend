"use client";

import { isApiError } from "@/lib/api/core/errors";
import { inGrandTotal, type MoneyAtRiskBlock } from "@/lib/api/money-at-risk";
import { useMoneyAtRisk } from "@/lib/api/money-at-risk/hooks";
import { usePermission, usePermissions } from "@/lib/permissions";
import { MoneyFigureText } from "@/components/dashboard/owner/money-figure";
import { Fact } from "@/components/dashboard/owner/shared";
import { Tile } from "@/components/operations/shared";
import { ErrorPanel } from "@/components/patterns";
import { dueText, RiskAmount, SubjectLink } from "./risk-row";
import { useMoneyT } from "./use-money-t";

const TOP = 3;

/**
 * The owner dashboard's "Money at risk" card: the block from the dashboard read (total, recovered, count, link) and
 * the three biggest items from the list (its own query, its own loading and error), when there is something at risk.
 * The server sends no block without `finance:read` (`money_at_risk: null`), so the card is absent then.
 */
export function MoneyAtRiskCard({ block, baseCurrency, className }: { block?: MoneyAtRiskBlock | null; baseCurrency: string; className?: string }) {
  const t = useMoneyT();
  const { ready } = usePermissions();
  const canRead = usePermission("finance:read");
  const some = !!block && block.count > 0;
  const top = useMoneyAtRisk({}, { enabled: ready && canRead && some });
  if (!block) return null;
  // Lines of a kind the grand total leaves out (counted above) are not among the biggest items of the total.
  const counted = top.data ? inGrandTotal(top.data.kinds) : null;
  const items = top.data?.items.filter((l) => !counted || counted.has(l.kind)).slice(0, TOP) ?? [];
  return (
    <Tile title={t("title")} href={block.href} hrefLabel={t("seeAll")} className={className} data-block="money-at-risk">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <Fact label={t("total")}>
            <MoneyFigureText figure={block.total} baseCurrency={baseCurrency} size="lg" empty={t("nothingTitle")} />
          </Fact>
          {block.recovered && block.recovered.amounts.length > 0 && (
            <Fact label={t("recoveredCard")}>
              <div data-recovered="">
                <MoneyFigureText figure={block.recovered} baseCurrency={baseCurrency} />
              </div>
            </Fact>
          )}
          <span data-count="" className="text-[13px] text-ink-3">{t("items", { count: block.count })}</span>
        </div>
        {some && ready && canRead && (
          <div data-top-items="">
            {top.isError ? (
              isApiError(top.error, "forbidden") ? null : <ErrorPanel error={top.error} onRetry={() => void top.refetch()} compact />
            ) : !top.data ? (
              <div role="status" aria-busy="true" aria-label={t("loading")} className="flex flex-col gap-2" data-top-loading="">
                {Array.from({ length: TOP }, (_, i) => (
                  <span key={i} className="skeleton h-9 w-full" />
                ))}
              </div>
            ) : (
              <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
                {items.map((line) => {
                  const due = dueText(t, line);
                  return (
                    <li key={line.key} data-risk-top={line.key} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-1.5">
                      <div className="flex min-w-0 flex-col">
                        <span className="text-[12.5px] text-ink-3">{line.kind_label}</span>
                        <SubjectLink line={line} />
                      </div>
                      <div className="flex min-w-0 flex-col items-end gap-0.5 max-md:items-start">
                        <RiskAmount line={line} baseCurrency={top.data.base_currency} className="items-end max-md:items-start" />
                        {due && <span className="text-[12.5px] text-ink-3">{due}</span>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </Tile>
  );
}
