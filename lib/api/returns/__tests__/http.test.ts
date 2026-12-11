import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import { setTokenSource } from "@/lib/auth/token";

// The domain barrel registers the mock operations; http mode ignores them.
import "..";

const calls: { url: string; method: string; body: unknown; headers: Headers }[] = [];

function stub(body: unknown, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) });
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
}

let release: () => void;
beforeEach(() => {
  calls.length = 0;
  setApiMode("http");
  release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
});
afterEach(() => {
  setApiMode(null);
  release();
  vi.unstubAllGlobals();
});

const BASE = "http://localhost:3000/api/v1";
const last = () => calls[calls.length - 1];
const RID = "0190f0d4-7c1a-7000-8000-0000000000aa";

describe("returns http calls (generated operations)", () => {
  it("list_returns sends the status, buyer and shipment filters", async () => {
    stub({ items: [], next_cursor: null });
    await callOp("list_returns", { query: { status: "open", buyer_id: "b1", shipment_id: "s1" } });
    expect(last()).toMatchObject({ method: "GET" });
    const u = new URL(last().url);
    expect(u.pathname).toBe("/api/v1/returns");
    expect(Object.fromEntries(u.searchParams)).toEqual({ status: "open", buyer_id: "b1", shipment_id: "s1" });
  });

  it("create_return posts the lines with an Idempotency-Key", async () => {
    stub({});
    const body = { shipment_id: "s1", buyer_id: "b1", resolution: "credit_note" as const, physical_return: true, lines: [{ shipment_line_id: "l1", quantity: "2", unit: "DR", reason: "damage" as const, note: "Drums dented" }] };
    await callOp("create_return", { body, idempotencyKey: "k-1" });
    expect(last()).toMatchObject({ url: `${BASE}/returns`, method: "POST", body });
    expect(last().headers.get("Idempotency-Key")).toBe("k-1");
  });

  it("agree, re-import and transition send If-Match and hit their own paths", async () => {
    stub({});
    await callOp("agree_return", { path: { return_id: RID }, ifMatch: etagFor(3) });
    expect(last()).toMatchObject({ url: `${BASE}/returns/${RID}/agree`, method: "POST" });
    expect(last().headers.get("If-Match")).toBe('W/"3"');
    await callOp("create_reimport_shipment", { path: { return_id: RID }, ifMatch: etagFor(4) });
    expect(last()).toMatchObject({ url: `${BASE}/returns/${RID}/reimport-shipment`, method: "POST" });
    expect(last().headers.get("If-Match")).toBe('W/"4"');
    await callOp("transition_return", { path: { return_id: RID }, body: { to: "cancelled", reason: "Buyer changed their mind" }, ifMatch: etagFor(5) });
    expect(last()).toMatchObject({ url: `${BASE}/returns/${RID}/transitions`, method: "POST", body: { to: "cancelled", reason: "Buyer changed their mind" } });
    expect(last().headers.get("If-Match")).toBe('W/"5"');
  });

  it("update_return patches with If-Match", async () => {
    stub({});
    await callOp("update_return", { path: { return_id: RID }, body: { invoice_id: "i1" }, ifMatch: etagFor(1) });
    expect(last()).toMatchObject({ url: `${BASE}/returns/${RID}`, method: "PATCH", body: { invoice_id: "i1" } });
    expect(last().headers.get("If-Match")).toBe('W/"1"');
  });

  it("maps the backend's problem codes (quantity_exceeds_shipped carries the line and what is left)", async () => {
    stub({ title: "Can't be processed", status: 422, detail: "Only 18 DR of line 1 can still come back", details: { code: "quantity_exceeds_shipped", shipment_line_id: "l1", available: "18", unit: "DR" } }, 422);
    const err = await callOp("create_return", { body: { shipment_id: "s1", buyer_id: "b1", resolution: "credit_note", physical_return: false, lines: [] } }).catch((e: unknown) => e as { code?: string; problem?: { details?: Record<string, unknown> } });
    expect((err as { code?: string }).code).toBe("quantity_exceeds_shipped");
    expect((err as { problem: { details: Record<string, unknown> } }).problem.details).toMatchObject({ shipment_line_id: "l1", available: "18", unit: "DR" });
  });
});
