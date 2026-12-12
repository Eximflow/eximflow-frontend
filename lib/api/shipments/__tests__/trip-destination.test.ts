import { afterEach, describe, expect, it } from "vitest";
import { etagFor } from "@/lib/api/core/etag";
import { resetShipmentsMock, shipmentsApi } from "@/lib/api/shipments";
import { validateTrip } from "@/lib/api/shipments/logic";
import { shipmentId } from "@/lib/api/shipments/mock/ids";

const S8 = shipmentId(8);
const base = { from_place: "Works", to_place: "Mundra terminal", transporter_name: "Kutch Clearing" };
const codes = (t: Parameters<typeof validateTrip>[0]) => validateTrip({ ...base, ...t }).map((i) => i.code);

afterEach(() => resetShipmentsMock());

describe("trip destination fields", () => {
  it("validate_trip_destination: region, postal code and distance rules", () => {
    expect(codes({})).toEqual([]);
    expect(codes({ to_region: "Gujarat" })).toEqual(["to_region_format"]);
    expect(codes({ to_region: "in-gj" })).toEqual([]);
    expect(codes({ to_region: "DE-HH" })).toEqual([]);
    expect(codes({ to_postal_code: "36#008" })).toEqual(["to_postal_code_format"]);
    expect(codes({ to_postal_code: "361 008" })).toEqual([]);
    expect(codes({ to_postal_code: "1".repeat(17) })).toEqual(["to_postal_code_format"]);
    for (const km of [-1, 10_001, 12.5, Number.NaN]) expect(codes({ distance_km: km })).toEqual(["distance_range"]);
    for (const km of [0, 312, 10_000]) expect(codes({ distance_km: km })).toEqual([]);
    expect(codes({ distance_km: null, to_region: null, to_postal_code: null })).toEqual([]);
  });

  it("mock_round_trip: the demo pre-carriage trip has the fields, and create, update and clear store them", async () => {
    const seeded = (await shipmentsApi.listTrips(shipmentId(5)))[0];
    expect(seeded).toMatchObject({ leg: "pre_carriage", to_postal_code: "370421", to_region: "IN-GJ", distance_km: 312 });

    const t = await shipmentsApi.createTrip(S8, { ...base, leg: "pre_carriage", to_postal_code: "361 008", to_region: "IN-GJ", distance_km: 0 });
    expect(t).toMatchObject({ to_postal_code: "361 008", to_region: "IN-GJ", distance_km: 0 });
    const up = await shipmentsApi.updateTrip(S8, t.id, { distance_km: 312, to_postal_code: null }, { ifMatch: etagFor(t.version) });
    expect(up).toMatchObject({ to_postal_code: null, to_region: "IN-GJ", distance_km: 312 });
    expect((await shipmentsApi.listTrips(S8))[0]).toMatchObject({ to_postal_code: null, distance_km: 312 });
  });
});
