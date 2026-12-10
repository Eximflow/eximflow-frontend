/**
 * The backend's real `VendorBillRead` (backend `app/schemas/buying.py`) mapped onto the shipment-costs screen's
 * `VendorBill`. List rows carry no lines or allocations (those come with the detail).
 */
import { toPlain, tryDec } from "@/lib/api/products/decimal";
import type { VendorBill, VendorBillAllocation, VendorBillCategory, VendorBillLine, VendorBillQuery, VendorBillStatus } from "./types";

const plain = (v: string | null | undefined): string => (v == null ? "0" : tryDec(v) ? toPlain(v) : v);

type RealStatus = "draft" | "approved" | "partially_paid" | "paid" | "cancelled";

export interface RealVendorBill {
  id: string;
  supplier_id: string;
  supplier_name?: string | null;
  supplier_bill_number: string;
  bill_date: string;
  due_date: string | null;
  currency: string;
  status: RealStatus;
  status_label?: string;
  subtotal_amount: string;
  tax_amount: string;
  total_amount: string;
  settled_amount: string;
  outstanding_amount: string;
  allocated_amount?: string | null;
  notes: string | null;
  archived_at: string | null;
  version: number;
  created_at: string;
  lines?: RealBillLine[];
}

interface RealBillLine {
  id: string;
  cost_category?: string | null;
  description: string;
  line_amount: string;
  tax_amount?: string;
  allocations?: { id: string; shipment_id: string | null; shipment_ref?: string | null; amount: string }[];
}

const CATEGORIES = ["freight", "customs_broker", "transport", "inspection", "bank", "insurance", "port", "other"];
const category = (c: string | null | undefined): VendorBillCategory => (c && CATEGORIES.includes(c) ? (c as VendorBillCategory) : "other");

const STATUS: Record<RealStatus, VendorBillStatus> = { draft: "unpaid", approved: "unpaid", partially_paid: "partly_paid", paid: "paid", cancelled: "disputed" };
const TO_REAL: Record<VendorBillStatus, RealStatus[]> = { unpaid: ["draft", "approved"], partly_paid: ["partially_paid"], paid: ["paid"], disputed: ["cancelled"] };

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
    allocated_amount: plain(r.allocated_amount),
    status: STATUS[r.status] ?? "unpaid",
    status_label: r.status_label ?? r.status,
    notes: r.notes,
    archived_at: r.archived_at,
    amounts_visible: true,
    version: r.version,
    created_at: r.created_at,
  };
}

/** The backend's list filters: its own statuses and `supplier_id`; shipment and category filters are not on the list. */
export function vendorBillQueryToApi(q: VendorBillQuery = {}) {
  return {
    supplier_id: q.vendor_id,
    status: q.status?.flatMap((s) => TO_REAL[s]),
    q: q.q,
    include_archived: q.include_archived,
    cursor: q.cursor,
    limit: q.limit,
  };
}
