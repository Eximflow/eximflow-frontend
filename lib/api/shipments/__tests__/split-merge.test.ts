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

  it("raises the backend's guard codes with their extras, and checks the version last", async () => {
    const S1 = shipmentId(1);
    const d = await shipmentsApi.get(S2);
    const fails = async (p: Promise<unknown>) => (await p.then(() => null, (e: { problem: { details: Record<string, unknown> } }) => e)) as { problem: { details: Record<string, unknown> } };
    expect((await fails(shipmentsApi.split(S2, { lines: [{ line_id: d.lines[0].id, quantity: "99999999" }] }, {}))).problem.details).toMatchObject({ code: "split_quantity_invalid", problem: "above_line", line_id: d.lines[0].id, line_no: 1 });
    expect((await fails(shipmentsApi.split(S2, { lines: [{ line_id: d.lines[0].id, quantity: "0" }] }, {}))).problem.details).toMatchObject({ code: "split_quantity_invalid", problem: "not_positive" });
    expect((await fails(shipmentsApi.split(S1, { lines: [{ line_id: "x", quantity: "1" }] }, {}))).problem.details).toMatchObject({ code: "shipment_not_splittable", shipment_id: S1 });
    expect((await fails(shipmentsApi.merge({ into_shipment_id: S2, from_shipment_ids: [S1], reason: "Same vessel", into_version: 999 }))).problem.details).toMatchObject({ code: "merge_source_not_planning", shipment_id: S1 });
    expect((await fails(shipmentsApi.merge({ into_shipment_id: S1, from_shipment_ids: [S2], reason: "Same vessel", into_version: 1 }))).problem.details).toMatchObject({ code: "shipment_not_splittable", shipment_id: S1 });
  });

  it("a copy can be merged into a copy of itself (the e2e flow); a shipment already booked cannot be a source", async () => {
    const first = (await shipmentsApi.duplicate(S2, {})).shipment;
    const second = (await shipmentsApi.duplicate(first.id, {})).shipment;
    const res = await shipmentsApi.merge({ into_shipment_id: second.id, from_shipment_ids: [first.id], reason: "Same sailing", into_version: second.version });
    expect(res.merged).toEqual([{ id: first.id, ref: first.ref }]);
    await expect(shipmentsApi.merge({ into_shipment_id: second.id, from_shipment_ids: [S2], reason: "Same vessel", into_version: second.version + 1 })).rejects.toMatchObject({ problem: { details: { code: "merge_source_not_planning" } } });
  });

  it("merge_incompatible: the mock refuses a different consignee, but not a different route or mode", async () => {
    const fails = async (p: Promise<unknown>) => (await p.then(() => null, (e: { problem: { details: Record<string, unknown> } }) => e)) as { problem: { details: Record<string, unknown> } };
    const target = (await shipmentsApi.duplicate(S2, { copy_lines: true })).shipment;
    const other = (await shipmentsApi.duplicate(S2, { copy_lines: true })).shipment;
    // a different consignee (free text, spacing and case ignored when it is the same)
    await shipmentsApi.update(other.id, { consignee_id: null, consignee_text: "Other Importer Ltd" }, { ifMatch: etagFor(other.version) });
    await shipmentsApi.update(target.id, { consignee_id: null, consignee_text: "Acme GmbH" }, { ifMatch: etagFor(target.version) });
    const fresh = await shipmentsApi.get(target.id);
    expect((await fails(shipmentsApi.merge({ into_shipment_id: target.id, from_shipment_ids: [other.id], reason: "Same vessel", into_version: fresh.version }))).problem.details).toMatchObject({ code: "merge_incompatible", fields: ["consignee"] });
    // a different route and mode are allowed
    await shipmentsApi.update(other.id, { consignee_text: " acme   gmbh ", pod: "NLRTM", mode: "air" }, { ifMatch: etagFor((await shipmentsApi.get(other.id)).version) });
    const res = await shipmentsApi.merge({ into_shipment_id: target.id, from_shipment_ids: [other.id], reason: "Same buyer", into_version: fresh.version });
    expect(res.merged).toEqual([{ id: other.id, ref: other.ref }]);
  });

  describe("merge_incompatible: entity and currency (mock mirrors the backend's incompatible_fields)", () => {
    const fails = async (p: Promise<unknown>) => (await p.then(() => null, (e: { problem: { details: Record<string, unknown> } }) => e)) as { problem: { details: Record<string, unknown> } };
    const fresh = async () => (await shipmentsApi.duplicate(S2, { copy_lines: false })).shipment;
    const setEntity = async (id: string, entity: string) => shipmentsApi.update(id, { entity_id: entity } as never, { ifMatch: etagFor((await shipmentsApi.get(id)).version) });
    const price = (id: string, currency: string) => shipmentsApi.addLine(id, { description: "Dye", quantity: "10", quantity_unit: "KGM", value_amount: "100.00", value_currency: currency }, {});
    const mergeInto = async (into: string, from: string[]) => shipmentsApi.merge({ into_shipment_id: into, from_shipment_ids: from, reason: "Same sailing", into_version: (await shipmentsApi.get(into)).version });

    it("a source in another legal entity is refused with fields [entity]", async () => {
      const [a, b] = [await fresh(), await fresh()];
      await setEntity(a.id, "00000000-0000-4000-8000-0000000000e1");
      await setEntity(b.id, "00000000-0000-4000-8000-0000000000e2");
      expect((await fails(mergeInto(a.id, [b.id]))).problem.details).toMatchObject({ code: "merge_incompatible", fields: ["entity"] });
    });
    it("two sources in different currencies clash even when the target has no valued line", async () => {
      const [target, eur, usd] = [await fresh(), await fresh(), await fresh()];
      await price(eur.id, "EUR");
      await price(usd.id, "USD");
      expect((await fails(mergeInto(target.id, [eur.id, usd.id]))).problem.details).toMatchObject({ code: "merge_incompatible", fields: ["currency"] });
      expect((await mergeInto(target.id, [eur.id])).merged).toEqual([{ id: eur.id, ref: eur.ref }]);
    });
    it("the lines' currency decides, not the header's", async () => {
      const [target, other] = [await fresh(), await fresh()];
      await price(target.id, "EUR");
      await price(other.id, "USD");
      expect((await fails(mergeInto(target.id, [other.id]))).problem.details).toMatchObject({ fields: ["currency"] });
    });
  });
});
