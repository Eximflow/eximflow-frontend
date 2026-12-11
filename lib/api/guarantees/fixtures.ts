/** Synthetic demo data only (CLAUDE.md rule 5): the demo workspace's guarantees, parties to pick and records to link. Dates are relative to today. */
import { PARTIES, PARTY, SALES_ORDERS, uid } from "@/lib/api/customs/directory";
import { LC_IDS } from "@/lib/api/lc/fixtures";
import type { GuaranteeDirection, GuaranteeEventKind, GuaranteeInstrument, GuaranteePurpose, GuaranteeRules, GuaranteeStatus, LinkKind, LinkOption, PartyOption } from "./types";

/** The demo workspace's own company: the applicant of guarantees it gives, the beneficiary of those it receives. */
export const OWN_PARTY = { id: uid("party:own:meridian"), name: "Meridian Exports Private Limited", country: "IN" } as const;

/** Parties to pick as applicant, beneficiary or bank. */
export const PICKABLE_PARTIES: readonly PartyOption[] = [OWN_PARTY, ...PARTIES.filter((p) => !p.archived).map((p) => ({ id: p.id, name: p.name, country: p.country }))];

export const partyName = (id: string): string | null => PICKABLE_PARTIES.find((p) => p.id === id)?.name ?? null;
export const isBank = (id: string) => PARTIES.some((p) => p.id === id && p.roles.includes("bank"));

export const LINK_DIRECTORY: Record<LinkKind, readonly LinkOption[]> = {
  sales_order_id: SALES_ORDERS.map((o) => ({ id: o.id, ref: o.ref, hint: o.customer })),
  purchase_order_id: [
    { id: uid("gte:po:11"), ref: "PO-26-0011", hint: "Gujarat Spice Mills" },
    { id: uid("gte:po:14"), ref: "PO-26-0014", hint: "Kutch Packaging Works" },
  ],
  lc_id: [{ id: LC_IDS.alNoor, ref: "GPB/ILC/26/04417", hint: "Al Noor Foodstuff Trading LLC" }],
  customs_declaration_id: [{ id: uid("gte:cd:51"), ref: "SB-2026-0051", hint: "Mundra" }],
};

export const LINK_TYPE: Record<LinkKind, string> = { sales_order_id: "sales_order", purchase_order_id: "purchase_order", lc_id: "lc", customs_declaration_id: "customs_declaration" };

export interface GuaranteeSeedEvent {
  kind: GuaranteeEventKind;
  daysAgo: number;
  amount?: string;
  result?: "paid" | "refused" | "pending";
  note?: string;
}

export interface GuaranteeSeed {
  key: string;
  ourRef: string;
  bankRef: string | null;
  direction: GuaranteeDirection;
  instrument: GuaranteeInstrument;
  purpose: GuaranteePurpose;
  rules: GuaranteeRules;
  amount: string;
  currency: string;
  issuedDaysAgo: number;
  expiryInDays: number;
  claimEndInDays: number | null;
  counterparty: string;
  bank: string;
  link?: { kind: LinkKind; index: number };
  status: GuaranteeStatus;
  statusReason?: string;
  events?: GuaranteeSeedEvent[];
  notes?: string;
}

export function guaranteeSeeds(): GuaranteeSeed[] {
  return [
    { key: "adv7", ourRef: "BG-ADV-0007", bankRef: "HB/BG/26/0731", direction: "issued", instrument: "guarantee", purpose: "advance_payment", rules: "urdg_758", amount: "30000.00", currency: "USD", issuedDaysAgo: 90, expiryInDays: 116, claimEndInDays: 146, counterparty: "savannah", bank: "harbour-bank", link: { kind: "sales_order_id", index: 0 }, status: "active", notes: "Advance payment guarantee for the first tranche of the forged crankshafts order." },
    { key: "perf3", ourRef: "BG-PRF-0003", bankRef: "CC/PG/0093", direction: "issued", instrument: "standby_lc", purpose: "performance", rules: "isp98", amount: "120000.00", currency: "USD", issuedDaysAgo: 200, expiryInDays: 24, claimEndInDays: 54, counterparty: "al-noor", bank: "coromandel-bank", link: { kind: "lc_id", index: 0 }, status: "reduced", events: [{ kind: "reduction", daysAgo: 40, amount: "90000.00", note: "Part of the order shipped and accepted." }] },
    { key: "bid5", ourRef: "BG-BID-0005", bankRef: null, direction: "received", instrument: "guarantee", purpose: "bid", rules: "urdg_758", amount: "18000.00", currency: "EUR", issuedDaysAgo: 30, expiryInDays: 5, claimEndInDays: null, counterparty: "veldhuis", bank: "hansa-bank", status: "active" },
    { key: "wty2", ourRef: "BG-WTY-0002", bankRef: "HB/BG/25/1180", direction: "received", instrument: "guarantee", purpose: "warranty", rules: "none", amount: "42000.00", currency: "USD", issuedDaysAgo: 400, expiryInDays: 210, claimEndInDays: null, counterparty: "osaka", bank: "harbour-bank", link: { kind: "purchase_order_id", index: 0 }, status: "active", events: [{ kind: "extension", daysAgo: 20, note: "Extended by the bank at the supplier's request." }] },
    { key: "cus1", ourRef: "BG-CUS-0001", bankRef: "CC/CG/0041", direction: "issued", instrument: "guarantee", purpose: "customs", rules: "local_law", amount: "250000.00", currency: "INR", issuedDaysAgo: 20, expiryInDays: 340, claimEndInDays: null, counterparty: "mundra-cha", bank: "coromandel-bank", link: { kind: "customs_declaration_id", index: 0 }, status: "draft" },
    { key: "pay9", ourRef: "BG-PAY-0009", bankRef: "HB/BG/24/0912", direction: "issued", instrument: "guarantee", purpose: "payment", rules: "urdg_758", amount: "55000.00", currency: "USD", issuedDaysAgo: 500, expiryInDays: -60, claimEndInDays: -30, counterparty: "busan-textile", bank: "harbour-bank", status: "released", statusReason: "Returned by the bank on 3 Oct.", events: [{ kind: "release", daysAgo: 55, note: "Returned by the bank." }] },
  ];
}

export const counterpartyId = (key: string): string => PARTY[key] ?? OWN_PARTY.id;
