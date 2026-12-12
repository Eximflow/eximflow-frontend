"use client";

/**
 * ReportTable: the rows of a report with the server's groups and totals (they cover every matching row, not
 * only the rows loaded), sticky header and totals, the reference column pinned, sortable headers, group headers
 * with counts and subtotals, a tone marker per row, row keyboard (J/K or ↑/↓, Enter opens), "Show more rows"
 * paging, and cards on phones (title, key facts, group sections with their subtotal, totals card first).
 */
import { useRouter } from "next/navigation";
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import {
  IconArrowDown,
  IconArrowUp,
  IconChevronDown,
  IconChevronRight,
} from "@/components/ui/icons";
import { usePhone } from "@/components/patterns";
import type {
  ColumnTotal,
  ReportColumn,
  ReportKey,
  ReportResult,
  ReportRow,
} from "@/lib/api/reports";
import type { Tone } from "@/lib/api/core/types";
import { formatMonthKey, useReportsT, type ReportLabels } from "./context";
import { isNumericColumn, ReportCell, TotalCell } from "./cells";

const TONE_BAR: Partial<Record<Tone, string>> = {
  block: "bg-block",
  warn: "bg-warn",
};

export function widthOf(col: ReportColumn): number {
  switch (col.type) {
    case "ref":
      return 140;
    case "party":
      return 220;
    case "person":
      return 170;
    case "money":
    case "money_base":
      return 150;
    case "quantity":
      return 130;
    case "deadline":
      return 140;
    case "status":
      return 150;
    case "tracks":
      return 110;
    case "boolean":
      return 96;
    case "number":
    case "days":
    case "percent":
      return 100;
    case "date":
      return 116;
    default:
      return 160;
  }
}

export interface ReportTableProps {
  reportKey: ReportKey;
  /** First page: columns, groups, totals, group_by. */
  result: ReportResult;
  rows: ReportRow[];
  columns: ReportColumn[];
  labels: ReportLabels;
  sort: string | null;
  onSort?: (sort: string) => void;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  /** Rows to highlight (AI evidence). */
  highlight?: ReadonlySet<string>;
  today: string;
  now: number;
  /** Phone cards: the label for the totals card. */
  className?: string;
  /** Dashboard tables: no paging, no sticky max height. */
  compact?: boolean;
}

function groupTitle(
  labels: ReportLabels,
  groupBy: string | null,
  key: string,
  label: string,
  notStated: string,
): string {
  if (!key) return notStated;
  const l = labels.groupKey(groupBy, key, label);
  return groupBy?.endsWith("_month") || groupBy === "month"
    ? formatMonthKey(l)
    : l;
}

export function ReportTable({
  reportKey,
  result,
  rows,
  columns,
  labels,
  sort,
  onSort,
  hasMore,
  loadingMore,
  onLoadMore,
  highlight,
  today,
  now,
  className,
  compact,
}: ReportTableProps) {
  const { tl } = useReportsT();
  const phone = usePhone();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [focusIdx, setFocusIdx] = useState(0);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const grouped =
    !!result.group_by && result.groups.length > 0 && reportKey !== "sales";
  const sortKey = sort?.replace(/^-/, "") ?? null;
  const desc = !!sort?.startsWith("-");
  const notStated = tl("viewer.notStated");

  const sections = useMemo(() => {
    if (!grouped)
      return [
        {
          key: "__all",
          label: "",
          count: rows.length,
          totals: {} as Record<string, ColumnTotal>,
          rows,
        },
      ];
    const byKey = new Map<string, ReportRow[]>();
    for (const r of rows) {
      const k = r.group_key ?? "";
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k)!.push(r);
    }
    return result.groups
      .filter((g) => byKey.has(g.key))
      .map((g) => ({
        key: g.key,
        label: groupTitle(labels, result.group_by, g.key, g.label, notStated),
        count: g.count,
        totals: g.totals,
        rows: byKey.get(g.key)!,
      }));
  }, [grouped, rows, result.groups, result.group_by, labels, notStated]);

  const flat = useMemo(
    () => sections.flatMap((s) => (collapsed.has(s.key) ? [] : s.rows)),
    [sections, collapsed],
  );

  // Scroll the first highlighted row into view (AI evidence).
  useEffect(() => {
    if (!highlight?.size) return;
    const el = document.querySelector<HTMLElement>(
      `[data-row-id="${CSS.escape([...highlight][0])}"]`,
    );
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [highlight]);

  const focusRow = (i: number) => {
    const n = Math.max(0, Math.min(flat.length - 1, i));
    setFocusIdx(n);
    bodyRef.current
      ?.querySelector<HTMLElement>(`[data-row-index="${n}"]`)
      ?.focus();
  };

  const onRowKey = (
    e: KeyboardEvent<HTMLElement>,
    i: number,
    row: ReportRow,
  ) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowDown" || e.key === "j") {
      e.preventDefault();
      focusRow(i + 1);
    } else if (e.key === "ArrowUp" || e.key === "k") {
      e.preventDefault();
      focusRow(i - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      focusRow(0);
    } else if (e.key === "End") {
      e.preventDefault();
      focusRow(flat.length - 1);
    } else if (e.key === "Enter" && row.href && e.target === e.currentTarget) {
      e.preventDefault();
      router.push(row.href);
    }
  };

  const toggle = (k: string) =>
    setCollapsed((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  const totalsShown = columns.some((c) => result.totals[c.key]);
  const pinned = columns[0];

  /* ---------------------------------------------------------------- phone: cards */
  if (phone) {
    const title = columns.find((c) => c.pinned) ?? columns[0];
    const party = columns.find(
      (c) => c !== title && (c.type === "party" || c.type === "person"),
    );
    // The state column wins the badge slot over kinds (a licence's programme, a document's type).
    const status =
      columns.find((c) => c !== title && c.type === "status" && c.key === "status") ??
      columns.find((c) => c !== title && c.type === "status");
    const primary =
      [...columns].reverse().find((c) => c.type === "money_base") ??
      columns.find((c) => isNumericColumn(c) && c !== title);
    const facts = columns
      .filter(
        (c) =>
          c !== title &&
          c !== party &&
          c !== status &&
          c !== primary &&
          c.type !== "tracks",
      )
      .slice(0, 3);
    let index = -1;
    return (
      <div className={cn("flex flex-col gap-3", className)}>
        {totalsShown && !compact && (
          <section
            aria-label={tl("viewer.total")}
            className="rounded-card border border-line bg-subtle px-4 py-3"
          >
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <h3 className="m-0 text-[13px] font-semibold text-ink">
                {tl("viewer.total")}
              </h3>
              <span className="text-[12px] tabular-nums text-ink-4">
                {tl("viewer.rows", { count: result.total_count })}
              </span>
            </div>
            <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2">
              {columns
                .filter((c) => result.totals[c.key] && isNumericColumn(c))
                .slice(0, 4)
                .map((c) => (
                  <div key={c.key} className="min-w-0">
                    <dt className="truncate text-[11.5px] text-ink-4">
                      {labels.column(c)}
                    </dt>
                    <dd className="m-0 text-[13px]">
                      <TotalCell
                        total={result.totals[c.key]}
                        col={c}
                        align="start"
                      />
                    </dd>
                  </div>
                ))}
            </dl>
          </section>
        )}
        {sections.map((s) => (
          <section
            key={s.key}
            aria-label={grouped ? s.label : undefined}
            className="flex flex-col gap-2"
          >
            {grouped && (
              <button
                type="button"
                onClick={() => toggle(s.key)}
                aria-expanded={!collapsed.has(s.key)}
                className="flex min-h-11 items-center justify-between gap-3 px-1 text-start"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {collapsed.has(s.key) ? (
                    <IconChevronRight
                      size={14}
                      className="text-ink-4 rtl:-scale-x-100"
                    />
                  ) : (
                    <IconChevronDown size={14} className="text-ink-4" />
                  )}
                  <span className="truncate text-[13px] font-semibold text-ink">
                    {s.label}
                  </span>
                  <span className="text-[12px] tabular-nums text-ink-3">
                    {s.count}
                  </span>
                </span>
                {primary && s.totals[primary.key] && (
                  <span className="text-[12.5px]">
                    <TotalCell total={s.totals[primary.key]} col={primary} />
                  </span>
                )}
              </button>
            )}
            {!collapsed.has(s.key) &&
              s.rows.map((r) => {
                index += 1;
                const hl = highlight?.has(r.id);
                const body = (
                  <>
                    {r.tone && TONE_BAR[r.tone] && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "absolute inset-y-3 start-0 w-[3px] rounded-e-full",
                          TONE_BAR[r.tone],
                        )}
                      />
                    )}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold">
                          <ReportCell
                            col={title}
                            value={r.cells[title.key]}
                            row={r}
                            reportKey={reportKey}
                            labels={labels}
                            today={today}
                            now={now}
                          />
                        </div>
                        {party && (
                          <div className="mt-1 text-[12.5px]">
                            <ReportCell
                              col={party}
                              value={r.cells[party.key]}
                              row={r}
                              reportKey={reportKey}
                              labels={labels}
                              today={today}
                              now={now}
                            />
                          </div>
                        )}
                      </div>
                      <div className="flex max-w-[45%] shrink-0 flex-col items-end gap-1 text-[13px] [&>*]:max-w-full [&>*]:truncate">
                        {primary && (
                          <ReportCell
                            col={primary}
                            value={r.cells[primary.key]}
                            row={r}
                            reportKey={reportKey}
                            labels={labels}
                            today={today}
                            now={now}
                          />
                        )}
                        {status && (
                          <ReportCell
                            col={status}
                            value={r.cells[status.key]}
                            row={r}
                            reportKey={reportKey}
                            labels={labels}
                            today={today}
                            now={now}
                          />
                        )}
                      </div>
                    </div>
                    {facts.length > 0 && (
                      <dl className="m-0 mt-2.5 grid grid-cols-3 gap-x-3 gap-y-1 border-t border-hairline pt-2.5">
                        {facts.map((c) => (
                          <div key={c.key} className="min-w-0">
                            <dt className="truncate text-[11px] text-ink-4">
                              {labels.column(c)}
                            </dt>
                            <dd className="m-0 truncate text-[12.5px]">
                              <ReportCell
                                col={c}
                                value={r.cells[c.key]}
                                row={r}
                                reportKey={reportKey}
                                labels={labels}
                                today={today}
                                now={now}
                              />
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </>
                );
                const cls = cn(
                  "relative block rounded-card border bg-panel px-4 py-3 shadow-raise",
                  hl
                    ? "border-action ring-2 ring-action/25"
                    : "border-hairline",
                );
                return r.href ? (
                  <div
                    key={r.id}
                    data-row-id={r.id}
                    data-row-index={index}
                    className={cn(cls, "cursor-pointer active:bg-subtle")}
                    onClick={(e) =>
                      !(e.target as HTMLElement).closest("a,button") &&
                      router.push(r.href!)
                    }
                  >
                    {body}
                  </div>
                ) : (
                  <div key={r.id} data-row-id={r.id} className={cls}>
                    {body}
                  </div>
                );
              })}
          </section>
        ))}
        {!compact && (hasMore || result.total_count > rows.length) && (
          <div className="flex flex-col items-center gap-2 py-2">
            <span className="text-[12px] tabular-nums text-ink-4">
              {tl("viewer.rowsOf", {
                count: rows.length,
                total: result.total_count,
              })}
            </span>
            {hasMore && (
              <Button
                onClick={onLoadMore}
                loading={loadingMore}
                className="min-h-11 w-full"
              >
                {tl("viewer.loadMore")}
              </Button>
            )}
          </div>
        )}
      </div>
    );
  }

  /* ---------------------------------------------------------------- desktop: table */
  let index = -1;
  return (
    <div className={cn("flex flex-col", className)}>
      <div
        className={cn(
          "relative overflow-auto rounded-card border border-hairline bg-panel [overscroll-behavior-x:contain]",
          !compact && "max-h-[min(72vh,960px)]",
        )}
      >
        <table className="w-full min-w-max border-separate border-spacing-0 text-[13px]">
          <caption className="sr-only">{labels.title(reportKey)}</caption>
          <colgroup>
            {columns.map((c) => (
              <col key={c.key} style={{ width: widthOf(c) }} />
            ))}
          </colgroup>
          <thead className="sticky top-0 z-[3]">
            <tr>
              {columns.map((c, ci) => {
                const sorted = sortKey === c.key;
                const numeric = isNumericColumn(c);
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={
                      sorted ? (desc ? "descending" : "ascending") : undefined
                    }
                    className={cn(
                      "h-9 whitespace-nowrap border-b border-line bg-subtle px-3 text-[12px] font-medium text-ink-4",
                      numeric ? "text-end" : "text-start",
                      ci === 0 && "sticky start-0 z-[4] bg-subtle",
                    )}
                  >
                    {c.sortable && onSort ? (
                      <button
                        type="button"
                        onClick={() =>
                          onSort(sorted && !desc ? `-${c.key}` : c.key)
                        }
                        className={cn(
                          "hit-y inline-flex items-center gap-1 rounded-[4px] hover:text-ink focus-visible:outline-2 focus-visible:outline-action",
                          numeric && "flex-row-reverse",
                          sorted && "text-ink",
                        )}
                      >
                        {labels.column(c)}
                        {sorted ? (
                          desc ? (
                            <IconArrowDown size={12} />
                          ) : (
                            <IconArrowUp size={12} />
                          )
                        ) : (
                          <span
                            aria-hidden="true"
                            className="inline-block w-3"
                          />
                        )}
                      </button>
                    ) : (
                      labels.column(c)
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody ref={bodyRef}>
            {sections.map((s) => (
              <Fragment key={s.key}>
                {grouped && (
                  <tr className="bg-canvas">
                    <th
                      scope="rowgroup"
                      className="sticky start-0 z-[2] h-10 border-b border-hairline bg-canvas px-3 text-start font-normal"
                    >
                      <button
                        type="button"
                        onClick={() => toggle(s.key)}
                        aria-expanded={!collapsed.has(s.key)}
                        className="hit-y inline-flex max-w-[260px] items-center gap-1.5 rounded-[4px] text-[13px] font-semibold text-ink focus-visible:outline-2 focus-visible:outline-action"
                      >
                        {collapsed.has(s.key) ? (
                          <IconChevronRight
                            size={14}
                            className="shrink-0 text-ink-4 rtl:-scale-x-100"
                          />
                        ) : (
                          <IconChevronDown
                            size={14}
                            className="shrink-0 text-ink-4"
                          />
                        )}
                        <span className="truncate">{s.label}</span>
                        <span className="shrink-0 text-[12px] font-normal tabular-nums text-ink-3">
                          {s.count}
                        </span>
                      </button>
                    </th>
                    {columns.slice(1).map((c) => (
                      <td
                        key={c.key}
                        className={cn(
                          "border-b border-hairline px-3 text-[12.5px]",
                          isNumericColumn(c) ? "text-end" : "text-start",
                        )}
                      >
                        {s.totals[c.key] && isNumericColumn(c) ? (
                          <TotalCell total={s.totals[c.key]} col={c} />
                        ) : null}
                      </td>
                    ))}
                  </tr>
                )}
                {!collapsed.has(s.key) &&
                  s.rows.map((r) => {
                    index += 1;
                    const i = index;
                    const hl = highlight?.has(r.id);
                    return (
                      <tr
                        key={r.id}
                        data-row-id={r.id}
                        data-row-index={i}
                        tabIndex={i === focusIdx ? 0 : -1}
                        onFocus={() => setFocusIdx(i)}
                        onKeyDown={(e) => onRowKey(e, i, r)}
                        onClick={(e) => {
                          if (
                            !r.href ||
                            (e.target as HTMLElement).closest("a,button")
                          )
                            return;
                          if (e.metaKey || e.ctrlKey)
                            window.open(r.href, "_blank");
                          else router.push(r.href);
                        }}
                        className={cn(
                          "group outline-none",
                          r.href && "cursor-pointer",
                          hl
                            ? "bg-action/[0.07]"
                            : "hover:bg-subtle focus-visible:bg-subtle",
                        )}
                      >
                        {columns.map((c, ci) => (
                          <td
                            key={c.key}
                            className={cn(
                              "h-row border-b border-hairline px-3 align-middle",
                              isNumericColumn(c) ? "text-end" : "text-start",
                              ci === 0 &&
                                "sticky start-0 z-[1] bg-panel group-hover:bg-subtle group-focus-visible:bg-subtle",
                              ci === 0 &&
                                hl &&
                                "bg-[color-mix(in_oklab,var(--color-action)_7%,var(--color-panel))]",
                              ci === 0 &&
                                "group-focus-visible:shadow-[inset_2px_0_0_var(--color-action)]",
                            )}
                          >
                            {ci === 0 && r.tone && TONE_BAR[r.tone] && (
                              <span
                                aria-hidden="true"
                                className={cn(
                                  "absolute inset-y-2 start-0 w-[3px] rounded-e-full",
                                  TONE_BAR[r.tone],
                                )}
                              />
                            )}
                            <span
                              className={cn(
                                "block max-w-[320px] truncate",
                                ci === 0 && "relative",
                              )}
                            >
                              <ReportCell
                                col={c}
                                value={r.cells[c.key]}
                                row={r}
                                reportKey={reportKey}
                                labels={labels}
                                today={today}
                                now={now}
                                link={
                                  c === pinned || (ci === 0 && c.type === "ref")
                                }
                              />
                            </span>
                          </td>
                        ))}
                      </tr>
                    );
                  })}
              </Fragment>
            ))}
          </tbody>
          {totalsShown && (
            <tfoot className="sticky bottom-0 z-[3]">
              <tr>
                {columns.map((c, ci) => (
                  <td
                    key={c.key}
                    className={cn(
                      "border-t border-line bg-subtle px-3 py-2 align-top text-[12.5px]",
                      isNumericColumn(c) ? "text-end" : "text-start",
                      ci === 0 && "sticky start-0 z-[4]",
                    )}
                  >
                    {ci === 0 ? (
                      <span className="flex flex-col">
                        <span className="font-semibold text-ink">
                          {tl("viewer.total")}
                        </span>
                        <span className="text-[11.5px] tabular-nums text-ink-4">
                          {tl("viewer.rows", { count: result.total_count })}
                        </span>
                      </span>
                    ) : (
                      <TotalCell total={result.totals[c.key]} col={c} />
                    )}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {!compact && (hasMore || result.total_count > rows.length) && (
        <div className="flex items-center justify-between gap-3 px-1 pt-3">
          <span className="text-[12px] tabular-nums text-ink-4">
            {tl("viewer.rowsOf", {
              count: rows.length,
              total: result.total_count,
            })}
          </span>
          {hasMore && (
            <Button size="sm" onClick={onLoadMore} loading={loadingMore}>
              {tl("viewer.loadMore")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** Loading rows in the table's own shape (header, eight rows), so nothing jumps when data lands. */
export function ReportTableSkeleton({
  columns = 6,
  rows = 8,
}: {
  columns?: number;
  rows?: number;
}) {
  return (
    <div
      aria-hidden="true"
      className="overflow-hidden rounded-card border border-hairline bg-panel"
    >
      <div className="flex h-9 items-center gap-6 border-b border-line bg-subtle px-3">
        {Array.from({ length: columns }, (_, i) => (
          <span key={i} className="skeleton h-2.5 flex-1 rounded-full" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div
          key={r}
          className="flex h-row items-center gap-6 border-b border-hairline px-3 last:border-0"
        >
          {Array.from({ length: columns }, (_, i) => (
            <span
              key={i}
              className="skeleton h-3 flex-1 rounded-full"
              style={{
                opacity: 1 - r * 0.07,
                maxWidth: i === 0 ? 120 : undefined,
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
