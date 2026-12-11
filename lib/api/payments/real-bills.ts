/**
 * The backend's real `VendorBillRead` (backend `app/schemas/buying.py`) mapped onto the shipment-costs screen's
 * `VendorBill`. List rows carry no lines or allocations (those come with the detail).
 */
import { toPlain, tryDec } from "@/lib/api/products/decimal";
import type { Schema } from "@/lib/api/core/typed";
import type { VendorBill, VendorBillAllocation, VendorBillCategory, VendorBillCreate, VendorBillLine, VendorBillLineInput, VendorBillQuery, VendorBillStatus, VendorBillUpdate } from "./types";

const plain = (v: string | null | undefined): string => (v == null ? "0" : tryDec(v) ? toPlain(v) : v);

type RealStatus = Schema<"VendorBillStatus">;
type RealCategory = Schema<"CostCategory">;

/** A bill row (list rows carry no lines; the detail has `lines`, each with its shipment allocations). */
export type RealVendorBill = Schema<"VendorBillRead"> | Schema<"VendorBillDetail">;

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

/** What is allocated to shipments: the backend's `allocated_amount` (null together with `unallocated_amount`, on goods bills). */
const allocatedOf = (r: RealVendorBill): string => plain(r.allocated_amount ?? "0");

const allocationFromApi = (a: Schema<"VendorBillAllocationRead">): VendorBillAllocation => ({ id: a.id, shipment_id: a.shipment_id as string, shipment_ref: a.shipment_ref ?? null, amount: plain(a.amount) });

export function vendorBillFromApi(r: RealVendorBill): VendorBill {
  return {
    id: r.id,
    vendor_id: r.supplier_id,
    vendor_name: r.supplier_name ?? null,
    bill_no: r.supplier_bill_number,
    bill_date: r.bill_date,
    due_date: r.due_date,
    currency: r.currency,
    lines: ("lines" in r ? r.lines : []).map((l): VendorBillLine => ({ id: l.id, category: category(l.cost_category), description: l.description, amount: plain(l.line_amount), tax_amount: plain(l.tax_amount), allocations: (l.allocations ?? []).filter((a) => a.shipment_id).map(allocationFromApi) })),
    subtotal: plain(r.subtotal_amount),
    tax_total: plain(r.tax_amount),
    total: plain(r.total_amount),
    paid_amount: plain(r.settled_amount),
    outstanding_amount: plain(r.outstanding_amount),
    allocations: ("lines" in r ? r.lines : []).flatMap((l) => l.allocations ?? []).filter((a) => a.shipment_id).map(allocationFromApi),
    allocated_amount: allocatedOf(r),
    api_status: r.status,
    unallocated_amount: r.unallocated_amount == null ? null : plain(r.unallocated_amount),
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
    kind: q.kind ?? (q.shipment_id || q.category ? ("service" as const) : undefined),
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

// --- #79: writes (service bills)

type ServiceLine = Schema<"ServiceBillLineIn">;
type AllocationIn = Schema<"AllocationIn">;

const allocationsToApi = (allocs: VendorBillLineInput["allocations"]): AllocationIn[] => (allocs ?? []).filter((a) => a.shipment_id && a.amount).map((a) => ({ shipment_id: a.shipment_id, amount: a.amount }));

const lineToApi = (l: VendorBillLineInput): ServiceLine => ({
  cost_category: categoryToApi(l.category),
  description: l.description,
  amount: l.amount,
  tax_amount: l.tax_amount || "0",
  allocations: allocationsToApi(l.allocations),
});

/** The body of `create_vendor_bill` for a shipment-cost bill (`kind: "service"`); amounts stay decimal strings. */
export function serviceBillCreateToApi(b: VendorBillCreate): Schema<"ServiceBillCreate"> {
  return {
    kind: "service",
    supplier_id: b.vendor_id,
    supplier_bill_number: b.bill_no,
    bill_date: b.bill_date,
    due_date: b.due_date ?? null,
    currency: b.currency,
    notes: b.notes ?? null,
    lines: b.lines.map(lineToApi),
  };
}

/** What a saved service bill's PATCH takes: the header fields of the edit that differ from the saved bill; null when none does. */
export function serviceBillHeaderToApi(b: VendorBillUpdate, current: VendorBill): Schema<"VendorBillUpdate"> | null {
  const h: Schema<"VendorBillUpdate"> = {};
  if (b.bill_no !== undefined && b.bill_no !== current.bill_no) h.supplier_bill_number = b.bill_no;
  if (b.bill_date !== undefined && b.bill_date !== current.bill_date) h.bill_date = b.bill_date;
  if (b.due_date !== undefined && b.due_date !== current.due_date) h.due_date = b.due_date;
  if (b.notes !== undefined && (b.notes ?? null) !== (current.notes ?? null)) h.notes = b.notes;
  return Object.keys(h).length ? h : null;
}

const allocKey = (shipment_id: string, amount: string) => `${shipment_id}:${plain(amount)}`;

/** The lines of an edit whose charges differ from the saved bill's: each is replaced with its own PUT. */
export function lineAllocationEdits(b: VendorBillUpdate, current: VendorBill): { line_id: string; body: Schema<"AllocationsPut"> }[] {
  return (b.lines ?? [])
    .filter((l) => l.id && l.allocations)
    .filter((l) => {
      const saved = (current.lines.find((x) => x.id === l.id)?.allocations ?? []).map((a) => allocKey(a.shipment_id, a.amount)).sort();
      const next = allocationsToApi(l.allocations).map((a) => allocKey(a.shipment_id as string, String(a.amount))).sort();
      return saved.join("|") !== next.join("|");
    })
    .map((l) => ({ line_id: l.id as string, body: { allocations: allocationsToApi(l.allocations) } }));
}
