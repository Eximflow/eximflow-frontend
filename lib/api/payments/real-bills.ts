/**
 * The backend's real `VendorBillRead` (backend `app/schemas/buying.py`) mapped onto the shipment-costs screen's
 * `VendorBill`. List rows carry no lines or allocations (those come with the detail).
 */
import { toPlain, tryDec } from "@/lib/api/products/decimal";
import type { Schema } from "@/lib/api/core/typed";
import type { VendorBill, VendorBillAllocation, VendorBillCategory, VendorBillLine, VendorBillQuery, VendorBillStatus } from "./types";

const plain = (v: string | null | undefined): string => (v == null ? "0" : tryDec(v) ? toPlain(v) : v);

type RealStatus = Schema<"VendorBillStatus">;
type RealCategory = Schema<"CostCategory">;
type RealBillLine = Schema<"VendorBillLineRead">;

/** A bill row (list rows carry no lines; the detail adds `lines`, each with its shipment allocations). */
export type RealVendorBill = Schema<"VendorBillRead"> & { lines?: RealBillLine[] };

const CATEGORY: Record<RealCategory, VendorBillCategory> = {
  freight: "freight",
  customs_broker: "customs_broker",
  transport: "transport",
  inspection: "inspection",
  bank_charges: "bank",
  insurance: "insurance",
  port: "port",
  processing: "other",
  other: "other",
};
const category = (c: RealCategory | null | undefined): VendorBillCategory => (c ? (CATEGORY[c] ?? "other") : "other");
const categoryToApi = (c: VendorBillCategory): RealCategory => (c === "bank" ? "bank_charges" : c);

/**
 * A cancelled bill has no place among what we owe, and the screen has no "cancelled" status: those bills are left
 * out (the list asks only for the live statuses; `vendorBillFromApi` never sees one from it).
 */
const LIVE: RealStatus[] = ["draft", "approved", "partially_paid", "paid"];
const STATUS: Record<RealStatus, VendorBillStatus> = { draft: "unpaid", approved: "unpaid", partially_paid: "partly_paid", paid: "paid", cancelled: "unpaid" };
const TO_REAL: Record<VendorBillStatus, RealStatus[]> = { unpaid: ["draft", "approved"], partly_paid: ["partially_paid"], paid: ["paid"], disputed: [] };

/**
 * A list row has no lines to read a category from. When the list was asked for one `cost_category`, the backend
 * has already matched it, so the row remembers it here (the screen's category filter then agrees with the server).
 */
const listedCategories = new WeakMap<VendorBill, VendorBillCategory>();
export const listedCategory = (b: VendorBill): VendorBillCategory | null => listedCategories.get(b) ?? null;
export function tagListedCategory(b: VendorBill, category: VendorBillCategory | null | undefined): VendorBill {
  if (category) listedCategories.set(b, category);
  return b;
}

/** What is allocated to shipments: the backend's `allocated_amount`, else the total less `unallocated_amount` (both only on service bills). */
function allocatedOf(r: RealVendorBill): string {
  if (r.allocated_amount != null) return plain(r.allocated_amount);
  if (r.unallocated_amount != null) return plain(String(Number(r.total_amount) - Number(r.unallocated_amount)));
  return "0";
}

export function vendorBillFromApi(r: RealVendorBill): VendorBill {
  return {
    id: r.id,
    vendor_id: r.supplier_id,
    vendor_name: r.supplier_name ?? null,
    bill_no: r.supplier_bill_number,
    bill_date: r.bill_date,
    due_date: r.due_date,
    currency: r.currency,
    lines: (r.lines ?? []).map((l): VendorBillLine => ({ id: l.id, category: category(l.cost_category), description: l.description, amount: plain(l.line_amount), tax_amount: plain(l.tax_amount) })),
    subtotal: plain(r.subtotal_amount),
    tax_total: plain(r.tax_amount),
    total: plain(r.total_amount),
    paid_amount: plain(r.settled_amount),
    outstanding_amount: plain(r.outstanding_amount),
    allocations: (r.lines ?? []).flatMap((l) => l.allocations ?? []).filter((a) => a.shipment_id).map((a): VendorBillAllocation => ({ id: a.id, shipment_id: a.shipment_id as string, shipment_ref: a.shipment_ref ?? null, amount: plain(a.amount) })),
    allocated_amount: allocatedOf(r),
    status: STATUS[r.status] ?? "unpaid",
    status_label: r.status_label ?? r.status,
    notes: r.notes,
    archived_at: r.archived_at,
    amounts_visible: true,
    version: r.version,
    created_at: r.created_at,
  };
}

/**
 * The backend's list filters: its own statuses, `supplier_id`, `shipment_id` and `cost_category`. The shipment or
 * cost-category filters ask for service bills (`kind: "service"`).
 */
export function vendorBillQueryToApi(q: VendorBillQuery = {}) {
  const status = q.status?.length ? [...new Set(q.status.flatMap((s) => TO_REAL[s]))] : LIVE;
  return {
    // Service bills are what carry a shipment or a cost category; with neither filter the list shows every bill.
    kind: q.shipment_id || q.category ? ("service" as const) : undefined,
    supplier_id: q.vendor_id,
    shipment_id: q.shipment_id,
    cost_category: q.category ? categoryToApi(q.category) : undefined,
    status,
    q: q.q,
    include_archived: q.include_archived,
    cursor: q.cursor,
    limit: q.limit,
  };
}
