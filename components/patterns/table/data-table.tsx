"use client";

// W-01 List page — the one table every list uses (plan §5.1): sticky header, resizable and reorderable columns,
// pinned first column, row hover actions, multi-select with a bulk bar, inline edit, group headers with sums,
// cursor infinite scroll, footer totals in base currency, row virtualisation, cards on phones.
import { getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type Row as TRow, type SortingState, type Updater } from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { errorMessage } from "@/lib/api/core";
import { cn } from "@/lib/cn";
import { IconChevronDown, IconChevronRight } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { Checkbox } from "../_adapters/display";
import { Menu, Popover, type MenuItem } from "../_adapters/menu";
import { isTyping, useLocalState, useMediaQuery } from "../hooks";
import { usePatternsT } from "../i18n";
import { IconColumns, IconDrag, IconEdit, IconMore } from "@/components/ui/icons";
import { compareValues, type Density, type ListState, type SortSpec } from "../list/url-state";
import { CellText, MoneyText, NotStated, TotalText } from "./cells";
import { groupRows, totalFor, totalsFor, type GroupDef, type Summable, type TotalValue } from "./totals";

export type ColumnKind = "text" | "ref" | "money" | "number" | "date" | "status" | "party";

export interface CellEdit<Row> {
  type: "text" | "number" | "select" | "date";
  options?: { value: string; label: string }[];
  /** The raw value the editor starts from (default: the column value as text). */
  get?: (row: Row) => string;
  /** Persist. Resolve when saved (the list refetches); reject to roll back with the error shown. */
  save: (row: Row, value: string) => Promise<unknown> | unknown;
  validate?: (value: string, row: Row) => string | null;
  canEdit?: (row: Row) => boolean;
}

export interface TableColumn<Row> extends Summable<Row> {
  id: string;
  header: string;
  /** Rendered content. Defaults by `kind` (money via `money`, else the value as text). */
  cell?: (row: Row) => ReactNode;
  kind?: ColumnKind;
  align?: "start" | "end";
  width?: number;
  minWidth?: number;
  sortable?: boolean;
  /** Can be hidden from the column picker (default true; the first column can't). */
  hideable?: boolean;
  /** Hidden until the person shows it. */
  hidden?: boolean;
  edit?: CellEdit<Row>;
  /** Where the value goes on a phone card. */
  card?: "title" | "subtitle" | "meta" | "badge" | "hidden";
}

export interface BulkAction<Row> {
  id: string;
  label: string;
  icon?: ReactNode;
  tone?: "danger";
  run: (rows: Row[], clear: () => void) => unknown;
  /** A reason the action can't run on this selection (shown as the tooltip), or null. */
  disabledReason?: (rows: Row[]) => string | null;
}

export interface DataTableProps<Row> {
  /** Accessible name, e.g. "Shipments". */
  label: string;
  rows: Row[];
  columns: TableColumn<Row>[];
  getRowId: (row: Row) => string;
  /** Bind sort, grouping and density to the list's URL state. */
  list?: ListState<Row> | ListState<never>;
  /** "client" sorts loaded rows here; "server" shows rows in the order given (the API sorted them). */
  sorting?: "client" | "server";
  groups?: GroupDef<Row>[];
  /** Group id when not bound to a list. */
  groupBy?: string | null;
  density?: Density;
  rowHref?: (row: Row) => string;
  onRowOpen?: (row: Row) => void;
  /** The row the person is looking at (keyboard focus or pointer), e.g. to drive a preview rail. */
  onRowActive?: (row: Row) => void;
  rowActions?: (row: Row) => MenuItem[];
  bulkActions?: BulkAction<Row>[];
  selectable?: boolean;
  /** Total matching rows on the server (footer says "100 of 137"). */
  totalCount?: number | null;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  loading?: boolean;
  /** Footer totals (default: on when a column sums). */
  footer?: boolean;
  /** Muted row (archived). */
  rowMuted?: (row: Row) => boolean;
  /** Phone card; default is built from the columns' `card` placement. */
  renderCard?: (row: Row) => ReactNode;
  /** Remember column order, visibility and widths for this table (per browser). */
  persistKey?: string;
  empty?: ReactNode;
  /** Fill the viewport below the table's top (default); false = natural height. */
  fill?: boolean;
  className?: string;
}

const SELECT_W = 44;
const ACTIONS_W = 48;
const ROW_H: Record<Density, number> = { compact: 36, comfortable: 44 };
const GROUP_H = 40;
const VIRTUAL_FROM = 80;

interface ColumnPrefs {
  order: string[];
  hidden: string[];
  widths: Record<string, number>;
}

const NO_PREFS: ColumnPrefs = { order: [], hidden: [], widths: {} };

function defaultWidth<Row>(c: TableColumn<Row>): number {
  switch (c.kind) {
    case "ref":
      return 156;
    case "money":
      return 160;
    case "number":
      return 110;
    case "date":
      return 128;
    case "status":
      return 148;
    case "party":
      return 220;
    default:
      return 180;
  }
}

function alignOf<Row>(c: TableColumn<Row>): "start" | "end" {
  return c.align ?? (c.kind === "money" || c.kind === "number" ? "end" : "start");
}

export function valueOf<Row>(c: Pick<TableColumn<Row>, "id" | "value" | "money">, row: Row): unknown {
  if (c.value) return c.value(row);
  if (c.money) return c.money(row)?.amount;
  return (row as Record<string, unknown>)[c.id];
}

function defaultCell<Row>(c: TableColumn<Row>, row: Row): ReactNode {
  if (c.cell) return c.cell(row);
  if (c.money) return <MoneyText value={c.money(row)} />;
  const v = valueOf(c, row);
  if (v === null || v === undefined || v === "") return <NotStated />;
  return <CellText className={c.kind === "ref" || c.kind === "number" ? "mono" : undefined}>{String(v)}</CellText>;
}

type Item<Row> = { type: "group"; key: string; label: string; count: number; totals: Record<string, TotalValue>; collapsed: boolean } | { type: "row"; row: TRow<Row>; index: number };

function isInteractive(target: EventTarget | null, until: HTMLElement): boolean {
  // A click inside a portal (the row's action menu, a dialog it opened) bubbles here through React, not the DOM.
  if (!(target instanceof Node) || !until.contains(target)) return true;
  for (let el = target as HTMLElement | null; el && el !== until; el = el.parentElement) {
    if (el.matches("a, button, input, select, textarea, label, [data-no-row-click]")) return true;
  }
  return false;
}

// ---------- inline edit ----------

function EditableCell<Row>({ row, col, children }: { row: Row; col: TableColumn<Row>; children: ReactNode }) {
  const t = usePatternsT();
  const toast = useToast();
  const edit = col.edit!;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const initial = edit.get ? edit.get(row) : String(valueOf(col, row) ?? "");
  const ref = useRef<HTMLInputElement & HTMLSelectElement>(null);

  // The saved value arrived from the server (or the row changed under us): drop the optimistic text.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    if (pending !== null) setPending(null);
  }

  useEffect(() => {
    if (editing) requestAnimationFrame(() => ref.current?.focus());
  }, [editing]);

  if (edit.canEdit && !edit.canEdit(row)) return <>{children}</>;

  const commit = async () => {
    if (draft === initial) {
      setEditing(false);
      return;
    }
    const problem = edit.validate?.(draft, row) ?? null;
    if (problem) {
      setError(problem);
      return;
    }
    setEditing(false);
    setError(null);
    setPending(draft);
    try {
      await edit.save(row, draft);
    } catch (err) {
      setPending(null);
      toast(t("table.editFailed", { field: col.header, error: errorMessage(err) }), { tone: "block" });
    }
  };

  if (editing) {
    const cls = cn(
      "h-[calc(100%-8px)] w-full min-w-0 rounded-[6px] border bg-panel px-2 text-[13px] text-ink outline-none",
      error ? "border-block" : "border-action shadow-[0_0_0_3px_var(--color-action-tint)]",
      alignOf(col) === "end" && "mono text-end",
    );
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        void commit();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setEditing(false);
        setError(null);
      }
    };
    return (
      <span className="relative flex h-full w-full items-center" data-no-row-click>
        {edit.type === "select" ? (
          <select ref={ref} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => void commit()} onKeyDown={keys} aria-label={t("table.editField", { field: col.header })} className={cls}>
            {edit.options?.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        ) : (
          <input
            ref={ref}
            type={edit.type === "date" ? "date" : "text"}
            inputMode={edit.type === "number" ? "decimal" : undefined}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setError(null);
            }}
            onBlur={() => void commit()}
            onKeyDown={keys}
            aria-label={t("table.editField", { field: col.header })}
            aria-invalid={!!error}
            className={cls}
          />
        )}
        {error && (
          <span role="alert" className="absolute start-0 top-full z-30 mt-1 whitespace-nowrap rounded-[6px] bg-block px-2 py-1 text-[11.5px] text-white shadow-lift">
            {error}
          </span>
        )}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        setDraft(initial);
        setEditing(true);
      }}
      aria-label={t("table.editFieldValue", { field: col.header, value: initial || t("common.notStated") })}
      className={cn("group/edit flex h-full w-full min-w-0 items-center gap-1 rounded-[6px] text-start hover:bg-hover/70", alignOf(col) === "end" && "justify-end")}
    >
      {pending !== null ? (
        <span className={cn("truncate opacity-60", alignOf(col) === "end" && "mono")} aria-busy="true">
          {pending}
        </span>
      ) : (
        <span className="min-w-0 truncate">{children}</span>
      )}
      <IconEdit size={12} className="shrink-0 text-ink-4 opacity-0 transition-opacity group-hover/edit:opacity-100 group-focus-visible/edit:opacity-100" />
    </button>
  );
}

// ---------- column picker ----------

function ColumnPicker<Row>({ columns, order, hidden, onChange, onReset }: { columns: TableColumn<Row>[]; order: string[]; hidden: string[]; onChange: (order: string[], hidden: string[]) => void; onReset: () => void }) {
  const t = usePatternsT();
  const move = (id: string, d: number) => {
    const i = order.indexOf(id);
    const j = i + d;
    if (i < 1 || j < 1 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next, hidden);
  };
  return (
    <Popover
      label={t("table.columns")}
      align="end"
      trigger={(p) => (
        <button {...p} type="button" aria-label={t("table.columns")} className="hit flex size-7 items-center justify-center rounded-control text-ink-4 hover:bg-hover hover:text-ink pointer-coarse:size-11">
          <IconColumns size={14} />
        </button>
      )}
    >
      <div className="flex w-[260px] flex-col p-1.5">
        <div className="px-2 pb-1.5 pt-1 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-4">{t("table.showColumns")}</div>
        {order.map((id, i) => {
          const c = columns.find((x) => x.id === id);
          if (!c) return null;
          const locked = i === 0 || c.hideable === false;
          const shown = !hidden.includes(id);
          return (
            <div key={id} className="flex min-h-8 items-center gap-2 rounded-control px-2 hover:bg-hover touch:min-h-11">
              <Checkbox id={`col-${id}`} checked={shown} disabled={locked} onChange={() => onChange(order, shown ? [...hidden, id] : hidden.filter((h) => h !== id))} />
              <label htmlFor={`col-${id}`} className="min-w-0 flex-1 truncate text-[13px] text-ink-2">
                {c.header}
              </label>
              {i > 0 && (
                <span className="flex">
                  <button type="button" onClick={() => move(id, -1)} disabled={i <= 1} aria-label={t("table.moveUp", { column: c.header })} className="flex size-6 items-center justify-center rounded text-ink-4 hover:text-ink disabled:opacity-30">
                    ↑
                  </button>
                  <button type="button" onClick={() => move(id, 1)} disabled={i === order.length - 1} aria-label={t("table.moveDown", { column: c.header })} className="flex size-6 items-center justify-center rounded text-ink-4 hover:text-ink disabled:opacity-30">
                    ↓
                  </button>
                </span>
              )}
            </div>
          );
        })}
        <div className="my-1 h-px bg-line-soft" />
        <button type="button" onClick={onReset} className="h-8 rounded-control px-2 text-start text-[13px] text-ink-3 hover:bg-hover">
          {t("table.resetColumns")}
        </button>
      </div>
    </Popover>
  );
}

// ---------- bulk bar ----------

export function BulkBar<Row>({ rows, actions, onClear }: { rows: Row[]; actions: BulkAction<Row>[]; onClear: () => void }) {
  const t = usePatternsT();
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && !isTyping(e) && onClear();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClear]);
  if (rows.length === 0) return null;
  return (
    <div role="region" aria-label={t("table.bulkBar")} className="pointer-events-none fixed inset-x-0 bottom-[calc(80px+env(safe-area-inset-bottom))] z-[90] flex justify-center px-3 shell:bottom-6">
      <div className="pointer-events-auto flex max-w-full animate-up items-center gap-1 overflow-x-auto rounded-[12px] border border-navy bg-ink py-1.5 ps-3.5 pe-1.5 text-[13px] text-on-ink shadow-lift [scrollbar-width:none]">
        <span className="whitespace-nowrap pe-2 font-medium" aria-live="polite">
          {t("table.selected", { count: rows.length })}
        </span>
        <span className="mx-1 h-5 w-px shrink-0 bg-on-ink/20" />
        {actions.map((a) => {
          const reason = a.disabledReason?.(rows) ?? null;
          return (
            <button
              key={a.id}
              type="button"
              disabled={!!reason}
              title={reason ?? undefined}
              onClick={() => a.run(rows, onClear)}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control px-2.5 hover:bg-on-ink/10 disabled:opacity-40 touch:h-11",
                a.tone === "danger" ? "text-block-line" : "text-on-ink",
              )}
            >
              {a.icon}
              {a.label}
            </button>
          );
        })}
        <button type="button" onClick={onClear} className="ms-1 h-8 shrink-0 whitespace-nowrap rounded-control px-2.5 text-on-ink/70 hover:bg-on-ink/10 hover:text-on-ink touch:h-11">
          {t("table.clearSelection")}
        </button>
      </div>
    </div>
  );
}

// ---------- phone cards ----------

function DefaultCard<Row>({ row, columns }: { row: Row; columns: TableColumn<Row>[] }) {
  const title = columns.find((c) => c.card === "title") ?? columns[0];
  const badge = columns.find((c) => c.card === "badge" || (!c.card && c.kind === "status"));
  const meta = columns.find((c) => c.card === "meta" || (!c.card && c.kind === "money"));
  const taken = new Set([title, badge, meta].filter(Boolean).map((c) => c!.id));
  const subtitle = columns.filter((c) => !taken.has(c.id) && c.card !== "hidden" && (c.card === "subtitle" || !c.card)).slice(0, 3);
  const [lead, ...rest] = subtitle;
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="flex items-center justify-between gap-3">
        <span className="min-w-0 text-[14px] font-medium text-ink">{defaultCell(title, row)}</span>
        {meta && <span className="shrink-0 text-end text-[13px]">{defaultCell(meta, row)}</span>}
      </span>
      {lead && <span className="min-w-0 truncate text-[13px] text-ink-2">{defaultCell(lead, row)}</span>}
      {(badge || rest.length > 0) && (
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-ink-3">
          {badge && <span className="shrink-0">{defaultCell(badge, row)}</span>}
          {rest.map((c) => (
            <span key={c.id} className="flex min-w-0 items-center gap-1">
              <span className="text-ink-4">{c.header}</span>
              <span className="min-w-0 truncate">{defaultCell(c, row)}</span>
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

// ---------- the table ----------

export function DataTable<Row>(props: DataTableProps<Row>) {
  const {
    label,
    rows,
    columns,
    getRowId,
    sorting: sortMode = "client",
    groups = [],
    rowHref,
    onRowOpen,
    onRowActive,
    rowActions,
    bulkActions = [],
    hasMore,
    loadingMore,
    onLoadMore,
    loading,
    totalCount,
    rowMuted,
    renderCard,
    persistKey,
    empty,
    fill = true,
    className,
  } = props;
  const list = props.list as ListState<Row> | undefined;
  const t = usePatternsT();
  const router = useRouter();
  // Cards wherever the shell is in its phone layout (< 900 px: phones and iPad portrait); two columns from 640 px.
  const phone = useMediaQuery("(max-width: 899.98px)");
  const selectable = props.selectable ?? bulkActions.length > 0;
  const density = props.density ?? list?.density ?? "comfortable";
  const rowH = ROW_H[density];
  const groupId = props.groupBy !== undefined ? props.groupBy : (list?.group ?? null);
  const groupDef = groups.find((g) => g.id === groupId) ?? null;

  // column prefs (order, hidden, widths) — per-viewer convenience
  const [prefs, setPrefs] = useLocalState<ColumnPrefs>(persistKey ? `eximflow:table:${persistKey}` : null, NO_PREFS);
  const ids = useMemo(() => columns.map((c) => c.id), [columns]);
  const order = useMemo(() => {
    const known = prefs.order.filter((id) => ids.includes(id));
    const rest = ids.filter((id) => !known.includes(id));
    const merged = [...known, ...rest];
    // The first declared column stays first (it is pinned: the reference).
    return [ids[0], ...merged.filter((id) => id !== ids[0])].filter(Boolean);
  }, [prefs.order, ids]);
  const hidden = useMemo(() => (prefs.hidden.length || prefs.order.length ? prefs.hidden : columns.filter((c) => c.hidden).map((c) => c.id)), [prefs, columns]);

  // sorting (bound to the URL when a list is given)
  const [localSort, setLocalSort] = useState<SortSpec[]>([]);
  const sort = list ? list.sort : localSort;
  const sortingState: SortingState = useMemo(() => sort.map((s) => ({ id: s.id, desc: s.desc })), [sort]);
  const onSortingChange = useCallback(
    (u: Updater<SortingState>) => {
      const next = (typeof u === "function" ? u(sortingState) : u).map((s) => ({ id: s.id, desc: s.desc }));
      if (list) list.set({ sort: next });
      else setLocalSort(next);
    },
    [list, sortingState],
  );

  const [selection, setSelection] = useState<Record<string, boolean>>({});
  const colDefs = useMemo<ColumnDef<Row>[]>(
    () =>
      columns.map((c) => ({
        id: c.id,
        accessorFn: (r: Row) => valueOf(c, r),
        header: c.header,
        size: prefs.widths[c.id] ?? c.width ?? defaultWidth(c),
        minSize: c.minWidth ?? 72,
        maxSize: 640,
        enableSorting: c.sortable !== false,
        sortingFn: (a: TRow<Row>, b: TRow<Row>, id: string) => compareValues(a.getValue(id), b.getValue(id)),
        sortUndefined: "last" as const,
      })),
    // widths are applied through columnSizing state below; defs only change with the columns
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [columns],
  );
  const [sizing, setSizing] = useState<Record<string, number>>(prefs.widths);
  const [prevWidths, setPrevWidths] = useState(prefs.widths);
  if (prevWidths !== prefs.widths) {
    setPrevWidths(prefs.widths);
    setSizing(prefs.widths);
  }

  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Table returns non-memoisable functions by design
  const table = useReactTable({
    data: rows,
    columns: colDefs,
    getRowId: (r) => getRowId(r),
    state: {
      sorting: sortingState,
      columnOrder: order,
      columnVisibility: Object.fromEntries(hidden.map((h) => [h, false])),
      columnSizing: sizing,
      rowSelection: selection,
    },
    onSortingChange,
    onColumnSizingChange: (u) => setSizing((prev) => (typeof u === "function" ? u(prev) : u)),
    onRowSelectionChange: (u) => setSelection((prev) => (typeof u === "function" ? u(prev) : u)),
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: sortMode === "client" ? getSortedRowModel() : undefined,
    manualSorting: sortMode === "server",
    enableMultiSort: true,
    isMultiSortEvent: (e) => (e as MouseEvent).shiftKey,
    columnResizeMode: "onChange",
    enableRowSelection: true,
  });

  // Persist widths when a resize ends.
  const resizing = table.getState().columnSizingInfo.isResizingColumn;
  const wasResizing = useRef<string | false>(false);
  useEffect(() => {
    if (wasResizing.current && !resizing) setPrefs((p) => ({ ...p, order, hidden, widths: { ...p.widths, ...sizing } }));
    wasResizing.current = resizing;
  }, [resizing, sizing, setPrefs, order, hidden]);

  const modelRows = table.getRowModel().rows;
  const byId = useMemo(() => new Map(modelRows.map((r) => [r.id, r])), [modelRows]);
  const visibleCols = table.getVisibleLeafColumns();
  const colById = useMemo(() => new Map(columns.map((c) => [c.id, c])), [columns]);
  const sumCols = useMemo(() => columns.filter((c) => c.sum), [columns]);
  const showFooter = (props.footer ?? sumCols.length > 0) && rows.length > 0;

  // Drop selections of rows that left the list.
  const selectedRows = useMemo(() => Object.keys(selection).filter((id) => selection[id] && byId.has(id)).map((id) => byId.get(id)!.original), [selection, byId]);
  const clearSelection = useCallback(() => setSelection({}), []);

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const items = useMemo<Item<Row>[]>(() => {
    if (!groupDef) return modelRows.map((row, index) => ({ type: "row", row, index }));
    const out: Item<Row>[] = [];
    let index = 0;
    for (const g of groupRows(
      modelRows.map((r) => r.original),
      groupDef,
      t("common.notStated"),
    )) {
      const isCollapsed = !!collapsed[g.key];
      out.push({ type: "group", key: g.key, label: g.label, count: g.rows.length, totals: totalsFor(g.rows, sumCols), collapsed: isCollapsed });
      if (!isCollapsed)
        for (const r of g.rows) {
          const row = byId.get(getRowId(r));
          if (row) out.push({ type: "row", row, index: index++ });
        }
      else index += g.rows.length;
    }
    return out;
  }, [groupDef, modelRows, collapsed, sumCols, byId, getRowId, t]);
  const rowItems = useMemo(() => items.filter((i): i is Extract<Item<Row>, { type: "row" }> => i.type === "row"), [items]);

  // ---- height: fill the viewport below the table ----
  const scrollRef = useRef<HTMLDivElement>(null);
  const [maxH, setMaxH] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (!fill || phone) return;
    const measure = () => {
      const el = scrollRef.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      setMaxH(Math.max(320, window.innerHeight - top - 24));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [fill, phone]);

  const virtual = items.length > VIRTUAL_FROM && !phone;
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (items[i]?.type === "group" ? GROUP_H : rowH),
    overscan: 12,
    enabled: virtual,
    initialRect: { width: 1200, height: 800 },
  });

  // ---- infinite scroll ----
  const loadIfNeeded = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !hasMore || loadingMore || !onLoadMore) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - rowH * 8) onLoadMore();
  }, [hasMore, loadingMore, onLoadMore, rowH]);
  useEffect(() => {
    loadIfNeeded();
  }, [items.length, loadIfNeeded]);
  // Phone cards scroll the page.
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!phone || !hasMore || !onLoadMore || typeof IntersectionObserver === "undefined") return;
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && !loadingMore && onLoadMore(), { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [phone, hasMore, loadingMore, onLoadMore]);

  // ---- keyboard: roving focus over rows ----
  const [focusIdx, setFocusIdx] = useState(0);
  const lastClicked = useRef<number | null>(null);
  const focusRow = (i: number) => {
    const idx = Math.max(0, Math.min(rowItems.length - 1, i));
    setFocusIdx(idx);
    const pos = items.indexOf(rowItems[idx]);
    if (virtual) virtualizer.scrollToIndex(pos, { align: "auto" });
    requestAnimationFrame(() => scrollRef.current?.querySelector<HTMLElement>(`[data-row-index="${idx}"]`)?.focus());
  };
  const open = (row: Row, e?: MouseEvent | KeyboardEvent) => {
    if (rowHref) {
      const href = rowHref(row);
      if (e && (e.metaKey || e.ctrlKey)) window.open(href, "_blank", "noopener");
      else router.push(href);
    } else onRowOpen?.(row);
  };
  const toggle = (index: number, shift: boolean) => {
    const target = rowItems[index]?.row;
    if (!target) return;
    const on = !selection[target.id];
    if (shift && lastClicked.current !== null) {
      const [a, b] = [lastClicked.current, index].sort((x, y) => x - y);
      setSelection((prev) => {
        const next = { ...prev };
        for (let i = a; i <= b; i++) {
          const r = rowItems[i]?.row;
          if (r) next[r.id] = on;
        }
        return next;
      });
    } else setSelection((prev) => ({ ...prev, [target.id]: on }));
    lastClicked.current = index;
  };
  const onRowKey = (e: KeyboardEvent<HTMLDivElement>, item: Extract<Item<Row>, { type: "row" }>) => {
    if (e.target !== e.currentTarget) return;
    const k = e.key;
    if (k === "ArrowDown" || k === "j") {
      e.preventDefault();
      focusRow(item.index + 1);
    } else if (k === "ArrowUp" || k === "k") {
      e.preventDefault();
      focusRow(item.index - 1);
    } else if (k === "Home") {
      e.preventDefault();
      focusRow(0);
    } else if (k === "End") {
      e.preventDefault();
      focusRow(rowItems.length - 1);
    } else if (k === "Enter" && (rowHref || onRowOpen)) {
      e.preventDefault();
      open(item.row.original, e);
    } else if ((k === " " || k === "x") && selectable) {
      e.preventDefault();
      toggle(item.index, e.shiftKey);
    }
  };

  // ---- header drag to reorder ----
  const [dragCol, setDragCol] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<string | null>(null);
  const reorder = (from: string, to: string) => {
    if (from === to || to === order[0] || from === order[0]) return;
    const next = order.filter((id) => id !== from);
    next.splice(next.indexOf(to) + (order.indexOf(from) < order.indexOf(to) ? 1 : 0), 0, from);
    setPrefs((p) => ({ ...p, order: next, hidden, widths: { ...p.widths, ...sizing } }));
  };
  const moveCol = (id: string, d: number) => {
    const i = order.indexOf(id);
    const j = i + d;
    if (i < 1 || j < 1 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setPrefs((p) => ({ ...p, order: next, hidden }));
  };

  // ---- layout ----
  const firstId = visibleCols[0]?.id;
  const pinOffset = selectable ? SELECT_W : 0;
  const colsWidth = visibleCols.reduce((s, c) => s + c.getSize(), 0);
  const baseWidth = (selectable ? SELECT_W : 0) + colsWidth + ACTIONS_W;
  // Fluid on wide screens (monitor, TV): spare width goes to the columns in proportion to their size, instead of an
  // empty gap before the row actions while names and descriptions truncate.
  const [boxWidth, setBoxWidth] = useState(0);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (phone || !el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setBoxWidth(el.clientWidth));
    ro.observe(el);
    setBoxWidth(el.clientWidth);
    return () => ro.disconnect();
  }, [phone]);
  // First the text and party columns grow (up to +240 px each), so names stop truncating; whatever is left is
  // shared by every column in proportion to its size.
  const growIds = visibleCols.filter((c) => c.id !== firstId && !(c.id in sizing) && ["text", "party", undefined].includes(colById.get(c.id)?.kind)).map((c) => c.id);
  const growBy = growIds.length && boxWidth > baseWidth ? Math.min(240, Math.floor((boxWidth - baseWidth) / growIds.length)) : 0;
  const grownCols = colsWidth + growBy * growIds.length;
  const spare = boxWidth > baseWidth + growBy * growIds.length ? boxWidth - baseWidth - growBy * growIds.length : 0;
  const sizeOf = (c: { id: string; getSize: () => number }) => {
    const grown = c.getSize() + (growBy && growIds.includes(c.id) ? growBy : 0);
    return spare > 0 && grownCols > 0 ? Math.floor(grown + (spare * grown) / grownCols) : grown;
  };
  const width = growBy || spare ? (selectable ? SELECT_W : 0) + visibleCols.reduce((s, c) => s + sizeOf(c), 0) + ACTIONS_W : baseWidth;
  const cellBase = "flex min-w-0 shrink-0 items-center px-3";
  const pinnedCls = "sticky z-[5] bg-inherit";
  const allChecked = rowItems.length > 0 && rowItems.every((i) => selection[i.row.id]);
  const someChecked = rowItems.some((i) => selection[i.row.id]);
  const footerTotals = useMemo(() => (showFooter ? totalsFor(rows, sumCols) : {}), [showFooter, rows, sumCols]);
  const footerIsBase = Object.values(footerTotals).some((v) => v.kind === "money" && v.base);

  const cellStyle = (id: string, size: number): CSSProperties => ({ width: size, ...(id === firstId ? { insetInlineStart: pinOffset } : {}) });

  if (phone) {
    return (
      <div className={cn("flex flex-col gap-2", className)}>
        {loading && rows.length === 0 ? (
          <TableSkeletonCards />
        ) : rows.length === 0 ? (
          empty
        ) : (
          <ul aria-label={label} className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-2 p-0 min-[640px]:grid-cols-[repeat(2,minmax(0,1fr))]">
            {items.map((it) =>
              it.type === "group" ? (
                <li key={`g-${it.key}`} className="col-span-full flex items-center justify-between gap-2 px-1 pt-3 text-[12px] font-medium uppercase tracking-[0.06em] text-ink-4">
                  <button type="button" onClick={() => setCollapsed((c) => ({ ...c, [it.key]: !c[it.key] }))} aria-expanded={!it.collapsed} className="flex min-h-11 items-center gap-1.5">
                    {it.collapsed ? <IconChevronRight size={12} className="rtl:-scale-x-100" /> : <IconChevronDown size={12} />}
                    {it.label}
                    <span className="mono normal-case text-ink-4">{it.count}</span>
                  </button>
                  {sumCols[0] && <TotalText total={it.totals[sumCols[0].id]} className="normal-case tracking-normal" />}
                </li>
              ) : (
                <li key={it.row.id} className={cn("flex min-w-0 items-stretch gap-2 rounded-card border border-hairline bg-panel", rowMuted?.(it.row.original) && "text-ink-4", selection[it.row.id] && "border-action bg-action-tint")}>
                  {selectable && (
                    <label className="flex w-11 shrink-0 items-center justify-center" aria-label={t("table.selectRow")}>
                      <Checkbox checked={!!selection[it.row.id]} onChange={() => toggle(it.index, false)} />
                    </label>
                  )}
                  <div
                    role={rowHref || onRowOpen ? "link" : undefined}
                    tabIndex={rowHref || onRowOpen ? 0 : undefined}
                    aria-label={renderCard ? undefined : String(valueOf(columns[0], it.row.original) ?? "")}
                    onClick={(e) => {
                      if (!isInteractive(e.target, e.currentTarget)) open(it.row.original, e);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && e.target === e.currentTarget) open(it.row.original, e);
                    }}
                    className={cn("flex min-h-14 min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-card py-3 pe-1 text-start outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--color-action)]", !selectable && "ps-3.5")}
                  >
                    {renderCard ? renderCard(it.row.original) : <DefaultCard row={it.row.original} columns={columns.filter((c) => !hidden.includes(c.id))} />}
                  </div>
                  {rowActions && (
                    <Menu
                      label={t("table.rowActions")}
                      items={rowActions(it.row.original)}
                      trigger={(p) => (
                        <button {...p} type="button" aria-label={t("table.rowActions")} className="flex w-11 shrink-0 items-center justify-center text-ink-4">
                          <IconMore size={16} />
                        </button>
                      )}
                    />
                  )}
                </li>
              ),
            )}
          </ul>
        )}
        {showFooter && (
          <div className="flex flex-col gap-1 rounded-card bg-subtle px-3.5 py-2.5 text-[12.5px]">
            <span className="text-ink-4">{footerIsBase ? t("table.totalBase") : t("table.total")}</span>
            {sumCols.map((c) => (
              <span key={c.id} className="flex justify-between">
                <span className="text-ink-3">{c.header}</span>
                <TotalText total={footerTotals[c.id]} />
              </span>
            ))}
          </div>
        )}
        <div ref={sentinel} />
        {hasMore && (
          <button type="button" onClick={onLoadMore} disabled={loadingMore} className="h-11 rounded-control border border-control bg-panel text-[13px] text-ink-3">
            {loadingMore ? t("common.loading") : t("table.loadMore")}
          </button>
        )}
        {bulkActions.length > 0 && <BulkBar rows={selectedRows} actions={bulkActions} onClear={clearSelection} />}
      </div>
    );
  }

  const renderRow = (it: Extract<Item<Row>, { type: "row" }>, style?: CSSProperties) => {
    const row = it.row;
    const selected = !!selection[row.id];
    const muted = rowMuted?.(row.original);
    const clickable = !!(rowHref || onRowOpen);
    return (
      <div
        key={row.id}
        role="row"
        aria-rowindex={it.index + 2}
        aria-selected={selectable ? selected : undefined}
        data-row-index={it.index}
        tabIndex={it.index === focusIdx ? 0 : -1}
        onFocus={() => {
          setFocusIdx(it.index);
          onRowActive?.(row.original);
        }}
        onPointerEnter={onRowActive ? () => onRowActive(row.original) : undefined}
        onKeyDown={(e) => onRowKey(e, it)}
        onClick={(e) => {
          if (isInteractive(e.target, e.currentTarget)) return;
          if (e.shiftKey && selectable) return toggle(it.index, true);
          if (clickable) open(row.original, e);
        }}
        style={{ height: rowH, width, ...style }}
        className={cn(
          "group/row flex min-w-full border-b border-line-soft text-[13px] outline-none transition-colors",
          selected ? "bg-action-tint" : "bg-panel hover:bg-subtle focus-visible:bg-subtle",
          "focus-visible:shadow-[inset_2px_0_0_var(--color-action)]",
          clickable && "cursor-pointer",
          muted && "text-ink-4",
        )}
      >
        {selectable && (
          <div role="cell" className={cn(cellBase, pinnedCls, "start-0 justify-center px-0")} style={{ width: SELECT_W }}>
            <Checkbox
              checked={selected}
              onChange={() => undefined}
              onClick={(e) => {
                e.stopPropagation();
                toggle(it.index, e.shiftKey);
              }}
              aria-label={t("table.selectRow")}
              tabIndex={-1}
            />
          </div>
        )}
        {row.getVisibleCells().map((cell) => {
          const c = colById.get(cell.column.id)!;
          const content = defaultCell(c, row.original);
          return (
            <div
              key={cell.id}
              role="cell"
              style={cellStyle(c.id, sizeOf(cell.column))}
              className={cn(cellBase, alignOf(c) === "end" && "justify-end text-end", c.id === firstId && cn(pinnedCls, "border-e border-transparent font-medium group-hover/row:border-line-soft"), c.edit && "px-1.5")}
            >
              {c.edit ? (
                <EditableCell row={row.original} col={c}>
                  {content}
                </EditableCell>
              ) : (
                content
              )}
            </div>
          );
        })}
        <div role="cell" className="sticky end-0 z-[4] ms-auto flex shrink-0 items-center justify-end bg-inherit pe-2" style={{ width: ACTIONS_W }}>
          {rowActions && (
            <Menu
              label={t("table.rowActions")}
              items={rowActions(row.original)}
              trigger={(p) => (
                <button
                  {...p}
                  type="button"
                  aria-label={t("table.rowActionsFor", { row: String(valueOf(columns[0], row.original) ?? "") })}
                  tabIndex={-1}
                  className="hit flex size-7 items-center justify-center rounded-control text-ink-4 opacity-0 transition-opacity touch:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100 group-hover/row:opacity-100 group-focus-within/row:opacity-100 aria-expanded:opacity-100 pointer-coarse:size-11"
                >
                  <IconMore size={16} />
                </button>
              )}
            />
          )}
        </div>
      </div>
    );
  };

  const renderGroup = (it: Extract<Item<Row>, { type: "group" }>, style?: CSSProperties) => (
    <div key={`g-${it.key}`} role="row" style={{ height: GROUP_H, width, ...style }} className="flex min-w-full border-b border-line bg-subtle text-[12.5px]">
      <div role="rowheader" className="sticky start-0 z-[5] flex shrink-0 items-center bg-subtle" style={{ width: pinOffset + (visibleCols[0] ? sizeOf(visibleCols[0]) : 0) }}>
        <button
          type="button"
          onClick={() => setCollapsed((c) => ({ ...c, [it.key]: !c[it.key] }))}
          aria-expanded={!it.collapsed}
          className="flex h-full min-w-0 flex-1 items-center gap-2 px-3 text-start font-medium text-ink-2 hover:text-ink"
        >
          {it.collapsed ? <IconChevronRight size={13} className="text-ink-4 rtl:-scale-x-100" /> : <IconChevronDown size={13} className="text-ink-4" />}
          <span className="truncate">{it.label}</span>
          <span className="mono rounded-full bg-control/60 px-1.5 text-[11px] text-ink-4">{it.count}</span>
        </button>
      </div>
      {visibleCols.slice(1).map((col) => {
        const c = colById.get(col.id)!;
        return (
          <div key={col.id} role="cell" style={{ width: sizeOf(col) }} className={cn(cellBase, "justify-end")}>
            {c.sum && <TotalText total={it.totals[c.id]} className="text-ink-2" />}
          </div>
        );
      })}
    </div>
  );

  const vItems = virtual ? virtualizer.getVirtualItems() : null;

  return (
    <div className={cn("relative flex min-w-0 flex-col", className)}>
      <div
        ref={scrollRef}
        role="table"
        aria-label={label}
        aria-rowcount={rows.length + 1}
        aria-busy={loading || undefined}
        onScroll={loadIfNeeded}
        style={{ maxHeight: fill ? maxH : undefined }}
        className={cn("relative min-h-[240px] overflow-auto rounded-card border border-hairline bg-panel [overscroll-behavior:contain]", !fill && "max-h-none")}
      >
        {/* header */}
        <div role="rowgroup" className="sticky top-0 z-20">
          <div role="row" className="flex min-w-full border-b border-line bg-subtle text-[12px] font-medium text-ink-4" style={{ width, height: 38 }}>
            {selectable && (
              <div role="columnheader" className={cn(cellBase, "sticky start-0 z-[6] justify-center bg-subtle px-0")} style={{ width: SELECT_W }}>
                <Checkbox
                  checked={allChecked}
                  indeterminate={!allChecked && someChecked}
                  onChange={() => setSelection(allChecked ? {} : Object.fromEntries(rowItems.map((i) => [i.row.id, true])))}
                  aria-label={allChecked ? t("table.deselectAll") : t("table.selectAll", { count: rowItems.length })}
                />
              </div>
            )}
            {table.getHeaderGroups()[0].headers.map((h) => {
              const c = colById.get(h.column.id)!;
              const sorted = h.column.getIsSorted();
              const pinned = c.id === firstId;
              const canSort = h.column.getCanSort();
              const groupable = groups.some((g) => g.id === c.id);
              const headerItems: MenuItem[] = [
                canSort && { id: "asc", label: t("table.sortAsc"), checked: sorted === "asc", onSelect: () => onSortingChange([{ id: c.id, desc: false }]) },
                canSort && { id: "desc", label: t("table.sortDesc"), checked: sorted === "desc", onSelect: () => onSortingChange([{ id: c.id, desc: true }]) },
                groupable && list && { id: "group", label: t("table.groupByThis"), separator: true, onSelect: () => list.set({ group: c.id }) },
                !pinned && { id: "left", label: t("table.moveLeft"), separator: true, disabled: order.indexOf(c.id) <= 1, onSelect: () => moveCol(c.id, -1) },
                !pinned && { id: "right", label: t("table.moveRight"), disabled: order.indexOf(c.id) >= order.length - 1, onSelect: () => moveCol(c.id, 1) },
                !pinned && c.hideable !== false && { id: "hide", label: t("table.hideColumn"), onSelect: () => setPrefs((p) => ({ ...p, order, hidden: [...hidden, c.id] })) },
              ].filter(Boolean) as MenuItem[];
              return (
                <div
                  key={h.id}
                  role="columnheader"
                  aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                  draggable={!pinned}
                  onDragStart={(e: DragEvent) => {
                    setDragCol(c.id);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragOver={(e: DragEvent) => {
                    if (!dragCol || pinned) return;
                    e.preventDefault();
                    setOverCol(c.id);
                  }}
                  onDragLeave={() => setOverCol((o) => (o === c.id ? null : o))}
                  onDrop={(e: DragEvent) => {
                    e.preventDefault();
                    if (dragCol) reorder(dragCol, c.id);
                    setDragCol(null);
                    setOverCol(null);
                  }}
                  onDragEnd={() => {
                    setDragCol(null);
                    setOverCol(null);
                  }}
                  style={cellStyle(c.id, sizeOf(h))}
                  className={cn(
                    "group/h relative flex min-w-0 shrink-0 items-center gap-1 ps-3 pe-1",
                    alignOf(c) === "end" && "justify-end",
                    pinned && "sticky z-[6] bg-subtle",
                    dragCol === c.id && "opacity-40",
                    overCol === c.id && dragCol !== c.id && "shadow-[inset_2px_0_0_var(--color-action)]",
                  )}
                >
                  {!pinned && <IconDrag size={12} aria-hidden="true" className="pointer-events-none absolute start-0.5 text-ink-6 opacity-0 group-hover/h:opacity-100" />}
                  {canSort ? (
                    <button
                      type="button"
                      onClick={(e) => h.column.toggleSorting(sorted === "asc", e.shiftKey)}
                      className={cn("flex min-h-6 min-w-8 items-center gap-1 truncate touch:min-h-11 rounded-[5px] py-1 hover:text-ink", sorted && "text-ink")}
                    >
                      <span className="truncate">{c.header}</span>
                      {sorted && <span aria-hidden="true">{sorted === "asc" ? "↑" : "↓"}</span>}
                    </button>
                  ) : (
                    <span className="truncate">{c.header}</span>
                  )}
                  {headerItems.length > 0 && (
                    <Menu
                      label={t("table.columnMenu", { column: c.header })}
                      items={headerItems}
                      align={alignOf(c) === "end" ? "end" : "start"}
                      trigger={(p) => (
                        <button {...p} type="button" aria-label={t("table.columnMenu", { column: c.header })} className="hit-y flex size-6 shrink-0 items-center justify-center rounded-[5px] text-ink-4 opacity-0 hover:bg-hover hover:text-ink focus-visible:opacity-100 group-hover/h:opacity-100 aria-expanded:opacity-100 touch:opacity-100">
                          <IconChevronDown size={12} />
                        </button>
                      )}
                    />
                  )}
                  {h.column.getCanResize() && (
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={t("table.resize", { column: c.header })}
                      aria-valuenow={h.getSize()}
                      tabIndex={0}
                      onMouseDown={h.getResizeHandler()}
                      onTouchStart={h.getResizeHandler()}
                      onDoubleClick={() => h.column.resetSize()}
                      onKeyDown={(e) => {
                        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                        e.preventDefault();
                        const next = Math.max(72, Math.min(640, h.getSize() + (e.key === "ArrowRight" ? 16 : -16)));
                        setSizing((s) => ({ ...s, [c.id]: next }));
                        setPrefs((p) => ({ ...p, order, hidden, widths: { ...p.widths, [c.id]: next } }));
                      }}
                      className={cn("absolute -end-1 top-0 z-10 h-full w-2 cursor-col-resize touch-none select-none after:absolute after:inset-y-2 after:start-[3px] after:w-0.5 after:rounded-full hover:after:bg-action focus-visible:after:bg-action", resizing === c.id && "after:bg-action")}
                    />
                  )}
                </div>
              );
            })}
            <div role="columnheader" className="sticky end-0 z-[6] ms-auto flex shrink-0 items-center justify-end bg-subtle pe-2" style={{ width: ACTIONS_W }}>
              <ColumnPicker
                columns={columns}
                order={order}
                hidden={hidden}
                onChange={(o, hd) => setPrefs((p) => ({ ...p, order: o, hidden: hd }))}
                onReset={() => setPrefs(NO_PREFS)}
              />
            </div>
          </div>
        </div>

        {/* body */}
        <div role="rowgroup" className="relative" style={vItems ? { height: virtualizer.getTotalSize() } : undefined}>
          {loading && rows.length === 0 ? (
            <TableSkeletonRows count={10} widths={visibleCols.map((c) => sizeOf(c))} rowH={rowH} selectable={selectable} />
          ) : rows.length === 0 ? (
            <div role="row" className="sticky start-0 w-full max-w-[100vw]">
              <div role="cell">{empty}</div>
            </div>
          ) : vItems ? (
            vItems.map((v) => {
              const it = items[v.index];
              const style: CSSProperties = { position: "absolute", top: 0, insetInlineStart: 0, transform: `translateY(${v.start}px)` };
              return it.type === "group" ? renderGroup(it, style) : renderRow(it, style);
            })
          ) : (
            items.map((it) => (it.type === "group" ? renderGroup(it) : renderRow(it)))
          )}
        </div>

        {(hasMore || loadingMore) && rows.length > 0 && (
          <div role="rowgroup" className="sticky start-0">
          <div role="row" className="flex h-12 items-center justify-center" style={{ width: "100%" }}>
          <div role="cell">
            {loadingMore ? (
              <span className="text-[12.5px] text-ink-4" aria-live="polite">
                {t("table.loadingMore")}
              </span>
            ) : (
              <button type="button" onClick={onLoadMore} className="h-8 rounded-control px-3 text-[12.5px] text-ink-3 hover:bg-hover touch:h-11">
                {t("table.loadMore")}
              </button>
            )}
          </div>
          </div>
          </div>
        )}

        {/* footer totals */}
        {showFooter && (
          <div role="rowgroup" className="sticky bottom-0 z-20">
            <div role="row" className="flex min-w-full border-t border-line bg-subtle text-[12.5px]" style={{ width, minHeight: 40 }}>
              {selectable && <div role="cell" className="sticky start-0 z-[6] shrink-0 bg-subtle" style={{ width: SELECT_W }} />}
              {visibleCols.map((col, i) => {
                const c = colById.get(col.id)!;
                return (
                  <div key={col.id} role="cell" style={cellStyle(c.id, sizeOf(col))} className={cn(cellBase, "py-2", alignOf(c) === "end" && "justify-end", i === 0 && "sticky z-[6] bg-subtle")}>
                    {i === 0 ? (
                      <span className="flex flex-col leading-tight">
                        <span className="font-medium text-ink-2">{totalCount && totalCount > rows.length ? t("table.rowsOf", { count: rows.length, total: totalCount }) : t("table.rows", { count: rows.length })}</span>
                        <span className="text-[11px] text-ink-4">{totalCount && totalCount > rows.length ? t("table.totalLoaded") : footerIsBase ? t("table.totalBase") : t("table.total")}</span>
                      </span>
                    ) : (
                      c.sum && <TotalText total={footerTotals[c.id] ?? totalFor(rows, c)} />
                    )}
                  </div>
                );
              })}
              <div className="ms-auto shrink-0" style={{ width: ACTIONS_W }} />
            </div>
          </div>
        )}
      </div>
      {bulkActions.length > 0 && <BulkBar rows={selectedRows} actions={bulkActions} onClear={clearSelection} />}
    </div>
  );
}

// ---------- skeletons (layout-matched) ----------

export function TableSkeletonRows({ count, widths, rowH, selectable }: { count: number; widths: number[]; rowH: number; selectable?: boolean }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: count }, (_, r) => (
        <div key={r} className="flex border-b border-line-soft" style={{ height: rowH }}>
          {selectable && <div className="shrink-0" style={{ width: SELECT_W }} />}
          {widths.map((w, i) => (
            <div key={i} className="flex shrink-0 items-center px-3" style={{ width: w }}>
              <span className="block h-3 animate-pulse rounded bg-canvas" style={{ width: `${40 + ((r * 7 + i * 13) % 45)}%`, animationDelay: `${r * 40}ms` }} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function TableSkeletonCards({ count = 6 }: { count?: number }) {
  return (
    <div aria-hidden="true" className="flex flex-col gap-2">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex flex-col gap-2.5 rounded-card border border-hairline bg-panel p-3.5">
          <span className="flex justify-between">
            <span className="block h-3.5 w-2/5 animate-pulse rounded bg-canvas" />
            <span className="block h-3.5 w-16 animate-pulse rounded-full bg-canvas" />
          </span>
          <span className="block h-3 w-3/5 animate-pulse rounded bg-canvas" />
          <span className="block h-3 w-1/3 animate-pulse rounded bg-canvas" />
        </div>
      ))}
    </div>
  );
}
