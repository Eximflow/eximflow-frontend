"use client";

import { isApiError } from "@/lib/api/core/errors";
import type { MoneyAtRiskBlock } from "@/lib/api/money-at-risk";
import { useMoneyAtRisk } from "@/lib/api/money-at-risk/hooks";
import { usePermission, usePermissions } from "@/lib/permissions";
import { MoneyFigureText } from "@/components/dashboard/owner/money-figure";
import { Fact } from "@/components/dashboard/owner/shared";
import { Tile } from "@/components/operations/shared";
import { ErrorPanel, HiddenForRole } from "@/components/patterns";
import { dueText, RiskAmount, SubjectLink } from "./risk-row";
import { useMoneyT } from "./use-money-t";

const TOP = 3;

/**
 * The owner dashboard's "Money at risk" card: the block from the dashboard read (total, recovered, count, link) and,
 * with `finance:read`, the three biggest items from the list (its own query, its own loading and error). Without
 * `finance:read` the amounts are hidden and the list is never asked for.
 */
export function MoneyAtRiskCard({ block, baseCurrency, className }: { block?: MoneyAtRiskBlock | null; baseCurrency: string; className?: string }) {
  const t = useMoneyT();
  const { ready } = usePermissions();
  const canRead = usePermission("finance:read");
  const top = useMoneyAtRisk([], { enabled: ready && canRead && !!block });
  if (!block) return null;
  const items = top.data?.items.slice(0, TOP) ?? [];
  return (
    <Tile title={t("title")} href={block.href} hrefLabel={t("seeAll")} className={className} data-block="money-at-risk">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <Fact label={t("total")}>
            {canRead || !ready ? <MoneyFigureText figure={block.total} baseCurrency={baseCurrency} size="lg" empty={t("nothingTitle")} /> : <HiddenForRole permission="finance:read" />}
          </Fact>
          {block.recovered && (
            <Fact label={t("recoveredCard")}>
              <div data-recovered="">{canRead || !ready ? <MoneyFigureText figure={block.recovered} baseCurrency={baseCurrency} /> : <HiddenForRole permission="finance:read" />}</div>
            </Fact>
          )}
          <span data-count="" className="text-[13px] text-ink-3">{t("items", { count: block.count })}</span>
        </div>
        {ready && canRead && (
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
                {items.map((line) => (
                  <li key={line.key} data-risk-top={line.key} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-1.5">
                    <div className="flex min-w-0 flex-col">
                      <span className="text-[12.5px] text-ink-3">{line.kind_label}</span>
                      <SubjectLink line={line} />
                    </div>
                    <div className="flex min-w-0 flex-col items-end gap-0.5 max-md:items-start">
                      <RiskAmount line={line} baseCurrency={top.data.base_currency} className="items-end max-md:items-start" />
                      <span className="text-[12.5px] text-ink-3">{dueText(t, line)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Tile>
  );
}
