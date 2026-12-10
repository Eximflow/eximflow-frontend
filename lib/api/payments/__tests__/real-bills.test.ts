import { describe, expect, it } from "vitest";
import { vendorBillFromApi, vendorBillQueryToApi, type RealVendorBill } from "../real-bills";

// Shaped like the backend's VendorBillRead (seed buying_stock: an approved goods bill against a purchase order).
const bill: RealVendorBill = {
  id: "0b6f2f0a-0000-4000-8000-000000000020",
  supplier_id: "0b6f2f0a-0000-4000-8000-000000000012",
  supplier_name: "Gujarat Agro Mills",
  supplier_bill_number: "SB-SEED-001",
  bill_date: "2026-12-05",
  due_date: "2027-01-04",
  currency: "USD",
  status: "approved",
  status_label: "Approved",
  subtotal_amount: "12500.0000",
  tax_amount: "0.0000",
  total_amount: "12500.0000",
  settled_amount: "0.0000",
  outstanding_amount: "12500.0000",
  allocated_amount: null,
  notes: "Synthetic supplier bill for the demo workspace",
  archived_at: null,
  version: 2,
  created_at: "2026-12-10T04:00:00Z",
};

describe("real vendor bill rows", () => {
  it("maps a list row, which has no lines or allocations, so the cells have arrays to read", () => {
    const m = vendorBillFromApi(bill);
    expect(m).toMatchObject({ bill_no: "SB-SEED-001", vendor_id: bill.supplier_id, vendor_name: "Gujarat Agro Mills", total: "12500", outstanding_amount: "12500", paid_amount: "0", allocated_amount: "0", status: "unpaid", due_date: "2027-01-04" });
    expect(m.lines).toEqual([]);
    expect(m.allocations).toEqual([]);
  });

  it("maps statuses and a detail's lines and shipment allocations", () => {
    const m = vendorBillFromApi({ ...bill, status: "partially_paid", due_date: null, lines: [{ id: "l1", cost_category: "freight", description: "Sea freight", line_amount: "900.0000", tax_amount: "0.0000", allocations: [{ id: "a1", shipment_id: "s1", shipment_ref: "SHP-1", amount: "900.0000" }] }] });
    expect(m.status).toBe("partly_paid");
    expect(m.lines[0]).toMatchObject({ category: "freight", amount: "900" });
    expect(m.allocations).toEqual([{ id: "a1", shipment_id: "s1", shipment_ref: "SHP-1", amount: "900" }]);
  });

  it("asks the backend with its own filter names and statuses", () => {
    expect(vendorBillQueryToApi({ vendor_id: "v1", status: ["unpaid", "partly_paid"], limit: 100 })).toMatchObject({ supplier_id: "v1", status: ["draft", "approved", "partially_paid"], limit: 100 });
  });
});
