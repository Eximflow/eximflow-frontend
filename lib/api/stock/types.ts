/**
 * Goods receipts, stock, lots, allocations, inspections and certificates of analysis (GRN-01, STK-01…03,
 * QC-01, QC-02). Receipts, lots, stock reads, lot writes and inspections are the backend's schema types (only the
 * transitional CoA results are hand-written until QC-02). Quantities are decimal strings with a unit.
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

/** HTTP uses the completed inspection's original parameters and server verdict. */
export interface LotCoa {
  inspection?: Pick<Inspection, "ref" | "results" | "outcome" | "product_id"> & Partial<Pick<Inspection, "id" | "disposition" | "batch_number" | "manufactured_on" | "expires_on">>;
  lot_id: string;
  results: CoaResult[];
  coa_document_id: string | null;
}

/** Lot writes are the backend's request bodies (ADR 0140): opening stock, edit or hold, and a reservation against one order or shipment line. */
export type LotCreate = Schema<"LotCreate">;
export type LotUpdate = Schema<"LotUpdate">;
export type AllocationCreate = Schema<"LotAllocationCreate">;
export type FefoSuggestion = Schema<"FefoSuggestion">;
/** `GET /stock/fefo-suggestion` query: what to take, of which product, from where. */
export type FefoQuery = QueryOf<"/stock/fefo-suggestion">;

/**
 * Quality checks (QC-01, ADR 0135) are the backend's shapes. The person enters the results; the backend judges each
 * result and the inspection (`outcome`, `outcome_label`), so there is no pass/fail input. A lot's `status` is availability.
 */
export type InspectionType = Schema<"InspectionType">;
export type InspectionStatus = Schema<"InspectionStatus">;
export type InspectionOutcome = Schema<"InspectionOutcome">;
export type Disposition = Schema<"Disposition">;
export type ResultOutcome = Schema<"ResultOutcome">;
export type ResultsSource = Schema<"ResultsSource">;
/** The list row (`GET /inspections`) and the full record (`GET /inspections/{id}`: header, one result per spec parameter). */
export type InspectionSummary = Schema<"InspectionSummary">;
export type Inspection = Schema<"InspectionRead">;
export type InspectionResultRead = Schema<"ResultRead">;
export type InspectionResultIn = Schema<"ResultIn">;
export type InspectionCreate = Schema<"InspectionCreate">;
export type InspectionUpdate = Schema<"InspectionUpdate">;
/** `GET /inspections` query: status, outcome, product_id, spec_id, lot_id, purchase_order_id, … cursor, limit. */
export type InspectionQuery = QueryOf<"/inspections">;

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
