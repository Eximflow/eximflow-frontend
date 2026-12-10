import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core";
import { setTokenSource } from "@/lib/auth/token";
import { httpStockApi, stockApi } from "../index";
import { resetLocationNames } from "../http";
import { schemaDetail, schemaLocation, schemaLot, schemaRow } from "./schema-fixtures";

const calls: { url: string; method: string }[] = [];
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
      calls.push({ url, method: init.method ?? "GET" });
      if (url.includes("/stock?")) return json({ items: [schemaRow], next_cursor: null });
      if (url.includes("/lots/")) return json(schemaDetail);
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

  it("the CoA read is transitional: empty, with no request", async () => {
    calls.length = 0;
    expect(await httpStockApi.lotCoa("l1")).toEqual({ lot_id: "l1", results: [], coa_document_id: null });
    expect(calls).toHaveLength(0);
  });

  it("the adapter follows the mode, and location names make one request", async () => {
    expect(stockApi()).toBe(httpStockApi);
    expect((await httpStockApi.locationNames()).get(schemaLot.location_id!)).toBe("Plant 1");
    await httpStockApi.locationNames();
    expect(calls.filter((c) => c.url.includes("/locations"))).toHaveLength(1);
  });
});
