/**
 * Supplier bills: a supplier's bill for a purchase order, matched against the PO and goods receipts (ADR 0141).
 * Not the shipment-cost bills (forwarder, broker, transport) in `lib/api/payments`, which are a different concept.
 */
import type { OpInit } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";

export type SupplierBill = Schema<"VendorBillRead">;
export type SupplierBillDetail = Schema<"VendorBillDetail">;
export type SupplierBillLine = Schema<"VendorBillLineRead">;
export type SupplierBillCreate = Schema<"VendorBillCreate">;
export type SupplierBillUpdate = Schema<"VendorBillUpdate">;
export type SupplierBillLineIn = Schema<"VendorBillLineIn">;
export type SupplierBillStatus = Schema<"VendorBillStatus">;
export type SupplierBillTransition = Schema<"VendorBillTransition">;
export type SupplierBillTransitionIn = Schema<"VendorBillTransitionIn">;
export type MatchIssue = Schema<"MatchIssueRead">;
export type MatchStatus = Schema<"app__core__buying_constants__MatchStatus">;
export type MatchType = Schema<"app__core__buying_constants__MatchType">;
export type SupplierBillPage = Schema<"Page_VendorBillRead_">;
export type SupplierBillQuery = NonNullable<OpInit<"list_vendor_bills">["query"]>;

export const SUPPLIER_BILL_STATUSES: SupplierBillStatus[] = ["draft", "approved", "partially_paid", "paid", "cancelled"];
export const MATCH_STATUSES: MatchStatus[] = ["matched", "within_tolerance", "mismatch", "not_applicable"];

/** Amounts come back null for a role that can't see costs; the screen then reads "Hidden for your role". */
export const amountsVisible = (b: { total_amount: string | null | undefined }): boolean => b.total_amount !== null && b.total_amount !== undefined;
