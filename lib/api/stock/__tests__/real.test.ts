import { describe, expect, it } from "vitest";
import { locationNames, placeName, receiptFromApi, warehouseFromApi, type RealLocation, type RealReceipt } from "../real";

// Schema-typed fixtures (backend GoodsReceiptRead / LocationRead): a contract change breaks these at compile time.
const WH = "0b6f2f0a-0000-4000-8000-000000000004";
const location: RealLocation = {
  id: WH,
  entity_id: "e1",
  code: "WH-SEED-01",
  name: "Main warehouse (synthetic)",
  kind: "warehouse",
  kind_label: "Warehouse",
  line1: "1 Port Road",
  line2: null,
  city: "Mundra",
  region: null,
  postal_code: null,
  country: "IN",
  timezone: "Asia/Kolkata",
  phone: null,
  email: null,
  notes: null,
  archived_at: null,
  version: 1,
  created_at: "2026-12-01T04:00:00Z",
  updated_at: "2026-12-01T04:00:00Z",
};
const names = locationNames([warehouseFromApi(location)]);

describe("real goods receipt rows", () => {
  const row: RealReceipt = {
    id: "0b6f2f0a-0000-4000-8000-000000000010",
    ref: "GRN-2026-0001",
    status: "posted",
    purchase_order_id: "0b6f2f0a-0000-4000-8000-000000000011",
    purchase_order_ref: "PO-2026-0007",
    supplier_id: "0b6f2f0a-0000-4000-8000-000000000012",
    supplier_name: "Gujarat Agro Mills",
    received_on: "2026-12-08",
    destination: "warehouse",
    location_id: WH,
    location_label: "Bay 3",
    container_id: null,
    container_number: null,
    delivery_reference: null,
    reversal_reason: null,
    reversed_at: null,
    reversed_by: null,
    notes: null,
    version: 1,
    created_at: "2026-12-08T04:00:00Z",
    updated_at: "2026-12-08T04:00:00Z",
  };

  it("maps a list row, which has no lines, with the warehouse named from its location", () => {
    const m = receiptFromApi(row, names);
    expect(m).toMatchObject({ ref: "GRN-2026-0001", purchase_order_ref: "PO-2026-0007", warehouse_id: WH, warehouse_name: "Main warehouse (synthetic) · Bay 3", status: "posted" });
    expect(m.lines).toEqual([]);
  });

  it("hides the supplier when the role may not see it and falls back to the container", () => {
    const m = receiptFromApi({ ...row, supplier_id: null, supplier_name: null, location_id: null, location_label: null, container_number: "MSKU1234567" }, names);
    expect(m).toMatchObject({ supplier_id: "", supplier_name: "", warehouse_id: "", warehouse_name: "MSKU1234567" });
  });

  it("maps a detail row's lines", () => {
    const m = receiptFromApi({
      ...row,
      lines: [{ id: "l1", line_no: 1, purchase_order_line_id: "p1", product_id: "pr1", product_sku: "BAS-1121", product_name: "Basmati", unit: "MT", po_unit: "MT", received_qty: "10.0000", accepted_qty: "9.5000", rejected_qty: "0.5000", po_received_qty: "10.0000", po_accepted_qty: "9.5000", po_rejected_qty: "0.5000", rejection_reason: "wet", lot_id: "lot1", lot_ref: "LOT-2026-0001" }],
    });
    expect(m.lines[0]).toMatchObject({ sku: "BAS-1121", accepted_qty: "9.5", rejected_qty: "0.5", lot_id: "lot1", lot_no: "LOT-2026-0001" });
  });
});

describe("real locations", () => {
  it("maps a location to a warehouse", () => {
    expect(warehouseFromApi(location)).toMatchObject({ id: WH, name: "Main warehouse (synthetic)", kind: "warehouse" });
  });
});

describe("place names", () => {
  it("place_name_warehouse_then_bin", () => {
    expect(placeName(WH, "Bay 3", names)).toBe("Main warehouse (synthetic) · Bay 3");
    expect(placeName(WH, null, names)).toBe("Main warehouse (synthetic)");
    expect(placeName("unknown", "Bay 3", names)).toBe("Bay 3");
    expect(placeName("unknown", "Bay 3")).toBe("Bay 3");
    expect(placeName(null, null, names)).toBe("");
  });
});
