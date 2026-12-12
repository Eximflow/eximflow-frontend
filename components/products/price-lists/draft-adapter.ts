// Put the fields of an AI draft (backend kind `price_list`) into the price list screens. Form state only: nothing is saved here.
import type { DraftField } from "@/lib/api/ai-drafts";
import type { ProductRead } from "@/lib/api/products";
import type { PlRow } from "./lines-grid";

/** The header paths the New price list dialog has inputs for. */
export const PRICE_LIST_HEADER_PATHS = ["name", "currency", "incoterm", "incoterm_place", "valid_from", "valid_to"] as const;

/** The editor's grid takes the lines only: the header is saved field by field. `description` is the sheet's wording, not a column. */
export const isGridDraftPath = (path: string) => /^lines\.\d+\.(product_id|unit|moq|unit_price)$/.test(path);
export const isHeaderDraftPath = (path: string) => (PRICE_LIST_HEADER_PATHS as readonly string[]).includes(path);

const isLive = (r: PlRow) => !!(r.product_id || r.unit_price.trim() || r.sku);

/**
 * The grid as the draft's `current`: the list's own currency only. The backend checks every drafted price against it
 * (`currency_mismatch` for a sheet in another currency). No `lines` are sent: a draft adds new rows, it never fills in an existing one.
 */
export function priceListLinesCurrent(currency: string): Record<string, unknown> {
  return currency.trim() ? { currency: currency.trim().toUpperCase() } : {};
}

/**
 * Apply the ticked line fields as new rows after the last live row (a blank row is reused first, else a new one is added): a
 * draft never overwrites a row the person has. `lines.N` is the sheet's N-th line. A product the catalogue hasn't loaded keeps
 * its id and the name the draft shows for it (the backend sends the name only), with an empty SKU.
 */
export function applyPriceListLines(rows: readonly PlRow[], fields: readonly DraftField[], products: ReadonlyMap<string, ProductRead>, blank: () => PlRow): { rows: PlRow[]; applied: DraftField[]; sourced: Record<string, string> } {
  const next = rows.map((r) => ({ ...r }));
  const blanks = next.filter((r) => !isLive(r));
  const target = new Map<number, PlRow>();
  const rowFor = (n: number): PlRow => {
    let r = target.get(n);
    if (!r) {
      r = blanks.shift() ?? blank();
      if (!next.includes(r)) next.push(r);
      target.set(n, r);
    }
    return r;
  };
  const applied: DraftField[] = [];
  const sourced: Record<string, string> = {};
  const ordered = [...fields].sort((a, b) => Number(a.path.split(".")[1]) - Number(b.path.split(".")[1]));
  for (const f of ordered) {
    const m = /^lines\.(\d+)\.(product_id|unit|moq|unit_price)$/.exec(f.path);
    if (!m) continue;
    const r = rowFor(Number(m[1]));
    if (m[2] === "product_id") {
      const p = products.get(f.value);
      Object.assign(r, p ? { product_id: p.id, sku: p.sku, product_name: p.name, product_archived: !!p.archived_at, unit: r.unit || p.unit, packing_id: "" } : { product_id: f.value, sku: "", product_name: f.display ?? "", product_archived: false, packing_id: "" });
    } else if (m[2] === "unit") r.unit = f.value.toUpperCase();
    else if (m[2] === "moq") r.moq = f.value;
    else {
      r.unit_price = f.value;
      if (f.from_source) sourced[r.id] = f.value;
    }
    applied.push(f);
  }
  return { rows: next, applied, sourced };
}

/** The header values a draft puts in the New price list dialog. */
export function applyPriceListHeader(fields: readonly DraftField[]): { patch: Partial<Record<(typeof PRICE_LIST_HEADER_PATHS)[number], string>>; applied: DraftField[] } {
  const patch: Partial<Record<(typeof PRICE_LIST_HEADER_PATHS)[number], string>> = {};
  const applied: DraftField[] = [];
  for (const f of fields) {
    if (!isHeaderDraftPath(f.path)) continue;
    patch[f.path as (typeof PRICE_LIST_HEADER_PATHS)[number]] = f.path === "currency" || f.path === "incoterm" ? f.value.toUpperCase() : f.value;
    applied.push(f);
  }
  return { patch, applied };
}
