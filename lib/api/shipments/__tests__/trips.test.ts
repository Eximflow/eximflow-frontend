import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { etagFor } from "@/lib/api/core/etag";
import { callOp } from "@/lib/api/core/ops";
import { setTokenSource } from "@/lib/auth/token";
import { resetShipmentsMock, shipmentsApi, type InlandTrip } from "..";
import { shipmentId } from "../mock/ids";

const BASE = "http://localhost:3000/api/v1";
const calls: { url: string; method: string; body: unknown; headers: Headers }[] = [];
const last = () => calls[calls.length - 1];

const TRIP: InlandTrip = {
  id: "t1",
  shipment_id: "s1",
  leg: "pre_carriage",
  distance_km: null,
  to_postal_code: null,
  to_region: null,
  transporter_party_id: null,
  transporter_name: "Synthetic Roadways",
  vehicle_number: "XX-01-AB-1234",
  driver_name: null,
  driver_phone: null,
  consignment_note_no: null,
  transport_permit_no: null,
  transport_permit_valid_until: null,
  container_ids: ["c1"],
  from_place: "Warehouse",
  to_place: "Port terminal",
  planned_departure_at: null,
  departed_at: null,
  arrived_at: null,
  status: "planned",
  notes: null,
  version: 2,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("trips over http", () => {
  let release: () => void;
  beforeEach(() => {
    calls.length = 0;
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) });
        return new Response(JSON.stringify(init.method === undefined || init.method === "GET" ? [TRIP] : TRIP), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
  });
  afterEach(() => {
    setApiMode(null);
    release();
    vi.unstubAllGlobals();
  });

  it("ac1_http_calls_operations", async () => {
    expect(await shipmentsApi.listTrips("s1")).toEqual([TRIP]);
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/trips`, method: "GET" });
    await shipmentsApi.createTrip("s1", { leg: "pre_carriage", from_place: "A", to_place: "B" }, { idempotencyKey: "k-1" });
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/trips`, method: "POST", body: { leg: "pre_carriage", from_place: "A", to_place: "B" } });
    expect(last().headers.get("Idempotency-Key")).toBe("k-1");
    await shipmentsApi.updateTrip("s1", "t1", { status: "dispatched" }, { ifMatch: etagFor(2) });
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/trips/t1`, method: "PATCH", body: { status: "dispatched" } });
    expect(last().headers.get("If-Match")).toBe(etagFor(2));
  });
});

describe("trips in mock mode", () => {
  const S8 = shipmentId(8);
  beforeEach(() => resetShipmentsMock());

  it("ac2_mock_same_shape", async () => {
    const created = await callOp("create_trip", { path: { shipment_id: S8 }, body: { leg: "pre_carriage", from_place: "Warehouse", to_place: "Mundra terminal", transporter_name: "Kutch Clearing" } });
    // Every field of the contract's InlandTripRead is there, whether or not the request sent it.
    expect(Object.keys(created).sort()).toEqual(Object.keys(TRIP).sort());
    expect(created).toMatchObject({ status: "planned", shipment_id: S8, container_ids: [], version: 1 });
    expect(await callOp("list_trips", { path: { shipment_id: S8 } })).toEqual(await shipmentsApi.listTrips(S8));
    const moved = await callOp("update_trip", { path: { shipment_id: S8, trip_id: created.id }, body: { status: "cancelled", notes: "Truck broke down" }, ifMatch: etagFor(1) });
    expect(moved).toMatchObject({ status: "cancelled", version: 2, notes: "Truck broke down" });
  });

  it("answers with the contract's error codes", async () => {
    const trip = await shipmentsApi.createTrip(S8, { leg: "pre_carriage", from_place: "A", to_place: "B", transporter_name: "T" });
    const cancelled = await shipmentsApi.updateTrip(S8, trip.id, { status: "cancelled", notes: "No truck" }, { ifMatch: etagFor(1) });
    await expect(shipmentsApi.updateTrip(S8, trip.id, { status: "delivered" }, { ifMatch: etagFor(cancelled.version) })).rejects.toMatchObject({ status: 409, problem: { details: { code: "trip_transition_invalid" } } });
    await expect(shipmentsApi.createTrip(S8, { leg: "pre_carriage", from_place: "A", to_place: "B", transporter_name: "T", container_ids: ["not-mine"] })).rejects.toMatchObject({ status: 422, problem: { details: { code: "trip_container_foreign" } } });
    await expect(shipmentsApi.updateTrip(S8, trip.id, { notes: "x" }, { ifMatch: etagFor(9) })).rejects.toMatchObject({ status: 412 });
  });

  it("checks the status before the version, treats the same status as no move, and asks why a trip is cancelled", async () => {
    const mk = () => shipmentsApi.createTrip(S8, { leg: "pre_carriage", from_place: "A", to_place: "B", transporter_name: "T" });
    const trip = await mk();
    // A same-status request on a trip that can still move is a no-op, not a 409.
    const same = await shipmentsApi.updateTrip(S8, trip.id, { status: "planned", notes: "x" }, { ifMatch: etagFor(1) });
    expect(same).toMatchObject({ status: "planned", version: 2 });
    // Stale ETag plus an invalid move: the meaningful 409 wins over the 412.
    const gone = await shipmentsApi.updateTrip(S8, trip.id, { status: "cancelled", notes: "No truck" }, { ifMatch: etagFor(2) });
    await expect(shipmentsApi.updateTrip(S8, trip.id, { status: "planned" }, { ifMatch: etagFor(1) })).rejects.toMatchObject({ status: 409, problem: { details: { code: "trip_transition_invalid" } } });
    // Any status on a final trip is a move; other edits go through.
    await expect(shipmentsApi.updateTrip(S8, trip.id, { status: "cancelled" }, { ifMatch: etagFor(gone.version) })).rejects.toMatchObject({ status: 409 });
    await expect(shipmentsApi.updateTrip(S8, trip.id, { driver_name: "Suresh" }, { ifMatch: etagFor(gone.version) })).resolves.toMatchObject({ driver_name: "Suresh", status: "cancelled" });
    const other = await mk();
    await expect(shipmentsApi.updateTrip(S8, other.id, { status: "cancelled" }, { ifMatch: etagFor(1) })).rejects.toMatchObject({ status: 422, problem: { details: { code: "trip_cancel_reason_missing" } } });
    await expect(shipmentsApi.updateTrip(S8, other.id, { status: "cancelled", notes: "No truck" }, { ifMatch: etagFor(1) })).resolves.toMatchObject({ status: "cancelled" });
  });
});
