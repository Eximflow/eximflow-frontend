/** The purchasing domain's interface (PO-01…PO-05). */
import type { WriteOptions } from "@/lib/api/products/api";
import type {
  OutgoingPayment,
  OutgoingPaymentCreate,
  OutgoingPaymentTransition,
  OutgoingPaymentUpdate,
  PurchaseOrderBoard,
  PurchaseOrderCreate,
  PurchaseOrderDetail,
  PurchaseOrderGroupBy,
  PurchaseOrderPage,
  PurchaseOrderQuery,
  PurchaseOrderTransition,
  PurchaseOrderUpdate,
} from "./types";

export type PurchaseOrderListParams = Omit<PurchaseOrderQuery, "group_by" | "show_empty">;
export type PurchaseOrderBoardParams = PurchaseOrderListParams & { group_by: PurchaseOrderGroupBy; show_empty?: boolean };

export interface PurchasingApi {
  list(query?: PurchaseOrderListParams, signal?: AbortSignal): Promise<PurchaseOrderPage>;
  /** PO-01 board by status (`stage`) or supplier, with per-currency totals per column. */
  board(query: PurchaseOrderBoardParams, signal?: AbortSignal): Promise<PurchaseOrderBoard>;
  get(id: string, signal?: AbortSignal): Promise<PurchaseOrderDetail>;
  create(body: PurchaseOrderCreate, opts?: WriteOptions): Promise<PurchaseOrderDetail>;
  /** Lines and terms on a draft; supplier dates (PO-04) while open. `acknowledged_on` on an issued order acknowledges it. */
  update(id: string, body: PurchaseOrderUpdate, version: number): Promise<PurchaseOrderDetail>;
  transition(id: string, body: PurchaseOrderTransition, version: number | null): Promise<PurchaseOrderDetail>;
  /** Archive a draft; issued orders are cancelled with a reason instead (409 `not_a_draft`). */
  archive(id: string, version: number): Promise<void>;
  restore(id: string): Promise<PurchaseOrderDetail>;

  /* PO-05 supplier advances and payments (recorded, never sent: ADR 0122). */
  payments(purchaseOrderId: string, signal?: AbortSignal): Promise<OutgoingPayment[]>;
  /** `record: false` saves a draft; `record: true` records it straight away. */
  createPayment(body: OutgoingPaymentCreate, opts?: WriteOptions): Promise<OutgoingPayment>;
  /** Edit a draft (a recorded one takes notes and references only). */
  updatePayment(id: string, body: OutgoingPaymentUpdate, version: number): Promise<OutgoingPayment>;
  /** Record a draft (`recorded`) or cancel it with a reason (`cancelled`). */
  transitionPayment(id: string, body: OutgoingPaymentTransition, version: number): Promise<OutgoingPayment>;
}
