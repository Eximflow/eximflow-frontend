/**
 * Grid editor model (plan §5.6), pure and unit-tested: TSV in/out (Excel, Google Sheets, Numbers), header
 * mapping on paste, value normalisation per column type, per-cell validation, exact-decimal computed cells.
 */
import { minorUnits, mulDecimals, parseDecimalInput, toDec } from "../decimal";

export interface GridRow {
  id: string;
  [key: string]: unknown;
}

export type GridColumnType = "text" | "number" | "decimal" | "money" | "select" | "picker" | "computed";

export interface PickerOption {
  value: string;
  label: string;
  /** Second line (HS code, unit, price). */
  hint?: string;
  /** Anything the pick should fill in the row. */
  data?: unknown;
}

export interface GridPicker<R extends GridRow> {
  /** Async search (debounced by the editor). */
  search: (q: string) => Promise<PickerOption[]>;
  /** Patch for the row when an option is picked (fills description, unit, price…). */
  onPick: (row: R, option: PickerOption) => Partial<R>;
  /** Metadata attached to a selected identity when filling down. Leave unrelated line edits alone. */
  copySelection?: (source: R, target: R) => Partial<R>;
  /** Resolve pasted text to an option synchronously when it is an exact code (SKU), else null. */
  resolve?: (text: string) => PickerOption | null;
  /** Shown in the cell for the row's current value. */
  display?: (row: R) => string;
  /** "Create product…" at the end of the list. */
  createLabel?: (q: string) => string;
  onCreate?: (q: string) => void;
}

export interface GridColumn<R extends GridRow> {
  key: string;
  header: string;
  type: GridColumnType;
  width?: number;
  /** Decimal places for `decimal` (quantities: 3). Money uses the currency's minor units. */
  scale?: number;
  /** Currency for money cells (row-level or document-level). */
  currency?: (row: R) => string;
  options?: { value: string; label: string }[];
  picker?: GridPicker<R>;
  /** Exact decimal value of a computed cell. */
  compute?: (row: R) => string | null;
  required?: boolean;
  min?: string;
  validate?: (value: string, row: R) => string | null;
  readOnly?: boolean | ((row: R) => boolean);
  unit?: string | ((row: R) => string);
  placeholder?: string;
  /** Other header names this column answers to when pasting ("Qty", "Quantity", "Menge"). */
  aliases?: string[];
  /** Sum in the running total bar. */
  total?: boolean;
}

export interface Messages {
  required: (header: string) => string;
  number: string;
  wholeNumber: string;
  decimals: (n: number) => string;
  min: (min: string) => string;
  choose: string;
  pick: string;
}

// ---------- TSV ----------

/** Parse tab-separated text as Excel puts it on the clipboard: quoted cells may hold tabs, newlines and "". */
export function parseTSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let i = 0;
  const s = text.replace(/\r\n?/g, "\n");
  while (i < s.length) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      cell += ch;
      i++;
      continue;
    }
    if (ch === '"' && cell === "") {
      quoted = true;
      i++;
      continue;
    }
    if (ch === "\t") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
    i++;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  // Excel ends the copy with a newline: drop trailing empty rows.
  while (rows.length && rows[rows.length - 1].every((c) => c.trim() === "")) rows.pop();
  return rows.map((r) => r.map((c) => c.trim()));
}

export function toTSV(cells: string[][]): string {
  return cells.map((r) => r.map((c) => (/[\t\n"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join("\t")).join("\n");
}

// ---------- paste mapping ----------

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]/g, "");

/** For each pasted column, the grid column it most likely means (by header or alias), or null. */
export function guessMapping<R extends GridRow>(headers: string[], columns: GridColumn<R>[]): (string | null)[] {
  const used = new Set<string>();
  return headers.map((h) => {
    const n = norm(h);
    if (!n) return null;
    const hit =
      columns.find((c) => !used.has(c.key) && c.type !== "computed" && (norm(c.header) === n || norm(c.key) === n || c.aliases?.some((a) => norm(a) === n))) ??
      columns.find((c) => !used.has(c.key) && c.type !== "computed" && (norm(c.header).startsWith(n) || n.startsWith(norm(c.header)) || c.aliases?.some((a) => n.includes(norm(a)))));
    if (hit) used.add(hit.key);
    return hit?.key ?? null;
  });
}

/** The first pasted row is a header row when most of its non-empty cells match column names and aren't numbers. */
export function looksLikeHeader<R extends GridRow>(row: string[], columns: GridColumn<R>[]): boolean {
  const filled = row.filter((c) => c.trim());
  if (!filled.length) return false;
  if (filled.some((c) => parseDecimalInput(c) !== null)) return false;
  const hits = guessMapping(row, columns).filter(Boolean).length;
  return hits >= Math.max(1, Math.ceil(filled.length / 2));
}

// ---------- values ----------

export function scaleOf<R extends GridRow>(col: GridColumn<R>, row: R): number | undefined {
  if (col.type === "money") return minorUnits(col.currency?.(row) ?? "USD");
  if (col.type === "number") return 0;
  return col.scale;
}

/** Turn typed or pasted text into the stored value: decimals canonical, selects by label or value. */
export function normalize<R extends GridRow>(col: GridColumn<R>, raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  if (col.type === "decimal" || col.type === "money" || col.type === "number") return parseDecimalInput(v) ?? v;
  if (col.type === "select" && col.options) {
    const hit = col.options.find((o) => o.value.toLowerCase() === v.toLowerCase() || o.label.toLowerCase() === v.toLowerCase());
    return hit ? hit.value : v;
  }
  return v;
}

export function isReadOnly<R extends GridRow>(col: GridColumn<R>, row: R): boolean {
  if (col.type === "computed") return true;
  return typeof col.readOnly === "function" ? col.readOnly(row) : !!col.readOnly;
}

export function cellValue<R extends GridRow>(col: GridColumn<R>, row: R): string {
  if (col.type === "computed") return col.compute?.(row) ?? "";
  const v = row[col.key];
  return v === null || v === undefined ? "" : String(v);
}

export function validateCell<R extends GridRow>(col: GridColumn<R>, row: R, m: Messages): string | null {
  if (col.type === "computed") return null;
  const v = cellValue(col, row).trim();
  if (!v) return col.required ? m.required(col.header) : null;
  if (col.type === "decimal" || col.type === "money" || col.type === "number") {
    const d = toDec(v);
    if (!d) return m.number;
    const s = scaleOf(col, row);
    if (s !== undefined && d.scale > s) return s === 0 ? m.wholeNumber : m.decimals(s);
    if (col.min !== undefined && Number(v) < Number(col.min)) return m.min(col.min);
  }
  if (col.type === "select" && col.options && !col.options.some((o) => o.value === v)) return m.choose;
  if (col.type === "picker" && row[`${col.key}__unresolved`]) return m.pick;
  return col.validate?.(v, row) ?? null;
}

/** Rows that are entirely blank (ignored for validation and totals). */
export function isBlankRow<R extends GridRow>(row: R, columns: GridColumn<R>[]): boolean {
  return columns.every((c) => c.type === "computed" || cellValue(c, row).trim() === "");
}

export interface CellError {
  row: number;
  col: number;
  message: string;
}

export function allErrors<R extends GridRow>(rows: R[], columns: GridColumn<R>[], m: Messages): CellError[] {
  const out: CellError[] = [];
  rows.forEach((r, ri) => {
    if (isBlankRow(r, columns)) return;
    columns.forEach((c, ci) => {
      const msg = validateCell(c, r, m);
      if (msg) out.push({ row: ri, col: ci, message: msg });
    });
  });
  return out;
}

/** Line amount = quantity × unit price, rounded to the currency's minor units. */
export function lineAmount(qty: unknown, price: unknown, currency: string): string | null {
  return mulDecimals(qty === undefined || qty === null ? null : String(qty), price === undefined || price === null ? null : String(price), minorUnits(currency));
}

/**
 * Apply pasted cells at (row, col) following `mapping` (pasted column → grid column key, or a straight run of
 * columns from `col` when absent). Adds rows as needed via `make`. Read-only targets are skipped.
 */
export function applyPaste<R extends GridRow>(
  rows: R[],
  columns: GridColumn<R>[],
  data: string[][],
  at: { row: number; col: number },
  make: () => R,
  mapping?: (string | null)[],
): { rows: R[]; changed: number; lastRow: number; lastCol: number } {
  const next = [...rows];
  let changed = 0;
  let lastCol = at.col;
  data.forEach((cells, i) => {
    const ri = at.row + i;
    while (next.length <= ri) next.push(make());
    let r = { ...next[ri] } as R;
    // Values a picker filled in this paste aren't wiped by blank cells further along the same row.
    const filled = new Set<string>();
    cells.forEach((text, j) => {
      const key = mapping ? mapping[j] : columns[at.col + j]?.key;
      if (!key) return;
      const ci = columns.findIndex((c) => c.key === key);
      const col = columns[ci];
      if (!col || isReadOnly(col, r)) return;
      lastCol = Math.max(lastCol, ci);
      if (!text.trim() && filled.has(col.key)) return;
      if (col.type === "picker" && col.picker) {
        const hit = text ? col.picker.resolve?.(text) : null;
        if (hit) {
          const patch = col.picker.onPick(r, hit);
          for (const k of Object.keys(patch)) filled.add(k);
          r = { ...r, ...patch, [`${col.key}__unresolved`]: undefined };
        }
        else r = { ...r, [col.key]: text || null, [`${col.key}__unresolved`]: text ? text : undefined };
      } else r = { ...r, [col.key]: normalize(col, text) };
      changed++;
    });
    next[ri] = r;
  });
  return { rows: next, changed, lastRow: at.row + data.length - 1, lastCol };
}
