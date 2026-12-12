import { DAY, fromNow } from "@/lib/api/core/mock";
import { fixtureId } from "@/lib/api/setup/mock-kit";
import type { MasterEntry } from "./api";

const EMPTY = {
  notes: null,
  unit_kind: null,
  symbol: null,
  base_code: null,
  factor_to_base: null,
  length_cm: null,
  width_cm: null,
  height_cm: null,
  tare_kg: null,
  country_code: null,
  subdivision: null,
  place_kind: null,
  nearest_port: null,
} satisfies Partial<MasterEntry>;

const entry = (n: number, days: number, e: Pick<MasterEntry, "kind" | "code" | "name"> & Partial<MasterEntry>): MasterEntry => {
  const at = fromNow(-days * DAY);
  return { id: fixtureId(47, n), ...EMPTY, archived_at: null, created_at: at, updated_at: at, version: 1, ...e };
};

/** Synthetic entries from several countries (the demo ships from India, Kenya and Vietnam sites). */
export function masterListFixtures(): MasterEntry[] {
  return [
    entry(1, 160, { kind: "unit", code: "BG25", name: "Bag of 25 kg", unit_kind: "weight", symbol: "bag", base_code: "KGM", factor_to_base: "25", notes: "Rice and pulses for West Africa" }),
    entry(2, 140, { kind: "unit", code: "CT12", name: "Carton of 12 pieces", unit_kind: "count", symbol: "ctn", base_code: "H87", factor_to_base: "12" }),
    entry(3, 90, { kind: "unit", code: "DR200", name: "Drum of 200 litres", unit_kind: "volume", symbol: "drum", base_code: "LTR", factor_to_base: "200", notes: "Castor oil" }),
    entry(4, 40, { kind: "unit", code: "BL180", name: "Bale of 180 kg (cotton)", unit_kind: "weight", base_code: "KGM", factor_to_base: "180", archived_at: fromNow(-10 * DAY) }),
    entry(11, 150, { kind: "package_type", code: "EPL", name: "Euro pallet, heat-treated (ISPM 15)", length_cm: "120", width_cm: "80", height_cm: "14.4", tare_kg: "25" }),
    entry(12, 120, { kind: "package_type", code: "JBG", name: "Jumbo bag 1 t, food grade", length_cm: "90", width_cm: "90", height_cm: "110", tare_kg: "2.5", notes: "With liner, for spices" }),
    entry(13, 60, { kind: "package_type", code: "CRF", name: "Wooden crate, fumigated" }),
    entry(21, 170, { kind: "place", code: "INZAK", name: "Ankleshwar private siding", country_code: "IN", subdivision: "Gujarat", place_kind: "icd", nearest_port: "INMUN" }),
    entry(22, 110, { kind: "place", code: "KEZEM", name: "Embakasi CFS", country_code: "KE", subdivision: "Nairobi", place_kind: "cfs", nearest_port: "KEMBA" }),
    entry(23, 30, { kind: "place", code: "VNZBD", name: "Song Than ICD, Binh Duong", country_code: "VN", subdivision: "Binh Duong", place_kind: "icd", nearest_port: "VNSGN", notes: "Customs cleared on site" }),
  ];
}

/** Records that use an entry (archive answers 409 has_dependents while any do). */
export const MASTER_USAGE: Record<string, { subject_type: string; label: string; refs: string[] }> = {
  [fixtureId(47, 1)]: { subject_type: "product", label: "Products sold in this unit", refs: ["Basmati rice 1121", "Toor dal"] },
  [fixtureId(47, 21)]: { subject_type: "shipment", label: "Open shipments", refs: ["EXP-0412"] },
};

// custom package types and places
/** Synthetic "in use" counts, one entry per kind (not the ones above): archive and edit of the guarded fields answer 409 `in_use`. */
export const MASTER_IN_USE: Record<string, number> = {
  [fixtureId(47, 3)]: 3, // unit DR200
  [fixtureId(47, 12)]: 2, // package type JBG
  [fixtureId(47, 22)]: 4, // place KEZEM
};

/** The fields that cannot change while records use an entry (BE #896): the code for every kind, and the conversion of a unit. */
export const GUARDED_FIELDS: Record<"units" | "package_types" | "ports", readonly string[]> = {
  units: ["code", "base_code", "factor_to_base", "unit_kind"],
  package_types: ["code"],
  ports: ["code"],
};
