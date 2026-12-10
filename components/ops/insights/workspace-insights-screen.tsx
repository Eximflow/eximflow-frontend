"use client";

// OPS-02 Workspace insights (platform console): one workspace's funnel, daily activity and AI meters this month.
/** Counts and amounts only, as the API sends them. The range comes from the list (`?from=&to=`) and can change here. */
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { formatDecimal, formatNumber } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { isApiError } from "@/lib/api/core/errors";
import { useWorkspaceInsights } from "@/lib/api/ops/insights";
import type { OpsInsightsDetail } from "@/lib/api/ops/types";
import { Card, EmptyState, ErrorState, Pill, Skeleton } from "@/components/ui";
import { BarChart, LineChart } from "@/components/ui/chart";
import { ShellIcon } from "@/components/shell/nav-icons";
import { ALERT_TONE, CREDIT_TONE, ToneLabel, RangePicker, formatCredits, formatOpsDate, formatUsd, formatUtcDay, rangeFromParams, type RangeState } from "./shared";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function WorkspaceInsightsScreen({ workspaceId, from, to }: { workspaceId: string; from?: string | null; to?: string | null }) {
  const t = useT("ops");
  const [range, setRange] = useState<RangeState>(() => rangeFromParams(from, to));
  // Workspace ids are UUIDs: anything else is not found (and never sent to the API).
  const validId = UUID.test(workspaceId);
  const q = useWorkspaceInsights(workspaceId, { from: range.from, to: range.to }, { enabled: validId });

  return (
    <div data-screen="OPS-02" className="flex flex-col gap-5">
      <Link href="/ops/insights" className="inline-flex h-11 w-fit items-center gap-1 text-[13px] text-action-hover hover:underline shell:h-auto">
        <ShellIcon name="arrowLeft" size={14} aria-hidden="true" />
        {t("workspace.back")}
      </Link>
      {!validId ? (
        <Card>
          <EmptyState title={t("workspace.notFound")} drawing="search" />
        </Card>
      ) : q.isPending ? (
        <div className="flex flex-col gap-4" aria-busy="true" data-testid="ops-workspace-loading">
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-[260px]" rounded="card" />
        </div>
      ) : q.isError && !q.data ? (
        <Card>
          {isApiError(q.error, "not_found") ? (
            <EmptyState title={t("workspace.notFound")} drawing="search" />
          ) : (
            <ErrorState title={t("workspace.error")} error={q.error} onRetry={() => q.refetch()} />
          )}
        </Card>
      ) : (
        <Detail data={q.data} range={range} onRange={setRange} refetching={q.isFetching} />
      )}
    </div>
  );
}

function Detail({ data, range, onRange, refetching }: { data: OpsInsightsDetail; range: RangeState; onRange: (r: RangeState) => void; refetching: boolean }) {
  const t = useT("ops");
  const w = data.workspace;
  return (
    <>
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="m-0 text-[22px] font-semibold tracking-[-0.015em] text-ink">{w.name}</h1>
          <span className="text-[13px] text-ink-3">{w.country}</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-3">
          <span>{w.plan_code ? t("workspace.plan", { plan: w.plan_code }) : t("workspace.noPlan")}</span>
          <span>{t("workspace.created", { date: formatOpsDate(w.created_at) })}</span>
          <ToneLabel tone={CREDIT_TONE[w.credit_state]}>
            {w.credits_balance !== null ? `${t("insights.credit.balance", { amount: formatCredits(w.credits_balance) })} · ` : ""}
            {t(`insights.credit.state.${w.credit_state}`)}
          </ToneLabel>
          {w.alerts.map((a) => (
            <Pill key={a} tone={ALERT_TONE[a]}>
              {t(`insights.alerts.${a}`)}
            </Pill>
          ))}
        </div>
      </header>

      <RangePicker value={range} onChange={onRange} />

      <div className={cn("grid gap-4 wide:grid-cols-[minmax(260px,1fr)_2fr]", refetching && "opacity-60")}>
        <Card className="p-4">
          <h2 className="m-0 mb-3 text-[14px] font-semibold text-ink">{t("workspace.funnel")}</h2>
          <ol className="m-0 flex list-none flex-col gap-2 p-0" data-testid="ops-funnel">
            {data.funnel.map((s, i) => (
              <li key={s.key} className="flex items-center gap-3 text-[13px]" data-step={s.key}>
                <span
                  aria-hidden="true"
                  className={cn("flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold", s.at ? "bg-ok-tint text-ok-ink" : "bg-subtle text-ink-3")}
                >
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1 text-ink-2">{t(`workspace.step.${s.key}`)}</span>
                <span className={cn("tabular-nums", s.at ? "text-ink" : "text-ink-3")}>{s.at ? formatOpsDate(s.at) : t("workspace.notYet")}</span>
              </li>
            ))}
          </ol>
        </Card>

        <Card className="flex min-w-0 flex-col gap-4 p-4" data-testid="ops-daily">
          <h2 className="m-0 text-[14px] font-semibold text-ink">{t("workspace.daily")}</h2>
          <DailyCharts data={data} />
        </Card>
      </div>

      <Card className="p-4">
        <h2 className="m-0 mb-3 text-[14px] font-semibold text-ink">{t("workspace.meters")}</h2>
        {data.meters_mtd.length === 0 ? (
          <EmptyState title={t("workspace.noMeters")} compact />
        ) : (
          // A scroll box on narrow screens: focusable so keyboard users can scroll it.
          <div className="overflow-x-auto rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action/40" tabIndex={0} role="region" aria-label={t("workspace.meters")}>
            <table className="w-full min-w-[420px] border-collapse text-[13px]" data-testid="ops-meters">
              <thead>
                <tr className="border-b border-hairline text-ink-3">
                  <th scope="col" className="px-2 py-2 text-start font-medium">
                    {t("workspace.meter")}
                  </th>
                  <th scope="col" className="px-2 py-2 text-end font-medium">
                    {t("workspace.quantity")}
                  </th>
                  <th scope="col" className="px-2 py-2 text-end font-medium">
                    {t("workspace.credits")}
                  </th>
                  <th scope="col" className="px-2 py-2 text-end font-medium">
                    {t("workspace.cost")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.meters_mtd.map((m) => (
                  <tr key={m.meter} className="border-b border-hairline" data-meter={m.meter}>
                    <th scope="row" className="px-2 py-2 text-start font-normal text-ink-2">
                      {t(`workspace.meterName.${m.meter}`)}
                    </th>
                    <td className="px-2 py-2 text-end tabular-nums">{formatDecimal(m.quantity)}</td>
                    <td className="px-2 py-2 text-end tabular-nums">{formatCredits(m.credits)}</td>
                    <td className="px-2 py-2 text-end tabular-nums">{formatUsd(m.cost_usd)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" colSpan={3} className="px-2 py-2 text-start font-medium text-ink">
                    {t("workspace.total")}
                  </th>
                  <td className="px-2 py-2 text-end font-medium tabular-nums text-ink">{formatUsd(data.cost_usd_mtd)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

function DailyCharts({ data }: { data: OpsInsightsDetail }) {
  const t = useT("ops");
  const categories = data.days.map((d) => formatUtcDay(d.day));
  return (
    <>
      <LineChart
        title={t("workspace.activity")}
        categories={categories}
        height={200}
        format={(v) => formatNumber(v)}
        series={[
          { key: "active", label: t("workspace.activeMembers"), values: data.days.map((d) => d.active_members) },
          { key: "events", label: t("workspace.aiEvents"), values: data.days.map((d) => d.ai_events) },
        ]}
      />
      <BarChart
        title={t("workspace.creditsPerDay")}
        categories={categories}
        height={180}
        format={(v) => formatCredits(String(v))}
        series={[{ key: "credits", label: t("workspace.creditsUsed"), values: data.days.map((d) => Number(d.credits_used)) }]}
      />
    </>
  );
}
