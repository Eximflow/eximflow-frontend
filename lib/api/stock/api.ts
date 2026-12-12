/**
 * The stock domain's interface: goods receipts (GRN-01), stock and lots (STK-01/02), allocations (STK-03),
 * inspections (QC-01) and CoA results (QC-02). Everything but the transitional CoA results is the real API.
 */
import type { LocationNames } from "./real";
import type { WriteOptions } from "@/lib/api/products/api";
import type {
  AllocationCreate,
  CoaResult,
  FefoQuery,
  FefoSuggestion,
  GoodsReceipt,
  GoodsReceiptCreate,
  GoodsReceiptDetail,
  GoodsReceiptUpdate,
  Inspection,
  InspectionCreate,
  InspectionQuery,
  InspectionSummary,
  InspectionUpdate,
  LotCoa,
  LotCreate,
  LotDetail,
  LotQuery,
  LotUpdate,
  Page,
  ReceiptQuery,
  StockQuery,
  StockRow,
  Warehouse,
  Lot,
} from "./types";

export interface StockApi {
  warehouses(signal?: AbortSignal): Promise<Warehouse[]>;

  receipts(query?: ReceiptQuery, signal?: AbortSignal): Promise<Page<GoodsReceipt>>;
  receipt(id: string, signal?: AbortSignal): Promise<GoodsReceiptDetail>;
  /** Post a receipt: accepted quantities become available lots (numbered by the backend); rejected ones never enter stock. */
  createReceipt(body: GoodsReceiptCreate, opts?: WriteOptions): Promise<GoodsReceiptDetail>;
  /** Only notes, delivery reference and bin: the backend can't change the received date. */
  updateReceipt(id: string, body: GoodsReceiptUpdate, version: number): Promise<GoodsReceiptDetail>;
  /** Undo a receipt (with a reason); refused while its lots are reserved or used. */
  reverseReceipt(id: string, reason: string, version: number): Promise<GoodsReceiptDetail>;

  /** Location id to warehouse name, for the places shown on lots (never fails: an empty map when names can't be read). */
  locationNames(signal?: AbortSignal): Promise<LocationNames>;

  stock(query?: StockQuery, signal?: AbortSignal): Promise<Page<StockRow>>;
  lots(query?: LotQuery, signal?: AbortSignal): Promise<Page<Lot>>;
  lot(id: string, signal?: AbortSignal): Promise<LotDetail>;
  // TRANSITIONAL: removed by the QC-02 follow-up. CoA results and document of a lot (the backend keeps them on inspections).
  lotCoa(lotId: string, signal?: AbortSignal): Promise<LotCoa>;
  /** Opening stock or a found lot (no receipt): the backend numbers it LOT-yy-nnnn and records an `opening` movement. */
  createLot(body: LotCreate, opts?: WriteOptions): Promise<LotDetail>;
  /** Edit dates, batch, bin or notes, or hold (`hold_reason` required) and release a lot. */
  updateLot(id: string, body: LotUpdate, version: number): Promise<LotDetail>;
  /** Reserve stock to one sales-order line or shipment line. Sent with If-Match; there is no Idempotency-Key. */
  allocate(lotId: string, body: AllocationCreate, version: number): Promise<LotDetail>;
  /** Release a reservation (the optional reason is kept on it). Sent with If-Match. */
  deallocate(lotId: string, allocationId: string, reason: string | null, version: number): Promise<LotDetail>;
  /** Which lots to take a quantity from, oldest expiry first. A suggestion only; nothing is reserved. */
  suggestFefo(query: FefoQuery, signal?: AbortSignal): Promise<FefoSuggestion>;
  // TRANSITIONAL: removed by the QC-02 follow-up. Save CoA results or the generated document of a lot. The backend has no such write (results live on inspections), so http refuses it.
  saveLotCoa(lotId: string, body: { results?: CoaResult[]; coa_document_id?: string | null }): Promise<LotCoa>;

  /** Quality checks, newest first; `lot_id` lists a lot's (QC tab). Rows are summaries: the outcome is the backend's. */
  inspections(query?: InspectionQuery, signal?: AbortSignal): Promise<Page<InspectionSummary>>;
  /** One check: a result row per parameter of its spec version, each with its outcome. */
  inspection(id: string, signal?: AbortSignal): Promise<Inspection>;
  /** Record a check (a draft): inspection type, product (from the lot), optional spec (default: in force on the date), results. The backend judges them. */
  createInspection(body: InspectionCreate, opts?: WriteOptions): Promise<Inspection>;
  /** Edit results or header, complete (`status: "completed"`), or decide on the goods (`disposition`). Sent with If-Match. */
  updateInspection(id: string, body: InspectionUpdate, version: number): Promise<Inspection>;
}
