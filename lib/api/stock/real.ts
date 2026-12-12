/**
 * The backend's real read shapes for goods receipts and locations (backend `app/schemas/buying.py`,
 * `entity.py`), mapped onto the screens' types. List rows carry no lines; a receipt's lines come with its detail.
 * Lots and stock rows are used as the backend sends them (no mapper): see ./types.
 */
import { toPlain, tryDec } from "@/lib/api/products/decimal";
import type { Schema } from "@/lib/api/core/typed";
import type { GoodsReceipt, GoodsReceiptLine, Warehouse } from "./types";

/** Decimal4 text ("10.0000") without trailing zeros, as the screens compare ("0"). */
const plain = (v: string | null | undefined): string => (v == null ? "0" : tryDec(v) ? toPlain(v) : v);

export type RealReceiptLine = Schema<"GoodsReceiptLineRead">;
/** A receipt row; the detail endpoint has `lines`. */
export type RealReceipt = Schema<"GoodsReceiptRead"> | Schema<"GoodsReceiptDetail">;
export type RealLocation = Schema<"LocationRead">;

/** Location id to the warehouse's own name (from `/locations`), so rows show the warehouse and not the free-text bin. */
export type LocationNames = ReadonlyMap<string, string>;

export const locationNames = (warehouses: readonly Warehouse[]): LocationNames => new Map(warehouses.map((w) => [w.id, w.name]));

/** The warehouse name from `location_id`, with the receipt's free-text bin or area (`location_label`) as a suffix. */
export function placeName(locationId: string | null, label: string | null, names?: LocationNames): string {
  const warehouse = locationId ? names?.get(locationId) : undefined;
  if (warehouse && label) return `${warehouse} · ${label}`;
  return warehouse ?? label ?? "";
}

export function receiptFromApi(r: RealReceipt, names?: LocationNames): GoodsReceipt {
  return {
    id: r.id,
    ref: r.ref,
    purchase_order_id: r.purchase_order_id,
    purchase_order_ref: r.purchase_order_ref ?? "",
    supplier_id: r.supplier_id ?? "",
    supplier_name: r.supplier_name ?? "",
    warehouse_id: r.location_id ?? "",
    warehouse_name: placeName(r.location_id, r.location_label, names) || (r.container_number ?? ""),
    received_on: r.received_on,
    status: r.status,
    reversal_reason: r.reversal_reason,
    notes: r.notes,
    lines: ("lines" in r ? r.lines : []).map(receiptLineFromApi),
    version: r.version,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function receiptLineFromApi(l: RealReceiptLine): GoodsReceiptLine {
  return {
    id: l.id,
    purchase_order_line_id: l.purchase_order_line_id,
    product_id: l.product_id,
    sku: l.product_sku ?? "",
    product_name: l.product_name ?? "",
    unit: l.unit,
    received_qty: plain(l.received_qty),
    accepted_qty: plain(l.accepted_qty),
    rejected_qty: plain(l.rejected_qty),
    rejection_reason: l.rejection_reason,
    lot_id: l.lot_id ?? null,
    lot_no: l.lot_ref ?? null,
    batch_no: null,
    mfg_date: null,
    expiry_date: null,
  };
}

export function warehouseFromApi(l: RealLocation): Warehouse {
  return { id: l.id, code: l.code, name: l.name, kind: "warehouse", country: l.country, city: l.city };
}
