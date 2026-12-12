import { describe, expect, it } from "vitest";
import { locationNames, placeName, warehouseFromApi, type RealLocation } from "../real";

// Schema-typed fixtures (backend GoodsReceiptRead / LocationRead): a contract change breaks these at compile time.
const WH = "0b6f2f0a-0000-4000-8000-000000000004";
const location: RealLocation = {
  id: WH,
  entity_id: "e1",
  code: "WH-SEED-01",
  name: "Main warehouse (synthetic)",
  kind: "warehouse",
  kind_label: "Warehouse",
  line1: "1 Port Road",
  line2: null,
  city: "Mundra",
  region: null,
  postal_code: null,
  country: "IN",
  timezone: "Asia/Kolkata",
  phone: null,
  email: null,
  notes: null,
  archived_at: null,
  version: 1,
  created_at: "2026-12-01T04:00:00Z",
  updated_at: "2026-12-01T04:00:00Z",
};
const names = locationNames([warehouseFromApi(location)]);

describe("real locations", () => {
  it("maps a location to a warehouse", () => {
    expect(warehouseFromApi(location)).toMatchObject({ id: WH, name: "Main warehouse (synthetic)", kind: "warehouse" });
  });
});

describe("place names", () => {
  it("place_name_warehouse_then_bin", () => {
    expect(placeName(WH, "Bay 3", names)).toBe("Main warehouse (synthetic) · Bay 3");
    expect(placeName(WH, null, names)).toBe("Main warehouse (synthetic)");
    expect(placeName("unknown", "Bay 3", names)).toBe("Bay 3");
    expect(placeName("unknown", "Bay 3")).toBe("Bay 3");
    expect(placeName(null, null, names)).toBe("");
  });
});
