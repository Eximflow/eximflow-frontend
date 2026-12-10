import { beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.fn();
vi.mock("@/lib/api/core/http", () => ({ request: (...a: unknown[]) => request(...a) }));

import { httpStockApi, resetLocationNames } from "../http";

const lot = { id: "l1", ref: "LOT-1", product_id: "p1", unit: "MT", status: "available", batch_number: null, manufactured_on: null, expires_on: null, goods_receipt_id: null, location_id: "w1", location_label: "Bay 3", received_qty: "1.0000", on_hand_qty: "1.0000", allocated_qty: "0.0000", available_qty: "1.0000", version: 1, created_at: "x", updated_at: "x" };
const location = { id: "w1", code: "PL-1", name: "Plant 1", kind: "plant", city: "Surat", country: "IN" };

describe("stock http location names", () => {
  beforeEach(() => {
    request.mockReset();
    resetLocationNames();
  });

  it("names rows from every location kind, in one shared request", async () => {
    request.mockImplementation((path: string) => Promise.resolve(path === "/locations" ? { items: [location] } : { items: [lot], next_cursor: null }));
    const a = await httpStockApi.lots({});
    await httpStockApi.lots({});
    expect(a.items[0].warehouse_name).toBe("Plant 1 · Bay 3");
    const lookups = request.mock.calls.filter((c) => c[0] === "/locations");
    expect(lookups).toHaveLength(1);
    expect(lookups[0][1].query.kind).toBeUndefined();
  });

  it("still lists with the bin labels when /locations fails", async () => {
    request.mockImplementation((path: string) => (path === "/locations" ? Promise.reject(new Error("boom")) : Promise.resolve({ items: [lot], next_cursor: null })));
    const page = await httpStockApi.lots({});
    expect(page.items[0].warehouse_name).toBe("Bay 3");
  });
});
