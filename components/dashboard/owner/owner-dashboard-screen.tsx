"use client";

// HOM-04 Owner dashboard: one read of GET /dashboards/owner, shown block by block.
import { isApiError } from "@/lib/api/core/errors";
import { useOwnerDashboard } from "@/lib/api/owner-dashboard/hooks";
import { PERIODS } from "@/lib/api/owner-dashboard/types";
import { ErrorPanel, NoAccess } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { Segmented } from "@/components/ui";
import { TileSkeleton } from "@/components/operations/shared";
import { MoneyAtRiskCard } from "@/components/money-at-risk/money-at-risk-card";
import { GovernmentOwedCard } from "@/components/money-at-risk/government/government-owed-card"; // #354
import { TopAlertsCard } from "@/components/alerts/top-alerts-card";
import { AlertsCard, ApprovalsCard, AtRiskCard, CashCard, OrderBookCard, OverdueCard, ProceedsCard, RatesFooter } from "./existing-blocks";
import { AttentionRow, IncentivesCard, PipelineCard, TopBuyersCard, TurnoverCard } from "./new-blocks";
import { ProfitCard } from "./profit-card";
import { useOwnerPeriod } from "./use-owner-period";
import { useOwnerT } from "./use-owner-t";

function Skeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="flex flex-col gap-3.5">
      <TileSkeleton lines={1} className="h-[72px]" />
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 wide:grid-cols-3">
        <TileSkeleton className="h-[200px]" />
        <TileSkeleton className="h-[200px]" />
        <TileSkeleton className="h-[200px]" />
      </div>
      <TileSkeleton className="h-[160px]" lines={4} />
    </div>
  );
}

export function OwnerDashboardScreen() {
  const t = useOwnerT();
  const [period, setPeriod] = useOwnerPeriod();
  const q = useOwnerDashboard(period);
  const data = q.data;

  return (
    <div data-screen="HOM-04" className="flex min-w-0 flex-col">
      <PageHeader
        title={t("title")}
        actions={<Segmented label={t("period.label")} value={period} onChange={setPeriod} items={PERIODS.map((p) => ({ key: p, label: t(`period.${p}`) }))} />}
      />
      <PageBody className="gap-4 md:gap-5">
        {q.isError ? (
          isApiError(q.error, "forbidden") ? (
            <div className="flex flex-col items-center gap-2 pb-10">
              <NoAccess permission={null} compact />
              <p className="m-0 max-w-sm text-center text-[13px] text-ink-3">{t("errors.needs", { first: "finance:read", second: "trade:read" })}</p>
            </div>
          ) : (
            <ErrorPanel error={q.error} onRetry={() => void q.refetch()} />
          )
        ) : !data ? (
          <Skeleton label={t("loading")} />
        ) : (
          <>
            <AttentionRow attention={data.attention} />
            {/* slot:top-alerts #244 */}
            <TopAlertsCard />
            {/* slot:money-at-risk #237 */}
            <MoneyAtRiskCard block={data.money_at_risk} baseCurrency={data.base_currency} />
            {/* slot:owed-by-government #354 */}
            <GovernmentOwedCard block={data.owed_by_government} baseCurrency={data.base_currency} />
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 wide:grid-cols-3">
              <TurnoverCard turnover={data.turnover} period={period} periodLabel={data.cash.period_label} baseCurrency={data.base_currency} />
              {/* slot:profit #246 */}
              <ProfitCard />
              <TopBuyersCard buyers={data.top_buyers} baseCurrency={data.base_currency} />
              <IncentivesCard block={data.incentives_pending} baseCurrency={data.base_currency} />
            </div>
            <PipelineCard stages={data.pipeline} />
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 wide:grid-cols-3">
              <OrderBookCard d={data} />
              <CashCard d={data} />
              <OverdueCard d={data} />
              <ProceedsCard d={data} />
              <AtRiskCard d={data} />
              <ApprovalsCard d={data} />
              <AlertsCard d={data} className="md:col-span-2 wide:col-span-3" />
            </div>
            <RatesFooter d={data} />
          </>
        )}
      </PageBody>
    </div>
  );
}
