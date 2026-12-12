/**
 * The stock domain's interface: goods receipts (GRN-01), stock and lots (STK-01/02), allocations (STK-03),
 * inspections (QC-01) and CoA results (QC-02). Goods receipts and lot and stock reads are the real API; the rest is still MOCK.
 */
import type { LocationNames } from "./real";
import type { WriteOptions } from "@/lib/api/products/api";
import type {
  AllocationCreate,
  GoodsReceipt,
  GoodsReceiptCreate,
  GoodsReceiptDetail,
  GoodsReceiptUpdate,
  Inspection,
  InspectionCreate,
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
  /** Opening stock or a found lot (no receipt). */
  createLot(body: LotCreate, opts?: WriteOptions): Promise<LotDetail>;
  updateLot(id: string, body: LotUpdate, version: number): Promise<LotDetail>;
  allocate(lotId: string, body: AllocationCreate, opts?: WriteOptions): Promise<LotDetail>;
  deallocate(lotId: string, allocationId: string): Promise<LotDetail>;

  inspections(query?: { lot_id?: string | null }, signal?: AbortSignal): Promise<Inspection[]>;
  /** Record an inspection; its result sets the lots' QC status. */
  createInspection(body: InspectionCreate, opts?: WriteOptions): Promise<Inspection>;
}
