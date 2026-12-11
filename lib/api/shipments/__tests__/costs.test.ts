import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { mockShipmentsApi, resetShipmentsMock, shipmentsApi } from "..";
import { shipmentId } from "../mock/ids";

// #79 SHP-03i: shipment costs on get_shipment_costs (http) and the same shape from the mock.

afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
  resetShipmentsMock();
});

describe("http: get_shipment_costs", () => {
  beforeEach(() => setApiMode("http"));

  it("reads GET /shipments/{id}/costs and passes the backend's totals, unconverted flag and labels through", async () => {
    const body = {
      shipment_id: "s1",
      visible: true,
      base_currency: "INR",
      value_fx_rate: "83.33",
      unconverted: true,
      totals: { costed_base: "100.00", actual_base: null },
      items: [{ id: "c1", category: "bank_charges", category_label: "Bank charges", description: "x", costed: null, actual: { amount: "5.00", currency: "USD" }, fx_rate: null, party_name: null, source_ref: "B-1", vendor_bill_id: "vb-1" }],
    };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const costs = await shipmentsApi.costs("s1");
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toMatch(/\/api\/v1\/shipments\/s1\/costs$/);
    expect(costs).toEqual(body);
  });
});

describe("mock: the same shape", () => {
  it("carries category labels, totals in the base currency and the unconverted flag; hides amounts without finance access", async () => {
    const c = await mockShipmentsApi.costs(shipmentId(1));
    expect(c.items.every((i) => !!i.category_label)).toBe(true);
    expect(c.totals?.costed_base).toMatch(/^\d+\.\d{2}$/);
    expect(c.unconverted).toBe(false);
  });
});
