/**
 * Locations as warehouses, and the place names shown on receipts and lots. Receipts, lots and stock rows are used as
 * the backend sends them (no mapper): see ./types.
 */
import type { Schema } from "@/lib/api/core/typed";
import type { Warehouse } from "./types";

export type RealLocation = Schema<"LocationRead">;

/** Location id to the warehouse's own name (from `/locations`), so rows show the warehouse and not the free-text bin. */
export type LocationNames = ReadonlyMap<string, string>;

export const locationNames = (warehouses: readonly Warehouse[]): LocationNames => new Map(warehouses.map((w) => [w.id, w.name]));

/** The warehouse name from `location_id`, with the receipt's free-text bin or area (`location_label`) as a suffix. */
export function placeName(locationId: string | null, label: string | null, names?: LocationNames): string {
  const warehouse = locationId ? names?.get(locationId) : undefined;
  if (warehouse && label) return `${warehouse} · ${label}`;
  return warehouse ?? label ?? "";
}

export function warehouseFromApi(l: RealLocation): Warehouse {
  return { id: l.id, code: l.code, name: l.name, kind: "warehouse", country: l.country, city: l.city };
}
