import { beforeEach, describe, expect, it } from "vitest";
import type { Schema } from "@/lib/api/core/typed";
import { resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { mockStockApi as api, resetStockMock } from "../index";
import { lotId } from "../fixtures";

// Every key of the backend's LotRead, typed so that a contract change breaks this at compile time.
const LOT_KEYS: Record<keyof Schema<"LotRead">, true> = {
  allocated_qty: true, available_qty: true, batch_number: true, container_id: true, cost_currency: true, costs_visible: true, created_at: true, destination: true,
  expires_on: true, expiry_state: true, expiry_state_label: true, goods_receipt_id: true, goods_receipt_ref: true, hold_reason: true, id: true, job_work_order_id: true, job_work_receipt_id: true, location_id: true,
  location_label: true, manufactured_on: true, notes: true, on_hand_qty: true, origin_country: true, product_id: true, product_name: true, product_sku: true,
  purchase_order_line_id: true, received_qty: true, ref: true, source: true, status: true, status_label: true, supplier_id: true, supplier_name: true, unit: true,
  unit_cost: true, updated_at: true, version: true,
};
const ROW_KEYS: (keyof Schema<"StockRowRead">)[] = ["product_id", "product_sku", "product_name", "unit", "on_hand", "allocated", "available", "blocked", "lots", "expires_on", "expiry_state"];

beforeEach(() => {
  resetProductsMock();
  resetStockMock();
  setMockPermissions(null);
});

describe("stock mock shapes", () => {
  it("ac8_mock_lot_is_schema_shaped", async () => {
    const keys = Object.keys(LOT_KEYS);
    const page = await api.lots({ include_empty: true });
    expect(page.items.length).toBeGreaterThan(0);
    for (const l of page.items) for (const k of keys) expect(l, `${l.ref}.${k}`).toHaveProperty(k);
    const detail = await api.lot(lotId(3));
    for (const k of [...keys, "allocations", "movements"]) expect(detail, k).toHaveProperty(k);
    expect(detail.allocations[0]).toMatchObject({ target: "sales_order_line", target_ref: "SO-26-0055", status: "active", remaining_qty: "1200" });
    expect(detail.movements[0]).toMatchObject({ kind: "receipt", kind_label: "Receipt" });
    for (const r of (await api.stock()).items) for (const k of ROW_KEYS) expect(r, k).toHaveProperty(k);
  });

  it("follows the backend's availability rules: held, reversed and expired lots have nothing available", async () => {
    const { items } = await api.lots({ include_empty: true });
    const by = (ref: string) => items.find((l) => l.ref === ref)!;
    expect(by("AA-2611-IBC")).toMatchObject({ status: "on_hold", status_label: "On hold", hold_reason: "Colour above limit; retest after filtration", on_hand_qty: "4000", available_qty: "0" });
    expect(by("RCE-2512-07")).toMatchObject({ status: "available", expiry_state: "expired", available_qty: "0" });
    expect(by("IPA-2611-02")).toMatchObject({ allocated_qty: "3200", available_qty: "3200", expiry_state: "ok", expiry_state_label: "OK" });
    expect(by("TWL-2610-B").expiry_state).toBe("no_expiry");
  });

  it("holding and releasing a lot sets its status, with the reason people see", async () => {
    const lot = await api.lot(lotId(2));
    const held = await api.updateLot(lot.id, { status: "on_hold", hold_reason: "Failed QC" }, lot.version);
    expect(held).toMatchObject({ status: "on_hold", hold_reason: "Failed QC", available_qty: "0" });
    const freed = await api.updateLot(lot.id, { status: "available" }, held.version);
    expect(freed).toMatchObject({ status: "available", hold_reason: null, available_qty: "6000" });
    // Quantities stay plain decimals; the ledger keeps on-hand changes only.
    expect(freed.movements.map((m) => m.kind)).toEqual(["opening"]);
  });
});
