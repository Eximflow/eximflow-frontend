import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setTokenSource } from "@/lib/auth/token";
import { shipmentsApi } from "..";

const calls: { url: string; method: string; body: unknown; headers: Headers }[] = [];

function stub(body: unknown = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) });
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
}

let release: () => void;
beforeEach(() => {
  calls.length = 0;
  setApiMode("http");
  release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
  stub({ items: [], next_cursor: null });
});
afterEach(() => {
  setApiMode(null);
  release();
  vi.unstubAllGlobals();
});

const BASE = "http://localhost:3000/api/v1";
const last = () => calls[calls.length - 1];

describe("http adapter: real paths from openapi.json", () => {
  it("lists with repeated array filters and the cursor", async () => {
    await shipmentsApi.list({ phase: ["planning", "in_transit"], risk: ["blocking"], group_by: "ops" }, { cursor: "50", limit: 25 });
    expect(last().url).toBe(`${BASE}/shipments?phase=planning&phase=in_transit&risk=blocking&group_by=ops&cursor=50&limit=25`);
  });

  it("sends If-Match on writes and fills the API's defaults on creates", async () => {
    await shipmentsApi.transition("s1", { track: "ops", to: "booked" }, { ifMatch: 'W/"4"' });
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/transitions`, method: "POST", body: { track: "ops", to: "booked" } });
    expect(last().headers.get("If-Match")).toBe('W/"4"');
    await shipmentsApi.create({ customer_id: "c", trade_flow: "direct", destination_country: "DE", incoterm: "CIF", payment_method: "dp" }, { idempotencyKey: "k-1" });
    expect(last().body).toMatchObject({ mode: "sea", is_fcl: true, trade_direction: "export" });
    expect(last().headers.get("Idempotency-Key")).toBe("k-1");
    await shipmentsApi.recordMilestone("s1", { code: "SAILED", actual_at: "2026-12-01T00:00:00Z" }, {});
    expect(last().body).toMatchObject({ source: "manual", code: "SAILED" });
    await shipmentsApi.createQuote({ provider_party_id: "p", origin: "INNSA", destination: "DEHAM", equipment: "20GP", charges: [{ code: "OCEAN", side: "freight", unit_amount: "1", currency: "USD" }] });
    expect(last().body).toMatchObject({ container_count: 1, charges: [{ basis: "per_container" }] });
  });

  it("reads tasks, messages and quotes of a shipment through the generic endpoints", async () => {
    await shipmentsApi.listTasks("s1", { open: true });
    expect(last().url).toBe(`${BASE}/tasks?subject_type=shipment&subject_id=s1&open=true`);
    await shipmentsApi.messages("s1");
    expect(last().url).toBe(`${BASE}/messages?subject_type=shipment&subject_id=s1`);
    await shipmentsApi.listQuotes("s1", { status: "received" });
    expect(last().url).toBe(`${BASE}/freight-quotes?shipment_id=s1&status=received`);
    await shipmentsApi.waiveRequirement("s1", "COO", "Buyer accepts", {});
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/requirements/COO/waive`, method: "POST", body: { reason: "Buyer accepts" } });
    await shipmentsApi.unwaiveRequirement("s1", "COO", {});
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/requirements/COO/waive`, method: "DELETE" });
  });

  it("reads related records filtered by shipment", async () => {
    await shipmentsApi.customsDeclarations("s1");
    expect(last().url).toBe(`${BASE}/customs-declarations?shipment_id=s1`);
    await shipmentsApi.realisations("s1");
    expect(last().url).toBe(`${BASE}/realisations?shipment_id=s1`);
    await shipmentsApi.invoices("s1");
    expect(last().url).toBe(`${BASE}/invoices?shipment_id=s1`);
    await shipmentsApi.calendar("2026-W49");
    expect(last().url).toBe(`${BASE}/shipments/calendar?week=2026-W49`);
  });

  it("calls the expected paths for the P1 endpoints not in openapi.json yet", async () => {
    await shipmentsApi.split("s1", { lines: [{ line_id: "l1", quantity: "1" }] }, {});
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/split`, method: "POST" });
    await shipmentsApi.merge({ into_shipment_id: "s1", from_shipment_ids: ["s2"], reason: "x", into_version: 1 });
    expect(last().url).toBe(`${BASE}/shipments/merge`);
    await shipmentsApi.duplicate("s1", {});
    expect(last().url).toBe(`${BASE}/shipments/s1/duplicate`);
    await shipmentsApi.listTrips("s1");
    expect(last().url).toBe(`${BASE}/shipments/s1/trips`);
    await shipmentsApi.listShareLinks("s1");
    expect(last().url).toBe(`${BASE}/share-links?subject_type=shipment&subject_id=s1`);
    await shipmentsApi.costs("s1");
    expect(last().url).toBe(`${BASE}/shipments/s1/costs`);
  });
});
