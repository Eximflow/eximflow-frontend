/**
 * The synthetic world the risk, claims, share-link and portal mocks share: Demo Exports' counterparties
 * (buyers, suppliers, forwarders, customs brokers, insurers) in many countries, and a handful of shipments.
 * Every name is invented. Nothing assumes India: Demo is one workspace on the India pack among many.
 */
import { DAY, dayFromNow, fromNow } from "@/lib/api/core/mock";

export interface WorldParty {
  id: string;
  name: string;
  country: string;
  role: "customer" | "supplier" | "freight_forwarder" | "customs_broker" | "insurer" | "shipping_line";
  former_names?: string[];
}

const pid = (n: number) => `0190f0d4-1000-7000-9000-${String(n).padStart(12, "0")}`;
const sid = (n: number) => `0190f0d4-2000-7000-9000-${String(n).padStart(12, "0")}`;

export const PARTIES = {
  rhein: { id: pid(1), name: "Rheinwerk Chemiehandel GmbH", country: "DE", role: "customer" },
  noor: { id: pid(2), name: "Demo Noor Polymers Trading LLC", country: "AE", role: "customer" },
  verde: { id: pid(3), name: "Demo Verde Campo Insumos Ltda", country: "BR", role: "customer" },
  savanna: { id: pid(4), name: "Demo Savanna Agro Supplies Ltd", country: "KE", role: "customer" },
  mekong: { id: pid(5), name: "Mekong Textile Materials JSC", country: "VN", role: "customer" },
  lakeshore: { id: pid(6), name: "Demo Lakeshore Coatings Inc.", country: "US", role: "customer" },
  baltic: { id: pid(7), name: "Baltica Petrotrade OÜ", country: "EE", role: "customer", former_names: ["Petrotrade Baltic OU"] },
  anatolia: { id: pid(8), name: "Anadolu Kimya Dış Ticaret A.Ş.", country: "TR", role: "customer" },
  sunda: { id: pid(9), name: "PT Sunda Resin Nusantara", country: "ID", role: "customer" },
  gujarat: { id: pid(10), name: "Demo Saurashtra Intermediates Pvt Ltd", country: "IN", role: "supplier" },
  jiangsu: { id: pid(11), name: "Demo Jiangsu Huaxin Fine Chemical Co., Ltd.", country: "CN", role: "supplier" },
  andes: { id: pid(12), name: "Demo Química Andina S.A.C.", country: "PE", role: "supplier" },
  blueharbour: { id: pid(13), name: "Demo Blue Harbour Logistics Pte. Ltd.", country: "SG", role: "freight_forwarder" },
  northsea: { id: pid(14), name: "Demo Nordsee Spedition GmbH", country: "DE", role: "freight_forwarder" },
  portline: { id: pid(15), name: "Portline Customs Services LLP", country: "IN", role: "customs_broker" },
  dubaicb: { id: pid(16), name: "Demo Creekside Clearing Agency LLC", country: "AE", role: "customs_broker" },
  harbourline: { id: pid(17), name: "Demo Harbour Marine Insurance plc", country: "GB", role: "insurer" },
  northstar: { id: pid(18), name: "Northstar Credit Assurance SA", country: "FR", role: "insurer" },
  oceanic: { id: pid(19), name: "Oceanic Container Line", country: "DK", role: "shipping_line" },
  caspian: { id: pid(20), name: "Kaspian Petro Shipping Holding", country: "AZ", role: "customer" },
} satisfies Record<string, WorldParty>;

export type PartyKey = keyof typeof PARTIES;

export function partyById(id: string): WorldParty | undefined {
  return Object.values(PARTIES).find((p) => p.id === id);
}

export interface WorldShipment {
  id: string;
  ref: string;
  buyer: PartyKey;
  forwarder: PartyKey;
  cha: PartyKey;
  supplier?: PartyKey;
  mode: "sea" | "air" | "road";
  origin: { code: string; name: string; country: string };
  destination: { code: string; name: string; country: string };
  incoterm: string;
  etd: string;
  eta: string;
  atd: string | null;
  ata: string | null;
  phase: "planning" | "pre_shipment" | "in_transit" | "post_shipment" | "closed";
  vessel: string | null;
  voyage: string | null;
  carrier: string;
  buyer_po_ref: string;
  sales_order_ref: string;
  invoice_ref: string;
  goods: string;
  containers: { no: string; type: string; seal: string | null }[];
}

const NSA = { code: "INNSA", name: "Nhava Sheva", country: "IN" };
const MUN = { code: "INMUN", name: "Mundra", country: "IN" };

export const SHIPMENTS: WorldShipment[] = [
  {
    id: sid(1), ref: "EXP-2026-0412", buyer: "rhein", forwarder: "northsea", cha: "portline", supplier: "gujarat", mode: "sea",
    origin: NSA, destination: { code: "DEHAM", name: "Hamburg", country: "DE" }, incoterm: "CIF",
    etd: dayFromNow(-12), eta: dayFromNow(14), atd: dayFromNow(-11), ata: null, phase: "in_transit",
    vessel: "Oceanic Aurora", voyage: "042W", carrier: "Oceanic Container Line", buyer_po_ref: "RW-PO-88213", sales_order_ref: "SO-2026-0318", invoice_ref: "INV-2026-0402",
    goods: "Titanium dioxide rutile grade, 25 kg bags", containers: [{ no: "OCLU 482115 3", type: "20GP", seal: "OC771204" }, { no: "OCLU 482201 9", type: "20GP", seal: "OC771205" }],
  },
  {
    id: sid(2), ref: "EXP-2026-0418", buyer: "noor", forwarder: "blueharbour", cha: "portline", mode: "sea",
    origin: MUN, destination: { code: "AEJEA", name: "Jebel Ali", country: "AE" }, incoterm: "CFR",
    etd: dayFromNow(3), eta: dayFromNow(8), atd: null, ata: null, phase: "pre_shipment",
    vessel: "Gulf Demo", voyage: "118E", carrier: "Oceanic Container Line", buyer_po_ref: "ANP/2026/0447", sales_order_ref: "SO-2026-0325", invoice_ref: "INV-2026-0409",
    goods: "Polypropylene homopolymer granules", containers: [{ no: "OCLU 512004 1", type: "40HC", seal: null }],
  },
  {
    id: sid(3), ref: "EXP-2026-0399", buyer: "verde", forwarder: "blueharbour", cha: "portline", mode: "sea",
    origin: NSA, destination: { code: "BRSSZ", name: "Santos", country: "BR" }, incoterm: "FOB",
    etd: dayFromNow(-41), eta: dayFromNow(-6), atd: dayFromNow(-40), ata: dayFromNow(-5), phase: "post_shipment",
    vessel: "Atlantic Sereno", voyage: "207S", carrier: "Oceanic Container Line", buyer_po_ref: "VC-7781", sales_order_ref: "SO-2026-0291", invoice_ref: "INV-2026-0377",
    goods: "Agrochemical intermediates in HDPE drums", containers: [{ no: "OCLU 300871 6", type: "20GP", seal: "OC660113" }],
  },
  {
    id: sid(4), ref: "EXP-2026-0421", buyer: "savanna", forwarder: "blueharbour", cha: "portline", mode: "sea",
    origin: NSA, destination: { code: "KEMBA", name: "Mombasa", country: "KE" }, incoterm: "CIP",
    etd: dayFromNow(9), eta: dayFromNow(24), atd: null, ata: null, phase: "planning",
    vessel: null, voyage: null, carrier: "Oceanic Container Line", buyer_po_ref: "SAS-PO-1193", sales_order_ref: "SO-2026-0331", invoice_ref: "INV-2026-0415",
    goods: "Micronutrient fertiliser blends, 50 kg bags", containers: [],
  },
  {
    id: sid(5), ref: "EXP-2026-0388", buyer: "mekong", forwarder: "blueharbour", cha: "portline", mode: "sea",
    origin: MUN, destination: { code: "VNSGN", name: "Ho Chi Minh City", country: "VN" }, incoterm: "CIF",
    etd: dayFromNow(-58), eta: dayFromNow(-38), atd: dayFromNow(-57), ata: dayFromNow(-37), phase: "closed",
    vessel: "Eastern Lotus", voyage: "031E", carrier: "Oceanic Container Line", buyer_po_ref: "MTM-26-0091", sales_order_ref: "SO-2026-0270", invoice_ref: "INV-2026-0351",
    goods: "Reactive dyes, fibre drums", containers: [{ no: "OCLU 288190 2", type: "20GP", seal: "OC550982" }],
  },
  {
    id: sid(6), ref: "EXP-2026-0405", buyer: "lakeshore", forwarder: "northsea", cha: "portline", mode: "air",
    origin: { code: "INBOM", name: "Mumbai airport", country: "IN" }, destination: { code: "USORD", name: "Chicago O'Hare", country: "US" }, incoterm: "FCA",
    etd: dayFromNow(-4), eta: dayFromNow(-3), atd: dayFromNow(-4), ata: dayFromNow(-3), phase: "post_shipment",
    vessel: null, voyage: "Flight 6E-1904", carrier: "Skyline Cargo", buyer_po_ref: "LC-44120", sales_order_ref: "SO-2026-0310", invoice_ref: "INV-2026-0396",
    goods: "Pigment dispersion samples and pilot lot", containers: [],
  },
];

export function shipmentById(id: string): WorldShipment | undefined {
  return SHIPMENTS.find((s) => s.id === id);
}

export function shipmentByRef(ref: string): WorldShipment | undefined {
  return SHIPMENTS.find((s) => s.ref === ref);
}

export { DAY, dayFromNow, fromNow };

/** The demo workspace as outside parties see it. */
export const WORKSPACE = { name: "Demo Exports", country: "IN", logo_url: null as string | null, base_currency: "INR" };
