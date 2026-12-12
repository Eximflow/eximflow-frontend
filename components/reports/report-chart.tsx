"use client";

/**
 * ReportChart: the report's chart from its definition (or the saved view's), drawn in the form its data's job
 * calls for. Data comes from the same filters grouped by the chart's dimension when the report can group that
 * way (exact totals over every row), else from rows. Bars that map to a filter drill down on click / Enter.
 */
import { useMemo, type ReactElement } from "react";
import { ApiError } from "@/lib/api/core/errors";
import { BarChart, LineChart } from "@/components/ui/chart";
import { Skeleton, LineDrawing } from "@/components/ui/primitives";
import { formatDecimal, formatMoneyCompact } from "@/lib/format";
import { useReportPreview } from "@/lib/api/reports/hooks";
import type {
  ChartKind,
  ReportChartSpec,
  ReportDefinition,
  ReportQuery,
  ReportResult,
} from "@/lib/api/reports";
import { useReportsT, type ReportLabels } from "./context";
import { buildChartData, drillFilter, isChronological } from "./chart-data";
import {
  DivergingBars,
  Dumbbell,
  MeterList,
  RankedBars,
  SegmentedBar,
} from "./charts";

export const CHART_HEIGHT = 260;

/** A value formatter for the measure: compact base money, whole counts, percentages from ratios. */
export function useMeasureFormat(
  def: Pick<ReportDefinition, "columns">,
  measure: string,
  currency: string | null,
) {
  {
    const col = def.columns.find((c) => c.key === measure);
    if (measure === "count" || col?.type === "number" || col?.type === "days")
      return (v: number) =>
        formatDecimal(
          String(Math.round(v * 10) / 10),
          Number.isInteger(v) ? 0 : 1,
        );
    if (col?.type === "percent")
      return (v: number) =>
        `${formatDecimal(String(Math.round(v * 1000) / 10), 1)}%`;
    if (currency)
      return (v: number) =>
        formatMoneyCompact({ amount: v.toFixed(2), currency });
    return (v: number) => formatDecimal(String(Math.round(v * 100) / 100));
  }
}

/** The query the chart runs: the viewer's filters, grouped by the chart's dimension when the report allows. */
export function chartQuery(
  def: Pick<ReportDefinition, "key" | "group_by">,
  spec: Pick<ReportChartSpec, "dimension" | "series_by">,
  query: ReportQuery,
): ReportQuery {
  const canGroup = def.group_by.some((g) => g.key === spec.dimension);
  const group_by =
    def.key === "sales" ? query.group_by : canGroup ? spec.dimension : null;
  // Only plain grouped charts read the groups alone (exact totals, no rows). Series charts (and ageing by bucket)
  // are built from rows, sales has no grouping, and ungrouped charts need rows too.
  return {
    ...query,
    group_by,
    groups_only: !!group_by && !spec.series_by && def.key !== "sales" && def.key !== "ageing",
    cursor: null,
    limit: 500,
  };
}

export interface ReportChartProps {
  def: ReportDefinition;
  spec: ReportChartSpec;
  query: ReportQuery;
  labels: ReportLabels;
  title: string;
  onDrill?: (filter: {
    key: string;
    value: string[] | { from: string; to: string };
  }) => void;
  onOpenRow?: (href: string) => void;
  height?: number;
  /** A result already fetched with the same query (dashboards). */
  result?: ReportResult | null;
}

export function ReportChart({
  def,
  spec,
  query,
  labels,
  title,
  onDrill,
  onOpenRow,
  height = CHART_HEIGHT,
  result: given,
}: ReportChartProps) {
  const { tl } = useReportsT();
  const q = useMemo(() => chartQuery(def, spec, query), [def, spec, query]);
  const grouped = useReportPreview(def.key, q, { enabled: !given });
  // More groups than the server will total (`too_many_groups`): draw from rows instead.
  const tooMany = grouped.error instanceof ApiError && grouped.error.code === "too_many_groups";
  const rowsQuery = useMemo(() => ({ ...q, groups_only: false }), [q]);
  const fromRows = useReportPreview(def.key, rowsQuery, { enabled: !given && tooMany });
  const fetched = tooMany ? fromRows : grouped;
  const result = given ?? fetched.data ?? null;
  const data = useMemo(
    () =>
      result
        ? buildChartData(def, spec, result, labels, tl("viewer.other"))
        : null,
    [def, spec, result, labels, tl],
  );
  const format = useMeasureFormat(def, spec.measure, data?.currency ?? null);

  if (!result && (fetched.isPending || fetched.isLoading))
    return <Skeleton className="w-full" rounded="card" />;
  if (fetched.isError && !result)
    return (
      <p className="m-0 py-10 text-center text-[13px] text-ink-4">
        {tl("chart.failed")}
      </p>
    );
  if (!data || data.categories.length === 0)
    return (
      <div
        className="flex flex-col items-center justify-center gap-2 py-8 text-center"
        style={{ minHeight: Math.min(height, 200) }}
      >
        <LineDrawing name="chart" className="h-16 w-28 text-ink-6" />
        <p className="m-0 text-[13px] text-ink-4">{tl("chart.empty")}</p>
      </div>
    );

  const refetching = !given && fetched.isFetching && !fetched.isPending;
  const canSelect = (k: string) => !!drillFilter(def, spec.dimension, k);
  const drill = onDrill
    ? (k: string) => {
        const f = drillFilter(def, spec.dimension, k);
        if (f) onDrill(f);
      }
    : undefined;
  const kind: ChartKind =
    def.key === "sales" && isChronological("dimension", result)
      ? "line"
      : spec.kind;

  const chart = ((): ReactElement => {
    if (def.key === "sales" && data.compare && kind !== "line") {
      return (
        <Dumbbell
          title={title}
          data={data}
          format={format}
          onSelect={drill}
          canSelect={canSelect}
          currentLabel={tl("chart.thisPeriod")}
          previousLabel={tl("chart.previousPeriod")}
          refetching={refetching}
        />
      );
    }
    switch (kind) {
      case "hbar":
        return (
          <RankedBars
            title={title}
            data={data}
            format={format}
            onSelect={drill}
            canSelect={canSelect}
            refetching={refetching}
          />
        );
      case "stacked_bar":
        if (def.key === "ageing")
          return (
            <RankedBars
              title={title}
              data={data}
              format={format}
              onSelect={drill}
              canSelect={canSelect}
              palette="sequential"
              refetching={refetching}
            />
          );
        if (!data.chronological && data.categories.length > 6)
          return (
            <RankedBars
              title={title}
              data={data}
              format={format}
              onSelect={drill}
              canSelect={canSelect}
              refetching={refetching}
            />
          );
        return (
          <BarChart
            title={title}
            categories={data.categories}
            series={data.series.map((x) => ({
              ...x,
              label: x.label === spec.measure ? title : x.label,
            }))}
            format={format}
            stacked
            height={height}
            refetching={refetching}
          />
        );
      case "diverging_bar": {
        const open = onOpenRow
          ? (k: string) => {
              const row = result?.rows.find(
                (r) => r.cells[spec.dimension] === k || r.id === k,
              );
              if (row?.href) onOpenRow(row.href);
            }
          : undefined;
        return (
          <DivergingBars
            title={title}
            data={data}
            format={format}
            onSelect={open}
            positiveLabel={tl("chart.abovePlan")}
            negativeLabel={tl("chart.belowPlan")}
            refetching={refetching}
          />
        );
      }
      case "meter_list": {
        const open = onOpenRow
          ? (k: string) => {
              const row = result?.rows.find(
                (r) => r.cells[spec.dimension] === k,
              );
              if (row?.href) onOpenRow(row.href);
            }
          : undefined;
        return (
          <MeterList
            title={title}
            data={data}
            format={format}
            formatTotal={(v) =>
              formatMoneyCompact({
                amount: v.toFixed(2),
                currency: result?.base_currency ?? "USD",
              })
            }
            onSelect={open}
            refetching={refetching}
          />
        );
      }
      case "segmented":
        return (
          <SegmentedBar
            title={title}
            data={data}
            format={format}
            refetching={refetching}
          />
        );
      case "line":
      case "area":
        return (
          <LineChart
            title={title}
            categories={data.categories}
            series={data.series.map((x) => ({
              ...x,
              label: x.label === spec.measure ? title : x.label,
            }))}
            format={format}
            height={height}
            refetching={refetching}
          />
        );
      case "bar":
      default:
        if (!data.chronological && data.categories.length > 8)
          return (
            <RankedBars
              title={title}
              data={data}
              format={format}
              onSelect={drill}
              canSelect={canSelect}
              refetching={refetching}
            />
          );
        return (
          <BarChart
            title={title}
            categories={data.categories}
            series={data.series.map((x) => ({
              ...x,
              label: x.label === spec.measure ? title : x.label,
            }))}
            format={format}
            height={height}
            refetching={refetching}
          />
        );
    }
  })();
  if (!result?.next_cursor) return chart;
  return (
    <div className="flex flex-col gap-2">
      {chart}
      <p className="m-0 text-[12px] text-ink-4">
        {tl("viewer.chartPartial", { count: result.rows.length })}
      </p>
    </div>
  );
}
