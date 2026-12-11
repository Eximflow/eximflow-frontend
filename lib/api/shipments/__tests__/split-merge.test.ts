import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { etagFor } from "@/lib/api/core/etag";
import { setTokenSource } from "@/lib/auth/token";
import { resetShipmentsMock, shipmentsApi } from "..";
import { shipmentId } from "../mock/ids";

const BASE = "http://localhost:3000/api/v1";
const calls: { url: string; method: string; body: unknown; headers: Headers }[] = [];
const last = () => calls[calls.length - 1];
const SHIPMENT = { id: "s2", ref: "EXP-0002", version: 3 };

describe("split, merge and duplicate over http", () => {
  let release: () => void;
  beforeEach(() => {
    calls.length = 0;
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) });
        return new Response(JSON.stringify({ source: SHIPMENT, created: SHIPMENT, shipment: SHIPMENT, merged: [{ id: "s3", ref: "EXP-0003" }], skipped: [{ kind: "party", id: "p1", reason: "archived" }] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
  });
  afterEach(() => {
    setApiMode(null);
    release();
    vi.unstubAllGlobals();
  });

  it("ac1_split_headers: splitting 40 of 100 KGM sends If-Match with the ETag and an Idempotency-Key", async () => {
    const res = await shipmentsApi.split("s1", { lines: [{ line_id: "l1", quantity: "40" }], reason: "Second truck" }, { ifMatch: etagFor(4), idempotencyKey: "k-split" });
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/split`, method: "POST", body: { lines: [{ line_id: "l1", quantity: "40" }], reason: "Second truck" } });
    expect(last().headers.get("If-Match")).toBe(etagFor(4));
    expect(last().headers.get("Idempotency-Key")).toBe("k-split");
    expect(res.created.ref).toBe("EXP-0002");
  });

  it("ac2_merge_body: merging sends into_version and an Idempotency-Key", async () => {
    const res = await shipmentsApi.merge({ into_shipment_id: "s1", from_shipment_ids: ["s3"], reason: "Same sailing", into_version: 4 }, { idempotencyKey: "k-merge" });
    expect(last()).toMatchObject({ url: `${BASE}/shipments/merge`, method: "POST", body: { into_shipment_id: "s1", from_shipment_ids: ["s3"], reason: "Same sailing", into_version: 4 } });
    expect(last().headers.get("Idempotency-Key")).toBe("k-merge");
    expect(res.merged).toEqual([{ id: "s3", ref: "EXP-0003" }]);
  });

  it("ac3_duplicate_result: the answer is { shipment, skipped }", async () => {
    const res = await shipmentsApi.duplicate("s1", { copy_lines: true, etd: null }, { idempotencyKey: "k-dup" });
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/duplicate`, method: "POST", body: { copy_lines: true, etd: null } });
    expect(last().headers.get("Idempotency-Key")).toBe("k-dup");
    expect(res.shipment.ref).toBe("EXP-0002");
    expect(res.skipped).toEqual([{ kind: "party", id: "p1", reason: "archived" }]);
  });
});

describe("mock mode", () => {
  afterEach(() => resetShipmentsMock());
  const S2 = shipmentId(2);

  it("ac5_mock_shapes: split, merge and duplicate answer the contract's shapes", async () => {
    const d = await shipmentsApi.get(S2);
    const split = await shipmentsApi.split(S2, { lines: [{ line_id: d.lines[0].id, quantity: "10" }] }, { ifMatch: etagFor(d.version) });
    expect(split.source.lines.length).toBeGreaterThan(0);
    expect(split.created.lines).toHaveLength(1);
    expect(split.created.lines[0].quantity).toBe("10");

    const dup = await shipmentsApi.duplicate(S2, { copy_lines: true });
    expect(dup.skipped).toEqual([]);
    expect(dup.shipment.id).toBeTruthy();

    const merged = await shipmentsApi.merge({ into_shipment_id: S2, from_shipment_ids: [split.created.id], reason: "Back together", into_version: (await shipmentsApi.get(S2)).version });
    expect(merged.shipment.lines.length).toBeGreaterThan(0);
    expect(merged.merged).toEqual([{ id: split.created.id, ref: split.created.ref }]);
  });

  it("a stale into_version is a 412", async () => {
    const dup = (await shipmentsApi.duplicate(S2, { copy_lines: true })).shipment;
    await expect(shipmentsApi.merge({ into_shipment_id: S2, from_shipment_ids: [dup.id], reason: "Stale", into_version: 999 })).rejects.toMatchObject({ status: 412 });
  });
});
