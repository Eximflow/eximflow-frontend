import { beforeEach, describe, expect, it, vi } from "vitest";
import { placeName } from "../real";
import { schemaLocation, schemaLot } from "./schema-fixtures";

const request = vi.fn();
const send = vi.fn();
// `request` serves the /locations lookup; the typed client (lots, stock) goes through `send`.
vi.mock("@/lib/api/core/http", () => ({ request: (...a: unknown[]) => request(...a), send: (...a: unknown[]) => send(...a) }));

import { httpStockApi, resetLocationNames } from "../http";

describe("stock http location names", () => {
  beforeEach(() => {
    request.mockReset();
    send.mockReset();
    resetLocationNames();
  });

  it("names rows from every location kind, in one shared request", async () => {
    request.mockImplementation(() => Promise.resolve({ items: [schemaLocation] }));
    const a = await httpStockApi.locationNames();
    await httpStockApi.locationNames();
    expect(a.get("0b6f2f0a-0000-4000-8000-000000000004")).toBe("Plant 1");
    expect(placeName(schemaLot.location_id, schemaLot.location_label, a)).toBe("Plant 1 · Bay 3");
    const lookups = request.mock.calls.filter((c) => c[0] === "/locations");
    expect(lookups).toHaveLength(1);
    expect(lookups[0][1].query.kind).toBeUndefined();
  });

  it("still lists with an empty name map when /locations fails", async () => {
    request.mockImplementation(() => Promise.reject(new Error("boom")));
    send.mockResolvedValue({ data: { items: [schemaLot], next_cursor: null } });
    const names = await httpStockApi.locationNames();
    expect(names.size).toBe(0);
    const page = await httpStockApi.lots({});
    expect(page.items[0].ref).toBe("LOT-2026-0001");
    expect(placeName(page.items[0].location_id, page.items[0].location_label, names)).toBe("Bay 3");
  });
});
