/** Backend-shaped (schema-typed) stock fixtures for the lot and stock tests: a contract change breaks them at compile time. */
import type { Schema } from "@/lib/api/core/typed";

export const WH = "0b6f2f0a-0000-4000-8000-000000000004";

export const schemaLot: Schema<"LotRead"> = {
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
  job_work_order_id: null,
  job_work_receipt_id: null,
  location_id: WH,
  location_label: "Bay 3",
  container_id: null,
  destination: "warehouse",
  origin_country: null,
  source: "receipt",
  notes: null,
  costs_visible: true,
  unit_cost: "92.5000",
  cost_currency: "INR",
  received_qty: "10.0000",
  on_hand_qty: "10.0000",
  allocated_qty: "2.0000",
  available_qty: "8.0000",
  version: 1,
  created_at: "2026-12-10T04:00:00Z",
  updated_at: "2026-12-10T04:00:00Z",
};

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

const movement = (kind: Schema<"MovementKind">, id: string, over: Partial<Schema<"StockMovementRead">> = {}): Schema<"StockMovementRead"> => ({
  id,
  kind,
  kind_label: kind === "receipt" ? "Receipt" : kind === "issue" ? "Issue" : kind,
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
  ...over,
});

export const schemaDetail: Schema<"LotDetail"> = {
  ...schemaLot,
  allocations: [
    alloc({}),
    alloc({ id: "a2", status: "released" }),
    alloc({ id: "a3", status: "consumed" }),
    alloc({ id: "a4", target: "shipment_line", target_ref: "SHP-1", sales_order_id: "so1", sales_order_line_id: null, shipment_id: "s1", shipment_line_id: "sl1", remaining_qty: "1.5000" }),
  ],
  movements: [movement("receipt", "m1", { quantity: "10.0000", balance_after: "10.0000", reference: "GRN-2026-0001" }), movement("issue", "m2", { quantity: "-1.0000", reference: "EXP-1", reason: "Dispatched" })],
};

export const schemaRow: Schema<"StockRowRead"> = {
  product_id: schemaLot.product_id,
  product_sku: "BAS-1121",
  product_name: "Basmati rice 1121",
  unit: "MT",
  on_hand: "9600.0000",
  allocated: "3200.0000",
  available: "6400.0000",
  blocked: "0.0000",
  lots: 2,
  expires_on: "2027-01-05",
  expiry_state: "expiring",
};

export const schemaLocation = { id: WH, code: "PL-1", name: "Plant 1", kind: "plant", city: "Surat", country: "IN" };

export const schemaFefo: Schema<"FefoSuggestion"> = {
  product_id: schemaLot.product_id,
  unit: "MT",
  requested_quantity: "5000.0000",
  requested_unit: "MT",
  quantity: "5000.0000",
  covered: "5000.0000",
  shortfall: "0.0000",
  lots: [{ lot_id: "l1", ref: "LOT-26-0001", batch_number: null, expires_on: "2027-01-05", manufactured_on: null, free: "3200.0000", take: "3200.0000" }],
  skipped: [{ lot_id: "l2", ref: "LOT-26-0002", reason: "on_hold", reason_label: "On hold" }],
};
