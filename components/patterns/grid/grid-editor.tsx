"use client";

// Grid editor (plan §5.6) — the line-item editor owners judge against Excel: spreadsheet keyboard navigation,
// paste from Excel with column mapping, per-cell validation, exact-decimal totals, in-cell picker, running total
// bar, undo/redo, fill down, row insert/duplicate/delete; stacked cards on phones.
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { getLocaleContext } from "@/lib/locale-context";
import { IconPlus } from "@/components/ui/icons";
import { Dialog } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { Menu, Popover } from "../_adapters/menu";
import { formatDecimal } from "../decimal";
import { usePhone } from "../hooks";
import { usePatternsT, type PatternsT } from "../i18n";
import { IconMore, IconRedo, IconUndo } from "@/components/ui/icons";
import {
  allErrors,
  applyPaste,
  cellValue,
  guessMapping,
  isBlankRow,
  isReadOnly,
  looksLikeHeader,
  normalize,
  parseTSV,
  scaleOf,
  toTSV,
  type GridColumn,
  type GridRow,
  type Messages,
  type PickerOption,
} from "./model";

export interface TotalItem {
  label: string;
  value: ReactNode;
  emphasis?: boolean;
}

export interface GridEditorProps<R extends GridRow> {
  label: string;
  columns: GridColumn<R>[];
  rows: R[];
  onChange: (rows: R[]) => void;
  /** A blank row (with a fresh id). */
  newRow: () => R;
  readOnly?: boolean;
  /** Items for the running total bar (subtotal, quantity, weight…). */
  totals?: (rows: R[]) => TotalItem[];
  /** Noun for one row ("line", "package"). */
  rowNoun?: string;
  /** Keep at least this many rows visible (blank rows are ignored when saving). */
  minRows?: number;
  className?: string;
}

interface Pos {
  r: number;
  c: number;
}

function messages(t: PatternsT): Messages {
  return {
    required: (header) => t("grid.required", { field: header }),
    number: t("form.number"),
    wholeNumber: t("form.wholeNumber"),
    decimals: (n) => t("form.decimals", { count: n }),
    min: (min) => t("form.min", { min }),
    choose: t("grid.chooseOption"),
    pick: t("grid.pickFromList"),
  };
}

function display<R extends GridRow>(col: GridColumn<R>, row: R): string {
  const v = cellValue(col, row);
  if (!v) return "";
  if (col.type === "select") return col.options?.find((o) => o.value === v)?.label ?? v;
  if (col.type === "picker") return col.picker?.display?.(row) ?? v;
  if (col.type === "decimal" || col.type === "money" || col.type === "number" || col.type === "computed") {
    const s = col.type === "computed" ? col.scale : scaleOf(col, row);
    const out = formatDecimal(v, { scale: s, locale: getLocaleContext().formatLocale });
    return out;
  }
  return v;
}

const numeric = (type: string) => type === "decimal" || type === "money" || type === "number" || type === "computed";

// ---------- paste mapping dialog ----------

function PasteMapping<R extends GridRow>({ data, columns, onCancel, onApply }: { data: string[][]; columns: GridColumn<R>[]; onCancel: () => void; onApply: (rows: string[][], mapping: (string | null)[]) => void }) {
  const t = usePatternsT();
  const [hasHeader, setHasHeader] = useState(() => looksLikeHeader(data[0], columns));
  const width = Math.max(...data.map((r) => r.length));
  const headers = hasHeader ? data[0] : Array.from({ length: width }, (_, i) => t("grid.pastedColumn", { n: i + 1 }));
  const body = hasHeader ? data.slice(1) : data;
  const [mapping, setMapping] = useState<(string | null)[]>(() => {
    const guess = hasHeader ? guessMapping(data[0], columns) : [];
    return Array.from({ length: width }, (_, i) => guess[i] ?? (hasHeader ? null : (columns.filter((c) => c.type !== "computed")[i]?.key ?? null)));
  });
  const editable = columns.filter((c) => c.type !== "computed");
  const mapped = mapping.filter(Boolean).length;
  return (
    <Dialog open onClose={onCancel} title={t("grid.pasteTitle", { count: body.length })} className="w-[min(860px,calc(100vw-24px))]">
      <div className="flex max-h-[calc(var(--dvh)*0.8)] flex-col">
        <div className="flex flex-col gap-3 overflow-auto p-5">
          <p className="m-0 text-[13.5px] text-ink-2">{t("grid.pasteBody")}</p>
          <label className="flex items-center gap-2 text-[13px] text-ink-3">
            <input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} className="accent-action" />
            {t("grid.firstRowHeaders")}
          </label>
          <div className="overflow-auto rounded-card border border-line">
            <table className="w-full border-collapse text-[12.5px]">
              <thead>
                <tr className="bg-subtle">
                  {headers.map((h, i) => (
                    <th key={i} className="min-w-[140px] border-b border-e border-line px-2 py-2 text-start align-top font-normal last:border-e-0">
                      <span className="mb-1.5 block truncate text-[11.5px] text-ink-4">{h || t("grid.pastedColumn", { n: i + 1 })}</span>
                      <select
                        value={mapping[i] ?? ""}
                        onChange={(e) => setMapping((m) => m.map((x, j) => (j === i ? e.target.value || null : x === e.target.value ? null : x)))}
                        aria-label={t("grid.mapColumn", { column: h || String(i + 1) })}
                        className={cn("h-8 w-full rounded-control border bg-panel px-1.5 text-[12.5px] outline-none focus:border-action", mapping[i] ? "border-action text-ink" : "border-control text-ink-4")}
                      >
                        <option value="">{t("grid.skipColumn")}</option>
                        {editable.map((c) => (
                          <option key={c.key} value={c.key}>
                            {c.header}
                          </option>
                        ))}
                      </select>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.slice(0, 4).map((r, ri) => (
                  <tr key={ri}>
                    {headers.map((_, i) => (
                      <td key={i} className={cn("max-w-[200px] truncate border-b border-e border-line-soft px-2 py-1.5 last:border-e-0", !mapping[i] && "text-ink-4 line-through")}>
                        {r[i] ?? ""}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {body.length > 4 && <p className="m-0 text-[12px] text-ink-4">{t("grid.andMore", { count: body.length - 4 })}</p>}
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-line-soft px-5 py-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onCancel} className="h-9 rounded-control px-3 text-[13px] text-ink-3 hover:bg-hover touch:h-11">
            {t("common.cancel")}
          </button>
          <button type="button" disabled={!mapped || !body.length} onClick={() => onApply(body, mapping)} className="h-9 rounded-control bg-ink px-3.5 text-[13px] font-medium text-on-ink disabled:opacity-50 touch:h-11">
            {t("grid.pasteRows", { count: body.length, columns: mapped })}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

// ---------- in-cell picker ----------

function PickerEditor<R extends GridRow>({ col, initial, onPick, onCancel, onText }: { col: GridColumn<R>; row?: R; initial: string; onPick: (o: PickerOption) => void; onCancel: () => void; onText: (text: string, move: "down" | "right" | "left" | null) => void }) {
  const t = usePatternsT();
  const [q, setQ] = useState(initial);
  const [results, setResults] = useState<PickerOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  const listId = useId();
  useEffect(() => {
    ref.current?.focus();
    const len = ref.current?.value.length ?? 0;
    ref.current?.setSelectionRange(len, len);
  }, []);
  useEffect(() => {
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading flag for the async search
    setLoading(true);
    const id = setTimeout(() => {
      col.picker!
        .search(q)
        .then((r) => {
          if (!live) return;
          setResults(r);
          setActive(0);
        })
        .finally(() => live && setLoading(false));
    }, 120);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [q, col.picker]);
  const create = col.picker?.createLabel && q.trim() ? col.picker.createLabel(q.trim()) : null;
  const count = results.length + (create ? 1 : 0);
  return (
    <div className="absolute inset-0 z-30">
      <input
        ref={ref}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        role="combobox"
        aria-expanded
        aria-controls={listId}
        aria-activedescendant={count ? `${listId}-${active}` : undefined}
        aria-label={col.header}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (count) setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + count) % count);
          } else if (e.key === "Enter" || e.key === "Tab") {
            e.preventDefault();
            if (results[active]) onPick(results[active]);
            else if (create && active === results.length) {
              col.picker?.onCreate?.(q.trim());
              onCancel();
            } else onText(q, e.key === "Tab" ? (e.shiftKey ? "left" : "right") : "down");
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
        className="size-full rounded-[3px] border-2 border-action bg-panel px-2 text-[13px] outline-none"
      />
      <ul id={listId} role="listbox" aria-label={col.header} className="absolute start-0 top-full mt-1 max-h-64 w-[max(100%,320px)] overflow-auto rounded-card border border-line bg-panel p-1 shadow-lift">
        {loading && results.length === 0 && <li className="px-2.5 py-2 text-[12.5px] text-ink-4">{t("common.loading")}</li>}
        {!loading && results.length === 0 && !create && <li className="px-2.5 py-2 text-[12.5px] text-ink-4">{t("grid.noMatches")}</li>}
        {results.map((o, i) => (
          <li
            key={o.value}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            onMouseDown={(e) => {
              e.preventDefault();
              onPick(o);
            }}
            onMouseEnter={() => setActive(i)}
            className={cn("flex cursor-pointer flex-col rounded-control px-2.5 py-1.5", i === active && "bg-hover")}
          >
            <span className="text-[13px] text-ink">{o.label}</span>
            {o.hint && <span className="mono text-[11.5px] text-ink-4">{o.hint}</span>}
          </li>
        ))}
        {create && (
          <li
            id={`${listId}-${results.length}`}
            role="option"
            aria-selected={active === results.length}
            onMouseDown={(e) => {
              e.preventDefault();
              col.picker?.onCreate?.(q.trim());
              onCancel();
            }}
            className={cn("mt-0.5 flex cursor-pointer items-center gap-1.5 rounded-control border-t border-line-soft px-2.5 py-2 text-[13px] text-action", active === results.length && "bg-hover")}
          >
            <IconPlus size={13} />
            {create}
          </li>
        )}
      </ul>
      <span className="sr-only" aria-live="polite">
        {t("grid.results", { count: results.length })}
      </span>
    </div>
  );
}

// ---------- the editor ----------

const ROW_NUM_W = 44;
const ROW_H = 36;

export function GridEditor<R extends GridRow>({ label, columns, rows, onChange, newRow, readOnly, totals, rowNoun, minRows = 1, className }: GridEditorProps<R>) {
  const t = usePatternsT();
  const toast = useToast();
  const phone = usePhone();
  const uid = useId().replace(/:/g, "");
  const msgs = useMemo(() => messages(t), [t]);
  const gridRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<Pos>({ r: 0, c: 0 });
  const [anchor, setAnchor] = useState<Pos>({ r: 0, c: 0 });
  const [editing, setEditing] = useState<{ r: number; c: number; draft: string } | null>(null);
  const [paste, setPaste] = useState<{ data: string[][]; at: Pos } | null>(null);
  const past = useRef<R[][]>([]);
  const future = useRef<R[][]>([]);
  const [hist, setHist] = useState({ past: 0, future: 0 });
  const bump = () => setHist({ past: past.current.length, future: future.current.length });
  const dragging = useRef(false);

  // Keep a minimum number of rows on screen.
  const shownRows = useMemo(() => {
    if (rows.length >= minRows) return rows;
    return [...rows];
  }, [rows, minRows]);
  const nRows = shownRows.length;
  const nCols = columns.length;
  const errors = useMemo(() => allErrors(shownRows, columns, msgs), [shownRows, columns, msgs]);
  const errorAt = useMemo(() => new Map(errors.map((e) => [`${e.row}:${e.col}`, e.message])), [errors]);

  const commit = useCallback(
    (next: R[]) => {
      past.current = [...past.current.slice(-99), rows];
      future.current = [];
      onChange(next);
      bump();
    },
     
    [rows, onChange],
  );

  const undo = () => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(rows);
    onChange(prev);
    bump();
  };
  const redo = () => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(rows);
    onChange(next);
    bump();
  };

  const sel = useMemo(() => ({ r0: Math.min(anchor.r, active.r), r1: Math.max(anchor.r, active.r), c0: Math.min(anchor.c, active.c), c1: Math.max(anchor.c, active.c) }), [anchor, active]);
  const inSel = (r: number, c: number) => r >= sel.r0 && r <= sel.r1 && c >= sel.c0 && c <= sel.c1;

  // Back to the grid after an edit, a paste or a new row. The layout effect below focuses it in the same commit that
  // removes the cell editor, so a key typed right after Tab or Enter never lands on <body>; the frame is a fallback
  // for calls that don't re-render.
  const refocus = useRef(false);
  const focusGrid = () => {
    refocus.current = true;
    requestAnimationFrame(() => {
      if (!refocus.current) return;
      refocus.current = false;
      gridRef.current?.focus({ preventScroll: true });
    });
  };
  useLayoutEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    gridRef.current?.focus({ preventScroll: true });
  });

  const move = (to: Pos, extend = false) => {
    const p = { r: Math.max(0, Math.min(nRows - 1, to.r)), c: Math.max(0, Math.min(nCols - 1, to.c)) };
    setActive(p);
    if (!extend) setAnchor(p);
  };

  // Follow the active cell once the person moves it; not on mount, so a grid below the fold doesn't scroll its page or drawer.
  const shownActive = useRef(active);
  useEffect(() => {
    if (shownActive.current === active) return;
    shownActive.current = active;
    document.getElementById(`${uid}-r${active.r}-c${active.c}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, uid]);

  const setCell = (r: number, c: number, raw: string, list: R[] = rows): R[] => {
    const col = columns[c];
    const next = [...list];
    while (next.length <= r) next.push(newRow());
    const row = next[r];
    if (isReadOnly(col, row)) return list;
    // Typed text in a picker cell resolves the way pasted text does ("CHM-IPA-99" → that product).
    const hit = col.type === "picker" && col.picker && raw.trim() ? col.picker.resolve?.(raw) : null;
    if (hit) next[r] = { ...row, ...col.picker!.onPick(row, hit), [`${col.key}__unresolved`]: undefined } as R;
    else next[r] = { ...row, [col.key]: normalize(col, raw), [`${col.key}__unresolved`]: col.type === "picker" && raw ? raw : undefined } as R;
    return next;
  };

  const startEdit = (p: Pos, initial?: string) => {
    if (readOnly) return;
    const row = shownRows[p.r];
    const col = columns[p.c];
    if (!row || isReadOnly(col, row)) {
      toast(col.type === "computed" ? t("grid.computed", { field: col.header }) : t("grid.readOnlyCell"), { tone: "info" });
      return;
    }
    setEditing({ r: p.r, c: p.c, draft: initial ?? (col.type === "picker" ? (col.picker?.display?.(row) ?? cellValue(col, row)) : cellValue(col, row)) });
  };

  const finishEdit = (value: string | null, then: "down" | "up" | "right" | "left" | null) => {
    if (!editing) return;
    const { r, c } = editing;
    let next = rows;
    if (value !== null) next = setCell(r, c, value);
    // Moving down past the last row adds a row (Excel-style entry).
    if (then === "down" && r === nRows - 1 && !isBlankRow(next[r] ?? newRow(), columns)) next = [...next, newRow()];
    if (next !== rows) commit(next);
    setEditing(null);
    const to = then === "down" ? { r: r + 1, c } : then === "up" ? { r: r - 1, c } : then === "right" ? (c === nCols - 1 ? { r: r + 1, c: 0 } : { r, c: c + 1 }) : then === "left" ? (c === 0 ? { r: r - 1, c: nCols - 1 } : { r, c: c - 1 }) : { r, c };
    setActive({ r: Math.max(0, Math.min(next.length - 1, to.r)), c: Math.max(0, Math.min(nCols - 1, to.c)) });
    setAnchor({ r: Math.max(0, Math.min(next.length - 1, to.r)), c: Math.max(0, Math.min(nCols - 1, to.c)) });
    focusGrid();
  };

  const clearSelection = () => {
    let next = rows;
    for (let r = sel.r0; r <= sel.r1; r++) for (let c = sel.c0; c <= sel.c1; c++) next = setCell(r, c, "", next);
    if (next !== rows) commit(next);
  };

  const selectedTSV = () => {
    const out: string[][] = [];
    for (let r = sel.r0; r <= sel.r1; r++) {
      const line: string[] = [];
      for (let c = sel.c0; c <= sel.c1; c++) {
        const col = columns[c];
        const row = shownRows[r];
        line.push(row ? (col.type === "select" || col.type === "picker" ? display(col, row) : cellValue(col, row)) : "");
      }
      out.push(line);
    }
    return toTSV(out);
  };

  const fillDown = () => {
    if (sel.r1 === sel.r0) return;
    let next = rows;
    for (let c = sel.c0; c <= sel.c1; c++) {
      const col = columns[c];
      const source = shownRows[sel.r0];
      if (col.type === "picker") {
        // A picked ID is not pasted search text. Preserve unresolved input only when the source also has it.
        const marker = `${col.key}__unresolved`;
        next = [...next];
        for (let r = sel.r0 + 1; r <= sel.r1; r++) {
          if (isReadOnly(col, next[r])) continue;
          next[r] = { ...next[r], ...col.picker?.copySelection?.(source, next[r]), [col.key]: source[col.key], [marker]: source[marker] };
        }
      } else {
        const src = cellValue(col, source);
        for (let r = sel.r0 + 1; r <= sel.r1; r++) next = setCell(r, c, src, next);
      }
    }
    commit(next);
    toast(t("grid.filledDown", { count: sel.r1 - sel.r0 }));
  };

  const insertRow = (at: number) => {
    const next = [...rows];
    next.splice(at, 0, newRow());
    commit(next);
    move({ r: at, c: 0 });
  };
  const deleteRows = (r0: number, r1: number) => {
    let next = rows.filter((_, i) => i < r0 || i > r1);
    if (next.length === 0) next = [newRow()];
    commit(next);
    move({ r: Math.min(r0, next.length - 1), c: active.c });
    toast(t("grid.rowsDeleted", { count: r1 - r0 + 1 }), { undo });
  };
  const duplicateRow = (r: number) => {
    const next = [...rows];
    next.splice(r + 1, 0, { ...rows[r], id: newRow().id });
    commit(next);
    move({ r: r + 1, c: active.c });
  };

  const nextError = () => {
    if (!errors.length) return;
    const after = errors.find((e) => e.row > active.r || (e.row === active.r && e.col > active.c)) ?? errors[0];
    move({ r: after.row, c: after.col });
    focusGrid();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (editing || e.target !== gridRef.current) return;
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key;
    const jump = mod && !e.altKey;
    if (k === "ArrowDown" && e.altKey && !mod && columns[active.c]?.type === "picker") {
      // Alt+↓ opens the product picker, as on any combobox; ↑/↓ then move through the results, Enter picks.
      e.preventDefault();
      startEdit(active);
    } else if (k === "ArrowDown" || k === "ArrowUp" || k === "ArrowLeft" || k === "ArrowRight") {
      e.preventDefault();
      const dr = k === "ArrowDown" ? 1 : k === "ArrowUp" ? -1 : 0;
      const dc = k === "ArrowRight" ? 1 : k === "ArrowLeft" ? -1 : 0;
      const to = jump ? { r: dr ? (dr > 0 ? nRows - 1 : 0) : active.r, c: dc ? (dc > 0 ? nCols - 1 : 0) : active.c } : { r: active.r + dr, c: active.c + dc };
      move(to, e.shiftKey);
    } else if (k === "Tab") {
      // Shift+Tab on the first cell (and Tab past the last one of a read-only grid) leaves the grid, so the
      // keyboard is never trapped in it (WCAG 2.1.2).
      if ((e.shiftKey && active.r === 0 && active.c === 0) || (!e.shiftKey && readOnly && active.c === nCols - 1 && active.r === nRows - 1)) return;
      e.preventDefault();
      if (e.shiftKey) move(active.c === 0 ? { r: active.r - 1, c: nCols - 1 } : { r: active.r, c: active.c - 1 });
      else if (active.c === nCols - 1 && active.r === nRows - 1 && !readOnly) {
        const next = [...rows, newRow()];
        commit(next);
        setActive({ r: nRows, c: 0 });
        setAnchor({ r: nRows, c: 0 });
      } else move(active.c === nCols - 1 ? { r: active.r + 1, c: 0 } : { r: active.r, c: active.c + 1 });
    } else if (k === "Home") {
      e.preventDefault();
      move({ r: jump ? 0 : active.r, c: 0 }, e.shiftKey);
    } else if (k === "End") {
      e.preventDefault();
      move({ r: jump ? nRows - 1 : active.r, c: nCols - 1 }, e.shiftKey);
    } else if (k === "Enter" && mod && e.shiftKey) {
      e.preventDefault();
      if (!readOnly) insertRow(active.r + 1);
    } else if (k === "Enter" && !mod) {
      e.preventDefault();
      if (e.shiftKey) move({ r: active.r - 1, c: active.c });
      else startEdit(active);
    } else if (k === "F2") {
      e.preventDefault();
      startEdit(active);
    } else if ((k === "Backspace" || k === "Delete") && mod && e.shiftKey) {
      e.preventDefault();
      if (!readOnly) deleteRows(sel.r0, sel.r1);
    } else if (k === "Backspace" || k === "Delete") {
      e.preventDefault();
      if (!readOnly) clearSelection();
    } else if (mod && (k === "z" || k === "Z")) {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (mod && (k === "y" || k === "Y")) {
      e.preventDefault();
      redo();
    } else if (mod && (k === "d" || k === "D")) {
      e.preventDefault();
      if (!readOnly) fillDown();
    } else if (mod && (k === "a" || k === "A")) {
      e.preventDefault();
      setAnchor({ r: 0, c: 0 });
      setActive({ r: nRows - 1, c: nCols - 1 });
    } else if (k === "Escape") {
      if (sel.r0 !== sel.r1 || sel.c0 !== sel.c1) {
        e.preventDefault();
        setAnchor(active);
      }
    } else if (k.length === 1 && !mod && !e.altKey) {
      e.preventDefault();
      startEdit(active, k);
    }
  };

  const onCopy = (e: ClipboardEvent<HTMLDivElement>) => {
    if (editing) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", selectedTSV());
    toast(t("grid.copied", { count: (sel.r1 - sel.r0 + 1) * (sel.c1 - sel.c0 + 1) }));
  };
  const onCut = (e: ClipboardEvent<HTMLDivElement>) => {
    if (editing || readOnly) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", selectedTSV());
    clearSelection();
  };
  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    if (editing || readOnly) return;
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;
    e.preventDefault();
    const data = parseTSV(text);
    if (!data.length) return;
    const width = Math.max(...data.map((r) => r.length));
    // A header row, or more columns than fit from here: ask how the columns map.
    if (looksLikeHeader(data[0], columns) || active.c + width > nCols) {
      setPaste({ data, at: active });
      return;
    }
    // One value into a multi-cell selection fills it (Excel behaviour).
    if (data.length === 1 && width === 1 && (sel.r1 > sel.r0 || sel.c1 > sel.c0)) {
      let next = rows;
      for (let r = sel.r0; r <= sel.r1; r++) for (let c = sel.c0; c <= sel.c1; c++) next = setCell(r, c, data[0][0], next);
      commit(next);
      return;
    }
    const res = applyPaste(rows, columns, data, { row: active.r, col: active.c }, newRow);
    commit(res.rows);
    setAnchor(active);
    setActive({ r: res.lastRow, c: Math.min(nCols - 1, active.c + width - 1) });
    toast(t("grid.pasted", { count: data.length }));
  };

  const pick = (o: PickerOption) => {
    if (!editing) return;
    const col = columns[editing.c];
    const next = [...rows];
    while (next.length <= editing.r) next.push(newRow());
    next[editing.r] = { ...next[editing.r], ...col.picker!.onPick(next[editing.r], o), [`${col.key}__unresolved`]: undefined } as R;
    commit(next);
    setEditing(null);
    // After picking a product the next useful cell is usually quantity.
    move({ r: editing.r, c: Math.min(nCols - 1, editing.c + 1) });
    focusGrid();
  };

  const totalItems = totals?.(shownRows.filter((r) => !isBlankRow(r, columns))) ?? [];
  const filled = shownRows.filter((r) => !isBlankRow(r, columns)).length;
  const template = `${ROW_NUM_W}px ${columns.map((c) => `minmax(${c.width ?? 120}px, ${c.width ?? 120}fr)`).join(" ")}`;
  const minGridWidth = ROW_NUM_W + columns.reduce((sum, c) => sum + (c.width ?? 120), 0);
  const activeError = errorAt.get(`${active.r}:${active.c}`);

  // ---------- phone: stacked cards ----------
  if (phone) {
    return (
      <section aria-label={label} className={cn("flex flex-col gap-2.5", className)}>
        {shownRows.map((row, ri) => (
          <div key={row.id} className="flex flex-col gap-2.5 rounded-card border border-hairline bg-panel p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-ink-4">{t("grid.lineN", { n: ri + 1 })}</span>
              {!readOnly && (
                <Menu
                  label={t("grid.rowActions", { n: ri + 1 })}
                  items={[
                    { id: "dup", label: t("grid.duplicateRow"), onSelect: () => duplicateRow(ri) },
                    { id: "del", label: t("grid.deleteRow"), tone: "danger", onSelect: () => deleteRows(ri, ri) },
                  ]}
                  trigger={(p) => (
                    <button {...p} type="button" aria-label={t("grid.rowActions", { n: ri + 1 })} className="flex size-11 items-center justify-center text-ink-4">
                      <IconMore size={16} />
                    </button>
                  )}
                />
              )}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {columns.map((col, ci) => {
                const err = errorAt.get(`${ri}:${ci}`);
                const ro = readOnly || isReadOnly(col, row);
                const unit = typeof col.unit === "function" ? col.unit(row) : col.unit;
                const wide = col.type === "picker" || col.type === "text";
                return (
                  <label key={col.key} className={cn("flex min-w-0 flex-col gap-1 text-[12px] text-ink-4", wide && "col-span-2")}>
                    {col.header}
                    {ro ? (
                      <span className={cn("min-h-11 py-2.5 text-[14px] text-ink", numeric(col.type) && "mono")}>
                        {display(col, row) || "—"} {unit && <span className="text-ink-4">{unit}</span>}
                      </span>
                    ) : col.type === "select" ? (
                      <select value={cellValue(col, row)} onChange={(e) => commit(setCell(ri, ci, e.target.value))} aria-invalid={!!err} className="h-11 rounded-control border border-control bg-panel px-2 text-[14px] text-ink aria-[invalid=true]:border-block">
                        <option value="">{t("form.choose")}</option>
                        {col.options?.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : col.type === "picker" ? (
                      <button type="button" onClick={() => (setActive({ r: ri, c: ci }), setEditing({ r: ri, c: ci, draft: display(col, row) }))} className={cn("relative flex h-11 items-center rounded-control border bg-panel px-3 text-start text-[14px] text-ink", err ? "border-block" : "border-control")}>
                        {display(col, row) || <span className="text-ink-4">{col.placeholder ?? t("grid.choose", { field: col.header })}</span>}
                        {editing && editing.r === ri && editing.c === ci && (
                          <PickerEditor col={col} row={row} initial={editing.draft} onPick={pick} onCancel={() => setEditing(null)} onText={() => setEditing(null)} />
                        )}
                      </button>
                    ) : (
                      <span className="flex">
                        <input
                          defaultValue={cellValue(col, row)}
                          key={cellValue(col, row)}
                          inputMode={numeric(col.type) ? "decimal" : undefined}
                          onBlur={(e) => e.target.value !== cellValue(col, row) && commit(setCell(ri, ci, e.target.value))}
                          aria-invalid={!!err}
                          className={cn("h-11 w-full min-w-0 rounded-control border border-control bg-panel px-3 text-[14px] text-ink outline-none focus:border-action aria-[invalid=true]:border-block", numeric(col.type) && "mono text-end", unit && "rounded-e-none")}
                        />
                        {unit && <span className="flex h-11 items-center rounded-e-control border border-s-0 border-control bg-subtle px-2 text-[13px]">{unit}</span>}
                      </span>
                    )}
                    {err && <span className="text-[12px] text-block-ink">{err}</span>}
                  </label>
                );
              })}
            </div>
          </div>
        ))}
        {!readOnly && (
          <button type="button" onClick={() => commit([...rows, newRow()])} className="flex h-11 items-center justify-center gap-1.5 rounded-card border border-dashed border-ink-6 text-[13px] text-ink-3">
            <IconPlus size={14} />
            {t("grid.addRow", { noun: rowNoun ?? t("grid.line") })}
          </button>
        )}
        <TotalBar t={t} items={totalItems} count={filled} noun={rowNoun} errors={errors.length} onNextError={undefined} sticky />
      </section>
    );
  }

  return (
    <section aria-label={label} className={cn("flex min-w-0 flex-col rounded-card border border-hairline bg-panel", className)}>
      <div className="flex items-center gap-1 border-b border-line-soft px-2 py-1.5">
        <button type="button" onClick={undo} disabled={!hist.past || readOnly} aria-label={t("grid.undo")} title={`${t("grid.undo")} (⌘Z)`} className="hit flex size-8 items-center justify-center rounded-control text-ink-3 hover:bg-hover disabled:opacity-30">
          <IconUndo size={15} />
        </button>
        <button type="button" onClick={redo} disabled={!hist.future || readOnly} aria-label={t("grid.redo")} title={`${t("grid.redo")} (⇧⌘Z)`} className="hit flex size-8 items-center justify-center rounded-control text-ink-3 hover:bg-hover disabled:opacity-30">
          <IconRedo size={15} />
        </button>
        <span className="mx-1 h-4 w-px bg-line" />
        <span className="min-w-0 flex-1 truncate text-[12px] text-ink-4">
          {activeError ? <span className="text-block-ink">{activeError}</span> : readOnly ? t("grid.readOnly") : t("grid.hint")}
        </span>
        <Popover
          label={t("grid.shortcuts")}
          align="end"
          trigger={(p) => (
            <button {...p} type="button" className="hit-y h-8 rounded-control px-2 text-[12px] text-ink-3 hover:bg-hover">
              {t("grid.shortcuts")}
            </button>
          )}
        >
          <dl className="m-0 grid w-[300px] grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 p-3 text-[12.5px]">
            {(
              [
                ["↑ ↓ ← →", t("grid.keys.move")],
                ["⇧ + ←→", t("grid.keys.select")],
                ["Enter / F2", t("grid.keys.edit")],
                ["Tab", t("grid.keys.next")],
                ["⌘Home ⇧Tab", t("grid.keys.leave")],
                ["⌘C ⌘X ⌘V", t("grid.keys.clipboard")],
                ["⌘D", t("grid.keys.fill")],
                ["⌘Z ⇧⌘Z", t("grid.keys.undo")],
                ["⇧⌘Enter", t("grid.keys.insert")],
                ["⇧⌘⌫", t("grid.keys.delete")],
                ["Delete", t("grid.keys.clear")],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="mono text-ink-3">{k}</dt>
                <dd className="m-0 text-ink-2">{v}</dd>
              </div>
            ))}
          </dl>
        </Popover>
      </div>
      <div className="relative overflow-auto" style={{ maxHeight: "min(70vh, 720px)" }}>
        <div
          ref={gridRef}
          role="grid"
          tabIndex={0}
          aria-label={label}
          aria-rowcount={nRows + 1}
          aria-colcount={nCols}
          aria-multiselectable
          aria-readonly={readOnly || undefined}
          aria-activedescendant={`${uid}-r${active.r}-c${active.c}`}
          onKeyDown={onKeyDown}
          onCopy={onCopy}
          onCut={onCut}
          onPaste={onPaste}
          className="w-full outline-none focus-visible:[&_[data-active=true]]:shadow-[inset_0_0_0_2px_var(--color-action)]"
          // At least every column's own width (then the box scrolls); wider boxes share the extra by each column's width.
          // Sizing to max-content instead let one long cell or header widen every column.
          style={{ display: "grid", gridTemplateColumns: template, minWidth: minGridWidth }}
          onPointerUp={() => (dragging.current = false)}
        >
          <div role="row" className="contents">
            <div role="columnheader" className="sticky start-0 top-0 z-20 border-b border-e border-line bg-subtle" />
            {columns.map((c) => (
              <div key={c.key} role="columnheader" className={cn("sticky top-0 z-10 flex h-9 items-center border-b border-e border-line bg-subtle px-2 text-[12px] font-medium text-ink-3 last:border-e-0", numeric(c.type) && "justify-end")}>
                <span className="truncate">{c.header}</span>
                {c.required && (
                  <span className="ms-0.5 text-block" aria-hidden="true">
                    *
                  </span>
                )}
              </div>
            ))}
          </div>
          {shownRows.map((row, ri) => (
            <div key={row.id} role="row" aria-rowindex={ri + 2} className="group/row contents">
              <div role="rowheader" className={cn("sticky start-0 z-[5] flex items-center justify-between border-b border-e border-line-soft bg-subtle ps-2 pe-0.5 text-[11.5px] text-ink-4", ri >= sel.r0 && ri <= sel.r1 && "bg-action-tint text-action")} style={{ height: ROW_H }}>
                <span className="mono">{ri + 1}</span>
                {!readOnly && (
                  <Menu
                    label={t("grid.rowActions", { n: ri + 1 })}
                    align="start"
                    items={[
                      { id: "above", label: t("grid.insertAbove"), onSelect: () => insertRow(ri) },
                      { id: "below", label: t("grid.insertBelow"), hint: "⇧⌘↵", onSelect: () => insertRow(ri + 1) },
                      { id: "dup", label: t("grid.duplicateRow"), onSelect: () => duplicateRow(ri) },
                      { id: "del", label: t("grid.deleteRow"), hint: "⇧⌘⌫", tone: "danger", separator: true, onSelect: () => deleteRows(ri, ri) },
                    ]}
                    trigger={(p) => (
                      <button {...p} type="button" tabIndex={-1} aria-label={t("grid.rowActions", { n: ri + 1 })} className="hit-y flex size-6 items-center justify-center rounded text-ink-4 opacity-0 hover:bg-hover hover:text-ink group-hover/row:opacity-100 aria-expanded:opacity-100 touch:opacity-100">
                        <IconMore size={13} />
                      </button>
                    )}
                  />
                )}
              </div>
              {columns.map((col, ci) => {
                const isActive = active.r === ri && active.c === ci;
                const selected = inSel(ri, ci);
                const err = errorAt.get(`${ri}:${ci}`);
                const ro = readOnly || isReadOnly(col, row);
                const unit = typeof col.unit === "function" ? col.unit(row) : col.unit;
                const isEditing = editing && editing.r === ri && editing.c === ci;
                const text = display(col, row);
                return (
                  <div
                    key={col.key}
                    id={`${uid}-r${ri}-c${ci}`}
                    role="gridcell"
                    aria-selected={selected}
                    aria-invalid={!!err || undefined}
                    aria-readonly={ro || undefined}
                    aria-colindex={ci + 1}
                    aria-label={err ? `${col.header}: ${text || t("common.notStated")}. ${err}` : undefined}
                    data-active={isActive}
                    title={err ?? undefined}
                    onPointerDown={(e) => {
                      if (isEditing) return;
                      e.preventDefault();
                      dragging.current = true;
                      move({ r: ri, c: ci }, e.shiftKey);
                      gridRef.current?.focus({ preventScroll: true });
                    }}
                    onPointerEnter={() => dragging.current && setActive({ r: ri, c: ci })}
                    onDoubleClick={() => startEdit({ r: ri, c: ci })}
                    className={cn(
                      "relative flex min-w-0 items-center border-b border-e border-line-soft px-2 text-[13px] last:border-e-0",
                      numeric(col.type) && "justify-end",
                      selected && !isActive ? "bg-action-tint text-ink" : ro ? "bg-sunken text-ink-3" : "bg-panel text-ink",
                      isActive && "z-[2] shadow-[inset_0_0_0_2px_var(--color-action)]",
                      err && "shadow-[inset_0_-2px_0_var(--color-block)]",
                      err && isActive && "shadow-[inset_0_0_0_2px_var(--color-block)]",
                    )}
                    style={{ height: ROW_H }}
                  >
                    {isEditing && col.type === "picker" && col.picker ? (
                      <PickerEditor
                        col={col}
                        row={row}
                        initial={editing.draft}
                        onPick={pick}
                        onCancel={() => {
                          setEditing(null);
                          focusGrid();
                        }}
                        onText={(txt, mv) => finishEdit(txt, mv)}
                      />
                    ) : isEditing ? (
                      <CellInput
                        col={col}
                        initial={editing.draft}
                        onCommit={(v, mv) => finishEdit(v, mv)}
                        onCancel={() => {
                          setEditing(null);
                          focusGrid();
                        }}
                      />
                    ) : (
                      <>
                        <span className={cn("min-w-0 truncate", numeric(col.type) && "mono", !text && "text-ink-4")}>{text || (isActive && !ro ? (col.placeholder ?? "") : "")}</span>
                        {unit && text && <span className="ms-1 shrink-0 text-[11.5px] text-ink-4">{unit}</span>}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {!readOnly && (
        <div className="flex items-center gap-3 border-t border-line-soft px-2 py-1.5">
          <button
            type="button"
            onClick={() => {
              commit([...rows, newRow()]);
              setActive({ r: nRows, c: 0 });
              setAnchor({ r: nRows, c: 0 });
              focusGrid();
            }}
            className="hit-y flex h-8 items-center gap-1.5 rounded-control px-2 text-[12.5px] text-ink-3 hover:bg-hover hover:text-ink"
          >
            <IconPlus size={13} />
            {t("grid.addRow", { noun: rowNoun ?? t("grid.line") })}
          </button>
          <span className="text-[12px] text-ink-4">{t("grid.pasteHint")}</span>
        </div>
      )}
      <TotalBar t={t} items={totalItems} count={filled} noun={rowNoun} errors={errors.length} onNextError={nextError} />
      {paste && (
        <PasteMapping
          data={paste.data}
          columns={columns}
          onCancel={() => {
            setPaste(null);
            focusGrid();
          }}
          onApply={(data, mapping) => {
            const res = applyPaste(rows, columns, data, { row: paste.at.r, col: 0 }, newRow, mapping);
            commit(res.rows);
            setPaste(null);
            setAnchor({ r: paste.at.r, c: 0 });
            setActive({ r: res.lastRow, c: res.lastCol });
            toast(t("grid.pasted", { count: data.length }));
            focusGrid();
          }}
        />
      )}
    </section>
  );
}

function CellInput<R extends GridRow>({ col, initial, onCommit, onCancel }: { col: GridColumn<R>; initial: string; onCommit: (v: string, move: "down" | "up" | "right" | "left" | null) => void; onCancel: () => void }) {
  const ref = useRef<HTMLInputElement & HTMLSelectElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    if (el instanceof HTMLInputElement) el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onCommit((e.target as HTMLInputElement).value, e.shiftKey ? "up" : "down");
    } else if (e.key === "Tab") {
      e.preventDefault();
      onCommit((e.target as HTMLInputElement).value, e.shiftKey ? "left" : "right");
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  };
  const cls = "absolute inset-0 z-[3] size-full rounded-[3px] border-2 border-action bg-panel px-2 text-[13px] text-ink outline-none";
  if (col.type === "select")
    return (
      <select ref={ref} defaultValue={initial} onKeyDown={keys} onBlur={(e) => onCommit(e.target.value, null)} aria-label={col.header} className={cls}>
        <option value="" />
        {col.options?.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  return <input ref={ref} defaultValue={initial} onKeyDown={keys} onBlur={(e) => onCommit(e.target.value, null)} aria-label={col.header} inputMode={numeric(col.type) ? "decimal" : undefined} className={cn(cls, numeric(col.type) && "mono text-end")} />;
}

function TotalBar({ t, items, count, noun, errors, onNextError, sticky }: { t: PatternsT; items: TotalItem[]; count: number; noun?: string; errors: number; onNextError?: () => void; sticky?: boolean }) {
  return (
    <div role="status" aria-live="polite" className={cn("flex flex-wrap items-center gap-x-6 gap-y-1.5 rounded-b-card border-t border-line bg-subtle px-3 py-2.5 text-[12.5px]", sticky && "sticky bottom-[calc(72px+env(safe-area-inset-bottom))] rounded-card border shadow-lift")}>
      <span className="text-ink-3">{t("grid.count", { count, noun: noun ?? t("grid.line") })}</span>
      {errors > 0 &&
        (onNextError ? (
          <button type="button" onClick={onNextError} className="inline-flex items-center gap-1.5 font-medium text-block-ink hover:underline">
            <span className="size-1.5 rounded-full bg-block" />
            {t("grid.errors", { count: errors })}
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 font-medium text-block-ink">
            <span className="size-1.5 rounded-full bg-block" />
            {t("grid.errors", { count: errors })}
          </span>
        ))}
      <span className="ms-auto flex flex-wrap items-baseline gap-x-6 gap-y-1">
        {items.map((it) => (
          <span key={it.label} className="flex items-baseline gap-2">
            <span className="text-ink-4">{it.label}</span>
            <span className={cn("mono tabular-nums", it.emphasis ? "text-[15px] font-semibold text-ink" : "text-ink-2")}>{it.value}</span>
          </span>
        ))}
      </span>
    </div>
  );
}
