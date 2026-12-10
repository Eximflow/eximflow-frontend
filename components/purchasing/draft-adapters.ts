// The new purchase order form's side of "Draft with AI" (backend kind `purchase_order`): what the person has filled
// goes out in `current`, in the create-body shape, and the chosen fields come back into the form. Form state only.
import type { DraftField } from "@/lib/api/ai-drafts";
import { blankPoRow, type PoRow } from "./po-lines";

/** The header values a draft can set (a subset of the screen's header state). */
export interface PoDraftHeader {
  supplier_id: string;
  currency: string;
  incoterm: string;
  incoterm_place: string;
  payment_terms: string;
  order_date: string;
  cargo_ready_date: string;
  sales_order_id: string;
}

const text = (v: string | null | undefined) => (v ?? "").trim() || null;
/** Same test as the screen's `live` rows, so `lines.N` means the same row everywhere. */
export const isBlankPoRow = (r: PoRow) => !(r.product_id || r.description || r.quantity || r.unit_price);

/** Every filled value of the form. `lines` are the non-blank rows in grid order, so `lines.N` means the same row going out and coming back. */
export function purchaseOrderCurrent(h: PoDraftHeader, rows: readonly PoRow[]): Record<string, unknown> {
  return {
    supplier_id: text(h.supplier_id),
    sales_order_id: text(h.sales_order_id),
    order_date: text(h.order_date),
    cargo_ready_date: text(h.cargo_ready_date),
    currency: text(h.currency),
    incoterm: text(h.incoterm),
    incoterm_place: text(h.incoterm_place),
    payment_terms: text(h.payment_terms),
    lines: rows
      .filter((r) => !isBlankPoRow(r))
      .map((r) => ({ product_id: r.product_id, description: text(r.description), quantity: text(r.quantity), unit: text(r.unit), packing: text(r.packing), unit_price: text(r.unit_price) })),
  };
}

/** The subject of the draft: the sales order the PO is for, else the chosen supplier. */
export function purchaseOrderSubject(h: Pick<PoDraftHeader, "sales_order_id" | "supplier_id">) {
  if (h.sales_order_id) return { type: "sales_order" as const, id: h.sales_order_id };
  if (h.supplier_id) return { type: "party" as const, id: h.supplier_id };
  return undefined;
}

const HEADER = ["supplier_id", "sales_order_id", "order_date", "cargo_ready_date", "incoterm", "incoterm_place", "payment_terms"] as const;
const LINE = ["product_id", "description", "quantity", "unit", "packing", "unit_price"] as const;
type LineKey = (typeof LINE)[number];

/**
 * Put the chosen fields into the form. `lines.N` is the N-th non-blank row (rows are added when the draft has more).
 * `skuOf` shows a drafted product's code in the grid. A price is applied only when the draft offers one.
 */
export function applyPurchaseOrderDraft<H extends PoDraftHeader>(state: { h: H; rows: readonly PoRow[] }, fields: readonly DraftField[], skuOf: (id: string) => string = () => ""): { h: H; rows: PoRow[]; applied: DraftField[] } {
  const applied: DraftField[] = [];
  const h = { ...state.h };
  let rows = state.rows.map((r) => ({ ...r }));
  const keys: string[] = rows.filter((r) => !isBlankPoRow(r)).map((r) => r.id);
  const rowFor = (n: number): number => {
    while (keys.length <= n) {
      const fresh = blankPoRow();
      const last = keys.length ? rows.findIndex((r) => r.id === keys[keys.length - 1]) + 1 : 0;
      rows = [...rows.slice(0, last), fresh, ...rows.slice(last)];
      keys.push(fresh.id);
    }
    return rows.findIndex((r) => r.id === keys[n]);
  };
  for (const f of fields) {
    const line = /^lines\.(\d+)\.(\w+)$/.exec(f.path);
    if (line) {
      const key = line[2] as LineKey;
      if (!LINE.includes(key)) continue;
      const i = rowFor(Number(line[1]));
      rows[i] = key === "product_id" ? { ...rows[i], product_id: f.value, sku: skuOf(f.value) } : { ...rows[i], [key]: f.value };
      applied.push(f);
    } else if ((HEADER as readonly string[]).includes(f.path)) {
      h[f.path as (typeof HEADER)[number]] = f.value;
      applied.push(f);
    } else if (f.path === "currency") {
      h.currency = f.value.toUpperCase();
      applied.push(f);
    }
  }
  return { h, rows, applied };
}

/** The drafted values still showing in the form: the label of every applied field the person hasn't changed since. */
export function stillSuggested(applied: readonly { path: string; label: string; value: string }[], h: PoDraftHeader, rows: readonly PoRow[]): string[] {
  const live = rows.filter((r) => !isBlankPoRow(r));
  const labels = applied
    .filter((a) => {
      const line = /^lines\.(\d+)\.(\w+)$/.exec(a.path);
      const now = line ? (live[Number(line[1])] as unknown as Record<string, unknown> | undefined)?.[line[2]] : (h as unknown as Record<string, unknown>)[a.path];
      return String(now ?? "") === (a.path === "currency" ? a.value.toUpperCase() : a.value);
    })
    .map((a) => a.label);
  return [...new Set(labels)];
}
