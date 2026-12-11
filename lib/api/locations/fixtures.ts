import { DAY, fromNow } from "@/lib/api/core/mock";
import { ENTITY_HK, ENTITY_IN } from "@/lib/api/entities/fixtures";
import { fixtureId } from "@/lib/api/setup/mock-kit";
import type { Location, LocationRegistration } from "./logic";

const at = fromNow(-200 * DAY);
type Seed = Pick<Location, "kind" | "kind_label" | "code" | "name" | "line1" | "city" | "country" | "entity_id"> & Partial<Location>;
const loc = (n: number, l: Seed): Location => ({
  id: fixtureId(44, n), line2: null, region: null, postal_code: null, email: null, phone: null, notes: null, timezone: "Asia/Kolkata",
  archived_at: null, created_at: at, updated_at: at, version: 1, ...l,
});

export const LOCATION_HQ = fixtureId(44, 1);
export const LOCATION_PLANT = fixtureId(44, 2);
export const LOCATION_DXB = fixtureId(44, 3);
export const LOCATION_HAM = fixtureId(44, 4);
export const LOCATION_OLD = fixtureId(44, 5);

/** A synthetic group's sites: Mumbai head office, a plant, a Dubai store, a Hamburg 3PL (plus one archived). */
export function locationFixtures(): Location[] {
  return [
    loc(1, { kind: "head_office", kind_label: "Head office", code: "HQ", name: "Head office, Mumbai", line1: "Unit 402, Trade Centre", line2: "Bandra Kurla Complex", city: "Mumbai", region: "Maharashtra", postal_code: "400051", country: "IN", entity_id: ENTITY_IN, email: "mumbai@synthetic.example" }),
    loc(2, { kind: "plant", kind_label: "Plant", code: "ANK-1", name: "Ankleshwar plant", line1: "Plot 3207, GIDC Estate", city: "Ankleshwar", region: "Gujarat", postal_code: "393002", country: "IN", entity_id: ENTITY_IN }),
    loc(3, { kind: "warehouse", kind_label: "Warehouse", code: "JAF-1", name: "Jebel Ali bonded store", line1: "Warehouse 14, South Zone", city: "Dubai", region: "Dubai", country: "AE", entity_id: ENTITY_HK, timezone: "Asia/Dubai" }),
    loc(4, { kind: "warehouse", kind_label: "Warehouse", code: "HAM-1", name: "Hamburg 3PL", line1: "Am Ballinkai 1", city: "Hamburg", postal_code: "21129", country: "DE", entity_id: ENTITY_HK, timezone: "Europe/Berlin" }),
    loc(5, { kind: "branch", kind_label: "Branch", code: "CHN-1", name: "Chennai branch (closed)", line1: "12 Anna Salai", city: "Chennai", region: "Tamil Nadu", country: "IN", entity_id: ENTITY_IN, archived_at: fromNow(-30 * DAY), version: 2 }),
  ];
}

const reg = (n: number, location_id: string, type_code: string, type_name: string, number: string, country: string): LocationRegistration => ({
  id: fixtureId(45, n), location_id, entity_id: null, type_code, type_name, number, country, issuer: null, notes: null, scope: null, document_id: null,
  print_on_documents: true, is_primary: false, status: "active", valid_from: null, valid_to: null, archived_at: null, created_at: at, updated_at: at, version: 1,
});

/** Tax registrations that belong to a site (read-only here; the registrations screen edits them). */
export const LOCATION_REGISTRATIONS: Record<string, LocationRegistration[]> = {
  [LOCATION_HQ]: [reg(1, LOCATION_HQ, "GSTIN", "GSTIN", "27AAACM1234C1Z4", "IN")],
  [LOCATION_PLANT]: [reg(2, LOCATION_PLANT, "GSTIN", "GSTIN", "24AAACM1234C1Z6", "IN"), reg(3, LOCATION_PLANT, "FACTORY", "Factory licence", "GJ-ANK-0042", "IN")],
};

/** Sites with open work: archiving them is refused (409 `has_dependents`). */
export const LOCATION_USAGE: Record<string, string[]> = { [LOCATION_PLANT]: ["EXP-0412", "EXP-0418"] };
