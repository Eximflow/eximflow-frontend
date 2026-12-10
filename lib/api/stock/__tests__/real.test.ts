import { describe, expect, it } from "vitest";
import { lotFromApi, receiptFromApi, warehouseFromApi, type RealLot, type RealReceipt } from "../real";

// Rows shaped like the backend's LotRead / GoodsReceiptRead / LocationRead (backend app/schemas, seed buying_stock).
const lot: RealLot = {
  id: "0b6f2f0a-0000-4000-8000-000000000001",
  ref: "LOT-2026-0001",
  product_id: "0b6f2f0a-0000-4000-8000-000000000002",
  product_sku: "BAS-1121",
  product_name: "Basmati rice 1121",
  unit: "MT",
  status: "available",
  batch_number: "BATCH-SEED-1",
  manufactured_on: "2026-09-10",
  expires_on: "2027-09-10",
  supplier_name: "Gujarat Agro Mills",
  goods_receipt_id: "0b6f2f0a-0000-4000-8000-000000000003",
  goods_receipt_ref: "GRN-2026-0001",
  location_id: "0b6f2f0a-0000-4000-8000-000000000004",
  location_label: "Bay 3",
  received_qty: "10.0000",
  on_hand_qty: "10.0000",
  allocated_qty: "0.0000",
  available_qty: "10.0000",
  version: 1,
  created_at: "2026-12-10T04:00:00Z",
  updated_at: "2026-12-10T04:00:00Z",
};

describe("real lot rows", () => {
  it("maps a LotRead onto the stock screen's lot", () => {
    expect(lotFromApi(lot)).toMatchObject({ lot_no: "LOT-2026-0001", sku: "BAS-1121", product_name: "Basmati rice 1121", batch_no: "BATCH-SEED-1", warehouse_id: lot.location_id, warehouse_name: "Bay 3", quantity_on_hand: "10", quantity_reserved: "0", quantity_free: "10", expiry_date: "2027-09-10", qc_status: "passed", goods_receipt_ref: "GRN-2026-0001" });
  });

  it("survives the nullable fields (opening stock, no place, no product names)", () => {
    const m = lotFromApi({ ...lot, product_sku: null, product_name: null, location_id: null, location_label: null, goods_receipt_id: null, goods_receipt_ref: null, expires_on: null, batch_number: null, status: "on_hold", available_qty: undefined });
    expect(m).toMatchObject({ sku: "", product_name: "", warehouse_id: "", warehouse_name: "", goods_receipt_ref: null, expiry_date: null, qc_status: "on_hold", quantity_free: "0" });
  });
});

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
    location_id: lot.location_id,
    location_label: "Bay 3",
    container_number: null,
    reversal_reason: null,
    notes: null,
    version: 1,
    created_at: "2026-12-08T04:00:00Z",
    updated_at: "2026-12-08T04:00:00Z",
  };

  it("maps a list row, which has no lines, so the lots cell has nothing to read", () => {
    const m = receiptFromApi(row);
    expect(m).toMatchObject({ ref: "GRN-2026-0001", purchase_order_ref: "PO-2026-0007", warehouse_id: lot.location_id, warehouse_name: "Bay 3", status: "posted" });
    expect(m.lines).toEqual([]);
  });

  it("hides the supplier when the role may not see it and falls back to the container", () => {
    const m = receiptFromApi({ ...row, supplier_id: null, supplier_name: null, location_id: null, location_label: null, container_number: "MSKU1234567" });
    expect(m).toMatchObject({ supplier_id: "", supplier_name: "", warehouse_id: "", warehouse_name: "MSKU1234567" });
  });

  it("maps a detail row's lines", () => {
    const m = receiptFromApi({ ...row, lines: [{ id: "l1", purchase_order_line_id: "p1", product_id: "pr1", product_sku: "BAS-1121", product_name: "Basmati", unit: "MT", received_qty: "10.0000", accepted_qty: "9.5000", rejected_qty: "0.5000", rejection_reason: "wet", lot_id: "lot1", lot_ref: "LOT-2026-0001" }] });
    expect(m.lines[0]).toMatchObject({ sku: "BAS-1121", accepted_qty: "9.5", rejected_qty: "0.5", lot_id: "lot1", lot_no: "LOT-2026-0001" });
  });
});

describe("real locations", () => {
  it("maps a location to a warehouse", () => {
    expect(warehouseFromApi({ id: "w1", code: "WH-SEED-01", name: "Main warehouse (synthetic)", kind: "warehouse", city: "Mundra", country: "IN" })).toMatchObject({ id: "w1", name: "Main warehouse (synthetic)", kind: "warehouse" });
  });
});
