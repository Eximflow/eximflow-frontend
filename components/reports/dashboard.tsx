"use client";

/**
 * Dashboard board (owner dashboard, Build Map #171): a 12-column grid of widgets — number tiles (s, 3 cols),
 * charts and tables (m 6 / l 12). Each widget loads on its own, so one failing widget never breaks the board.
 * Edit mode adds, removes, resizes and reorders widgets (buttons and keyboard: Alt+↑/↓), saved optimistically.
 */
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/combobox";
import { Dialog } from "@/components/ui/overlay";
import { Segmented, Skeleton } from "@/components/ui/primitives";
import { RadioGroup } from "@/components/ui/choice";
import { TextInput } from "@/components/ui/text-input";
import { Checkbox } from "@/components/ui/choice";
import {
  IconArrowDown,
  IconArrowRight,
  IconArrowUp,
  IconTrash,
} from "@/components/ui/icons";
import { formatDecimal, formatMoneyCompact } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { ApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import {
  DATE_PRESETS,
  MAIN_DATE_FILTER,
  MAX_WIDGETS,
  datePreset,
  kpi,
  localDate,
  moveWidget,
  reportHref,
  shownColumns,
  validateDashboard,
  viewStateToSearchParams,
  defaultViewState,
  type ChartKind,
  type Dashboard,
  type DashboardWidget,
  type DatePreset,
  type ReportCatalogueEntry,
  type ReportChartSpec,
  type ReportKey,
  type WidgetKind,
  type WidgetSize,
} from "@/lib/api/reports";
import {
  useReportCatalogue,
  useReportViews,
  useWidgetData,
} from "@/lib/api/reports/hooks";
import {
  PHONE_SEGMENTED,
  useDialogFocus,
  useReportLabels,
  useReportsT,
  useReportWorkspace,
} from "./context";
import { ReportChart } from "./report-chart";
import { ReportTable, widthOf } from "./report-table";
import { formatRatio } from "./cells";

const SPAN: Record<WidgetSize, string> = {
  s: "col-span-6 md:col-span-6 wide:col-span-3",
  m: "col-span-12 wide:col-span-6",
  l: "col-span-12",
};

/** The link that opens a widget's report with the widget's filters and grouping. */
function widgetHref(
  w: DashboardWidget,
  entry: ReportCatalogueEntry | undefined,
): string {
  if (!entry) return reportHref(w.report_key);
  const base = defaultViewState(entry);
  const sp = viewStateToSearchParams(
    entry,
    {
      ...base,
      filters: { ...w.filters },
      group_by: w.group_by ?? base.group_by,
    },
    w.saved_view_id,
  );
  const qs = sp.toString();
  return `${reportHref(w.report_key)}${qs ? `?${qs}` : ""}`;
}

// A chart widget's "Show table" sits on the title's line beside "Open report"; its legend stays
// under the title (and an empty legend row takes no space).
const WIDGET_CHART_LINE = cn(
  "relative",
  "[&_figure>div:first-child>:last-child]:absolute [&_figure>div:first-child>:last-child]:top-[5px] [&_figure>div:first-child>:last-child]:end-[56px]",
  "md:[&_figure>div:first-child>:last-child]:top-[11px] md:[&_figure>div:first-child>:last-child]:end-[112px]",
  "[&_figure>div:first-child:has(>div:first-child:empty)]:-mb-3",
);

function WidgetFrame({
  title,
  href,
  children,
  editing,
  toolbar,
  className,
  label,
  compactLink,
  chartLine,
  invalid,
}: {
  title: string;
  href?: string;
  children: React.ReactNode;
  editing?: boolean;
  toolbar?: React.ReactNode;
  className?: string;
  label?: string;
  compactLink?: boolean;
  /** A chart's legend and "Show table" share the title's line from tablet up (no empty row under the title). */
  chartLine?: boolean;
  /** The backend rejected this widget (422 `widget_invalid`). */
  invalid?: boolean;
}) {
  const { tl } = useReportsT();
  return (
    <section
      aria-label={label ?? title}
      data-widget-invalid={invalid ? "" : undefined}
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-card border bg-panel p-4 shadow-raise",
        invalid ? "border-block-line ring-2 ring-block-line" : editing ? "border-dashed border-ink-6" : "border-hairline",
        chartLine && WIDGET_CHART_LINE,
        className,
      )}
    >
      <header
        className={cn(
          "flex min-w-0 items-start justify-between gap-2",
          // While arranging, the toolbar drops under the title when a small tile has no room for both.
          editing && "flex-wrap items-center gap-y-1",
        )}
      >
        <h3
          className={cn(
            "m-0 line-clamp-2 min-w-0 text-[13px] font-semibold leading-[18px] text-ink",
            chartLine && "pe-[88px]",
            editing && "min-w-[150px] flex-1",
          )}
        >
          {title}
        </h3>
        {!editing && href && (
          <Link
            href={href}
            className="hit -me-1 -mt-1 inline-flex min-h-6 shrink-0 items-center justify-center gap-1 rounded-md px-1 text-[12px] font-medium text-ink-4 hover:text-action"
            aria-label={tl("dashboard.openReportFor", { name: title })}
          >
            <span className={cn(compactLink ? "sr-only" : "max-md:sr-only")}>
              {tl("dashboard.openReport")}
            </span>
            <IconArrowRight size={12} className="rtl:-scale-x-100" />
          </Link>
        )}
        {editing && toolbar}
      </header>
      {invalid && (
        <p role="alert" className="m-0 text-[12.5px] text-block-ink">
          {tl("dashboard.widgetInvalid")}
        </p>
      )}
      {children}
    </section>
  );
}

/** A widget: "Hidden for your role" when the backend withheld it, otherwise the live widget. */
export function WidgetView(props: {
  widget: DashboardWidget;
  entry: ReportCatalogueEntry | undefined;
  editing?: boolean;
  toolbar?: React.ReactNode;
  invalid?: boolean;
}) {
  const { widget } = props;
  const { tl } = useReportsT();
  const labels = useReportLabels(widget.report_key, null, props.entry?.group_by);
  if (widget.unavailable)
    return (
      <WidgetFrame title={widget.title ?? labels.title(widget.report_key)} editing={props.editing} toolbar={props.toolbar} invalid={props.invalid}>
        <p data-widget-unavailable="" className="m-0 text-[13px] text-ink-4">
          {tl("viewer.hiddenForRole")}
        </p>
      </WidgetFrame>
    );
  return <LiveWidget {...props} />;
}

function LiveWidget({
  widget,
  entry,
  editing,
  toolbar,
  invalid,
}: {
  widget: DashboardWidget;
  entry: ReportCatalogueEntry | undefined;
  editing?: boolean;
  toolbar?: React.ReactNode;
  invalid?: boolean;
}) {
  const { tl } = useReportsT();
  const ws = useReportWorkspace();
  const now = useNow(60_000);
  const labels = useReportLabels(widget.report_key, null, entry?.group_by);
  const views = useReportViews(widget.saved_view_id ? widget.report_key : null);
  const view = widget.saved_view_id
    ? (views.data?.find((v) => v.id === widget.saved_view_id)?.state ?? null)
    : null;
  const ready = !widget.saved_view_id || views.isSuccess || views.isError;
  const data = useWidgetData(widget, view, {
    now,
    timeZone: ws.timeZone,
    fiscalStartMonth: ws.fiscalStartMonth,
  });
  const measureCol = entry?.columns.find((c) => c.key === widget.measure);
  const title =
    widget.title ??
    (widget.kind === "kpi" && measureCol
      ? labels.column(measureCol)
      : entry
        ? widget.kind === "chart" && widget.group_by
          ? tl("dashboard.byTitle", { report: labels.title(widget.report_key), by: labels.group(widget.group_by) })
          : labels.title(widget.report_key)
        : widget.report_key);
  const href = widgetHref(widget, entry);
  const result = data.current.data;

  if (!entry || !entry.available)
    return (
      <WidgetFrame title={title} editing={editing} toolbar={toolbar} invalid={invalid}>
        <p className="m-0 text-[13px] text-ink-4">
          {entry?.unavailable_reason === "forbidden"
            ? tl("catalogue.unavailable.forbidden")
            : tl("dashboard.notAvailable")}
        </p>
      </WidgetFrame>
    );

  const body = () => {
    if (!ready || data.current.isPending)
      return widget.kind === "kpi" ? (
        <Skeleton className="h-9 w-32" />
      ) : (
        <Skeleton className="h-[200px] w-full" rounded="card" />
      );
    if (data.current.isError)
      return (
        <div className="flex items-center justify-between gap-3 text-[13px] text-ink-3">
          <span>
            {data.current.error instanceof ApiError &&
            data.current.error.kind === "forbidden"
              ? tl("catalogue.unavailable.forbidden")
              : tl("dashboard.widgetFailed")}
          </span>
          <Button size="sm" onClick={() => data.current.refetch()}>
            {tl("viewer.tryAgain")}
          </Button>
        </div>
      );
    if (!result) return null;
    if (widget.kind === "kpi") {
      const measure = widget.measure ?? "count";
      if (result.hidden_columns.includes(measure))
        return (
          <p className="m-0 text-[13px] text-ink-4">
            {tl("viewer.hiddenForRole")}
          </p>
        );
      const cur =
        measure === "count"
          ? { kind: "count" as const, value: result.total_count }
          : result.totals[measure];
      const prevResult = data.previous?.data;
      const prev = prevResult
        ? measure === "count"
          ? { kind: "count" as const, value: prevResult.total_count }
          : prevResult.totals[measure]
        : undefined;
      const k = kpi(cur, prev);
      const col = entry.columns.find((c) => c.key === measure);
      const text =
        k.value === null
          ? cur && cur.kind === "money" && cur.values.length > 1
            ? cur.values
                .map((m) =>
                  m.amount
                    ? formatMoneyCompact({
                        amount: m.amount,
                        currency: m.currency,
                      })
                    : "",
                )
                .join(" · ")
            : "—"
          : k.currency
            ? formatMoneyCompact({ amount: k.value, currency: k.currency })
            : col?.type === "percent"
              ? formatRatio(k.value)
              : formatDecimal(k.value, k.value.includes(".") ? 1 : 0);
      const up = k.change !== null && !k.change.startsWith("-");
      return (
        <div className="flex flex-col gap-1.5">
          <span
            dir="ltr"
            className="text-[30px] font-semibold leading-9 tracking-[-0.02em] text-ink"
            title={
              k.value && k.currency
                ? `${formatDecimal(k.value)} ${k.currency}`
                : undefined
            }
          >
            {text}
          </span>
          {widget.compare === "previous_period" && (
            <span
              dir="ltr"
              className={cn(
                "inline-flex items-center gap-1 text-[12.5px] font-medium tabular-nums",
                k.change === null
                  ? "text-ink-4"
                  : up
                    ? "text-ok-ink"
                    : "text-warn-ink",
              )}
            >
              {k.change !== null &&
                (up ? <IconArrowUp size={12} /> : <IconArrowDown size={12} />)}
              {k.change === null
                ? tl("dashboard.noPrevious")
                : tl("dashboard.vsPrevious", {
                    change: formatRatio(k.change.replace("-", "")),
                  })}
            </span>
          )}
          {widget.compare !== "previous_period" && (
            <span className="text-[12px] text-ink-4">
              {tl("viewer.rows", { count: result.total_count })}
            </span>
          )}
        </div>
      );
    }
    if (widget.kind === "chart") {
      const base = entry.chart;
      const dimension =
        entry.key === "sales"
          ? "dimension"
          : (widget.group_by ?? base?.dimension ?? "");
      const spec: ReportChartSpec = {
        kind: (widget.chart_kind ?? base?.kind ?? "bar") as ChartKind,
        measure: widget.measure ?? base?.measure ?? "count",
        dimension,
        series_by:
          base && base.dimension === dimension
            ? (base.series_by ?? null)
            : null,
        top: base?.top ?? 8,
      };
      return (
        <ReportChart
          def={entry}
          spec={spec}
          query={data.query}
          labels={labels}
          title={title}
          result={result}
          height={220}
        />
      );
    }
    // Columns that fit the widget's width without scrolling (the grouping column is already the group heading).
    const budget = widget.size === "l" ? 1080 : 500;
    let used = 0;
    const cols = shownColumns(result.columns, view?.columns ?? null)
      .filter((c) => c.pinned || c.key !== result.group_by)
      .filter((c, i) => {
        if (i > 0 && used + widthOf(c) > budget) return false;
        used += widthOf(c);
        return true;
      });
    if (!result.rows.length)
      return (
        <p className="m-0 py-6 text-center text-[13px] text-ink-4">
          {tl("viewer.empty.title")}
        </p>
      );
    // Half-width tables stop at six rows so they sit level with the charts beside them.
    const rows = result.rows.slice(0, widget.size === "l" ? 10 : 6);
    const more = result.total_count - rows.length;
    return (
      <div className="flex min-w-0 flex-col gap-2">
      <ReportTable
        reportKey={widget.report_key}
        result={result}
        rows={rows}
        columns={cols}
        labels={labels}
        sort={null}
        hasMore={false}
        loadingMore={false}
        onLoadMore={() => {}}
        today={localDate(now, ws.timeZone)}
        now={now}
        compact
      />
        {more > 0 && !editing && (
          <Link
            href={href}
            className="self-start rounded-md text-[12.5px] font-medium text-ink-4 hover:text-action focus-visible:outline-2 focus-visible:outline-action hit-y"
          >
            {tl("dashboard.moreRows", { count: more })}
          </Link>
        )}
      </div>
    );
  };

  return (
    <WidgetFrame
      title={title}
      href={href}
      editing={editing}
      toolbar={toolbar}
      invalid={invalid}
      compactLink={widget.kind === "kpi"}
      chartLine={
        widget.kind === "chart" &&
        !editing &&
        !!result &&
        !data.current.isError
      }
    >
      {body()}
    </WidgetFrame>
  );
}

/* ------------------------------------------------------------------ board */

export interface BoardProps {
  dashboard: Dashboard;
  editing: boolean;
  onChange?: (widgets: DashboardWidget[]) => void;
  /** Index of the widget the backend rejected (422 `widget_invalid`, `details.widget_index`). */
  invalidIndex?: number | null;
}

export function DashboardBoard({ dashboard, editing, onChange, invalidIndex }: BoardProps) {
  const { tl } = useReportsT();
  const catalogue = useReportCatalogue();
  const labels = useReportLabels(null, catalogue.data?.home_pack ?? null);
  const entries = catalogue.data?.items ?? [];
  const widgets = dashboard.widgets;

  if (!widgets.length)
    return (
      <div className="flex flex-col items-center gap-2 rounded-card border border-dashed border-ink-6 px-6 py-12 text-center">
        <h3 className="m-0 text-[15px] font-semibold text-ink">
          {tl("dashboard.empty.title")}
        </h3>
        <p className="m-0 text-[13.5px] text-ink-3">
          {tl("dashboard.empty.body")}
        </p>
      </div>
    );

  return (
    <ol
      data-dashboard-board=""
      aria-label={dashboard.name}
      className="m-0 grid list-none grid-cols-12 gap-4 p-0"
    >
      {widgets.map((w, i) => {
        const entry = entries.find((e) => e.key === w.report_key);
        const name = w.title ?? labels.title(w.report_key);
        const move = (to: number) => onChange?.(moveWidget(widgets, i, to));
        const toolbar = (
          <div
            className="ms-auto flex shrink-0 items-center gap-0.5"
            role="group"
            aria-label={tl("dashboard.widgetActions", { name })}
          >
            <select
              aria-label={tl("dashboard.size")}
              value={w.size}
              onChange={(e) =>
                onChange?.(
                  widgets.map((x, j) =>
                    j === i ? { ...x, size: e.target.value as WidgetSize } : x,
                  ),
                )
              }
              className="h-7 rounded-md border border-control bg-panel px-1.5 text-[12px] text-ink-2 max-md:h-9"
            >
              {(["s", "m", "l"] as const).map((s) => (
                <option key={s} value={s}>
                  {tl(`dashboard.sizes.${s}`)}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              variant="ghost"
              aria-label={tl("dashboard.moveUpNamed", { name })}
              disabled={i === 0}
              onClick={() => move(i - 1)}
              className="px-1.5"
            >
              <IconArrowUp size={14} />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label={tl("dashboard.moveDownNamed", { name })}
              disabled={i === widgets.length - 1}
              onClick={() => move(i + 1)}
              className="px-1.5"
            >
              <IconArrowDown size={14} />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label={tl("dashboard.removeNamed", { name })}
              onClick={() => onChange?.(widgets.filter((_, j) => j !== i))}
              className="px-1.5 text-block-ink"
            >
              <IconTrash size={14} />
            </Button>
          </div>
        );
        return (
          <li
            key={w.id}
            className={cn(
              SPAN[w.size],
              w.kind === "kpi" && "max-md:col-span-6",
              "min-w-0 animate-up",
            )}
            onKeyDown={(e) => {
              if (!editing || !e.altKey) return;
              if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
                e.preventDefault();
                move(i - 1);
              } else if (e.key === "ArrowDown" || e.key === "ArrowRight") {
                e.preventDefault();
                move(i + 1);
              }
            }}
          >
            <WidgetView
              widget={w}
              entry={entry}
              editing={editing}
              toolbar={toolbar}
              invalid={invalidIndex === i}
            />
          </li>
        );
      })}
    </ol>
  );
}

export function BoardSkeleton() {
  return (
    <div className="grid grid-cols-12 gap-4">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton
          key={i}
          className="col-span-6 h-[112px] wide:col-span-3"
          rounded="card"
        />
      ))}
      <Skeleton className="col-span-12 h-[300px]" rounded="card" />
      <Skeleton
        className="col-span-12 h-[300px] wide:col-span-6"
        rounded="card"
      />
      <Skeleton
        className="col-span-12 h-[300px] wide:col-span-6"
        rounded="card"
      />
    </div>
  );
}

/* ------------------------------------------------------------------ add a widget */

const NUMERIC = new Set([
  "money",
  "money_base",
  "number",
  "days",
  "percent",
  "quantity",
]);

export function AddWidgetDialog({
  open,
  onClose,
  onAdd,
  count,
}: {
  open: boolean;
  onClose: () => void;
  onAdd: (w: Omit<DashboardWidget, "id">) => void;
  count: number;
}) {
  const { tl } = useReportsT();
  const ws = useReportWorkspace();
  const now = useNow(60_000);
  const catalogue = useReportCatalogue();
  const labels = useReportLabels(null, catalogue.data?.home_pack ?? null);
  const entries = (catalogue.data?.items ?? []).filter((e) => e.available);
  const [key, setKey] = useState<ReportKey | "">("");
  const entry = entries.find((e) => e.key === key);
  const rLabels = useReportLabels(
    entry?.key ?? null,
    catalogue.data?.home_pack ?? null,
    entry?.group_by,
  );
  const [kind, setKind] = useState<WidgetKind>("kpi");
  const [measure, setMeasure] = useState("");
  const [groupBy, setGroupBy] = useState("");
  const [preset, setPreset] = useState<DatePreset | "">("");
  const [size, setSize] = useState<WidgetSize>("s");
  const [title, setTitle] = useState("");
  const [compare, setCompare] = useState(false);
  const [touched, setTouched] = useState(false);

  const measures = entry
    ? [
        { value: "count", label: tl("dashboard.count") },
        ...entry.columns
          .filter(
            (c) => NUMERIC.has(c.type) && !entry.hidden_columns.includes(c.key),
          )
          .map((c) => ({ value: c.key, label: rLabels.column(c) })),
      ]
    : [];
  const dateKey = entry ? MAIN_DATE_FILTER[entry.key] : null;

  const reset = () => {
    setKey("");
    setKind("kpi");
    setMeasure("");
    setGroupBy("");
    setPreset("");
    setSize("s");
    setTitle("");
    setCompare(false);
    setTouched(false);
  };

  const widget: Omit<DashboardWidget, "id"> | null = entry
    ? {
        kind,
        title: title.trim() || null,
        report_key: entry.key,
        saved_view_id: null,
        filters:
          dateKey && preset
            ? {
                [dateKey]: datePreset(
                  preset,
                  now,
                  ws.timeZone,
                  ws.fiscalStartMonth,
                ),
              }
            : {},
        measure:
          kind === "table" ? null : measure || entry.chart?.measure || "count",
        group_by:
          kind === "kpi"
            ? null
            : groupBy ||
              (entry.key === "sales"
                ? "country"
                : entry.chart?.dimension &&
                    entry.group_by.some((g) => g.key === entry.chart!.dimension)
                  ? entry.chart.dimension
                  : null),
        chart_kind: kind === "chart" ? (entry.chart?.kind ?? "bar") : null,
        compare:
          kind === "kpi" && compare && dateKey ? "previous_period" : null,
        size,
      }
    : null;
  const errors =
    touched && catalogue.data
      ? validateDashboard(
          {
            name: "x",
            widgets: widget
              ? [widget]
              : [{ report_key: "" as ReportKey, kind } as never],
          },
          { definitions: catalogue.data.items },
        )
      : {};
  const err = (f: string) => {
    const code = errors[`widgets.0.${f}`];
    return code ? tl(`dashboard.errors.${code}`) : undefined;
  };
  const full = count >= MAX_WIDGETS;

  return (
    <Dialog
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      size="md"
      title={tl("dashboard.addWidget")}
      description={
        full ? tl("dashboard.errors.tooManyWidgets") : tl("dashboard.addHelp")
      }
      footer={
        <>
          <Button
            onClick={() => {
              reset();
              onClose();
            }}
          >
            {tl("views.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={full}
            onClick={() => {
              setTouched(true);
              if (!widget || !catalogue.data) return;
              const e = validateDashboard(
                { name: "x", widgets: [widget] },
                { definitions: catalogue.data.items },
              );
              if (Object.keys(e).length) return;
              onAdd(widget);
              reset();
              onClose();
            }}
          >
            {tl("dashboard.add")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        <Select
          label={tl("schedule.report")}
          value={key}
          onChange={(v) => {
            setKey(v as ReportKey);
            setMeasure("");
            setGroupBy("");
          }}
          options={entries.map((e) => ({
            value: e.key,
            label: labels.title(e.key),
          }))}
          placeholder={tl("schedule.chooseReport")}
          error={err("report_key")}
        />
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-medium text-ink-2">
            {tl("dashboard.kind")}
          </span>
          <Segmented
            className={PHONE_SEGMENTED}
            label={tl("dashboard.kind")}
            value={kind}
            onChange={(k) => {
              setKind(k);
              setSize(k === "kpi" ? "s" : "m");
            }}
            items={(["kpi", "chart", "table"] as const).map((k) => ({
              key: k,
              label: tl(`dashboard.kinds.${k}`),
            }))}
          />
        </div>
        {entry && kind !== "table" && (
          <Select
            label={tl("dashboard.measure")}
            value={measure || entry.chart?.measure || "count"}
            onChange={setMeasure}
            options={measures}
            error={err("measure")}
          />
        )}
        {entry && kind !== "kpi" && entry.group_by.length > 0 && (
          <Select
            label={
              entry.key === "sales"
                ? tl("viewer.analyseBy")
                : tl("dashboard.groupBy")
            }
            value={groupBy || (widget?.group_by ?? "")}
            onChange={setGroupBy}
            options={[
              ...(kind === "table" && entry.key !== "sales"
                ? [{ value: "", label: tl("viewer.noGrouping") }]
                : []),
              ...entry.group_by.map((g) => ({
                value: g.key,
                label: rLabels.group(g),
              })),
            ]}
            error={err("group_by")}
          />
        )}
        {entry && dateKey && (
          <Select
            label={tl("dashboard.period")}
            value={preset}
            onChange={(v) => setPreset(v as DatePreset)}
            options={[
              { value: "", label: tl("dashboard.anyTime") },
              ...DATE_PRESETS.map((p) => ({
                value: p,
                label: tl(`presets.${p}`),
              })),
            ]}
          />
        )}
        {entry && kind === "kpi" && dateKey && (
          <Checkbox
            checked={compare}
            onChange={setCompare}
            label={tl("dashboard.compare")}
            disabled={!preset}
            description={
              !preset ? tl("dashboard.compareNeedsPeriod") : undefined
            }
          />
        )}
        <TextInput
          label={tl("dashboard.widgetTitle")}
          optional
          value={title}
          onChange={setTitle}
          maxLength={60}
        />
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-medium text-ink-2">
            {tl("dashboard.size")}
          </span>
          <Segmented
            className={PHONE_SEGMENTED}
            label={tl("dashboard.size")}
            value={size}
            onChange={setSize}
            items={(["s", "m", "l"] as const).map((s) => ({
              key: s,
              label: tl(`dashboard.sizes.${s}`),
            }))}
          />
        </div>
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ new / rename dashboard */

export function DashboardNameDialog({
  open,
  onClose,
  onSave,
  busy,
  error,
  initial,
  canTeam,
  mode,
}: {
  open: boolean;
  onClose: () => void;
  onSave: (v: { name: string; scope: "user" | "team" }) => void;
  busy: boolean;
  error: string | null;
  initial?: string;
  canTeam: boolean;
  mode: "create" | "rename" | "duplicate";
}) {
  const { tl } = useReportsT();
  const focusRef = useDialogFocus<HTMLFormElement>(open);
  const [name, setName] = useState(initial ?? "");
  const [scope, setScope] = useState<"user" | "team">("user");
  const [touched, setTouched] = useState(false);
  const [seen, setSeen] = useState(open);
  if (open !== seen) {
    setSeen(open);
    if (open) {
      setName(initial ?? "");
      setScope("user");
      setTouched(false);
    }
  }
  const nameErr =
    touched && !name.trim() ? tl("dashboard.errors.nameRequired") : null;
  const save = () => {
    setTouched(true);
    if (name.trim()) onSave({ name: name.trim(), scope });
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={!busy}
      size="sm"
      title={
        mode === "rename"
          ? tl("dashboard.rename")
          : mode === "duplicate"
            ? tl("dashboard.duplicate")
            : tl("dashboard.new")
      }
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {tl("views.cancel")}
          </Button>
          <Button variant="primary" onClick={save} loading={busy}>
            {mode === "rename"
              ? tl("dashboard.rename")
              : tl("dashboard.create")}
          </Button>
        </>
      }
    >
      <form
        ref={focusRef}
        noValidate
        className="flex flex-col gap-4 px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <TextInput
          label={tl("dashboard.name")}
          value={name}
          onChange={setName}
          required
          autoFocus
          maxLength={80}
          error={nameErr ?? error ?? undefined}
        />
        {mode !== "rename" && (
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-medium text-ink-2">
              {tl("views.who")}
            </span>
            <RadioGroup
              label={tl("views.who")}
              value={scope}
              onChange={setScope}
              options={[
                { value: "user", label: tl("dashboard.scope.user") },
                {
                  value: "team",
                  label: tl("dashboard.scope.team"),
                  disabled: !canTeam,
                  description: !canTeam
                    ? tl("dashboard.teamNeedsManage")
                    : undefined,
                },
              ]}
            />
          </div>
        )}
      </form>
    </Dialog>
  );
}

/** The index of the widget a 422 `widget_invalid` points at, or null. */
export function invalidWidgetIndex(e: unknown): number | null {
  if (!(e instanceof ApiError) || e.code !== "widget_invalid") return null;
  const i = e.problem.details?.widget_index;
  return typeof i === "number" ? i : null;
}

/** Error copy for dashboard writes: the two 403 codes get their own message, the rest the shared one. */
export function useDashboardErrorText(): (e: unknown) => string {
  const { tl } = useReportsT();
  const errorText = useErrorText();
  return (e) =>
    e instanceof ApiError && e.code === "team_dashboard_not_allowed"
      ? tl("dashboard.errors.teamNotAllowed")
      : e instanceof ApiError && e.code === "default_not_allowed"
        ? tl("dashboard.errors.defaultNotAllowed")
        : errorText(e);
}
