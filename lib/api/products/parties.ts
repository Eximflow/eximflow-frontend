/**
 * Buyers and suppliers the product, pricing, purchasing and stock fixtures refer to. Synthetic names only
 * (CLAUDE.md rule 5). The parties module owns parties; these ids are what our mock records point at.
 * Global from day one: buyers across Europe, the Gulf, the Americas, Africa and Asia; the demo company is
 * Demo Exports (India pack), but nothing here assumes India.
 */
import { fixtureId } from "./mock-kit";
import { PICKER_PARTIES } from "@/lib/api/reference/fixtures";
import type { PartyRef } from "./types";

const P = 0x50;

export const BUYERS: PartyRef[] = [
  { id: fixtureId(P, 1), name: "Rheinwerk Handels GmbH", country: "DE", role: "buyer" },
  { id: fixtureId(P, 2), name: "Demo Noor Foodstuff Trading LLC", country: "AE", role: "buyer" },
  { id: fixtureId(P, 3), name: "Demo Sertão Distribuidora Ltda", country: "BR", role: "buyer" },
  { id: fixtureId(P, 4), name: "Demo Savanna Home Supplies Ltd", country: "KE", role: "buyer" },
  { id: fixtureId(P, 5), name: "Mekong Ceramics JSC", country: "VN", role: "buyer" },
  { id: fixtureId(P, 6), name: "Demo Bluewater Industrial Supply Inc", country: "US", role: "buyer" },
  { id: fixtureId(P, 7), name: "Lumière Textiles SARL", country: "FR", role: "buyer" },
  { id: fixtureId(P, 8), name: "Andes Química SAC", country: "PE", role: "buyer" },
];

export const SUPPLIERS: PartyRef[] = [
  { id: fixtureId(P, 101), name: "Demo Narmada Solvents Pvt Ltd", country: "IN", role: "supplier" },
  { id: fixtureId(P, 102), name: "Kerala Spice Growers Co-op", country: "IN", role: "supplier" },
  { id: fixtureId(P, 103), name: "Coimbatore Weaving Mills", country: "IN", role: "supplier" },
  { id: fixtureId(P, 104), name: "Morbi Vitrified Tiles LLP", country: "IN", role: "supplier" },
  { id: fixtureId(P, 105), name: "Anatolia Pompa Sanayi A.Ş.", country: "TR", role: "supplier" },
  { id: fixtureId(P, 106), name: "Demo Ningbo Brightdye Chemical Co., Ltd", country: "CN", role: "supplier" },
  { id: fixtureId(P, 107), name: "Rajkot Forge & Flanges", country: "IN", role: "supplier" },
];

export const PARTIES: PartyRef[] = [...BUYERS, ...SUPPLIERS];

/**
 * Our fixture parties first; then the parties the shared pickers offer in mock mode (lib/api/reference), so a
 * supplier or buyer someone picks in a PartyPicker is accepted by these mocks too.
 */
export function partyById(id: string | null | undefined): PartyRef | undefined {
  const own = PARTIES.find((p) => p.id === id);
  if (own || !id) return own;
  const p = PICKER_PARTIES.find((x) => x.id === id);
  if (!p) return undefined;
  const roles: PartyRef["role"][] = [...(p.roles.includes("supplier") ? (["supplier"] as const) : []), ...(p.roles.includes("customer") ? (["buyer"] as const) : [])];
  return { id: p.id, name: p.display_name ?? p.legal_name, country: p.country, role: roles[0] ?? "buyer", roles };
}

/** Whether a party can act as a buyer or a supplier (a picker party may be both). */
export function partyHasRole(p: PartyRef | undefined, role: PartyRef["role"]): boolean {
  return !!p && (p.role === role || !!p.roles?.includes(role));
}
