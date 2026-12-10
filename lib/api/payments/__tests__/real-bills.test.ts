import { describe, expect, it } from "vitest";
import type { Schema } from "@/lib/api/core/typed";
import { listedCategory, tagListedCategory, vendorBillFromApi, vendorBillQueryToApi, type RealVendorBill } from "../real-bills";

// Schema-typed fixtures: a contract change breaks these at compile time.
const bill: Schema<"VendorBillRead"> = {
  id: "0b6f2f0a-0000-4000-8000-000000000020",
  ref: "VB-2026-0001",
  kind: "service",
  supplier_id: "0b6f2f0a-0000-4000-8000-000000000012",
  supplier_name: "Gujarat Forwarders",
  supplier_bill_number: "SB-SEED-001",
  purchase_order_id: null,
  bill_date: "2026-12-05",
  due_date: "2027-01-04",
  currency: "USD",
  minor_units: 2,
  status: "approved",
  status_label: "Approved",
  status_reason: null,
  match_type: "none",
  match_status: "not_applicable",
  match_status_label: "Not applicable",
  matched_at: "2026-12-05T04:00:00Z",
  issues: [],
  subtotal_amount: "12500.0000",
  freight_amount: "0.0000",
  other_charges_amount: "0.0000",
  tax_amount: "0.0000",
  total_amount: "12500.0000",
  stated_total_amount: null,
  settled_amount: "0.0000",
  outstanding_amount: "12500.0000",
  allocated_amount: "0.0000",
  unallocated_amount: "12500.0000",
  approval_note: null,
  approved_at: null,
  approved_by: null,
  notes: null,
  archived_at: null,
  version: 2,
  created_at: "2026-12-10T04:00:00Z",
  updated_at: "2026-12-10T04:00:00Z",
};

const line = (over: Partial<Schema<"VendorBillLineRead">> = {}): Schema<"VendorBillLineRead"> => ({
  id: "l1",
  line_no: 1,
  description: "Sea freight",
  cost_category: "freight",
  purchase_order_line_id: null,
  product_id: null,
  quantity: "1.0000",
  unit: "LS",
  unit_price: "900.0000",
  line_amount: "900.0000",
  tax_amount: "0.0000",
  expected_amount: null,
  po_quantity: null,
  match_status: "not_applicable",
  match_status_label: "Not applicable",
  issues: [],
  ...over,
});

describe("real vendor bill rows", () => {
  it("maps a list row, which has no lines or allocations, so the cells have arrays to read", () => {
    const m = vendorBillFromApi(bill);
    expect(m).toMatchObject({ bill_no: "SB-SEED-001", vendor_id: bill.supplier_id, vendor_name: "Gujarat Forwarders", total: "12500", outstanding_amount: "12500", paid_amount: "0", allocated_amount: "0", status: "unpaid", due_date: "2027-01-04" });
    expect(m.lines).toEqual([]);
    expect(m.allocations).toEqual([]);
  });

  it("maps statuses and a detail's lines and shipment allocations", () => {
    const detail: RealVendorBill = {
      ...bill,
      status: "partially_paid",
      due_date: null,
      lines: [
        line({
          allocations: [{ id: "a1", shipment_id: "s1", shipment_ref: "SHP-1", amount: "900.0000", created_at: "2026-12-10T04:00:00Z", created_by: null, note: null, sales_order_id: null, subject_type: "shipment" }],
        }),
      ],
    };
    const m = vendorBillFromApi(detail);
    expect(m.status).toBe("partly_paid");
    expect(m.lines[0]).toMatchObject({ category: "freight", amount: "900" });
    expect(m.allocations).toEqual([{ id: "a1", shipment_id: "s1", shipment_ref: "SHP-1", amount: "900" }]);
  });

  it("ac2_maps_bank_charges_to_bank_and_processing_to_other", () => {
    const m = vendorBillFromApi({ ...bill, lines: [line({ cost_category: "bank_charges" }), line({ id: "l2", cost_category: "processing" }), line({ id: "l3", cost_category: null })] });
    expect(m.lines.map((l) => l.category)).toEqual(["bank", "other", "other"]);
  });

  it("ac3_judges_allocation_from_allocated_amount_or_unallocated_amount", () => {
    expect(vendorBillFromApi({ ...bill, allocated_amount: "5000.0000", unallocated_amount: "7500.0000" }).allocated_amount).toBe("5000");
    expect(vendorBillFromApi({ ...bill, allocated_amount: null, unallocated_amount: "2500.0000" }).allocated_amount).toBe("10000");
    expect(vendorBillFromApi({ ...bill, allocated_amount: null, unallocated_amount: null }).allocated_amount).toBe("0");
  });

  it("ac3_sends_shipment_and_cost_category_with_kind_service_only_for_those_filters", () => {
    expect(vendorBillQueryToApi({ vendor_id: "v1", shipment_id: "s1", category: "bank", limit: 100 })).toMatchObject({ kind: "service", supplier_id: "v1", shipment_id: "s1", cost_category: "bank_charges", limit: 100 });
    expect(vendorBillQueryToApi({ category: "freight" })).toMatchObject({ cost_category: "freight", kind: "service" });
    expect(vendorBillQueryToApi({ vendor_id: "v1" }).kind).toBeUndefined();
  });

  it("asks the backend with its own statuses and never lists cancelled bills", () => {
    expect(vendorBillQueryToApi({ status: ["unpaid", "partly_paid"] }).status).toEqual(["draft", "approved", "partially_paid"]);
    expect(vendorBillQueryToApi({}).status).toEqual(["draft", "approved", "partially_paid", "paid"]);
  });

  it("remembers the category a list was filtered by, since list rows carry no lines", () => {
    const row = tagListedCategory(vendorBillFromApi(bill), "bank");
    expect(listedCategory(row)).toBe("bank");
    expect(listedCategory(vendorBillFromApi(bill))).toBeNull();
  });
});
