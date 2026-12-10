"use client";

// OPS-01 Insights (platform console): totals, alert filter and every workspace's activity, funnel, credits and cost.
/**
 * Counts and amounts only: the API sends no customer content and this screen adds no lookups. Sorting is the
 * server's (`sort`/`order`); the alert filter and range are query parameters too. "Refresh now" is for the
 * `operator` role (reviewers read). Below 900 px the table becomes a card list.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { formatDateTime, formatNumber } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useInsights, useRefreshInsights } from "@/lib/api/ops/insights";
import { INSIGHT_ALERTS, type InsightAlert, type InsightsOrder, type InsightsSort, type OpsInsightsList, type OpsInsightsRow } from "@/lib/api/ops/types";
import { Button, Card, EmptyState, ErrorState, Pill, Skeleton, useToast } from "@/components/ui";
import { Sparkline } from "@/components/ui/chart";
import { useOperator } from "../operator-gate";
import { ALERT_TONE, CREDIT_TONE, ToneLabel, RangePicker, browserTimeZone, formatCredits, formatOpsDate, formatUsd, formatUtcDay, presetRange, type RangeState } from "./shared";

export function detailHref(row: Pick<OpsInsightsRow, "workspace_id">, range: { from: string; to: string }): string {
  return `/ops/insights/${row.workspace_id}?from=${range.from}&to=${range.to}`;
}

export function InsightsScreen() {
  const t = useT("ops");
  const me = useOperator();
  const toast = useToast();
  const [range, setRange] = useState<RangeState>(() => presetRange("30"));
  const [sort, setSort] = useState<{ by: InsightsSort; order: InsightsOrder }>({ by: "last_active", order: "desc" });
  const [alert, setAlert] = useState<InsightAlert | null>(null);
  const query = { from: range.from, to: range.to, sort: sort.by, order: sort.order, ...(alert ? { alert } : {}) };
  const list = useInsights(query);
  const refresh = useRefreshInsights();

  const onSort = (by: InsightsSort) => setSort((s) => (s.by === by ? { by, order: s.order === "desc" ? "asc" : "desc" } : { by, order: by === "name" ? "asc" : "desc" }));

  return (
    <div data-screen="OPS-01" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 text-[22px] font-semibold tracking-[-0.015em] text-ink">{t("insights.title")}</h1>
          <p className="m-0 mt-1 text-[13.5px] text-ink-3">{t("insights.intro")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[12.5px] text-ink-3" data-testid="ops-as-of">
            {list.data?.as_of ? t("insights.asOf", { time: formatDateTime(list.data.as_of, { timeZone: browserTimeZone(), zone: true }) }) : list.data ? t("insights.notComputed") : null}
          </span>
          {me.role === "operator" && (
            <Button
              loading={refresh.isPending}
              onClick={() =>
                refresh.mutate(undefined, {
                  onSuccess: () => toast(t("insights.refreshed"), { tone: "ok" }),
                  onError: (err) => toast(t("insights.refreshFailed"), { tone: "block", description: err instanceof Error ? err.message : undefined }),
                })
              }
            >
              {t("insights.refresh")}
            </Button>
          )}
        </div>
      </div>

      <RangePicker value={range} onChange={setRange} />

      {list.isPending ? (
        <InsightsSkeleton />
      ) : list.isError && !list.data ? (
        <Card>
          <ErrorState title={t("insights.error")} error={list.error} onRetry={() => list.refetch()} />
        </Card>
      ) : list.data.as_of === null && list.data.items.length === 0 && !alert ? (
        <Card>
          <EmptyState title={t("insights.empty")} drawing="chart" />
        </Card>
      ) : (
        <>
          <Totals data={list.data} />
          <AlertFilter value={alert} onChange={setAlert} />
          {list.isError ? <ErrorState title={t("insights.error")} error={list.error} onRetry={() => list.refetch()} /> : null}
          {list.data.items.length === 0 ? (
            <Card>
              <EmptyState title={t("insights.emptyFilter")} compact />
            </Card>
          ) : (
            <WorkspaceTable rows={list.data.items} range={range} sort={sort} onSort={onSort} refetching={list.isFetching} />
          )}
        </>
      )}
    </div>
  );
}

function InsightsSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" data-testid="ops-insights-loading">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 wide:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-[86px]" rounded="card" />
        ))}
      </div>
      <Skeleton className="h-[320px]" rounded="card" />
    </div>
  );
}

function Totals({ data }: { data: OpsInsightsList }) {
  const t = useT("ops");
  const weeks = data.totals.signups_by_week;
  const signups = weeks.reduce((s, w) => s + w.count, 0);
  const tiles: { key: string; label: string; value: string; extra?: React.ReactNode }[] = [
    { key: "workspaces", label: t("insights.totals.workspaces"), value: formatNumber(data.totals.workspaces) },
    { key: "active", label: t("insights.totals.active7d"), value: formatNumber(data.totals.active_7d) },
    {
      key: "signups",
      label: t("insights.totals.signups"),
      value: formatNumber(signups),
      extra:
        weeks.length > 1 ? (
          <Sparkline data={weeks.map((w) => w.count)} label={`${t("insights.totals.signupsByWeek")} (${weeks.map((w) => formatUtcDay(w.week)).join(", ")})`} format={(v) => formatNumber(v)} />
        ) : null,
    },
    { key: "credits", label: t("insights.totals.creditsUsed"), value: formatCredits(data.totals.credits_used_range) },
    { key: "cost", label: t("insights.totals.aiCost"), value: formatUsd(data.totals.cost_usd_range) },
  ];
  return (
    <section aria-label={t("insights.totals.label")} className="grid grid-cols-2 gap-3 sm:grid-cols-3 wide:grid-cols-5" data-testid="ops-totals">
      {tiles.map((x) => (
        <Card key={x.key} className="flex min-w-0 flex-col gap-1 px-4 py-3" data-total={x.key}>
          <span className="truncate text-[12.5px] text-ink-3">{x.label}</span>
          <div className="flex items-end justify-between gap-2">
            <span className="text-[20px] font-semibold tabular-nums text-ink">{x.value}</span>
            {x.extra}
          </div>
        </Card>
      ))}
    </section>
  );
}

function AlertFilter({ value, onChange }: { value: InsightAlert | null; onChange: (a: InsightAlert | null) => void }) {
  const t = useT("ops");
  const chips: { key: InsightAlert | null; label: string }[] = [{ key: null, label: t("insights.alerts.all") }, ...INSIGHT_ALERTS.map((a) => ({ key: a, label: t(`insights.alerts.${a}`) }))];
  return (
    <div role="group" aria-label={t("insights.alerts.label")} className="flex flex-wrap gap-2">
      {chips.map((c) => {
        const on = value === c.key;
        return (
          <button
            key={c.key ?? "all"}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(c.key)}
            className={cn(
              "press inline-flex h-8 items-center rounded-full border px-3 text-[12.5px] font-medium touch:h-11",
              on ? "border-ink bg-ink text-on-ink" : "border-control bg-panel text-ink-2 hover:bg-subtle hover:text-ink",
            )}
          >
            {c.label}
          </button>
        );
      })}
    </div>
  );
}

function FunnelPips({ n }: { n: number }) {
  const t = useT("ops");
  return (
    <span className="inline-flex items-center gap-2" role="img" aria-label={t("insights.table.funnelValue", { n })}>
      <span className="flex gap-0.5" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className={cn("h-3.5 w-[5px] rounded-sm", i < n ? "bg-ok" : "bg-line")} />
        ))}
      </span>
      <span className="text-[12px] tabular-nums text-ink-3" aria-hidden="true">
        {t("insights.table.funnelValue", { n })}
      </span>
    </span>
  );
}

function Credits({ row }: { row: OpsInsightsRow }) {
  const t = useT("ops");
  return (
    <span className="flex flex-col items-end gap-0.5">
      {row.credits_balance !== null && <span className="tabular-nums text-ink">{t("insights.credit.balance", { amount: formatCredits(row.credits_balance) })}</span>}
      <ToneLabel tone={CREDIT_TONE[row.credit_state]}>{t(`insights.credit.state.${row.credit_state}`)}</ToneLabel>
    </span>
  );
}

function Alerts({ row }: { row: OpsInsightsRow }) {
  const t = useT("ops");
  if (!row.alerts.length) return <span className="text-ink-3">{t("insights.table.noAlerts")}</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {row.alerts.map((a) => (
        <Pill key={a} tone={ALERT_TONE[a]}>
          {t(`insights.alerts.${a}`)}
        </Pill>
      ))}
    </span>
  );
}

type Col = { id: string; header: string; sort?: InsightsSort; align?: "end"; cell: (r: OpsInsightsRow) => React.ReactNode };

function WorkspaceTable({
  rows,
  range,
  sort,
  onSort,
  refetching,
}: {
  rows: OpsInsightsRow[];
  range: RangeState;
  sort: { by: InsightsSort; order: InsightsOrder };
  onSort: (by: InsightsSort) => void;
  refetching: boolean;
}) {
  const t = useT("ops");
  const router = useRouter();
  const lastActive = (r: OpsInsightsRow) => (r.last_active_at ? formatOpsDate(r.last_active_at) : t("insights.table.never"));
  const members = (r: OpsInsightsRow) => t("insights.table.membersValue", { active: r.active_members_7d, total: r.members });
  const cols: Col[] = [
    {
      id: "workspace",
      header: t("insights.table.workspace"),
      sort: "name",
      cell: (r) => (
        <span className="flex min-w-0 flex-col">
          <Link href={detailHref(r, range)} className="truncate font-medium text-ink hover:text-action" aria-label={t("insights.table.open", { name: r.name })}>
            {r.name}
          </Link>
          <span className="text-[12px] text-ink-3">{r.country}</span>
        </span>
      ),
    },
    { id: "created", header: t("insights.table.created"), sort: "created", cell: (r) => formatOpsDate(r.created_at) },
    { id: "members", header: t("insights.table.members"), cell: members },
    { id: "lastActive", header: t("insights.table.lastActive"), sort: "last_active", cell: lastActive },
    { id: "funnel", header: t("insights.table.funnel"), cell: (r) => <FunnelPips n={r.funnel_reached} /> },
    { id: "credits", header: t("insights.table.credits"), align: "end", cell: (r) => <Credits row={r} /> },
    { id: "used", header: t("insights.table.used"), sort: "credits_used", align: "end", cell: (r) => <span className="tabular-nums">{formatCredits(r.credits_used_range)}</span> },
    { id: "cost", header: t("insights.table.cost"), sort: "cost", align: "end", cell: (r) => <span className="tabular-nums">{formatUsd(r.cost_usd_range)}</span> },
    { id: "alerts", header: t("insights.table.alerts"), cell: (r) => <Alerts row={r} /> },
  ];

  return (
    <div className={cn("transition-opacity", refetching && "opacity-60")}>
      <Card className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action/40 max-shell:hidden" tabIndex={0} aria-label={t("insights.table.label")}>
        <table className="w-full border-collapse text-[13px]" aria-label={t("insights.table.label")}>
          <thead>
            <tr className="border-b border-hairline bg-subtle">
              {cols.map((c) => {
                const active = c.sort && sort.by === c.sort;
                return (
                  <th
                    key={c.id}
                    scope="col"
                    aria-sort={active ? (sort.order === "asc" ? "ascending" : "descending") : undefined}
                    className={cn("whitespace-nowrap px-3 py-2 font-medium text-ink-3", c.align === "end" ? "text-end" : "text-start")}
                  >
                    {c.sort ? (
                      <button type="button" onClick={() => onSort(c.sort!)} className={cn("inline-flex items-center gap-1 hover:text-ink", active && "text-ink")} aria-label={t("insights.table.sortBy", { column: c.header })}>
                        {c.header}
                        {active && <span aria-hidden="true">{sort.order === "asc" ? "↑" : "↓"}</span>}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.workspace_id}
                data-workspace={r.workspace_id}
                onClick={(e) => {
                  if (!(e.target as HTMLElement).closest("a,button")) router.push(detailHref(r, range));
                }}
                className="cursor-pointer border-b border-hairline last:border-b-0 hover:bg-subtle"
              >
                {cols.map((c) => (
                  <td key={c.id} className={cn("px-3 py-2.5 align-middle text-ink-2", c.align === "end" && "text-end")}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <ul className="m-0 flex list-none flex-col gap-3 p-0 shell:hidden" aria-label={t("insights.table.label")}>
        {rows.map((r) => (
          <li key={r.workspace_id} data-workspace={r.workspace_id}>
            <Link href={detailHref(r, range)} className="block rounded-card border border-hairline bg-panel p-4 text-ink shadow-raise hover:bg-subtle hover:text-ink" aria-label={t("insights.table.open", { name: r.name })}>
              <span className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{r.name}</span>
                  <span className="block text-[12px] text-ink-3">
                    {r.country} · {formatOpsDate(r.created_at)}
                  </span>
                </span>
                <Credits row={r} />
              </span>
              <dl className="m-0 mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[12.5px]">
                <CardField label={t("insights.table.members")}>{members(r)}</CardField>
                <CardField label={t("insights.table.lastActive")}>{lastActive(r)}</CardField>
                <CardField label={t("insights.table.used")}>{formatCredits(r.credits_used_range)}</CardField>
                <CardField label={t("insights.table.cost")}>{formatUsd(r.cost_usd_range)}</CardField>
                <CardField label={t("insights.table.funnel")}>
                  <FunnelPips n={r.funnel_reached} />
                </CardField>
                <CardField label={t("insights.table.alerts")}>
                  <Alerts row={r} />
                </CardField>
              </dl>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CardField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-ink-3">{label}</dt>
      <dd className="m-0 tabular-nums text-ink-2">{children}</dd>
    </div>
  );
}
