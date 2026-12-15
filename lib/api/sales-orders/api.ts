/**
 * Sales orders and proforma invoices (SO-01…SO-08, PI-01, PI-02): list and board, the record and its
 * tabs, amendments with versions, cancel/short-close, the PI, supplier POs, shipments and the
 * credit check.
 */
import type { OpInit } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import type {
  BoardQuery,
  Fulfilment,
  LineCancelRequest,
  OrderRequirements,
  PageQuery,
  ProformaIssue,
  PurchaseOrderSplit,
  PurchaseOrderSplitRequest,
  SalesOrder,
  SalesOrderAmend,
  SalesOrderBoard,
  SalesOrderCreate,
  SalesOrderPage,
  SalesOrderQuery,
  SalesOrderTransition,
  SalesOrderUpdate,
  SalesOrderVersions,
  ShipmentFromOrder,
  ShipmentRead,
  TransportMode,
} from "@/lib/api/sales/types";

export type SalesOrderListQuery = PageQuery<SalesOrderQuery>;
export type SalesOrderBoardQuery = BoardQuery<SalesOrderQuery>;
export type ShipmentLineCreate = NonNullable<OpInit<"add_line">["body"]>;

export interface WriteOptions {
  idempotencyKey?: string;
}

/** SO-06: a line (of this or another order of the same buyer) and the quantity to ship now. */
export interface ShipmentPick {
  sales_order_id: string;
  line_id: string;
  quantity: string;
}

/**
 * SO-08 credit check: the buyer's live exposure (get_exposure, ADR 0132) in the workspace base currency.
 * `total` is what counts against the binding limit; `unconverted` lists amounts without an FX rate (never added).
 */
export type CreditExposure = Schema<"ExposureRead">;

/** SO-02f an invoice raised against the order (advance proforma or commercial, per shipment). */
export type OrderInvoice = Pick<
  Schema<"InvoiceRead">,
  "id" | "ref" | "kind" | "status" | "status_label" | "shipment_id" | "currency" | "issue_date" | "due_date" | "days_overdue" | "amounts_visible" | "total_amount" | "settled_amount" | "outstanding_amount"
>;
/** SO-02f a letter of credit that covers the order. */
export type OrderLc = Pick<Schema<"LCRead">, "id" | "lc_number" | "status" | "issuing_bank" | "currency" | "amount" | "balance" | "expiry_date" | "latest_shipment_date">;
export interface OrderPayments {
  invoices: OrderInvoice[];
  letters_of_credit: OrderLc[];
}

export interface SalesOrdersApi {
  list(query: SalesOrderListQuery): Promise<SalesOrderPage>;
  board(query: SalesOrderBoardQuery): Promise<SalesOrderBoard>;
  get(id: string): Promise<SalesOrder>;
  create(body: SalesOrderCreate, opts?: WriteOptions): Promise<SalesOrder>;
  /** Draft: prices and terms; later: only non-price fields (PO number, dates, notes). */
  update(id: string, body: SalesOrderUpdate, version: number): Promise<SalesOrder>;
  /** Archive a hand-typed draft (orders from a quotation are cancelled instead). */
  archive(id: string, version: number): Promise<void>;
  restore(id: string): Promise<SalesOrder>;
  /** Confirm, cancel (reason), mark shipped, close. `to: pi_issued` issues the PI. */
  transition(id: string, body: SalesOrderTransition, version?: number): Promise<SalesOrder>;
  /** SO-04 change an agreed order with a reason: a new version; an issued PI is drafted again. */
  amend(id: string, body: SalesOrderAmend, version: number): Promise<SalesOrder>;
  versions(id: string): Promise<SalesOrderVersions>;
  /** SO-05 cancel part of a line, or short-close its open balance (no `qty`). */
  cancelLine(id: string, lineId: string, body: LineCancelRequest, version?: number): Promise<SalesOrder>;
  /** SO-02b ordered, shipped and balance per line. */
  fulfilment(id: string): Promise<Fulfilment>;
  /** SO-02c documents required, from rule packs, buyer profile and LC. */
  requiredDocuments(id: string, mode?: TransportMode): Promise<OrderRequirements>;
  /** SO-02f the order's invoices and letters of credit (read from the invoice and LC lists). */
  payments(id: string): Promise<OrderPayments>;
  /** PI-01 allocate the PI number and draft the PI document. */
  issueProforma(id: string, body: ProformaIssue | null, version?: number): Promise<SalesOrder>;
  /** SO-07 one PO per supplier from the order's lines. */
  createPurchaseOrders(id: string, body: PurchaseOrderSplitRequest | null, opts?: WriteOptions): Promise<PurchaseOrderSplit>;
  /**
   * SO-06 create a shipment. Without `picks` the unallocated balance is copied; with `picks` the shipment starts
   * empty and gets exactly those lines and quantities (lines of other orders of the same buyer too).
   */
  createShipment(id: string, body: ShipmentFromOrder, picks?: ShipmentPick[], opts?: WriteOptions): Promise<ShipmentRead>;
  /** SO-08 the buyer's exposure vs limit. */
  creditExposure(partyId: string, orderId?: string): Promise<CreditExposure>;
}
