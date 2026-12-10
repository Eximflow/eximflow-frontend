import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, setApiMode } from "@/lib/api/core";
import { rfqApi } from "../rfq";

interface Call {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function stub(status = 200, body: unknown = {}) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: new URL(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined });
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  return calls;
}

beforeEach(() => setApiMode("http"));
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("supplier RFQ http adapter", () => {
  it("lists with the status filter, search, cursor and limit", async () => {
    const calls = stub(200, { items: [], next_cursor: null });
    await rfqApi().page({ status: "quoted", q: "sorb", cursor: "c1", limit: 25 });
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url.pathname).toBe("/api/v1/purchasing/rfqs");
    expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ status: "quoted", q: "sorb", cursor: "c1", limit: "25" });
  });

  it("reads one RFQ", async () => {
    const calls = stub(200, { id: "r1" });
    await rfqApi().get("r1");
    expect(calls[0].url.pathname).toBe("/api/v1/purchasing/rfqs/r1");
  });

  it("creates with send and an Idempotency-Key", async () => {
    const calls = stub(201, { id: "r1" });
    await rfqApi().create({ product_id: "p", quantity: "16000", unit: "KGM", supplier_ids: ["a", "b"], send: true }, { idempotencyKey: "k1" });
    expect(calls[0]).toMatchObject({ method: "POST", body: { product_id: "p", quantity: "16000", unit: "KGM", supplier_ids: ["a", "b"], send: true } });
    expect(calls[0].url.pathname).toBe("/api/v1/purchasing/rfqs");
    expect(calls[0].headers["Idempotency-Key"]).toBe("k1");
  });

  it("a draft create sends send:false", async () => {
    const calls = stub(201, { id: "r1" });
    await rfqApi().create({ product_id: "p", quantity: "1", unit: "KGM", supplier_ids: ["a"] });
    expect((calls[0].body as { send: boolean }).send).toBe(false);
  });

  it("updates a draft with If-Match", async () => {
    const calls = stub(200, { id: "r1" });
    await rfqApi().update("r1", { quantity: "20" }, 3);
    expect(calls[0]).toMatchObject({ method: "PATCH", body: { quantity: "20" } });
    expect(calls[0].url.pathname).toBe("/api/v1/purchasing/rfqs/r1");
    expect(calls[0].headers["If-Match"]).toBe('W/"3"');
  });

  it("sends with If-Match and no Idempotency-Key", async () => {
    const calls = stub(200, { id: "r1" });
    await rfqApi().send("r1", 2);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url.pathname).toBe("/api/v1/purchasing/rfqs/r1/send");
    expect(calls[0].headers["If-Match"]).toBe('W/"2"');
    expect(calls[0].headers["Idempotency-Key"]).toBeUndefined();
  });

  it("adds a quote with an Idempotency-Key", async () => {
    const calls = stub(200, { id: "r1" });
    await rfqApi().addQuote("r1", { supplier_id: "s", unit_price: "0.99", currency: "USD", incoterm: "FOB" }, { idempotencyKey: "k2" });
    expect(calls[0].url.pathname).toBe("/api/v1/purchasing/rfqs/r1/quotes");
    expect(calls[0].body).toMatchObject({ supplier_id: "s", unit_price: "0.99", currency: "USD", incoterm: "FOB" });
    expect(calls[0].headers["Idempotency-Key"]).toBe("k2");
  });

  it("awards a quote, optionally with a draft PO, with If-Match", async () => {
    const calls = stub(200, { id: "r1" });
    await rfqApi().award("r1", "q1", { createPurchaseOrder: true, version: 4 });
    expect(calls[0].url.pathname).toBe("/api/v1/purchasing/rfqs/r1/award");
    expect(calls[0].body).toEqual({ quote_id: "q1", create_purchase_order: true });
    expect(calls[0].headers["If-Match"]).toBe('W/"4"');
    await rfqApi().award("r1", "q1", { version: 4 });
    expect(calls[1].body).toEqual({ quote_id: "q1", create_purchase_order: false });
  });

  it("cancels or closes with a reason and If-Match", async () => {
    const calls = stub(200, { id: "r1" });
    await rfqApi().transition("r1", "cancelled", "Supplier withdrew", 5);
    expect(calls[0].url.pathname).toBe("/api/v1/purchasing/rfqs/r1/transitions");
    expect(calls[0].body).toEqual({ to: "cancelled", reason: "Supplier withdrew" });
    expect(calls[0].headers["If-Match"]).toBe('W/"5"');
  });

  it("surfaces the server's stable code on 409 and a conflict on 412", async () => {
    stub(409, { title: "Conflict", status: 409, details: { code: "rfq_not_draft" } });
    await expect(rfqApi().send("r1", 1)).rejects.toMatchObject({ status: 409, code: "rfq_not_draft" });
    stub(412, { title: "Precondition Failed", status: 412 });
    const err = await rfqApi().award("r1", "q1", { version: 1 }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(412);
  });
});
