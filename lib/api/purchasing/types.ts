/**
 * Purchase orders to suppliers (PO-01…PO-05). Generated contract types, plus the supplier advances and
 * payments recorded against them (PO-05, `/outgoing-payments`).
 */
import type { OpInit } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";

export type PurchaseOrderRead = Schema<"PurchaseOrderRead">;
export type PurchaseOrderDetail = Schema<"PurchaseOrderDetail">;
export type PurchaseOrderCreate = Schema<"PurchaseOrderCreate">;
export type PurchaseOrderUpdate = Schema<"PurchaseOrderUpdate">;
export type PurchaseOrderLineIn = Schema<"PurchaseOrderLineIn">;
export type PurchaseOrderLineRead = Schema<"PurchaseOrderLineRead">;
export type PurchaseOrderStatus = Schema<"PurchaseOrderStatus">;
export type PurchaseOrderTransition = Schema<"PurchaseOrderTransition">;
export type PurchaseOrderGroupBy = Schema<"PurchaseOrderGroupBy">;
export type PurchaseOrderBoard = Schema<"Board_PurchaseOrderRead_">;
export type PurchaseOrderGroup = Schema<"Group_PurchaseOrderRead_">;
export type PurchaseOrderPage = Schema<"Page_PurchaseOrderRead_">;
export type CurrencyTotal = Schema<"CurrencyTotal">;
export type PricingStatus = Schema<"PricingStatus">;
export type TradeDirection = Schema<"TradeDirection">;
export type IncotermCode = Schema<"app__core__order_constants__IncotermCode">;

export type PurchaseOrderQuery = NonNullable<OpInit<"list_purchase_orders">["query"]>;

/* ---------------- PO-05 supplier advances and payments (/outgoing-payments, ADR 0122) ---------------- */

/** A payment the person made in their own bank and records here: `drafted` → `recorded`, or `cancelled`. EximFlow never moves money. */
export type OutgoingPayment = Schema<"OutgoingPaymentRead">;
export type OutgoingPaymentCreate = Schema<"OutgoingPaymentCreate">;
export type OutgoingPaymentUpdate = Schema<"OutgoingPaymentUpdate">;
export type OutgoingPaymentStatus = Schema<"OutgoingPaymentStatus">;
export type OutgoingPaymentKind = Schema<"OutgoingPaymentKind">;
export type OutgoingPaymentMethod = Schema<"OutgoingPaymentMethod">;
export type OutgoingPaymentTransition = Schema<"OutgoingPaymentTransitionRequest">;
