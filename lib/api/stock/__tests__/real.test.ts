import { describe, expect, it } from "vitest";
import type { Schema } from "@/lib/api/core/typed";
import { locationNames, lotDetailFromApi, lotFromApi, receiptFromApi, warehouseFromApi, type RealLocation, type RealReceipt } from "../real";

// Schema-typed fixtures (backend LotRead / GoodsReceiptRead / LocationRead): a contract change breaks these at compile time.
const WH = "0b6f2f0a-0000-4000-8000-000000000004";
const lot: Schema<"LotRead"> = {
  id: "0b6f2f0a-0000-4000-8000-000000000001",
  ref: "LOT-2026-0001",
  product_id: "0b6f2f0a-0000-4000-8000-000000000002",
  product_sku: "BAS-1121",
  product_name: "Basmati rice 1121",
  unit: "MT",
  status: "available",
  status_label: "Available",
  hold_reason: null,
  batch_number: "BATCH-SEED-1",
  manufactured_on: "2026-09-10",
  expires_on: "2027-09-10",
  expiry_state: "ok",
  expiry_state_label: "OK",
  supplier_id: null,
  supplier_name: "Gujarat Agro Mills",
  goods_receipt_id: "0b6f2f0a-0000-4000-8000-000000000003",
  goods_receipt_ref: "GRN-2026-0001",
  purchase_order_line_id: null,
  location_id: WH,
  location_label: "Bay 3",
  container_id: null,
  destination: "warehouse",
  origin_country: null,
  source: "receipt",
  notes: null,
  costs_visible: false,
  received_qty: "10.0000",
  on_hand_qty: "10.0000",
  allocated_qty: "0.0000",
  available_qty: "10.0000",
  version: 1,
  created_at: "2026-12-10T04:00:00Z",
  updated_at: "2026-12-10T04:00:00Z",
};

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

describe("real lot rows", () => {
  it("ac1_names_the_warehouse_from_the_location_and_shows_the_bin_as_a_suffix", () => {
    expect(lotFromApi(lot, names)).toMatchObject({ lot_no: "LOT-2026-0001", sku: "BAS-1121", product_name: "Basmati rice 1121", batch_no: "BATCH-SEED-1", warehouse_id: WH, warehouse_name: "Main warehouse (synthetic) · Bay 3", quantity_on_hand: "10", quantity_reserved: "0", quantity_free: "10", expiry_date: "2027-09-10", qc_status: "passed", goods_receipt_ref: "GRN-2026-0001" });
    expect(lotFromApi({ ...lot, location_label: null }, names).warehouse_name).toBe("Main warehouse (synthetic)");
  });

  it("ac1_falls_back_to_the_bin_when_the_location_is_unknown", () => {
    expect(lotFromApi(lot).warehouse_name).toBe("Bay 3");
    expect(lotFromApi(lot, new Map()).warehouse_name).toBe("Bay 3");
  });

  it("survives the nullable fields (opening stock, no place, no product names)", () => {
    const m = lotFromApi({ ...lot, product_sku: null, product_name: null, location_id: null, location_label: null, goods_receipt_id: null, goods_receipt_ref: null, expires_on: null, batch_number: null, status: "on_hold" }, names);
    expect(m).toMatchObject({ sku: "", product_name: "", warehouse_id: "", warehouse_name: "", goods_receipt_ref: null, expiry_date: null, qc_status: "on_hold" });
  });

  it("a reversed lot is neutral, not Failed QC (QC lives in the inspection outcome)", () => {
    expect(lotFromApi({ ...lot, status: "reversed" }).qc_status).not.toBe("failed");
  });
});

describe("real lot detail", () => {
  const alloc = (over: Partial<Schema<"LotAllocationRead">>): Schema<"LotAllocationRead"> => ({
    id: "a1",
    target: "sales_order_line",
    target_ref: "SO-2026-0001",
    sales_order_id: "so1",
    sales_order_line_id: "sol1",
    shipment_id: null,
    shipment_line_id: null,
    status: "active",
    quantity: "6.0000",
    issued_qty: "2.0000",
    remaining_qty: "4.0000",
    entered_qty: "6.0000",
    entered_unit: "MT",
    unit: "MT",
    note: null,
    release_reason: null,
    released_at: null,
    released_by: null,
    created_at: "2026-12-10T04:00:00Z",
    created_by: null,
    ...over,
  });
  const movement = (kind: Schema<"MovementKind">, id: string): Schema<"StockMovementRead"> => ({
    id,
    kind,
    kind_label: kind,
    quantity: "1.0000",
    unit: "MT",
    balance_after: "9.0000",
    allocation_id: null,
    goods_receipt_id: null,
    occurred_on: "2026-12-10",
    reference: null,
    reason: null,
    created_at: "2026-12-10T04:00:00Z",
    created_by: null,
  });
  const detail: Schema<"LotDetail"> = {
    ...lot,
    allocations: [alloc({}), alloc({ id: "a2", status: "released" }), alloc({ id: "a3", status: "consumed" }), alloc({ id: "a4", target: "shipment_line", target_ref: "SHP-1", sales_order_id: "so1", shipment_id: "s1", remaining_qty: "1.5000" })],
    movements: [movement("receipt", "m1"), movement("issue", "m2"), movement("receipt_reversal", "m3"), movement("opening", "m4"), movement("write_off", "m5")],
  };

  it("ac5_keeps_only_active_allocations_and_reads_remaining_qty", () => {
    const m = lotDetailFromApi(detail, names);
    expect(m.allocations.map((a) => a.id)).toEqual(["a1", "a4"]);
    expect(m.allocations[0]).toMatchObject({ quantity: "4", subject_type: "sales_order", subject_id: "so1", subject_ref: "SO-2026-0001", unit: "MT" });
    expect(m.allocations[1]).toMatchObject({ quantity: "1.5", subject_type: "shipment", subject_id: "s1", subject_ref: "SHP-1" });
  });

  it("ac8_maps_issue_movements_to_dispatch", () => {
    expect(lotDetailFromApi(detail).movements.map((m) => m.kind)).toEqual(["receipt", "dispatch", "reversal", "adjustment", "adjustment"]);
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
