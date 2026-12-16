"use client";

// RPT-02 Report viewer — and every report page through it:
// RPT-03 Order book · RPT-04 Shipment register · RPT-05 Pending documents · RPT-06 Receivables ageing
// RPT-07 Realisation pending · RPT-08 Incentives pending · RPT-09 Export register · RPT-10 LC register
// RPT-11 Sales analysis · RPT-12 Margin by shipment · RPT-13 Freight and logistics cost · RPT-14 Licence obligations
/**
 * The server (or mock) owns a report's columns, filters, group-bys, totals and default chart, so one viewer
 * draws them all: header with "as of" and saved views, filter bar, AI findings, chart, table with server
 * totals, export, schedule. The URL holds the state (shareable, back button works); `?view=` opens a saved view,
 * `?schedule=new|<id>` opens the schedule dialog (RPT-15).
 */
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { PageBody, PageHeader } from "@/components/shell/panel";
import {
  StateScreen,
  NoAccess as ShellNoAccess,
} from "@/components/shell/states";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { useShortcut } from "@/components/shell/shortcuts";
import { Button, ButtonLink } from "@/components/ui/button";
import { DropdownMenu } from "@/components/ui/overlay";
import { Skeleton } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import {
  IconAlert,
  IconCalendar,
  IconInfo,
  IconLink,
  IconMore,
  IconPrint,
} from "@/components/ui/icons";
import { ErrorPanel, useDebounced } from "@/components/patterns";
import { ApiError } from "@/lib/api/core/errors";
import { useStreamEvent } from "@/lib/api/stream";
import { useNow } from "@/lib/use-now";
import { formatDecimal, formatMoneyCompact } from "@/lib/format";
import type { Permission } from "@/lib/permissions-map";
import {
  datePreset,
  defaultViewState,
  isFilterSet,
  chartMeasureAvailable,
  isViewDirty,
  localDate,
  searchParamsToViewState,
  shownColumns,
  viewStateToQuery,
  viewStateToSearchParams,
  type ColumnTotal,
  type FilterValue,
  type ReportCatalogueEntry,
  type ReportChartSpec,
  type ReportHighlight,
  type ReportKey,
  type ReportQuery,
  type ReportResult,
  type ReportView,
  type ReportViewState,
} from "@/lib/api/reports";
import {
  useReport,
  useReportDefinition,
  useReportFacetRows,
  useReportViews,
} from "@/lib/api/reports/hooks";
import {
  formatDay,
  useReportLabels,
  useReportsT,
  useReportWorkspace,
  zoneShort,
  type ReportLabels,
} from "./context";
import { TotalCell } from "./cells";
import { ReportFilterBar, facetOptions } from "./filter-bar";
import { ReportTable, ReportTableSkeleton } from "./report-table";
import { ReportChart, CHART_HEIGHT } from "./report-chart";
import { ExportMenu, ViewsMenu } from "./actions";
import { ReportFindings } from "./ai";
import { ScheduleDialog } from "./schedule-dialog";

/** The chart's legend and "Show table" sit on the title's line from tablet up (no empty row under the title). */
export const CHART_HOST =
  "md:[&_figure>div:first-child]:-mt-7 md:[&_figure>div:first-child]:min-h-7 md:[&_figure>div:first-child]:ps-[40%]";

/** Header facts per report (dedicated pages): the totals that answer the report's question at a glance. */
const FACTS: Record<ReportKey, { column: string; tone?: "warn" }[]> = {
  "order-book": [
    { column: "balance_value_base" },
    { column: "delay_days", tone: "warn" },
  ],
  "shipment-register": [
    { column: "value_base" },
    { column: "exceptions", tone: "warn" },
  ],
  "pending-documents": [],
  ageing: [{ column: "total_base" }, { column: "invoices" }],
  realisation: [{ column: "outstanding_base" }],
  incentives: [{ column: "amount" }, { column: "age_days" }],
  "export-register": [{ column: "fob_base" }],
  lc: [{ column: "balance_base" }],
  sales: [{ column: "value_base" }],
  margin: [{ column: "revenue_base" }, { column: "variance_base" }],
  freight: [{ column: "freight_base" }, { column: "per_teu_base" }],
  licences: [{ column: "eo_balance_base" }, { column: "eo_required_base" }],
};

function FactValue({
  total,
  col,
}: {
  total: ColumnTotal | undefined;
  col: ReportResult["columns"][number];
}) {
  if (!total || (total.kind === "money" && !total.values.length)) return <span className="text-ink-4">—</span>;
  if (
    total.kind === "money" &&
    total.values.length === 1 &&
    total.values[0].amount !== null
  ) {
    const m = total.values[0] as { amount: string; currency: string };
    return (
      <span
        title={`${formatDecimal(m.amount)} ${m.currency}`}
        dir="ltr"
        className="text-[22px] font-semibold leading-7 tracking-[-0.01em] text-ink"
      >
        {formatMoneyCompact(m)}
      </span>
    );
  }
  return (
    <span
      dir="ltr"
      className="text-[22px] font-semibold leading-7 tracking-[-0.01em] [&_*]:!text-[inherit]"
    >
      <TotalCell total={total} col={col} />
    </span>
  );
}

function ReportFacts({
  result,
  labels,
  hidden,
}: {
  result: ReportResult;
  labels: ReportLabels;
  hidden: string[];
}) {
  const { tl, has } = useReportsT();
  // The HTTP ageing report has one row per invoice. The grouped demo instead
  // returns total_base and an invoices aggregate across buyer/currency rows.
  const invoiceRows = result.key === "ageing" && result.columns.some((c) => c.key === "invoice_ref");
  const facts = (FACTS[result.key] ?? []).flatMap(({ column }) => {
    const key = invoiceRows && column === "total_base" ? "outstanding_base" : column;
    const col = result.columns.find((c) => c.key === key);
    const isHidden = hidden.includes(key);
    const useCount = invoiceRows && column === "invoices";
    // A summary unavailable in this report shape is not a permission denial.
    return col || isHidden || useCount ? [{ column, col, isHidden, useCount }] : [];
  });
  return (
    <dl
      className={cn(
        "m-0 grid grid-cols-2 gap-px overflow-hidden rounded-card border border-hairline bg-hairline",
        facts.length === 1 ? "md:grid-cols-2" : "md:grid-cols-3",
        facts.length === 1 && "max-md:grid-cols-2",
        facts.length === 2 && "max-md:[&>div:first-child]:col-span-2",
      )}
    >
      <div className="flex flex-col gap-1 bg-panel px-4 py-3">
        <dt className="text-[12px] text-ink-4">{tl("viewer.matching")}</dt>
        <dd
          dir="ltr"
          className="m-0 text-start text-[22px] font-semibold leading-7 tracking-[-0.01em] text-ink tabular-nums rtl:text-end"
        >
          {formatDecimal(String(result.total_count), 0)}
        </dd>
      </div>
      {facts.map(({ column, col, isHidden, useCount }) => {
        const columnKey = `columns.${result.key}.${column}`;
        const factKey = `facts.${column}`;
        return (
          <div
            key={column}
            className="flex min-w-0 flex-col gap-1 bg-panel px-4 py-3"
          >
            <dt className="truncate text-[12px] text-ink-4">
              {col && col.key === column ? labels.column(col) : has(columnKey) ? tl(columnKey) : has(factKey) ? tl(factKey) : tl("viewer.hiddenForRole")}
              {col?.aggregate === "max"
                ? ` · ${tl("viewer.agg.max")}`
                : col?.aggregate === "avg"
                  ? ` · ${tl("viewer.agg.avg")}`
                  : ""}
            </dt>
            <dd className="m-0 min-w-0">
              {isHidden ? (
                <span className="text-[13px] text-ink-4">
                  {tl("viewer.hiddenForRole")}
                </span>
              ) : useCount ? (
                <span className="text-[22px] font-semibold leading-7 tabular-nums">
                  {formatDecimal(String(result.total_count), 0)}
                </span>
              ) : !col || result.total_count === 0 ? (
                <span className="text-[22px] font-semibold leading-7 text-ink-4">
                  —
                </span>
              ) : (
                <FactValue total={result.totals[col.key]} col={col} />
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/* ------------------------------------------------------------------ loading / unavailable */

export function ViewerSkeleton({ reportKey }: { reportKey?: ReportKey }) {
  const { tl } = useReportsT();
  // Name the page in the breadcrumb while it loads (not the URL slug).
  useBreadcrumb(reportKey ? tl(`reports.${reportKey}.title`) : null);
  return (
    <>
      <div className="flex min-h-[52px] items-center justify-between gap-3 border-b border-line-soft px-4 py-2.5 md:px-6">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-8 w-28" />
      </div>
      <PageBody>
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-8 w-[220px]" />
          <Skeleton className="h-8 w-24" rounded="full" />
          <Skeleton className="h-8 w-28" rounded="full" />
          <Skeleton className="h-8 w-20" rounded="full" />
        </div>
        <Skeleton className="h-[76px] w-full" rounded="card" />
        <Skeleton className="w-full" rounded="card" />
        <ReportTableSkeleton columns={6} rows={8} />
      </PageBody>
    </>
  );
}

function PackNote({
  entry,
  labels,
}: {
  entry: Pick<ReportCatalogueEntry, "key" | "packs">;
  labels: ReportLabels;
}) {
  const { tl } = useReportsT();
  return (
    <StateScreen
      icon="globe"
      tone="neutral"
      eyebrow={labels.title(entry.key)}
      title={tl("viewer.notAvailable.packTitle")}
      actions={
        <ButtonLink href="/reports" variant="secondary">
          {tl("viewer.backToReports")}
        </ButtonLink>
      }
    >
      {entry.packs?.length
        ? tl("viewer.notAvailable.pack", {
            packs: entry.packs.map((p) => tl(`packs.${p}`)).join(", "),
          })
        : tl("viewer.notAvailable.packNone")}
    </StateScreen>
  );
}

/* ------------------------------------------------------------------ the viewer */

export function ReportViewer({ reportKey }: { reportKey: ReportKey }) {
  const definition = useReportDefinition(reportKey);
  const ws = useReportWorkspace();
  const homePack = definition.homePack ?? ws.homePack;
  const entryData = definition.data;
  const optionLabels = useMemo(() => {
    const out: Record<string, Record<string, string>> = {};
    for (const x of [
      ...(entryData?.columns ?? []),
      ...(entryData?.filters ?? []),
    ])
      if (x.option_labels) out[x.key] = { ...out[x.key], ...x.option_labels };
    return out;
  }, [entryData]);
  const labels = useReportLabels(
    reportKey,
    homePack,
    entryData?.group_by,
    optionLabels,
  );
  useBreadcrumb(labels.title(reportKey));

  if (definition.isPending) return <ViewerSkeleton />;
  if (definition.isError)
    return (
      <>
        <PageHeader title={labels.title(reportKey)} />
        <PageBody>
          <ErrorPanel
            error={definition.error}
            onRetry={() => definition.refetch()}
          />
        </PageBody>
      </>
    );
  const entry = definition.data;
  if (!entry)
    return <PackNote entry={{ key: reportKey, packs: [] }} labels={labels} />;
  if (entry.unavailable_reason === "pack_not_enabled")
    return <PackNote entry={entry} labels={labels} />;
  if (entry.unavailable_reason === "forbidden")
    return (
      <ShellNoAccess
        permission={entry.requires[0] as Permission}
        what={labels.title(reportKey)}
      />
    );
  return (
    <ReportScreen
      entry={entry}
      labels={labels}
      baseCurrency={definition.baseCurrency}
    />
  );
}

function ReportScreen({
  entry,
  labels,
  baseCurrency,
}: {
  entry: ReportCatalogueEntry;
  labels: ReportLabels;
  baseCurrency: string | null;
}) {
  const { tl } = useReportsT();
  const def = entry;
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const toast = useToast();
  const ws = useReportWorkspace();
  const now = useNow(60_000);
  const today = localDate(now, ws.timeZone);
  const title = labels.title(def.key);

  /* ---- URL state ---- */
  const parsed = useMemo(
    () => searchParamsToViewState(def, new URLSearchParams(sp.toString())),
    [def, sp],
  );
  const viewId = parsed.viewId;
  // A link with only `?view=` opens the saved view as it was saved; any other state in the URL wins.
  const urlHasState = useMemo(
    () => [...sp.keys()].some((k) => !["view", "schedule", "rate"].includes(k)),
    [sp],
  );
  const rateSource = (sp.get("rate") as ReportQuery["rate_source"]) ?? null;
  const scheduleParam = sp.get("schedule");

  /* ---- saved views ---- */
  const views = useReportViews(def.key);
  const current = views.data?.find((v) => v.id === viewId) ?? null;
  const state = useMemo(
    () => (current && !urlHasState ? current.state : parsed.state),
    [current, urlHasState, parsed.state],
  );

  const write = useCallback(
    (
      next: ReportViewState,
      opts: {
        view?: string | null;
        schedule?: string | null;
        rate?: string | null;
      } = {},
    ) => {
      const params = viewStateToSearchParams(
        def,
        next,
        opts.view === undefined ? viewId : opts.view,
      );
      const rate = opts.rate === undefined ? rateSource : opts.rate;
      if (rate) params.set("rate", rate);
      const sched = opts.schedule === undefined ? scheduleParam : opts.schedule;
      if (sched) params.set("schedule", sched);
      const qs = params.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
    },
    [def, viewId, rateSource, scheduleParam, router, pathname],
  );
  const patch = useCallback(
    (p: Partial<ReportViewState>) => write({ ...state, ...p }),
    [state, write],
  );

  /* ---- search (debounced into the URL) ---- */
  const [search, setSearch] = useState(state.q ?? "");
  const debounced = useDebounced(search, 250);
  useEffect(() => {
    if ((debounced || null) !== (state.q || null))
      patch({ q: debounced || null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);
  const [seenQ, setSeenQ] = useState(state.q);
  if (seenQ !== state.q) {
    // The URL changed under us (back button, a saved view): follow it, unless it is our own debounced write.
    setSeenQ(state.q);
    if ((state.q ?? "") !== debounced) setSearch(state.q ?? "");
  }

  const dirty = !!current && isViewDirty(state, current.state);
  const openView = (v: ReportView | null) =>
    write(v ? v.state : defaultViewState(def), { view: v?.id ?? null });

  /* ---- data ---- */
  const query = useMemo(
    () => ({ ...viewStateToQuery(state), rate_source: rateSource }),
    [state, rateSource],
  );
  const report = useReport(def.key, query);
  const first = report.first ?? null;
  // The server sends subtotals only for the groups on each page: collect them from every loaded page.
  const mergedGroups = useMemo(() => {
    const seen = new Map<string, ReportResult["groups"][number]>();
    for (const p of report.pages)
      for (const g of p.groups) if (!seen.has(g.key)) seen.set(g.key, g);
    return [...seen.values()];
  }, [report.pages]);
  const tableResult = useMemo(
    () => (first ? { ...first, groups: mergedGroups } : null),
    [first, mergedGroups],
  );
  const facets = useReportFacetRows(def.key);
  const options = useCallback(
    (key: string) => facetOptions(def, key, facets.data?.rows ?? [], labels),
    [def, facets.data, labels],
  );
  // Sales without a period to compare against has nothing for "Previous period" and "Change": leave them out
  // unless the person picked them, so every row doesn't read "Not stated".
  const noComparison =
    def.key === "sales" &&
    (!isFilterSet(state.filters.period as FilterValue) ||
      state.filters.compare === "none");
  const columns = useMemo(() => {
    if (!first) return [];
    const shown = shownColumns(first.columns, state.columns);
    return noComparison && !state.columns?.length
      ? shown.filter((c) => c.key !== "previous_base" && c.key !== "change")
      : shown;
  }, [first, state.columns, noComparison]);
  const hidden = first?.hidden_columns ?? entry.hidden_columns;

  /* ---- live updates: a quiet pulse, never a toast ---- */
  const [pulse, setPulse] = useState(0);
  useStreamEvent("", (e) => {
    if (
      /^(shipment|booking|container|sales_order|invoice|payment|document|letter_of_credit|realisation_certificate|inward_remittance|incentive|customs_declaration|licence|fx_rate)\./.test(
        e.type,
      )
    )
      setPulse(Date.now());
  });
  const updatedJustNow = pulse && now - pulse < 60_000;

  /* ---- AI evidence ---- */
  const [evidence, setEvidence] = useState<ReportHighlight | null>(null);
  const highlight = useMemo(
    () => (evidence ? new Set(evidence.row_ids) : undefined),
    [evidence],
  );

  /* ---- keyboard ---- */
  const searchRef = useRef<HTMLInputElement>(null);
  const groupRef = useRef<HTMLSelectElement>(null);
  const exportRef = useRef<HTMLButtonElement>(null);
  const [sheet, setSheet] = useState(false);
  useShortcut({
    id: "reports-search",
    keys: "/",
    group: "lists",
    label: tl("shortcuts.search"),
    run: (e) => (e.preventDefault(), searchRef.current?.focus()),
  });
  useShortcut({
    id: "reports-filters",
    keys: "f",
    group: "lists",
    label: tl("shortcuts.filters"),
    run: (e) => {
      e.preventDefault();
      if (window.innerWidth < 768) setSheet(true);
      else
        document
          .querySelector<HTMLElement>(
            "[data-report-filters] .rounded-full button, [data-report-filters] button.rounded-full",
          )
          ?.focus();
    },
  });
  useShortcut({
    id: "reports-group",
    keys: "shift+g",
    group: "lists",
    label: tl("shortcuts.group"),
    run: (e) => (e.preventDefault(), groupRef.current?.focus()),
  });
  useShortcut({
    id: "reports-export",
    keys: "e",
    group: "lists",
    label: tl("shortcuts.export"),
    run: (e) => {
      e.preventDefault();
      // Menu triggers open on keyboard or pointer, not on a synthetic click.
      const el = exportRef.current;
      el?.focus();
      el?.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
    },
  });
  useShortcut({
    id: "reports-rows",
    keys: "j",
    group: "lists",
    label: tl("shortcuts.rows"),
  });

  /* ---- chart ---- */
  const chartSpec: ReportChartSpec | null = useMemo(() => {
    if (!def.chart) return null;
    // A team view's chart may name a figure this viewer doesn't get (`display` isn't validated server-side): use the report's.
    const own = state.chart && chartMeasureAvailable(state.chart.measure, first?.columns) ? state.chart : null;
    const base = own ? { ...def.chart, ...own } : def.chart;
    // A chart of a figure this role can't see has nothing to draw: the table carries the page.
    if (hidden.includes(base.measure)) return null;
    // Sales: the chart follows the chosen dimension.
    return def.key === "sales" ? { ...base, dimension: "dimension" } : base;
  }, [def.chart, def.key, state.chart, hidden, first?.columns]);
  const showChart = !!chartSpec && state.show !== "table";
  const showTable = state.show !== "chart" || !chartSpec;
  const sideBySide =
    showChart && showTable && columns.length > 0 && columns.length <= 7;
  const sideClass =
    columns.length <= 5
      ? "wide:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] wide:items-start"
      : "ultra:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] ultra:items-start";
  const sideWide = columns.length <= 5;

  const drill = (f: { key: string; value: FilterValue }) =>
    patch({ filters: { ...state.filters, [f.key]: f.value } });
  const filtersSet = Object.values(state.filters).some((v) =>
    isFilterSet(v as FilterValue),
  );
  const exportCols = columns.map((c) => c.key);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast(tl("viewer.linkCopied"), { tone: "ok" });
    } catch {
      toast(tl("viewer.linkFailed"), { tone: "warn" });
    }
  };

  const asOf = first
    ? tl("viewer.asOf", {
        date: formatDay(first.as_of),
        zone: zoneShort(first.time_zone, now),
      })
    : null;
  const err = report.query.error;
  const packError = err instanceof ApiError && err.code === "pack_not_enabled";

  if (packError) return <PackNote entry={entry} labels={labels} />;
  if (err instanceof ApiError && err.kind === "forbidden")
    return (
      <ShellNoAccess permission={def.requires[0] as Permission} what={title} />
    );

  const rateLabel = first?.rates[0]
    ? tl("viewer.baseNote", {
        source: tl(`rates.${first.rates[0].source}`),
        date: formatDay(first.rates[0].rate_date),
      })
    : null;

  return (
    <div data-screen={def.screen} className="contents">
      <PageHeader
        title={title}
        crumbs={[
          { label: tl("catalogue.title"), href: "/reports" },
          { label: title },
        ]}
        meta={
          <span className="inline-flex items-center gap-2">
            {asOf}
            {first && (
              <span>· {tl("viewer.rows", { count: first.total_count })}</span>
            )}
            {updatedJustNow ? (
              <span className="inline-flex items-center gap-1 text-ok-ink">
                <span
                  aria-hidden="true"
                  className="size-1.5 animate-pulse rounded-full bg-ok"
                />
                {tl("viewer.updated")}
              </span>
            ) : null}
          </span>
        }
        actions={
          <>
            <ViewsMenu
              def={def}
              views={views.data ?? []}
              current={current}
              state={state}
              dirty={dirty}
              onOpen={openView}
              onSaved={(v) => write(v.state, { view: v.id })}
              userId={ws.userId}
              canManageTeam={ws.permissions.includes("tenant:manage")}
            />
            <Button
              size="md"
              icon={<IconCalendar size={14} />}
              onClick={() => write(state, { schedule: "new" })}
              className="max-md:hidden"
            >
              {tl("schedule.new")}
            </Button>
            <ExportMenu
              def={def}
              query={query}
              columns={exportCols}
              rowCount={first?.total_count ?? null}
              viewId={current?.id ?? null}
              asOf={first?.as_of ?? null}
              title={title}
              triggerRef={exportRef}
              className="max-md:hidden"
            />
            <DropdownMenu
              label={tl("viewer.more")}
              items={[
                {
                  key: "link",
                  label: tl("viewer.copyLink"),
                  icon: <IconLink size={14} />,
                  onSelect: copyLink,
                },
                {
                  key: "print",
                  label: tl("viewer.print"),
                  icon: <IconPrint size={14} />,
                  onSelect: () => window.print(),
                },
                {
                  key: "schedules",
                  label: tl("schedule.list"),
                  icon: <IconCalendar size={14} />,
                  onSelect: () => router.push("/reports/schedules"),
                },
              ]}
              trigger={
                <Button
                  size="md"
                  variant="ghost"
                  aria-label={tl("viewer.more")}
                  className="px-2"
                >
                  <IconMore size={16} />
                </Button>
              }
            />
          </>
        }
      />
      <PageBody className="max-md:pb-28">
        <p className="m-0 -mt-1 max-w-[760px] text-[13.5px] text-ink-3">
          {labels.description(def.key)}
        </p>
        <ReportFilterBar
          def={def}
          state={state}
          onChange={patch}
          labels={labels}
          ctx={{
            now,
            timeZone: ws.timeZone,
            fiscalStartMonth: ws.fiscalStartMonth,
          }}
          options={options}
          columns={
            first?.columns ?? def.columns.filter((c) => !hidden.includes(c.key))
          }
          search={search}
          onSearch={setSearch}
          searchRef={searchRef}
          groupRef={groupRef}
          sheetOpen={sheet}
          onSheetOpen={setSheet}
          chartable={!!chartSpec}
          extra={
            def.key === "ageing" ||
            def.columns.some((c) => c.type === "money_base") ? (
              <label className="inline-flex items-center gap-2 text-[12.5px] text-ink-4 max-md:hidden">
                <span>{tl("viewer.rateSource")}</span>
                <select
                  value={rateSource ?? "reference"}
                  onChange={(e) =>
                    write(state, {
                      rate:
                        e.target.value === "reference" ? null : e.target.value,
                    })
                  }
                  className="h-8 rounded-control border border-control bg-panel pe-7 ps-2.5 text-[12.5px] font-medium text-ink-2 hover:bg-subtle touch:h-11"
                >
                  {(["reference", "bank", "manual"] as const).map((r) => (
                    <option key={r} value={r}>
                      {tl(`rates.${r}`)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null
          }
        />

        {hidden.length > 0 && (
          <p className="m-0 inline-flex items-center gap-2 self-start rounded-full border border-line bg-subtle px-3 py-1 text-[12.5px] text-ink-3">
            <IconInfo size={14} className="text-ink-4" />
            {tl("catalogue.hiddenColumns", { count: hidden.length })}
          </p>
        )}
        {first?.notes && first.notes.length > 0 && (
          <div
            role="note"
            aria-label={tl("viewer.notes")}
            className="m-0 flex items-start gap-2 rounded-control border border-line bg-subtle px-3 py-2 text-[13px] text-ink-3"
          >
            <IconInfo size={15} className="mt-0.5 shrink-0 text-ink-4" />
            <ul className="m-0 list-none space-y-1 p-0 break-words">
              {first.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
        )}
        {first && first.missing_rates.length > 0 && (
          <p
            role="status"
            className="m-0 flex items-start gap-2 rounded-control border border-warn-line bg-warn-tint px-3 py-2 text-[13px] text-warn-ink"
          >
            <IconAlert size={15} className="mt-0.5 shrink-0" />
            <span>
              {tl("viewer.missingRates", {
                currencies: first.missing_rates.join(", "),
              })}{" "}
              <Link
                href="/settings/fx-rates"
                className="font-medium underline underline-offset-2"
              >
                {tl("viewer.addRate")}
              </Link>
            </span>
          </p>
        )}

        {report.query.isPending ? (
          <>
            <Skeleton className="h-[76px] w-full" rounded="card" />
            {showChart && <Skeleton className="w-full" rounded="card" />}
            <ReportTableSkeleton
              columns={Math.min(
                7,
                def.columns.filter((c) => c.default_visible).length,
              )}
              rows={8}
            />
          </>
        ) : err && !first ? (
          <ErrorPanel error={err} onRetry={() => report.query.refetch()} />
        ) : first ? (
          <>
            {def.key === "sales" &&
              !isFilterSet(state.filters.period as FilterValue) && (
                <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-control border border-line bg-subtle px-3 py-2 text-[13px] text-ink-3">
                  {tl("viewer.salesPeriodHint")}
                  <Button
                    size="sm"
                    onClick={() =>
                      patch({
                        filters: {
                          ...state.filters,
                          period: datePreset(
                            "this_fy",
                            now,
                            ws.timeZone,
                            ws.fiscalStartMonth,
                          ),
                          compare: "previous_year",
                        },
                      })
                    }
                  >
                    {tl("viewer.salesCompareFy")}
                  </Button>
                </p>
              )}
            {(FACTS[def.key] ?? []).length > 0 && (
              <ReportFacts result={first} labels={labels} hidden={hidden} />
            )}
            <ReportFindings
              reportKey={def.key}
              query={query}
              onEvidence={setEvidence}
              activeEvidence={evidence}
            />
            {first.total_count === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-card border border-hairline bg-panel px-6 py-14 text-center">
                <svg
                  width="64"
                  height="48"
                  viewBox="0 0 64 48"
                  fill="none"
                  aria-hidden="true"
                  className="text-ink-6"
                >
                  <path
                    d="M6 42h52M12 42V24M24 42V14M36 42V30M48 42V20"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
                <h2 className="m-0 text-[15px] font-semibold text-ink">
                  {tl("viewer.empty.title")}
                </h2>
                <p className="m-0 max-w-[360px] text-[13.5px] text-ink-3">
                  {filtersSet || state.q
                    ? tl("viewer.empty.body")
                    : tl("viewer.empty.nothing")}
                </p>
                {(filtersSet || state.q) && (
                  <Button
                    onClick={() => {
                      setSearch("");
                      patch({ filters: {}, q: null });
                    }}
                  >
                    {tl("viewer.empty.clear")}
                  </Button>
                )}
              </div>
            ) : (
              <div
                className={cn(
                  "grid gap-4",
                  sideBySide ? sideClass : "grid-cols-1",
                )}
              >
                {showChart && chartSpec && (
                  <section
                    aria-label={tl("viewer.chartLabel")}
                    className={cn(
                      "min-w-0 rounded-card border border-hairline bg-panel p-4 shadow-raise",
                      !sideBySide && CHART_HOST,
                      sideBySide &&
                        (sideWide
                          ? "wide:sticky wide:top-[72px]"
                          : cn(
                              CHART_HOST,
                              "ultra:sticky ultra:top-[72px] ultra:[&_figure>div:first-child]:mt-0 ultra:[&_figure>div:first-child]:ps-0",
                            )),
                    )}
                  >
                    <h2
                      className={cn(
                        "m-0 mb-3 text-[13px] font-semibold leading-7 text-ink md:max-w-[38%] md:truncate ultra:max-w-none",
                        !(sideBySide && sideWide) && "md:mb-0",
                      )}
                    >
                      {tl(`charts.${def.key}`)}
                    </h2>
                    <ReportChart
                      def={def}
                      spec={chartSpec}
                      query={query}
                      labels={labels}
                      title={tl(`charts.${def.key}`)}
                      onDrill={drill}
                      onOpenRow={(href) => router.push(href)}
                      height={CHART_HEIGHT}
                    />
                  </section>
                )}
                {showTable && (
                  <section
                    aria-label={tl("viewer.tableLabel")}
                    className={cn(
                      "min-w-0",
                      report.query.isFetching &&
                        !report.isLoadingMore &&
                        "opacity-70 transition-opacity",
                    )}
                  >
                    <ReportTable
                      reportKey={def.key}
                      result={tableResult ?? first}
                      rows={report.items}
                      columns={columns}
                      labels={labels}
                      sort={state.sort}
                      onSort={(s) => patch({ sort: s })}
                      hasMore={report.hasMore}
                      loadingMore={report.isLoadingMore}
                      onLoadMore={() => void report.loadMore()}
                      highlight={highlight}
                      today={today}
                      now={now}
                    />
                  </section>
                )}
              </div>
            )}
            {rateLabel && (
              <p className="m-0 text-[12px] text-ink-4">
                {rateLabel}
                {first.rates.length > 0 && (
                  <span className="ms-1">
                    ·{" "}
                    {first.rates
                      .map((r) =>
                        tl("viewer.rateItem", {
                          currency: r.currency,
                          rate: r.rate,
                          base: baseCurrency ?? first.base_currency,
                        }),
                      )
                      .join(" · ")}
                  </span>
                )}
              </p>
            )}
          </>
        ) : null}
      </PageBody>

      {/* phones: the main actions stick to the bottom, above the tabs */}
      <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 flex gap-2 border-t border-line bg-panel/95 px-4 py-2.5 backdrop-blur md:hidden">
        <Button
          className="h-11 flex-1"
          icon={<IconCalendar size={14} />}
          onClick={() => write(state, { schedule: "new" })}
        >
          {tl("schedule.short")}
        </Button>
        <ExportMenu
          def={def}
          query={query}
          columns={exportCols}
          rowCount={first?.total_count ?? null}
          viewId={current?.id ?? null}
          asOf={first?.as_of ?? null}
          title={title}
          className="h-11 flex-1"
        />
      </div>

      <ScheduleDialog
        open={scheduleParam === "new"}
        onClose={() => write(state, { schedule: null })}
        target={{
          kind: "report",
          report_key: def.key,
          saved_view_id: current?.id ?? null,
        }}
        unsavedView={
          dirty ||
          (!current && (filtersSet || state.group_by !== def.default_group_by))
        }
      />
    </div>
  );
}
