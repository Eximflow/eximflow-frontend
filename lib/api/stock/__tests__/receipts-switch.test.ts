import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core";
import { setTokenSource } from "@/lib/auth/token";
import { httpStockApi, type GoodsReceiptCreate } from "../index";

const calls: { url: string; method: string; body: unknown; headers: Headers }[] = [];
let release: () => void;
const BASE = "http://localhost:3000/api/v1";
const last = () => calls[calls.length - 1];
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  calls.length = 0;
  setApiMode("http");
  release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) });
      return json({ items: [], next_cursor: null });
    }),
  );
});
afterEach(() => {
  setApiMode(null);
  release();
  vi.unstubAllGlobals();
});

describe("goods receipts: http mode sends the real operations", () => {
  it("ac1_list_passes_filters", async () => {
    await httpStockApi.receipts({ purchase_order_id: "po-1", supplier_id: "s-1", status: ["reversed"], q: "GRN-26", cursor: "c2", limit: 25 });
    const u = new URL(last().url);
    expect(last().method).toBe("GET");
    expect(u.origin + u.pathname).toBe(`${BASE}/goods-receipts`);
    expect(Object.fromEntries(u.searchParams)).toEqual({ purchase_order_id: "po-1", supplier_id: "s-1", status: "reversed", q: "GRN-26", cursor: "c2", limit: "25" });
    await httpStockApi.receipts();
    expect([...new URL(last().url).searchParams.keys()]).toEqual([]);
  });

  it("ac2_create_body_and_idempotency", async () => {
    const body: GoodsReceiptCreate = {
      purchase_order_id: "po-1",
      destination: "warehouse",
      location_id: "w-1",
      location_label: "Bay 4",
      received_on: "2026-12-03",
      lines: [{ purchase_order_line_id: "pl-1", received_qty: "16000", accepted_qty: "15950", rejected_qty: "50", rejection_reason: "Torn bags", lot: { batch_number: "B-2611-01", manufactured_on: null, expires_on: "2028-11-19" } }],
    };
    await httpStockApi.createReceipt(body, { idempotencyKey: "k-1" });
    expect(last()).toMatchObject({ url: `${BASE}/goods-receipts`, method: "POST", body });
    expect(last().headers.get("Idempotency-Key")).toBe("k-1");
    expect(JSON.stringify(last().body)).not.toContain("lot_no");
  });

  it("ac4_reverse_if_match", async () => {
    await httpStockApi.reverseReceipt("g-1", "Wrong PO", 3);
    expect(last()).toMatchObject({ url: `${BASE}/goods-receipts/g-1/reverse`, method: "POST", body: { reason: "Wrong PO" } });
    expect(last().headers.get("If-Match")).toBe('W/"3"');
    expect(last().headers.has("Idempotency-Key")).toBe(false);
  });

  it("ac6_update_if_match", async () => {
    await httpStockApi.updateReceipt("g-1", { notes: "n", delivery_reference: "DN-9", location_label: "Bay 2" }, 2);
    expect(last()).toMatchObject({ url: `${BASE}/goods-receipts/g-1`, method: "PATCH", body: { notes: "n", delivery_reference: "DN-9", location_label: "Bay 2" } });
    expect(last().headers.get("If-Match")).toBe('W/"2"');
    await httpStockApi.receipt("g-1");
    expect(last()).toMatchObject({ url: `${BASE}/goods-receipts/g-1`, method: "GET" });
  });
});
