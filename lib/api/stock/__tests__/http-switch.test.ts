import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core";
import { setTokenSource } from "@/lib/auth/token";
import { httpStockApi, stockApi } from "../index";
import { resetLocationNames } from "../http";
import { schemaDetail, schemaFefo, schemaLocation, schemaLot, schemaRow } from "./schema-fixtures";

const calls: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
let release: () => void;
const BASE = "http://localhost:3000/api/v1";
const last = () => new URL(calls[calls.length - 1].url);
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  calls.length = 0;
  resetLocationNames();
  setApiMode("http");
  release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET", headers: Object.fromEntries(new Headers(init.headers).entries()), body: init.body ? JSON.parse(String(init.body)) : undefined });
      if (url.includes("/inspections?")) return json({ items: [] });
      if (url.includes("/fefo-suggestion")) return json(schemaFefo);
      if (url.includes("/stock?")) return json({ items: [schemaRow], next_cursor: null });
      if (url.includes("/lots/") || url.endsWith("/lots")) return json(schemaDetail);
      if (url.includes("/lots?")) return json({ items: [schemaLot], next_cursor: "c2" });
      if (url.includes("/locations")) return json({ items: [schemaLocation], next_cursor: null });
      return json({});
    }),
  );
});
afterEach(() => {
  setApiMode(null);
  release();
  vi.unstubAllGlobals();
});

describe("stock http adapter", () => {
  it("ac1_stock_by_product_calls_list_stock", async () => {
    const page = await httpStockApi.stock({ group_by: "product", location_id: "w1" });
    expect(calls[0].method).toBe("GET");
    expect(last().origin + last().pathname).toBe(`${BASE}/stock`);
    expect(last().searchParams.get("group_by")).toBe("product");
    expect(last().searchParams.get("location_id")).toBe("w1");
    // The rows are the backend's own, not remapped.
    expect(page.items[0]).toEqual(schemaRow);
    await httpStockApi.stock();
    expect(last().searchParams.get("group_by")).toBe("product");
    expect(last().searchParams.has("location_id")).toBe(false);
  });

  it("ac2_lots_pass_filters", async () => {
    const page = await httpStockApi.lots({ q: "ipa", status: "on_hold", location_id: "w1", product_id: "p1", limit: 50 });
    expect(last().origin + last().pathname).toBe(`${BASE}/lots`);
    const q = last().searchParams;
    expect([q.get("q"), q.get("status"), q.get("location_id"), q.get("product_id"), q.get("limit"), q.get("with_stock")]).toEqual(["ipa", "on_hold", "w1", "p1", "50", "true"]);
    expect(page).toEqual({ items: [schemaLot], next_cursor: "c2" });
    await httpStockApi.lots({ include_empty: true });
    expect(last().searchParams.has("with_stock")).toBe(false);
  });

  it("ac3_get_lot_returns_schema_detail", async () => {
    const detail = await httpStockApi.lot("l 1");
    expect(last().origin + last().pathname).toBe(`${BASE}/lots/l%201`);
    expect(detail).toEqual(schemaDetail);
  });

  it("the CoA asks for the latest completed inspection on this lot", async () => {
    calls.length = 0;
    expect(await httpStockApi.lotCoa("l1")).toEqual({ lot_id: "l1", results: [], coa_document_id: null });
    expect(calls).toHaveLength(1);
    expect(last().pathname).toMatch(/\/inspections$/);
    expect(Object.fromEntries(last().searchParams)).toEqual({ lot_id: "l1", status: "completed", limit: "1" });
  });

  it.each([["l1", "cancelled"], ["other", "completed"]])("does not show a stale or unrelated inspection %s %s", async (lot_id, status) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(json({items: [{id: "check"}]})).mockResolvedValueOnce(json({lot_id, status})));
    expect((await httpStockApi.lotCoa("l1")).inspection).toBeUndefined();
  });

  it("the adapter follows the mode, and location names make one request", async () => {
    expect(stockApi()).toBe(httpStockApi);
    expect((await httpStockApi.locationNames()).get(schemaLot.location_id!)).toBe("Plant 1");
    await httpStockApi.locationNames();
    expect(calls.filter((c) => c.url.includes("/locations"))).toHaveLength(1);
  });

  it("create_lot sends opening stock with an Idempotency-Key and no lot number", async () => {
    const body = { product_id: "p1", destination: "warehouse", location_id: "w1", location_label: "Bay 3", quantity: "288", reason: "Moved from the old system" } as const;
    const lot = await httpStockApi.createLot(body, { idempotencyKey: "k-1" });
    expect(calls[0].method).toBe("POST");
    expect(last().origin + last().pathname).toBe(`${BASE}/lots`);
    expect(calls[0].body).toEqual(body);
    expect(calls[0].headers["idempotency-key"]).toBe("k-1");
    expect(lot).toEqual(schemaDetail);
  });

  it("update_lot sends the version as If-Match; holding sends its reason", async () => {
    await httpStockApi.updateLot("l1", { status: "on_hold", hold_reason: "Recount" }, 4);
    expect(calls[0].method).toBe("PATCH");
    expect(last().pathname.endsWith("/lots/l1")).toBe(true);
    expect(calls[0].headers["if-match"]).toBe('W/"4"');
    expect(calls[0].body).toEqual({ status: "on_hold", hold_reason: "Recount" });
  });

  it("allocate_lot reserves to one line with If-Match and never an Idempotency-Key", async () => {
    await httpStockApi.allocate("l1", { sales_order_line_id: "sol1", quantity: "500", note: "Urgent" }, 7);
    expect(calls[0].method).toBe("POST");
    expect(last().pathname.endsWith("/lots/l1/allocations")).toBe(true);
    expect(calls[0].headers["if-match"]).toBe('W/"7"');
    expect(calls[0].headers).not.toHaveProperty("idempotency-key");
    expect(calls[0].body).toEqual({ sales_order_line_id: "sol1", quantity: "500", note: "Urgent" });
    await httpStockApi.allocate("l1", { shipment_line_id: "shl1", quantity: "5" }, 8);
    expect(calls[1].body).toEqual({ shipment_line_id: "shl1", quantity: "5" });
  });

  it("release_lot_allocation sends ?reason= and If-Match", async () => {
    await httpStockApi.deallocate("l1", "a 1", "Buyer changed the order", 9);
    expect(calls[0].method).toBe("DELETE");
    expect(last().pathname.endsWith("/lots/l1/allocations/a%201")).toBe(true);
    expect(last().searchParams.get("reason")).toBe("Buyer changed the order");
    expect(calls[0].headers["if-match"]).toBe('W/"9"');
    await httpStockApi.deallocate("l1", "a2", null, 10);
    expect(last().searchParams.has("reason")).toBe(false);
  });

  it("suggest_fefo_lots passes the product, quantity and place", async () => {
    const r = await httpStockApi.suggestFefo({ product_id: "p1", quantity: "5000", location_id: "w1" });
    expect(last().pathname.endsWith("/stock/fefo-suggestion")).toBe(true);
    const q = last().searchParams;
    expect([q.get("product_id"), q.get("quantity"), q.get("location_id")]).toEqual(["p1", "5000", "w1"]);
    expect(r).toEqual(schemaFefo);
  });

  it("saving CoA results sends nothing: they live on inspections", async () => {
    expect(await httpStockApi.saveLotCoa("l1", { results: [] })).toEqual({ lot_id: "l1", results: [], coa_document_id: null });
    expect(calls).toHaveLength(0);
  });
});
