/**
 * The synthetic records the AI assist domains (Purser, voice notes, exception planner, regulatory watch, external
 * systems) cite, so a citation chip, a voice-note task and a recovery plan all point at the same shipment.
 * Global from day one: the demo company is Demo Exports (India pack), its buyers and partners are worldwide.
 * Every name here is invented.
 */
import { fixtureUuid } from "./ids";

export interface WorldParty {
  id: string;
  name: string;
  country: string;
  role: "buyer" | "supplier" | "forwarder" | "carrier" | "customs_broker" | "bank";
  domain: string;
}

export interface WorldShipment {
  id: string;
  ref: string;
  buyerId: string;
  pol: string;
  pod: string;
  carrier: string;
  vessel: string;
  /** Days from now. */
  etdDays: number;
  transitDays: number;
  status: "booked" | "in_transit" | "closed";
}

export const PARTIES: WorldParty[] = [
  { id: fixtureUuid("b0", 1), name: "Demo Rheinfeld Chemie GmbH", country: "DE", role: "buyer", domain: "rheinfeld-chemie.example" },
  { id: fixtureUuid("b0", 2), name: "Demo Noor Trading LLC", country: "AE", role: "buyer", domain: "alnoor-trading.example" },
  { id: fixtureUuid("b0", 3), name: "Demo Sertão Alimentos Ltda", country: "BR", role: "buyer", domain: "sertao-alimentos.example" },
  { id: fixtureUuid("b0", 4), name: "Demo Savannah Fresh Ltd", country: "KE", role: "buyer", domain: "savannahfresh.example" },
  { id: fixtureUuid("b0", 5), name: "Mekong Spice Co.", country: "VN", role: "buyer", domain: "mekongspice.example" },
  { id: fixtureUuid("b0", 6), name: "Demo Harbor Lane Foods Inc.", country: "US", role: "buyer", domain: "harborlane.example" },
  { id: fixtureUuid("b0", 7), name: "Demo Kestrel Freight Forwarding", country: "SG", role: "forwarder", domain: "kestrel-freight.example" },
  { id: fixtureUuid("b0", 8), name: "Demo Atlas Global Logistics", country: "NL", role: "forwarder", domain: "atlas-logistics.example" },
  { id: fixtureUuid("b0", 9), name: "Oceanic Line", country: "DK", role: "carrier", domain: "oceanic-line.example" },
  { id: fixtureUuid("b0", 10), name: "Demo Sahyadri Agro Producers", country: "IN", role: "supplier", domain: "sahyadri-agro.example" },
  { id: fixtureUuid("b0", 11), name: "Port Clearance Partners", country: "IN", role: "customs_broker", domain: "portclear.example" },
  { id: fixtureUuid("b0", 12), name: "Demo Pacific Rim Ingredients Pty", country: "AU", role: "buyer", domain: "pacificrim.example" },
];

export const SHIPMENTS: WorldShipment[] = [
  { id: fixtureUuid("5a", 418), ref: "EXP-0418", buyerId: PARTIES[0].id, pol: "INNSA", pod: "DEHAM", carrier: "Oceanic Line", vessel: "Oceanic Aurora", etdDays: 2, transitDays: 24, status: "booked" },
  { id: fixtureUuid("5a", 421), ref: "EXP-0421", buyerId: PARTIES[1].id, pol: "INMUN", pod: "AEJEA", carrier: "Oceanic Line", vessel: "Gulf Demo", etdDays: 1, transitDays: 5, status: "booked" },
  { id: fixtureUuid("5a", 425), ref: "EXP-0425", buyerId: PARTIES[2].id, pol: "INNSA", pod: "BRSSZ", carrier: "Oceanic Line", vessel: "Atlantic Crest", etdDays: 4, transitDays: 32, status: "booked" },
  { id: fixtureUuid("5a", 397), ref: "EXP-0397", buyerId: PARTIES[3].id, pol: "INMAA", pod: "KEMBA", carrier: "Oceanic Line", vessel: "Indian Pearl", etdDays: -6, transitDays: 14, status: "in_transit" },
  { id: fixtureUuid("5a", 409), ref: "EXP-0409", buyerId: PARTIES[4].id, pol: "INMAA", pod: "VNSGN", carrier: "Oceanic Line", vessel: "Lotus Star", etdDays: -3, transitDays: 11, status: "in_transit" },
  { id: fixtureUuid("5a", 430), ref: "EXP-0430", buyerId: PARTIES[5].id, pol: "INNSA", pod: "USNYC", carrier: "Oceanic Line", vessel: "Liberty Bay", etdDays: 6, transitDays: 30, status: "booked" },
  { id: fixtureUuid("5a", 377), ref: "EXP-0377", buyerId: PARTIES[11].id, pol: "INNSA", pod: "AUMEL", carrier: "Oceanic Line", vessel: "Southern Cross", etdDays: -40, transitDays: 22, status: "closed" },
];

export const INVOICES = [
  { id: fixtureUuid("1e", 41), ref: "INV-0041", partyId: PARTIES[1].id, amount: "18450.00", currency: "USD", overdueDays: 12 },
  { id: fixtureUuid("1e", 42), ref: "INV-0042", partyId: PARTIES[0].id, amount: "32800.00", currency: "EUR", overdueDays: 4 },
  { id: fixtureUuid("1e", 37), ref: "INV-0037", partyId: PARTIES[3].id, amount: "9620.50", currency: "USD", overdueDays: 31 },
];

export const QUOTATIONS = [
  { id: fixtureUuid("40", 114), ref: "QT-26-114", partyId: PARTIES[2].id },
  { id: fixtureUuid("40", 117), ref: "QT-26-117", partyId: PARTIES[5].id },
];

export const DOCUMENTS = [
  { id: fixtureUuid("d0", 1), label: "BL draft v3 · EXP-0418" },
  { id: fixtureUuid("d0", 2), label: "Phytosanitary certificate · EXP-0421" },
];

export const THREADS = [
  { id: fixtureUuid("7e", 1), label: "Email from Demo Noor Trading · 1 Dec" },
  { id: fixtureUuid("7e", 2), label: "WhatsApp from Kestrel Freight · 2 Dec" },
];

export function partyById(id: string | null | undefined): WorldParty | undefined {
  return PARTIES.find((p) => p.id === id);
}

export function shipmentById(id: string | null | undefined): WorldShipment | undefined {
  return SHIPMENTS.find((s) => s.id === id);
}

export function shipmentByRef(ref: string): WorldShipment | undefined {
  return SHIPMENTS.find((s) => s.ref.toLowerCase() === ref.toLowerCase());
}

/** The demo company's own people (user ids match the demo identities' style). */
export const PEOPLE = [
  { id: fixtureUuid("e0", 1), name: "Priya Raman" },
  { id: fixtureUuid("e0", 2), name: "Daniel Okafor" },
  { id: fixtureUuid("e0", 3), name: "Lucía Fernández" },
  { id: fixtureUuid("e0", 4), name: "Minh Tran" },
];
