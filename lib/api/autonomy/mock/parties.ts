/**
 * The synthetic counterparties the AI-layer mocks talk about (buyers, suppliers, forwarders, banks and
 * authorities across many countries). Invented names; ids are stable so approvals, desks, runs and memory agree.
 */
import type { RecipientClass } from "../catalogue";
import { fixtureId } from "./actor";

export interface MockParty {
  id: string;
  name: string;
  country: string;
  recipient_class: RecipientClass;
  contacts: { id: string; name: string }[];
}

let n = 0;
function party(name: string, country: string, rc: RecipientClass, ...contacts: string[]): MockParty {
  n += 1;
  const id = fixtureId(0xc0, n);
  return { id, name, country, recipient_class: rc, contacts: contacts.map((c, i) => ({ id: fixtureId(0xc1, n * 10 + i), name: c })) };
}

export const AI_PARTIES = {
  rhein: party("Demo Chemie Handel GmbH", "DE", "customer", "Jonas Weber"),
  alNoor: party("Demo Noor Foodstuff Trading LLC", "AE", "customer", "Fatima Al Mansoori", "Omar Haddad"),
  paulista: party("Demo Paulista Importadora Ltda", "BR", "customer", "Camila Souza"),
  lakeshore: party("Demo Lakeshore Gourmet Inc.", "US", "customer", "Ethan Brooks"),
  nairobi: party("Demo Nairobi Fresh Produce Ltd", "KE", "supplier", "Wanjiru Kamau"),
  hcmSpice: party("Ho Chi Minh Spice Co.", "VN", "supplier", "Nguyen Thi Lan"),
  blueWave: party("Demo BlueWave Logistics", "IN", "regular_forwarder", "Ravi Menon"),
  gulfLine: party("Gulf Line Agencies", "AE", "regular_forwarder", "Imran Qureshi"),
  saigonCargo: party("Saigon Cargo Partners", "VN", "regular_forwarder", "Tran Van Minh"),
  hamburgAgency: party("Hamburg Süd Agency Services", "DE", "regular_forwarder", "Lena Fischer"),
  mombasaInspect: party("Mombasa Agro Inspect", "KE", "other", "Peter Otieno"),
  santosBroker: party("Santos Customs Brokers", "BR", "other", "Rafael Lima"),
  harbourBank: party("Harbour Trade Bank", "SG", "bank", "Trade services desk"),
  osakaTrading: party("Osaka Kitchen Trading K.K.", "JP", "customer", "Haruto Sato"),
  andesFoods: party("Demo Andes Foods S.A.C.", "PE", "customer", "Lucía Paredes"),
} as const;

export type MockPartyKey = keyof typeof AI_PARTIES;

export function partyById(id: string | null | undefined): MockParty | null {
  return Object.values(AI_PARTIES).find((p) => p.id === id) ?? null;
}
