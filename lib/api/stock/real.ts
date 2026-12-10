/**
 * The backend's real read shapes for lots, goods receipts and locations (backend `app/schemas/buying.py`,
 * `entity.py`), mapped onto the screens' types. List rows carry no lines; a receipt's lines come with its detail.
 */
import { toPlain, tryDec } from "@/lib/api/products/decimal";
import type { GoodsReceipt, GoodsReceiptLine, Lot, LotAllocation, LotDetail, LotMovement, MovementKind, QcStatus, Warehouse } from "./types";

/** Decimal4 text ("10.0000") without trailing zeros, as the screens compare ("0"). */
const plain = (v: string | null | undefined): string => (v == null ? "0" : tryDec(v) ? toPlain(v) : v);

export interface RealLot {
  id: string;
  ref: string;
  product_id: string;
  product_sku?: string | null;
  product_name?: string | null;
  unit: string;
  status: "available" | "on_hold" | "reversed";
  batch_number: string | null;
  manufactured_on: string | null;
  expires_on: string | null;
  supplier_name?: string | null;
  goods_receipt_id: string | null;
  goods_receipt_ref?: string | null;
  location_id: string | null;
  location_label: string | null;
  received_qty: string;
  on_hand_qty: string;
  allocated_qty: string;
  available_qty?: string;
  version: number;
  created_at: string;
  updated_at: string;
  allocations?: RealAllocation[];
  movements?: RealMovement[];
}

interface RealAllocation {
  id: string;
  target: string;
  sales_order_id: string | null;
  shipment_id: string | null;
  target_ref: string;
  quantity: string;
  unit?: string;
  created_at: string;
}

interface RealMovement {
  id: string;
  kind: string;
  quantity: string;
  reference: string | null;
  reason: string | null;
  occurred_on: string;
  created_at: string;
}

export interface RealReceiptLine {
  id: string;
  purchase_order_line_id: string;
  product_id: string;
  product_sku?: string | null;
  product_name?: string | null;
  unit: string;
  received_qty: string;
  accepted_qty: string;
  rejected_qty: string;
  rejection_reason: string | null;
  lot_id?: string | null;
  lot_ref?: string | null;
}

export interface RealReceipt {
  id: string;
  ref: string;
  status: "posted" | "reversed";
  purchase_order_id: string;
  purchase_order_ref?: string | null;
  supplier_id: string | null;
  supplier_name?: string | null;
  received_on: string;
  location_id: string | null;
  location_label: string | null;
  container_number?: string | null;
  reversal_reason: string | null;
  notes: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  lines?: RealReceiptLine[];
}

export interface RealLocation {
  id: string;
  code: string;
  name: string;
  kind: string;
  city: string;
  country: string;
}

const QC: Record<RealLot["status"], QcStatus> = { available: "passed", on_hold: "on_hold", reversed: "failed" };
const MOVEMENT: Record<string, MovementKind> = { receipt: "receipt", receipt_reversal: "reversal" };

export function lotFromApi(r: RealLot): Lot {
  return {
    id: r.id,
    lot_no: r.ref,
    batch_no: r.batch_number,
    product_id: r.product_id,
    sku: r.product_sku ?? "",
    product_name: r.product_name ?? "",
    warehouse_id: r.location_id ?? "",
    warehouse_name: r.location_label ?? "",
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

export function lotDetailFromApi(r: RealLot): LotDetail {
  const allocations: LotAllocation[] = (r.allocations ?? []).map((a) => ({
    id: a.id,
    lot_id: r.id,
    subject_type: a.target === "shipment" || a.shipment_id ? "shipment" : "sales_order",
    subject_id: a.shipment_id ?? a.sales_order_id ?? "",
    subject_ref: a.target_ref,
    quantity: plain(a.quantity),
    unit: a.unit || r.unit,
    created_at: a.created_at,
  }));
  const movements: LotMovement[] = (r.movements ?? []).map((m) => ({
    id: m.id,
    at: m.created_at,
    kind: MOVEMENT[m.kind] ?? "adjustment",
    quantity: plain(m.quantity),
    ref: m.reference,
    note: m.reason,
  }));
  return { ...lotFromApi(r), allocations, movements };
}

export function receiptFromApi(r: RealReceipt): GoodsReceipt {
  return {
    id: r.id,
    ref: r.ref,
    purchase_order_id: r.purchase_order_id,
    purchase_order_ref: r.purchase_order_ref ?? "",
    supplier_id: r.supplier_id ?? "",
    supplier_name: r.supplier_name ?? "",
    warehouse_id: r.location_id ?? "",
    warehouse_name: r.location_label ?? r.container_number ?? "",
    received_on: r.received_on,
    status: r.status,
    reversal_reason: r.reversal_reason,
    notes: r.notes,
    lines: (r.lines ?? []).map(receiptLineFromApi),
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
