/**
 * Goods receipts, stock, lots, allocations, inspections and certificates of analysis (GRN-01, STK-01…03,
 * QC-01, QC-02). Receipts, lots and stock reads are the backend's schema types; inspections and the lot write
 * bodies are still hand-written and MOCK (follow-up tickets move them). Quantities are decimal strings with a unit.
 */
import type { QueryOf, Schema } from "@/lib/api/core/typed";

export interface Warehouse {
  id: string;
  code: string;
  name: string;
  /** A warehouse we run, or a supplier's factory where containers are stuffed. */
  kind: "warehouse" | "factory";
  country: string;
  city: string;
}

export type GoodsReceiptStatus = Schema<"GoodsReceiptStatus">;

/** Goods receipts are the backend's shapes (ADR 0139). List rows (`GoodsReceipt`) have no lines; the detail has. */
export type GoodsReceipt = Schema<"GoodsReceiptRead">;
export type GoodsReceiptDetail = Schema<"GoodsReceiptDetail">;
export type GoodsReceiptLine = Schema<"GoodsReceiptLineRead">;
export type GoodsReceiptCreate = Schema<"GoodsReceiptCreate">;
export type GoodsReceiptUpdate = Schema<"GoodsReceiptUpdate">;

/** One line of the Receive goods form (flat; `toReceiptCreate` builds the backend body). The backend numbers the lots. */
export interface ReceiptLineForm {
  purchase_order_line_id: string;
  received_qty: string;
  accepted_qty: string;
  rejected_qty: string;
  rejection_reason?: string | null;
  batch_no?: string | null;
  mfg_date?: string | null;
  expiry_date?: string | null;
}

export type QcStatus = "pending" | "passed" | "failed" | "on_hold";

/** A test result against a product specification (QC-02). */
export interface CoaResult {
  spec_id: string;
  /** Numeric result as a decimal string, or null for a textual one. */
  value: string | null;
  text_value: string | null;
}

/** Lot and stock reads are the backend's shapes (ADR 0140). A lot's `status` is availability, not a QC verdict. */
export type Lot = Schema<"LotRead">;
export type LotDetail = Schema<"LotDetail">;
export type LotAllocation = Schema<"LotAllocationRead">;
export type LotMovement = Schema<"StockMovementRead">;
export type StockRow = Schema<"StockRowRead">;
export type LotStatus = Schema<"LotStatus">;
export type StockGroupBy = "product" | "location" | "lot";

// TRANSITIONAL: removed by the QC-02 follow-up. The backend keeps results on inspections, so the lot has none;
// until the CoA screen reads inspections, the mock serves them from a side map and http serves an empty set.
export interface LotCoa {
  lot_id: string;
  results: CoaResult[];
  coa_document_id: string | null;
}

export type AllocationSubject = "sales_order" | "shipment";

export interface LotCreate {
  product_id: string;
  warehouse_id: string;
  lot_no: string;
  batch_no?: string | null;
  quantity: string;
  unit?: string | null;
  mfg_date?: string | null;
  expiry_date?: string | null;
  qc_status?: QcStatus;
}

export interface LotUpdate {
  batch_no?: string | null;
  mfg_date?: string | null;
  expiry_date?: string | null;
  qc_status?: QcStatus;
  coa_document_id?: string | null;
  results?: CoaResult[];
}

export interface AllocationCreate {
  subject_type: AllocationSubject;
  subject_id: string;
  quantity: string;
}

export type InspectionResult = "passed" | "failed" | "conditional";

export interface Inspection {
  id: string;
  ref: string;
  agency: string;
  inspected_on: string;
  lot_ids: string[];
  lot_nos: string[];
  result: InspectionResult;
  report_document_id: string | null;
  notes: string | null;
  version: number;
  created_at: string;
}

export interface InspectionCreate {
  agency: string;
  inspected_on: string;
  lot_ids: string[];
  result: InspectionResult;
  report_document_id?: string | null;
  notes?: string | null;
}

export interface Page<T> {
  items: T[];
  next_cursor?: string | null;
}

export interface LotQuery {
  q?: string | null;
  product_id?: string | null;
  location_id?: string | null;
  status?: LotStatus | null;
  /** Lots expiring within this many days (and already expired). */
  expiring_within_days?: number | null;
  /** Lots with no stock left are listed only when this is set (`with_stock` on the wire). */
  include_empty?: boolean;
  cursor?: string | null;
  limit?: number | null;
}

export interface StockQuery {
  group_by?: StockGroupBy;
  product_id?: string | null;
  location_id?: string | null;
  expiring_within_days?: number | null;
  include_empty?: boolean;
  cursor?: string | null;
  limit?: number | null;
}

/** `GET /goods-receipts` query: purchase_order_id, supplier_id, status (array), q, cursor, limit. */
export type ReceiptQuery = QueryOf<"/goods-receipts">;
