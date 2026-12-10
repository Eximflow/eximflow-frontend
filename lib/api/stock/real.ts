/**
 * The backend's real read shapes for lots, goods receipts and locations (backend `app/schemas/buying.py`,
 * `entity.py`), mapped onto the screens' types. List rows carry no lines; a receipt's lines come with its detail.
 */
import { toPlain, tryDec } from "@/lib/api/products/decimal";
import type { Schema } from "@/lib/api/core/typed";
import type { GoodsReceipt, GoodsReceiptLine, Lot, LotAllocation, LotDetail, LotMovement, MovementKind, QcStatus, Warehouse } from "./types";

/** Decimal4 text ("10.0000") without trailing zeros, as the screens compare ("0"). */
const plain = (v: string | null | undefined): string => (v == null ? "0" : tryDec(v) ? toPlain(v) : v);

export type RealLot = Schema<"LotRead">;
export type RealLotDetail = Schema<"LotDetail">;
export type RealReceiptLine = Schema<"GoodsReceiptLineRead">;
/** A receipt row; the detail endpoint has `lines`. */
export type RealReceipt = Schema<"GoodsReceiptRead"> | Schema<"GoodsReceiptDetail">;
export type RealLocation = Schema<"LocationRead">;

/** Location id to the warehouse's own name (from `/locations`), so rows show the warehouse and not the free-text bin. */
export type LocationNames = ReadonlyMap<string, string>;

export const locationNames = (warehouses: readonly Warehouse[]): LocationNames => new Map(warehouses.map((w) => [w.id, w.name]));

/** The warehouse name from `location_id`, with the receipt's free-text bin or area (`location_label`) as a suffix. */
function placeName(locationId: string | null, label: string | null, names?: LocationNames): string {
  const warehouse = locationId ? names?.get(locationId) : undefined;
  if (warehouse && label) return `${warehouse} · ${label}`;
  return warehouse ?? label ?? "";
}

/**
 * A lot's `status` is availability, not quality: QC lives in the inspection's `outcome` (InspectionSummary). So a
 * reversed lot is not "Failed QC"; it has no QC verdict, which the screens show as the neutral "pending".
 */
const QC: Record<RealLot["status"], QcStatus> = { available: "passed", on_hold: "on_hold", reversed: "pending" };
const MOVEMENT: Record<Schema<"MovementKind">, MovementKind> = {
  receipt: "receipt",
  receipt_reversal: "reversal",
  issue: "dispatch",
  issue_job_work: "dispatch",
  opening: "adjustment",
  adjustment: "adjustment",
  write_off: "adjustment",
};

export function lotFromApi(r: RealLot, names?: LocationNames): Lot {
  return {
    id: r.id,
    lot_no: r.ref,
    batch_no: r.batch_number,
    product_id: r.product_id,
    sku: r.product_sku ?? "",
    product_name: r.product_name ?? "",
    warehouse_id: r.location_id ?? "",
    warehouse_name: placeName(r.location_id, r.location_label, names),
    unit: r.unit,
    quantity_received: plain(r.received_qty),
    quantity_on_hand: plain(r.on_hand_qty),
    quantity_reserved: plain(r.allocated_qty),
    quantity_free: plain(r.available_qty),
    mfg_date: r.manufactured_on,
    expiry_date: r.expires_on,
    qc_status: QC[r.status] ?? "pending",
    coa_document_id: null,
    goods_receipt_id: r.goods_receipt_id,
    goods_receipt_ref: r.goods_receipt_ref ?? null,
    supplier_name: r.supplier_name ?? null,
    results: [],
    version: r.version,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export function lotDetailFromApi(r: RealLotDetail, names?: LocationNames): LotDetail {
  // Released and consumed allocations no longer hold stock; what is still held is `remaining_qty` (quantity less issued).
  const allocations: LotAllocation[] = r.allocations
    .filter((a) => a.status === "active")
    .map((a) => ({
      id: a.id,
      lot_id: r.id,
      subject_type: a.target === "shipment_line" ? "shipment" : "sales_order",
      subject_id: (a.target === "shipment_line" ? a.shipment_id : a.sales_order_id) ?? "",
      subject_ref: a.target_ref,
      quantity: plain(a.remaining_qty),
      unit: a.unit || r.unit,
      created_at: a.created_at,
    }));
  const movements: LotMovement[] = r.movements.map((m) => ({
    id: m.id,
    at: m.created_at,
    kind: MOVEMENT[m.kind] ?? "adjustment",
    quantity: plain(m.quantity),
    ref: m.reference,
    note: m.reason,
  }));
  return { ...lotFromApi(r, names), allocations, movements };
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
