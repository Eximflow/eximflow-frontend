/**
 * Synthetic shipments for the demo workspace (Meridian Exports, India pack) — exports to buyers on every
 * continent and imports from suppliers in China and Poland. Synthetic data only (CLAUDE.md rule 5): every
 * company, person, vessel and number is invented. Times are relative to now.
 *
 * Each shipment is described by how far it has got (`progress`); the facts follow from that (booking,
 * milestones, documents, declarations, invoices, realisation, incentive claims), and the status tracks are then
 * *derived* from those facts by the same machines the backend runs — so the demo is never inconsistent.
 */
import { DAY, HOUR, MIN } from "@/lib/api/core/mock";
import { DEMO_IDENTITIES } from "@/lib/auth/demo";
import type { DemoSubject } from "@/lib/auth/demo-subjects";
import { MILESTONE_LABELS, dec } from "../logic";
import type {
  Booking,
  CommunicationEntry,
  Container,
  CustomsDeclaration,
  CustomsJob,
  ExceptionKind,
  FreeTime,
  FreightQuote,
  Incentive,
  InlandTrip,
  Invoice,
  Milestone,
  MilestoneCode,
  PaymentMethod,
  ProductCategory,
  Realisation,
  RequiredDocument,
  RequirementStage,
  ShareLink,
  Shipment,
  ShipmentCost,
  ShipmentDocument,
  ShipmentException,
  ShipmentLine,
  Task,
  TrackingEvent,
  TrackingSubscription,
  TradeDirection,
  TransportMode,
  VesselPosition,
  Incoterm,
  DocumentProvider,
} from "../types";
import { containerNo, partyId, shipmentId, sid, uid } from "./ids";
import { landedCost, toFreightLines } from "../logic/freight";
import type { RelatedState, ShipmentRecord } from "./state";


const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
const day = (ms: number) => new Date(Date.now() + ms).toISOString().slice(0, 10);

/* ---------------- reference data ---------------- */

export interface MockPort {
  unlocode: string;
  name: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone: string;
}

const port = (unlocode: string, name: string, latitude: number, longitude: number, timezone: string): MockPort => ({ unlocode, name, country: unlocode.slice(0, 2), latitude, longitude, timezone });

export const PORTS: Record<string, MockPort> = Object.fromEntries(
  [
    port("INNSA", "Nhava Sheva", 18.95, 72.95, "Asia/Kolkata"),
    port("INMUN", "Mundra", 22.74, 69.7, "Asia/Kolkata"),
    port("INMAA", "Chennai", 13.1, 80.3, "Asia/Kolkata"),
    port("INBOM", "Mumbai Airport", 19.09, 72.87, "Asia/Kolkata"),
    port("DEHAM", "Hamburg", 53.55, 10.0, "Europe/Berlin"),
    port("EGALY", "Alexandria", 31.2, 29.92, "Africa/Cairo"),
    port("NLRTM", "Rotterdam", 51.9, 4.1, "Europe/Amsterdam"),
    port("KRPUS", "Busan", 35.1, 129.0, "Asia/Seoul"),
    port("AEJEA", "Jebel Ali", 25.0, 55.06, "Asia/Dubai"),
    port("USSAV", "Savannah", 32.08, -81.1, "America/New_York"),
    port("BRSSZ", "Santos", -23.96, -46.3, "America/Sao_Paulo"),
    port("KEMBA", "Mombasa", -4.04, 39.67, "Africa/Nairobi"),
    port("VNSGN", "Ho Chi Minh City", 10.77, 106.7, "Asia/Ho_Chi_Minh"),
    port("JPUKB", "Kobe", 34.68, 135.2, "Asia/Tokyo"),
    port("FRLYS", "Lyon-Saint-Exupéry Airport", 45.72, 5.08, "Europe/Paris"),
    port("ITGOA", "Genoa", 44.4, 8.92, "Europe/Rome"),
    port("ESVLC", "Valencia", 39.45, -0.32, "Europe/Madrid"),
    port("GBFXT", "Felixstowe", 51.96, 1.35, "Europe/London"),
    port("MXZLO", "Manzanillo", 19.05, -104.3, "America/Mexico_City"),
    port("ZADUR", "Durban", -29.87, 31.03, "Africa/Johannesburg"),
    port("CNNGB", "Ningbo", 29.87, 121.55, "Asia/Shanghai"),
    port("PLGDN", "Gdańsk", 54.4, 18.6, "Europe/Warsaw"),
    port("LKCMB", "Colombo", 6.94, 79.84, "Asia/Colombo"),
    port("SGSIN", "Singapore", 1.26, 103.84, "Asia/Singapore"),
  ].map((p) => [p.unlocode, p]),
);

/** Document type names (backend `copy.DOCUMENT_TYPES`, the ones the demo uses). */
export const DOCUMENT_TYPES: Record<string, string> = {
  PI: "Proforma invoice",
  CI: "Commercial invoice",
  PL: "Packing list",
  SI: "Shipping instructions",
  VGM: "Verified gross mass declaration",
  BKG: "Booking confirmation",
  BL: "Bill of lading",
  AWB: "Air waybill",
  COO: "Certificate of origin",
  INS: "Insurance certificate",
  PHYTO: "Phytosanitary certificate",
  COA: "Certificate of analysis",
  DGD: "Dangerous goods declaration",
  MSDS: "Safety data sheet",
  SB: "Shipping bill",
  LC_COVER: "Bank covering letter (LC presentation or collection)",
  BOE: "Bill of entry",
  SUPPLIER_INVOICE: "Supplier invoice",
  FUMIGATION: "Fumigation certificate",
};

/** Parties the shipments use (ids match the parties fixtures). */
const PARTIES: Record<string, { name: string; country: string; currency: string }> = {
  "rhein-chemie": { name: "Rhein Chemie Handels GmbH", country: "DE", currency: "EUR" },
  veldhuis: { name: "Veldhuis Pharma B.V.", country: "NL", currency: "EUR" },
  "busan-textile": { name: "Busan Textile Co., Ltd.", country: "KR", currency: "USD" },
  "al-noor": { name: "Al Noor Foodstuff Trading LLC", country: "AE", currency: "USD" },
  savannah: { name: "Savannah Auto Parts Inc.", country: "US", currency: "USD" },
  "sao-paulo": { name: "Comercial Paulista de Especiarias Ltda.", country: "BR", currency: "USD" },
  nairobi: { name: "Savanna Fresh Produce Ltd", country: "KE", currency: "USD" },
  hanoi: { name: "Công ty TNHH Dệt May Hà Nội", country: "VN", currency: "USD" },
  osaka: { name: "Naniwa Seimitsu Kabushiki Kaisha", country: "JP", currency: "JPY" },
  lyon: { name: "Teintures de Lyon SAS", country: "FR", currency: "EUR" },
  milano: { name: "Tessitura Lombarda S.p.A.", country: "IT", currency: "EUR" },
  valencia: { name: "Cerámicas del Turia S.L.", country: "ES", currency: "EUR" },
  manchester: { name: "Pennine Engineering Supplies Ltd", country: "GB", currency: "GBP" },
  cdmx: { name: "Distribuidora Química del Valle S.A. de C.V.", country: "MX", currency: "USD" },
  durban: { name: "Umhlanga Agri Imports (Pty) Ltd", country: "ZA", currency: "USD" },
  ningbo: { name: "Ningbo Haishu Packaging Co., Ltd.", country: "CN", currency: "USD" },
  krakow: { name: "Polchem Surowce Sp. z o.o.", country: "PL", currency: "EUR" },
  "elbe-forwarding": { name: "Elbe Logistics & Forwarding GmbH", country: "DE", currency: "EUR" },
  "gulf-cargo": { name: "Gulf Bridge Cargo Services FZE", country: "AE", currency: "USD" },
  "mundra-cha": { name: "Kutch Customs Clearing Agency Private Limited", country: "IN", currency: "INR" },
  "oceanic-line": { name: "Oceanic Meridian Container Line S.A.", country: "CH", currency: "USD" },
  "lloyd-insure": { name: "Harbourside Marine Insurance plc", country: "GB", currency: "GBP" },
};

export const CUSTOMER_NAMES: Record<string, string> = Object.fromEntries(Object.entries(PARTIES).map(([k, v]) => [partyId(k), v.name]));

export function partyName(id: string | null | undefined): string | null {
  return id ? (CUSTOMER_NAMES[id] ?? null) : null;
}

/** Parties a shipment form can pick from, by role (the parties module's picker replaces this). */
export const SHIPMENT_PARTY_CHOICES = {
  customers: ["rhein-chemie", "veldhuis", "busan-textile", "al-noor", "savannah", "sao-paulo", "nairobi", "hanoi", "osaka", "lyon", "milano", "valencia", "manchester", "cdmx", "durban"].map((k) => ({ id: partyId(k), name: PARTIES[k].name, country: PARTIES[k].country })),
  suppliers: ["ningbo", "krakow"].map((k) => ({ id: partyId(k), name: PARTIES[k].name, country: PARTIES[k].country })),
  forwarders: ["elbe-forwarding", "gulf-cargo"].map((k) => ({ id: partyId(k), name: PARTIES[k].name, country: PARTIES[k].country })),
  brokers: ["mundra-cha", "elbe-forwarding"].map((k) => ({ id: partyId(k), name: PARTIES[k].name, country: PARTIES[k].country })),
};

const member = (s: DemoSubject) => DEMO_IDENTITIES[s].userId;

/* ---------------- products ---------------- */

interface Product {
  key: string;
  description: string;
  hs: string;
  category: ProductCategory;
  unit: string;
  package: string;
  /** per package: quantity, net kg, gross kg, cbm */
  per: [qty: string, net: string, gross: string, cbm: string];
  dg?: { un: string; class: string; packing_group: string };
}

const P: Record<string, Product> = {
  dye: { key: "dye", description: "Reactive Red 195 dye, 150% strength", hs: "3204.16", category: "chemicals", unit: "KGM", package: "Drum", per: ["25", "25", "26.8", "0.06"] },
  acetate: { key: "acetate", description: "Ethyl acetate, 99.8%", hs: "2915.31", category: "chemicals", unit: "KGM", package: "Drum", per: ["180", "180", "196", "0.22"], dg: { un: "1173", class: "3", packing_group: "II" } },
  api: { key: "api", description: "Metformin hydrochloride BP, pharmaceutical grade", hs: "2925.29", category: "pharma", unit: "KGM", package: "Fibre drum", per: ["50", "50", "53.5", "0.12"] },
  yarn: { key: "yarn", description: "Combed cotton yarn Ne 30/1, compact", hs: "5205.24", category: "textiles", unit: "KGM", package: "Carton", per: ["45.36", "45.36", "47.1", "0.11"] },
  rice: { key: "rice", description: "Basmati rice 1121, steam, 25 kg bags", hs: "1006.30", category: "food", unit: "KGM", package: "Bag", per: ["25", "25", "25.2", "0.035"] },
  pepper: { key: "pepper", description: "Black pepper 550 GL, machine cleaned", hs: "0904.11", category: "agri", unit: "KGM", package: "Bag", per: ["50", "50", "50.4", "0.09"] },
  cumin: { key: "cumin", description: "Cumin seed, Singapore quality 99%", hs: "0909.31", category: "agri", unit: "KGM", package: "Bag", per: ["25", "25", "25.3", "0.05"] },
  castings: { key: "castings", description: "Ductile iron pump housings, machined", hs: "8413.91", category: "engineering", unit: "PCE", package: "Pallet", per: ["24", "480", "512", "1.1"] },
  flanges: { key: "flanges", description: "Forged steel weld-neck flanges, ASME B16.5", hs: "7307.91", category: "engineering", unit: "PCE", package: "Wooden case", per: ["40", "620", "668", "0.8"] },
  tiles: { key: "tiles", description: "Glazed vitrified tiles 600×1200 mm", hs: "6907.22", category: "ceramics", unit: "MTK", package: "Pallet", per: ["46.08", "1050", "1085", "1.2"] },
  fabric: { key: "fabric", description: "Cotton poplin fabric, 58 in, bleached", hs: "5208.21", category: "textiles", unit: "MTR", package: "Roll", per: ["120", "28", "29.5", "0.07"] },
  sensors: { key: "sensors", description: "Precision pressure sensor assemblies", hs: "9026.20", category: "electronics", unit: "PCE", package: "Carton", per: ["50", "12", "14.5", "0.05"] },
  bottles: { key: "bottles", description: "HDPE pharmaceutical bottles 100 ml with caps", hs: "3923.30", category: "other", unit: "PCE", package: "Carton", per: ["600", "9", "11", "0.12"] },
  solvent: { key: "solvent", description: "Methyl ethyl ketone, technical grade", hs: "2914.12", category: "chemicals", unit: "KGM", package: "IBC", per: ["800", "800", "865", "1.2"], dg: { un: "1193", class: "3", packing_group: "II" } },
};

/* ---------------- shipment specs ---------------- */

type Progress = "draft" | "planning" | "booked" | "cargo_ready" | "gated_in" | "sailed" | "arrived" | "delivered" | "paid" | "realised" | "complete";
const ORDER: Progress[] = ["draft", "planning", "booked", "cargo_ready", "gated_in", "sailed", "arrived", "delivered", "paid", "realised", "complete"];
const reached = (p: Progress, at: Progress) => ORDER.indexOf(p) >= ORDER.indexOf(at);

interface Spec {
  n: number;
  ref: string;
  party: string;
  dir?: TradeDirection;
  mode?: TransportMode;
  fcl?: boolean;
  pol: string;
  pod: string;
  incoterm: Incoterm;
  place: string;
  pay: PaymentMethod;
  days?: number | null;
  currency: string;
  /** ETD in days from now, transit days. */
  etd: number;
  transit: number;
  progress: Progress;
  /** [product key, packages, unit price per quantity unit] */
  lines: [string, number, string][];
  owner: DemoSubject;
  forwarder?: string;
  cha?: string;
  vessel?: [name: string, voyage: string, imo: string];
  status?: { to: "on_hold" | "cancelled" | "closed"; reason?: string };
  blocking?: number;
  overdueDays?: number;
  etaSlipHours?: number;
  /** Hours from now to the gate-in cut-off (overrides the default ETD − 36 h). */
  cyCutoffIn?: number;
  exception?: ExceptionKind;
  realisationStage?: "awaiting_certificate" | "complete";
  incentive?: Incentive["status"];
  notes?: string;
  salesOrder?: number;
  /** Buyer country when the party isn't one of the demo parties (refreshing a new shipment's documents). */
  country?: string;
}

const SPECS: Spec[] = [
  { n: 1, ref: "EXP-0418", party: "rhein-chemie", pol: "INNSA", pod: "DEHAM", incoterm: "CIF", place: "Hamburg", pay: "lc_sight", currency: "EUR", etd: -9, transit: 24, progress: "sailed", lines: [["acetate", 80, "1.42"], ["dye", 240, "8.95"]], owner: "demo_ops", forwarder: "elbe-forwarding", cha: "mundra-cha", vessel: ["Northern Lark", "0471W", "9784512"], salesOrder: 2, incentive: "eligible" },
  { n: 2, ref: "EXP-0431", party: "rhein-chemie", pol: "INNSA", pod: "DEHAM", incoterm: "CIF", place: "Hamburg", pay: "lc_sight", currency: "EUR", etd: 11, transit: 24, progress: "booked", lines: [["dye", 160, "8.95"]], owner: "demo_ops", forwarder: "elbe-forwarding", cha: "mundra-cha", vessel: ["Baltic Meridian", "0476W", "9812044"], salesOrder: 2 },
  { n: 3, ref: "EXP-0402", party: "al-noor", pol: "INMUN", pod: "AEJEA", incoterm: "CFR", place: "Jebel Ali", pay: "cad", currency: "USD", etd: -8, transit: 5, progress: "arrived", lines: [["rice", 960, "1.18"], ["cumin", 400, "3.40"]], owner: "demo_ops2", forwarder: "gulf-cargo", cha: "mundra-cha", vessel: ["Gulf Sentinel", "112E", "9655120"], incentive: "eligible" },
  { n: 4, ref: "EXP-0377", party: "busan-textile", pol: "INNSA", pod: "KRPUS", incoterm: "FOB", place: "Nhava Sheva", pay: "lc_usance", days: 60, currency: "USD", etd: -70, transit: 19, progress: "complete", lines: [["yarn", 520, "3.05"]], owner: "demo_ops", cha: "mundra-cha", vessel: ["Han River Star", "028E", "9723301"], status: { to: "closed" }, realisationStage: "complete", incentive: "received" },
  { n: 5, ref: "EXP-0427", party: "savannah", pol: "INMUN", pod: "USSAV", incoterm: "FOB", place: "Mundra", pay: "open_account", days: 45, currency: "USD", etd: 6, transit: 31, progress: "cargo_ready", lines: [["castings", 18, "86.50"], ["flanges", 10, "41.20"]], owner: "demo_ops2", cha: "mundra-cha", vessel: ["Atlantic Harmony", "035W", "9801177"] },
  { n: 6, ref: "EXP-0409", party: "veldhuis", pol: "INNSA", pod: "NLRTM", incoterm: "FCA", place: "Nhava Sheva", pay: "dp", currency: "EUR", etd: 1, transit: 22, progress: "gated_in", lines: [["api", 160, "6.80"]], owner: "demo_ops", forwarder: "elbe-forwarding", cha: "mundra-cha", vessel: ["Scheldt Express", "0212W", "9741630"] },
  { n: 7, ref: "EXP-0391", party: "busan-textile", pol: "INNSA", pod: "KRPUS", incoterm: "CIF", place: "Busan", pay: "lc_sight", currency: "USD", etd: -12, transit: 19, progress: "sailed", lines: [["yarn", 600, "3.10"], ["fabric", 120, "0.92"]], owner: "demo_ops2", cha: "mundra-cha", vessel: ["Han River Star", "031E", "9723301"], etaSlipHours: 60, exception: "transshipment_delay", incentive: "eligible" },
  { n: 8, ref: "EXP-0415", party: "al-noor", pol: "INMUN", pod: "AEJEA", incoterm: "CFR", place: "Jebel Ali", pay: "advance", currency: "USD", etd: 5, transit: 5, progress: "planning", lines: [["rice", 1080, "1.16"]], owner: "demo_ops2", forwarder: "gulf-cargo", cha: "mundra-cha" },
  { n: 9, ref: "EXP-0421", party: "rhein-chemie", pol: "INNSA", pod: "DEHAM", incoterm: "CIF", place: "Hamburg", pay: "lc_sight", currency: "EUR", etd: 34, transit: 24, progress: "draft", lines: [], owner: "demo_ops", notes: "Waiting for the buyer's revised PO before adding cargo." },
  { n: 10, ref: "EXP-0433", party: "sao-paulo", pol: "INNSA", pod: "BRSSZ", incoterm: "CFR", place: "Santos", pay: "cad", currency: "USD", etd: 6, transit: 33, progress: "cargo_ready", lines: [["pepper", 380, "6.40"], ["cumin", 200, "3.35"]], owner: "demo_ops", cha: "mundra-cha", vessel: ["Cape Verde Trader", "418W", "9690011"], blocking: 2 },
  { n: 11, ref: "EXP-0396", party: "nairobi", pol: "INMUN", pod: "KEMBA", incoterm: "CFR", place: "Mombasa", pay: "advance", currency: "USD", etd: -46, transit: 14, progress: "paid", lines: [["rice", 1200, "1.12"]], owner: "demo_ops2", cha: "mundra-cha", vessel: ["Kilindini Pride", "077S", "9701452"], realisationStage: "awaiting_certificate", incentive: "claimed" },
  { n: 12, ref: "EXP-0388", party: "hanoi", pol: "INMAA", pod: "VNSGN", incoterm: "CIF", place: "Ho Chi Minh City", pay: "da", days: 30, currency: "USD", etd: -48, transit: 9, progress: "delivered", lines: [["yarn", 440, "3.02"]], owner: "demo_ops", cha: "mundra-cha", vessel: ["Mekong Dawn", "205E", "9688420"], overdueDays: 9, incentive: "eligible" },
  { n: 13, ref: "EXP-0412", party: "lyon", mode: "air", fcl: false, pol: "INBOM", pod: "FRLYS", incoterm: "CPT", place: "Lyon", pay: "open_account", days: 30, currency: "EUR", etd: -3, transit: 1, progress: "arrived", lines: [["dye", 40, "11.20"]], owner: "demo_ops", forwarder: "elbe-forwarding", cha: "mundra-cha" },
  { n: 14, ref: "EXP-0425", party: "milano", pol: "INNSA", pod: "ITGOA", incoterm: "CIP", place: "Milan", pay: "dp", currency: "EUR", etd: 3, transit: 20, progress: "cargo_ready", lines: [["fabric", 300, "0.95"], ["yarn", 180, "3.15"]], owner: "demo_ops2", forwarder: "elbe-forwarding", cha: "mundra-cha", vessel: ["Ligurian Spirit", "0318W", "9765513"], cyCutoffIn: 14 },
  { n: 15, ref: "EXP-0380", party: "manchester", pol: "INMUN", pod: "GBFXT", incoterm: "FOB", place: "Mundra", pay: "open_account", days: 60, currency: "GBP", etd: 15, transit: 26, progress: "planning", lines: [["flanges", 14, "39.80"]], owner: "demo_ops", cha: "mundra-cha", status: { to: "on_hold", reason: "Buyer asked to hold until their warehouse move on the 20th." } },
  { n: 16, ref: "EXP-0370", party: "cdmx", pol: "INNSA", pod: "MXZLO", incoterm: "CFR", place: "Manzanillo", pay: "advance", currency: "USD", etd: 20, transit: 38, progress: "planning", lines: [["solvent", 16, "1.65"]], owner: "demo_ops2", status: { to: "cancelled", reason: "Buyer cancelled the order after a regulatory change on solvent imports." } },
  { n: 17, ref: "EXP-0366", party: "durban", pol: "INNSA", pod: "ZADUR", incoterm: "CFR", place: "Durban", pay: "advance", currency: "USD", etd: -92, transit: 21, progress: "complete", lines: [["pepper", 300, "6.10"]], owner: "demo_ops", cha: "mundra-cha", vessel: ["Agulhas Current", "062S", "9711809"], realisationStage: "complete", incentive: "received" },
  { n: 18, ref: "IMP-0052", party: "ningbo", dir: "import", pol: "CNNGB", pod: "INNSA", incoterm: "FOB", place: "Ningbo", pay: "lc_usance", days: 90, currency: "USD", etd: -10, transit: 18, progress: "sailed", lines: [["bottles", 220, "0.048"]], owner: "demo_purchasing", forwarder: "gulf-cargo", cha: "mundra-cha", vessel: ["East China Pearl", "1102S", "9792233"] },
  { n: 19, ref: "IMP-0049", party: "krakow", dir: "import", pol: "PLGDN", pod: "INNSA", incoterm: "CFR", place: "Nhava Sheva", pay: "advance", currency: "EUR", etd: -30, transit: 27, progress: "arrived", lines: [["solvent", 20, "1.38"]], owner: "demo_purchasing", cha: "mundra-cha", vessel: ["Vistula Bay", "0904E", "9677045"] },
  { n: 20, ref: "EXP-0436", party: "valencia", fcl: false, pol: "INMUN", pod: "ESVLC", incoterm: "DAP", place: "Castellón", pay: "dp", currency: "EUR", etd: 24, transit: 23, progress: "planning", lines: [["sensors", 30, "42.00"]], owner: "demo_ops", cha: "mundra-cha" },
  { n: 21, ref: "EXP-0429", party: "osaka", pol: "INMAA", pod: "EGALY", incoterm: "FOB", place: "Chennai", pay: "lc_sight", currency: "JPY", etd: 9, transit: 16, progress: "booked", lines: [["castings", 12, "13200"]], owner: "demo_ops2", cha: "mundra-cha", vessel: ["Seto Harmony", "044E", "9730018"] },
];

/* ---------------- builders ---------------- */

interface Built {
  record: ShipmentRecord;
  related: Partial<{ [K in keyof RelatedState]: RelatedState[K] }>;
}

function lineOf(spec: Spec, sid: string, i: number, [key, pkgs, price]: [string, number, string]): ShipmentLine {
  const p = P[key];
  const qty = dec.mul(p.per[0], pkgs);
  return {
    id: uid(`line:${spec.n}:${i}`),
    shipment_id: sid,
    line_no: i + 1,
    product_id: uid(`product:${key}`),
    sales_order_line_id: spec.salesOrder ? sid.replace("sh", "sl") : null,
    description: p.description,
    hs_code: p.hs,
    origin_country: spec.dir === "import" ? PARTIES[spec.party].country : "IN",
    quantity: qty,
    quantity_unit: p.unit,
    packages_count: pkgs,
    package_type: p.package,
    net_weight: dec.round(dec.mul(p.per[1], pkgs), 3),
    gross_weight: dec.round(dec.mul(p.per[2], pkgs), 3),
    weight_unit: "KGM",
    volume: dec.round(dec.mul(p.per[3], pkgs), 3),
    volume_unit: "MTQ",
    value_amount: dec.roundMoney(dec.mul(qty, price), spec.currency),
    value_currency: spec.currency,
    marks_and_numbers: `${spec.ref}/${i + 1} · 1-${pkgs} · MADE IN ${spec.dir === "import" ? PARTIES[spec.party].country : "INDIA"}`,
    tax_rate_pct: (spec.n + i) % 3 === 0 ? "18.0000" : (spec.n + i) % 3 === 1 ? "0.0000" : null,
  };
}

const at = (etdDays: number, offsetHours: number) => iso(etdDays * DAY + offsetHours * HOUR);

function milestonesOf(spec: Spec, id: string, dg: boolean): Milestone[] {
  const out: Milestone[] = [];
  const exp = spec.dir !== "import";
  const air = spec.mode === "air";
  const add = (code: MilestoneCode, plannedH: number, doneAt: Progress | null, location: string | null = null, source: Milestone["source"] = "manual") => {
    const planned = at(spec.etd, plannedH);
    const done = doneAt !== null && reached(spec.progress, doneAt) && Date.parse(planned) <= Date.now() + 5 * MIN;
    out.push({ id: uid(`ms:${spec.n}:${code}`), shipment_id: id, code, label: MILESTONE_LABELS[code], planned_at: planned, actual_at: done ? planned : null, location, note: null, source: done ? source : "manual", revisions: [] });
  };
  if (spec.progress === "draft") return out;
  const pol = PORTS[spec.pol]?.name ?? spec.pol;
  const pod = PORTS[spec.pod]?.name ?? spec.pod;
  add("CARGO_READY", -6 * 24, "cargo_ready", exp ? "Meridian Exports, Bhiwandi warehouse" : null);
  if (!air) {
    add("EMPTY_PICKUP", -5 * 24 - 6, "cargo_ready", `${pol} CFS`);
    add("STUFFED", -5 * 24, "cargo_ready");
    if (exp) add("SI_SUBMITTED", -4 * 24, "cargo_ready");
    if (exp) add("VGM_SUBMITTED", -60, "gated_in");
    if (dg) add("DG_SUBMITTED", -80, "gated_in");
  }
  if (exp) add("DOCS_SUBMITTED", -74, "cargo_ready");
  add("GATE_IN", -40, "gated_in", pol, air ? "manual" : "carrier_api");
  if (exp) add("CUSTOMS_CLEARED", -30, "sailed", pol);
  add("LOADED", -6, "sailed", pol, "carrier_api");
  add("SAILED", 0, "sailed", pol, "carrier_api");
  if (spec.exception === "transshipment_delay") add("TRANSHIPMENT", 8 * 24, "sailed", "Colombo", "carrier_api");
  add("ARRIVED", spec.transit * 24, "arrived", pod, "carrier_api");
  if (!air) add("DISCHARGED", spec.transit * 24 + 10, "arrived", pod, "carrier_api");
  if (!exp) add("IMPORT_CLEARED", spec.transit * 24 + 52, "delivered", pod);
  add("DELIVERED", spec.transit * 24 + 3 * 24, "delivered", exp ? `${PARTIES[spec.party].name.split(" ")[0]} warehouse` : "Meridian Exports, Bhiwandi warehouse");
  if (exp && (spec.pay === "lc_sight" || spec.pay === "lc_usance" || spec.pay === "cad" || spec.pay === "dp" || spec.pay === "da")) add("DOCS_TO_BANK", 3 * 24, "sailed");
  if (spec.etaSlipHours) {
    const arrived = out.find((m) => m.code === "ARRIVED")!;
    const first = arrived.planned_at!;
    const mid = new Date(Date.parse(first) + (spec.etaSlipHours / 3) * HOUR).toISOString();
    const last = new Date(Date.parse(first) + spec.etaSlipHours * HOUR).toISOString();
    arrived.planned_at = last;
    arrived.revisions = [
      { id: uid(`rev:${spec.n}:1`), revised_at: iso(-4 * DAY), planned_before: first, planned_after: mid, actual_before: null, actual_after: null, remark: "Feeder from Colombo waiting for a berth", source: "carrier_api", actor_id: null, actor_type: "system" },
      { id: uid(`rev:${spec.n}:2`), revised_at: iso(-20 * HOUR), planned_before: mid, planned_after: last, remark: "Transhipment connection missed; next feeder confirmed", source: "email", actor_id: null, actor_type: "ai", actual_before: null, actual_after: null },
    ];
  }
  return out;
}

function bookingOf(spec: Spec, id: string, dg: boolean): Booking[] {
  if (!reached(spec.progress, "booked") || spec.mode === "air") return [];
  const [vessel, voyage, imo] = spec.vessel ?? ["Oceanic Meridian 1", "001W", "9700001"];
  const cy = spec.cyCutoffIn !== undefined ? iso(spec.cyCutoffIn * HOUR) : at(spec.etd, -36);
  return [
    {
      id: uid(`bkg:${spec.n}`),
      shipment_id: id,
      booking_number: `OMCL${String(7_100_000 + spec.n * 3137).slice(0, 7)}`,
      booking_request_ref: `BR-${spec.ref}`,
      carrier_id: partyId("oceanic-line"),
      forwarder_id: spec.forwarder ? partyId(spec.forwarder) : null,
      status: "confirmed",
      is_current: true,
      vessel_name: vessel,
      voyage_no: voyage,
      vessel_imo: imo,
      service_code: "IEX",
      service_contract_ref: "SC-2026-MER-114",
      etd: at(spec.etd, 0),
      eta: at(spec.etd, spec.transit * 24),
      si_cutoff: at(spec.etd, -4 * 24 - 6),
      vgm_cutoff: at(spec.etd, -60),
      cy_cutoff: cy,
      doc_cutoff: at(spec.etd, -72),
      dg_cutoff: dg ? at(spec.etd, -84) : null,
      empty_pickup_depot: `${PORTS[spec.pol]?.name ?? spec.pol} CFS`,
      free_days_origin: 5,
      free_days_destination: 7,
      confirmed_at: at(spec.etd, -14 * 24),
      created_at: at(spec.etd, -16 * 24),
      cancelled_at: null,
      cancel_reason: null,
      rollovers: [],
    },
  ];
}

function containersOf(spec: Spec, id: string, lines: ShipmentLine[], booking: Booking | undefined): Container[] {
  if (!reached(spec.progress, "cargo_ready") || spec.mode === "air" || !lines.length) return [];
  const gross = dec.sum(lines.map((l) => l.gross_weight ?? "0"));
  const count = dec.gt(gross, "40000") ? 2 : 1;
  const per = dec.round(dec.div(gross, count, 3), 3);
  return Array.from({ length: count }, (_, i) => {
    const tare = "2200";
    const vgm = reached(spec.progress, "gated_in") ? dec.add(per, tare) : null;
    return {
      id: uid(`ctr:${spec.n}:${i}`),
      shipment_id: id,
      booking_id: booking?.id ?? null,
      container_number: containerNo("OML", 480_000 + spec.n * 17 + i),
      size_type: count === 1 && dec.lt(gross, "15000") ? "22G1" : "45G1",
      seal_numbers: [`ML${String(9_900_000 + spec.n * 31 + i)}`],
      tare_weight: tare,
      cargo_weight: per,
      weight_unit: "KGM",
      vgm_weight: vgm,
      vgm_method: vgm ? "method_2" : null,
      vgm_submitted_at: vgm ? at(spec.etd, -62) : null,
      is_reefer: false,
      reefer_temp_c: null,
      vgm_declaration: null,
      contents: lines.map((l, j) => ({
        id: uid(`cc:${spec.n}:${i}:${j}`),
        container_id: uid(`ctr:${spec.n}:${i}`),
        shipment_line_id: l.id,
        packages_count: Math.ceil((l.packages_count ?? 0) / count),
        net_weight: l.net_weight ? dec.round(dec.div(l.net_weight, count, 3), 3) : null,
        gross_weight: l.gross_weight ? dec.round(dec.div(l.gross_weight, count, 3), 3) : null,
        volume: l.volume ? dec.round(dec.div(l.volume, count, 3), 3) : null,
        weight_unit: "KGM",
        volume_unit: "MTQ",
      })),
    };
  });
}

interface DocSpec {
  code: string;
  provider: DocumentProvider;
  stage: RequirementStage;
  level?: "mandatory" | "conditional";
  blocks?: boolean;
  /** Progress at which it's received / approved. */
  received: Progress;
  approved: Progress;
  lead?: number;
  source: string;
}

function docSpecs(spec: Spec, dg: boolean, food: boolean): DocSpec[] {
  const exp = spec.dir !== "import";
  const air = spec.mode === "air";
  const lc = spec.pay === "lc_sight" || spec.pay === "lc_usance";
  if (!exp) {
    return [
      { code: "SUPPLIER_INVOICE", provider: "supplier", stage: "booking", received: "booked", approved: "cargo_ready", source: "Import starter pack" },
      { code: "PL", provider: "supplier", stage: "booking", received: "booked", approved: "cargo_ready", source: "Import starter pack" },
      { code: "BL", provider: "carrier", stage: "at_sea", received: "sailed", approved: "arrived", source: "Import starter pack" },
      { code: "COO", provider: "supplier", stage: "at_sea", received: "sailed", approved: "arrived", source: "Import starter pack" },
      { code: "BOE", provider: "broker", stage: "arrived", received: "arrived", approved: "delivered", source: "India pack · imports" },
      ...(dg ? [{ code: "MSDS", provider: "supplier" as const, stage: "booking" as const, received: "booked" as Progress, approved: "cargo_ready" as Progress, source: "DG goods" }] : []),
    ];
  }
  const out: DocSpec[] = [
    { code: "CI", provider: "us", stage: "docs", blocks: true, received: "booked", approved: "cargo_ready", source: "Export starter pack" },
    { code: "PL", provider: "us", stage: "docs", blocks: true, received: "booked", approved: "cargo_ready", source: "Export starter pack" },
    { code: "SB", provider: "broker", stage: "at_sea", blocks: false, received: "gated_in", approved: "sailed", source: "India pack · exports" },
  ];
  if (!air) {
    out.push({ code: "BKG", provider: "carrier", stage: "booking", received: "booked", approved: "booked", source: "Export starter pack" });
    out.push({ code: "SI", provider: "us", stage: "docs", received: "cargo_ready", approved: "cargo_ready", source: "Export starter pack" });
    out.push({ code: "VGM", provider: "us", stage: "docs", received: "gated_in", approved: "gated_in", source: "SOLAS VGM" });
    out.push({ code: "BL", provider: "carrier", stage: "at_sea", received: "sailed", approved: "sailed", source: "Export starter pack" });
  } else {
    out.push({ code: "AWB", provider: "forwarder", stage: "at_sea", received: "sailed", approved: "sailed", source: "Export starter pack" });
  }
  out.push({ code: "COO", provider: "authority", stage: "docs", level: lc ? "mandatory" : "conditional", received: "cargo_ready", approved: "gated_in", lead: 3, source: lc ? "Letter of credit 46A" : "Buyer's document rules" });
  if (spec.incoterm === "CIF" || spec.incoterm === "CIP") out.push({ code: "INS", provider: "insurer", stage: "docs", received: "cargo_ready", approved: "gated_in", source: `Incoterm ${spec.incoterm}` });
  if (dg) {
    out.push({ code: "DGD", provider: "us", stage: "docs", blocks: true, received: "cargo_ready", approved: "cargo_ready", source: "IMDG Code" });
    out.push({ code: "MSDS", provider: "us", stage: "booking", received: "booked", approved: "booked", source: "IMDG Code" });
  }
  if (food) out.push({ code: "PHYTO", provider: "authority", stage: "docs", blocks: true, received: "cargo_ready", approved: "gated_in", lead: 4, source: `${spec.country ?? PARTIES[spec.party]?.country ?? "Buyer"} import rules` });
  if (P[spec.lines[0]?.[0]]?.category === "pharma") out.push({ code: "COA", provider: "us", stage: "docs", received: "cargo_ready", approved: "cargo_ready", source: "Buyer's document rules" });
  if (lc || spec.pay === "cad" || spec.pay === "dp" || spec.pay === "da") out.push({ code: "LC_COVER", provider: "us", stage: "payment", received: "sailed", approved: "sailed", source: lc ? "Letter of credit" : "Collection through bank" });
  return out;
}

// BEGIN BM-117 destination requirements (references, registrations, statements)
/** Demo destination rows for a shipment going to `country` (the rule packs would compute these on the server). */
export function destinationRequirementsFor(country: string | null | undefined, dueAt: string): RequiredDocument[] {
  const base = (over: Partial<RequiredDocument> & Pick<RequiredDocument, "document_type_code" | "name" | "requirement_kind" | "provider">): RequiredDocument => ({
    level: "mandatory",
    needed_by_stage: "docs",
    blocks_customs: false,
    status: "missing",
    status_label: "Missing",
    current_document_id: null,
    lead_time_days: null,
    due_at: dueAt,
    overdue: false,
    owner_user_id: null,
    sources: [],
    reasons: [],
    notes: [],
    note: null,
    depends_on: [],
    buyer_instructions: null,
    added_manually: false,
    waived_at: null,
    waived_by: null,
    waived_reason: null,
    statement_documents: [],
    holds_shipment: false,
    ...over,
  });
  switch (country) {
    case "EG":
      return [
        base({ document_type_code: "REF_ACID", name: "Advance Cargo Information (ACID) number", requirement_kind: "reference", provider: "buyer", reference_label: "ACID number", reference_pattern: "^\\d{19}$", blocks_stage: "docs", holds_shipment: true, sources: ["Egypt import rules (ACI)"], fact_status: "to_verify", fact_verify: "Egypt's ACI scheme applies to this goods category." }),
      ];
    case "US":
      return [
        base({ document_type_code: "REF_ISF", name: "ISF filing number", requirement_kind: "reference", provider: "broker", reference_label: "ISF number", reference_pattern: "^[A-Z0-9]{8,14}$", blocks_stage: "docs", holds_shipment: true, sources: ["US CBP (10+2)"] }),
        base({ document_type_code: "STMT_ISPM15", name: "ISPM 15 wood packaging mark", requirement_kind: "statement", provider: "us", statement_text: "All wood packaging used in this shipment is treated and marked according to ISPM 15.", sources: ["ISPM 15"], fact_status: "verified" }),
      ];
    case "AE":
      return [base({ document_type_code: "REG_IMPORT_LICENCE", name: "Importer licence", requirement_kind: "registration", provider: "buyer", registration_type: "importer_licence", sources: ["UAE import rules"], fact_status: "to_verify", fact_verify: "Confirm the buyer's licence category covers this commodity." })];
    case "DE":
    case "NL":
      return [base({ document_type_code: "REG_CBAM", name: "CBAM authorised declarant", requirement_kind: "registration", provider: "buyer", registration_type: "cbam_declarant", status: "approved", status_label: "Approved", sources: ["EU CBAM"], fact_status: "to_verify", fact_verify: "CBAM covers iron and steel, aluminium, cement, fertilisers, hydrogen and electricity. Confirm these goods are in scope." })];
    default:
      return [];
  }
}
// END BM-117

function requirementsOf(spec: Spec, id: string, dg: boolean, food: boolean): { reqs: RequiredDocument[]; docs: ShipmentDocument[] } {
  if (spec.progress === "draft") return { reqs: [], docs: [] };
  const reqs: RequiredDocument[] = [];
  const docs: ShipmentDocument[] = [];
  for (const d of docSpecs(spec, dg, food)) {
    let status: RequiredDocument["status"] = reached(spec.progress, d.approved) ? "approved" : reached(spec.progress, d.received) ? "received" : "missing";
    // A blocking mismatch keeps the commercial invoice and packing list in review.
    if (spec.blocking && (d.code === "CI" || d.code === "PL") && status !== "missing") status = "in_review";
    const due = d.stage === "docs" || d.stage === "customs" ? at(spec.etd, -72) : d.stage === "booking" ? at(spec.etd, -10 * 24) : d.stage === "at_sea" ? at(spec.etd, 2 * 24) : at(spec.etd, 6 * 24);
    const docId = status === "missing" ? null : uid(`doc:${spec.n}:${d.code}`);
    reqs.push({
      document_type_code: d.code,
      name: DOCUMENT_TYPES[d.code] ?? d.code,
      level: d.level ?? "mandatory",
      needed_by_stage: d.stage,
      provider: d.provider,
      blocks_customs: d.blocks ?? false,
      status,
      status_label: { missing: "Missing", received: "Received", in_review: "In review", approved: "Approved", waived: "Waived" }[status],
      current_document_id: docId,
      lead_time_days: d.lead ?? null,
      due_at: due,
      overdue: status === "missing" && Date.parse(due) < Date.now(),
      owner_user_id: d.provider === "us" ? member(spec.owner) : null,
      sources: [d.source],
      reasons: [{ source: d.source }],
      notes: [],
      note: null,
      depends_on: [],
      buyer_instructions: null,
      added_manually: false,
      waived_at: null,
      waived_by: null,
      waived_reason: null,
      requirement_kind: "document",
      statement_documents: [],
      holds_shipment: false,
    });
    if (docId) {
      const issued = d.code === "BL" || d.code === "AWB" ? at(spec.etd, 6) : at(spec.etd, -5 * 24);
      docs.push({
        signed: false,
        id: docId,
        lineage_id: uid(`lineage:${spec.n}:${d.code}`),
        shipment_id: id,
        sales_order_id: null,
        purchase_order_id: null,
        document_type_code: d.code,
        doc_number: d.code === "CI" ? `MER/${spec.ref.slice(4)}/26` : d.code === "BL" ? `OMCL${spec.n}${spec.ref.slice(4)}` : null,
        status: status === "approved" ? "approved" : status === "in_review" ? "discrepancy" : "in_review",
        source: d.provider === "us" ? "generated" : "received",
        original_filename: `${d.code}-${spec.ref}.pdf`,
        mime_type: "application/pdf",
        size_bytes: 84_000 + spec.n * 911 + d.code.length * 1000,
        sha256: uid(`sha:${spec.n}:${d.code}`).replace(/-/g, "").padEnd(64, "0").slice(0, 64),
        page_count: d.code === "CI" || d.code === "PL" ? 2 : 1,
        has_text_layer: true,
        is_current: true,
        issued_on: issued.slice(0, 10),
        issuer_name: d.provider === "us" ? "Meridian Exports" : null,
        issuer_party_id: null,
        received_at: d.provider === "us" ? null : issued,
        received_via_message_id: null,
        render_status: "ready",
        render_error: null,
        rendered_at: issued,
        supersedes_id: null,
        locked_at: status === "approved" ? issued : null,
        locked_by: null,
        revision_reason: null,
        quotation_id: null,
        row_version: 1,
        version: 1,
        created_at: issued,
        created_by: d.provider === "us" ? member(spec.owner) : null,
        updated_at: issued,
        archived_at: null,
      });
    }
  }
  // BM-117: the destination's references, registrations and statements sit beside the documents.
  if (spec.dir !== "import") reqs.push(...destinationRequirementsFor(PORTS[spec.pod]?.country ?? spec.pod.slice(0, 2), at(spec.etd, -72)));
  return { reqs, docs };
}

function money(spec: Spec, id: string, value: string): { invoices: Invoice[]; realisations: Realisation[]; incentives: Incentive[] } {
  const exp = spec.dir !== "import";
  if (!exp || !reached(spec.progress, "sailed")) return { invoices: [], realisations: [], incentives: [] };
  const issue = day(spec.etd * DAY);
  const termDays = spec.days ?? (spec.pay === "advance" ? 0 : 21);
  const due = day((spec.etd + termDays) * DAY);
  const paid = reached(spec.progress, "paid");
  const partly = !paid && reached(spec.progress, "delivered") && !spec.overdueDays;
  const settled = paid ? value : partly ? dec.roundMoney(dec.mul(value, "0.3"), spec.currency) : "0";
  const overdue = spec.overdueDays ?? 0;
  const invoice: Invoice = {
    id: uid(`inv:${spec.n}`),
    ref: `INV-26-${String(300 + spec.n).padStart(4, "0")}`,
    kind: "commercial",
    shipment_id: id,
    sales_order_id: spec.salesOrder ? sid("so", spec.salesOrder) : null,
    customer_id: partyId(spec.party),
    customer_name: PARTIES[spec.party].name,
    currency: spec.currency,
    total_amount: value,
    settled_amount: settled,
    outstanding_amount: dec.sub(value, settled),
    amounts_visible: true,
    status: paid ? "paid" : dec.gt(settled, "0") ? "partially_paid" : "open",
    status_label: paid ? "Paid" : dec.gt(settled, "0") ? "Partly paid" : "Open",
    issue_date: issue,
    due_date: overdue ? day(-overdue * DAY) : due,
    days_overdue: overdue,
    bucket: overdue ? "1_30" : "current",
    bucket_label: overdue ? "1–30 days" : "Not due",
    payment_terms_days: termDays,
    pi_number: null,
    buyer_reference: `PO-${PARTIES[spec.party].country}-${4400 + spec.n}`,
    settled_on: paid ? day((spec.etd + termDays) * DAY) : null,
    trade_direction: "export",
    created_at: at(spec.etd, 2),
    finalized_at: at(spec.etd, 3),
    version: 2,
  };
  const realisations: Realisation[] = [];
  if (paid && spec.realisationStage) {
    const complete = spec.realisationStage === "complete";
    realisations.push({
      id: uid(`rls:${spec.n}`),
      shipment_id: id,
      invoice_id: invoice.id,
      invoice_ref: invoice.ref,
      payment_id: uid(`pay:${spec.n}`),
      amount: value,
      currency: spec.currency,
      amounts_visible: true,
      pack_code: "IN",
      scheme: "FEMA export proceeds",
      realised_on: invoice.settled_on ?? issue,
      deadline: day((spec.etd + 270) * DAY),
      deadline_passed: false,
      declaration_ref: `SB ${7_300_000 + spec.n * 17}`,
      declaration_date: day((spec.etd - 1) * DAY),
      customs_declaration_id: uid(`sb:${spec.n}`),
      current_stage: complete ? "certificate" : "remittance",
      current_stage_label: complete ? "e-BRC issued" : "Waiting for the e-BRC",
      next_stage: complete ? null : "certificate",
      stages: [
        { code: "remittance", name: "Inward remittance (FIRA)", done: true, occurred_on: invoice.settled_on, recorded_by: "payment", reference: `IRM${9_100_000 + spec.n}`, reference_label: "IRM number" },
        { code: "certificate", name: "e-BRC", done: complete, occurred_on: complete ? day((spec.etd + termDays + 12) * DAY) : null, recorded_by: "person", reference: complete ? `EBRC2026${700_000 + spec.n}` : null, reference_label: "e-BRC number" },
      ],
      filing_name: "e-BRC",
      filing_draft: null,
      status: complete ? "complete" : "open",
      status_label: complete ? "Complete" : "Open",
      version: 1,
    });
  }
  const incentives: Incentive[] = [];
  if (spec.incentive) {
    const expected = dec.roundMoney(dec.mul(value, "0.009"), spec.currency);
    const received = spec.incentive === "received";
    incentives.push({
      id: uid(`inc:${spec.n}`),
      shipment_id: id,
      invoice_id: invoice.id,
      customs_declaration_id: uid(`sb:${spec.n}`),
      programme_code: "RODTEP",
      programme_name: "RoDTEP",
      programme_kind: "incentive",
      pack_code: "IN",
      status: spec.incentive,
      status_label: { eligible: "Eligible", blocked: "Blocked", claimed: "Claimed", sanctioned: "Sanctioned", received: "Received", rejected: "Rejected", expired: "Expired" }[spec.incentive],
      expected_amount: expected,
      claimed_amount: spec.incentive === "eligible" ? null : expected,
      received_amount: received ? expected : null,
      currency: spec.currency,
      amounts_visible: true,
      claim_deadline: day((spec.etd + 365) * DAY),
      declaration_ref: `SB ${7_300_000 + spec.n * 17}`,
      declaration_date: day((spec.etd - 1) * DAY),
      declaration_data: {},
      declaration_fields: [],
      blockers: [],
      broker_party_id: partyId("mundra-cha"),
      scrip_ref: received ? `RODTEP/26/${50_000 + spec.n}` : null,
      notes: null,
      amendment_approval_id: null,
      created_at: at(spec.etd, 24),
      version: 1,
    });
  }
  return { invoices: [invoice], realisations, incentives };
}

function declarationsOf(spec: Spec, id: string, value: string): CustomsDeclaration[] {
  const exp = spec.dir !== "import";
  const filedAt: Progress = exp ? "gated_in" : "arrived";
  if (!reached(spec.progress, filedAt)) return [];
  const cleared = exp ? reached(spec.progress, "sailed") : reached(spec.progress, "delivered");
  const rate = spec.currency === "EUR" ? "90.12" : spec.currency === "GBP" ? "106.40" : spec.currency === "JPY" ? "0.5640" : "83.33";
  return [
    {
      id: uid(`sb:${spec.n}`),
      shipment_id: id,
      shipment_ref: spec.ref,
      country: "IN",
      trade_direction: exp ? "export" : "import",
      type_code: exp ? "IN_SB" : "IN_BOE",
      type_name: exp ? "Shipping bill" : "Bill of entry",
      number: String((exp ? 7_300_000 : 4_100_000) + spec.n * 17),
      declaration_date: day((spec.etd - (exp ? 2 : -spec.transit)) * DAY),
      customs_office: exp ? `${PORTS[spec.pol]?.name ?? spec.pol} Customs` : `${PORTS[spec.pod]?.name ?? spec.pod} Customs`,
      status: cleared ? "cleared" : "filed",
      status_since: at(spec.etd, exp ? -30 : spec.transit * 24 + 30),
      cleared_on: cleared ? day((spec.etd - (exp ? 1 : -spec.transit - 2)) * DAY) : null,
      exited_on: null,
      exit_ref: null,
      currency: spec.currency,
      value,
      value_basis: exp ? "FOB" : "CIF",
      exchange_rate: rate,
      base_currency: "INR",
      base_value: dec.roundMoney(dec.mul(value, rate), "INR"),
      cancel_reason: null,
      data: {},
      facts: {},
      events: [],
      lines: [],
      warnings: [],
      notes: null,
      created_at: at(spec.etd, -48),
      updated_at: at(spec.etd, -30),
      version: cleared ? 3 : 2,
    },
  ];
}

function customsJobOf(spec: Spec, id: string, decl: CustomsDeclaration[]): CustomsJob | null {
  if (!spec.cha || !reached(spec.progress, "cargo_ready")) return null;
  return {
    id: uid(`cj:${spec.n}`),
    shipment_id: id,
    exists: true,
    broker_id: partyId(spec.cha),
    broker_name: PARTIES[spec.cha].name,
    broker_job_ref: `KCA/${spec.ref.slice(4)}/26`,
    charges: [{ description: "Customs clearance and documentation", amount: "8500.00", currency: "INR", tax_amount: "1530.00", invoice_ref: `KCA-INV-${spec.n}` }],
    charge_totals: [{ amount: "8500.00", currency: "INR", tax_amount: "1530.00" }],
    costs_visible: true,
    checklist_status: reached(spec.progress, "gated_in") ? "approved" : "pending",
    checklists: [],
    declarations: decl.map((d) => ({ id: d.id, number: d.number, type_code: d.type_code, type_name: d.type_name ?? "", status: d.status, declaration_date: d.declaration_date, cleared_on: d.cleared_on, exited_on: d.exited_on })),
    documents_sent: [],
    notes: null,
    created_at: at(spec.etd, -6 * 24),
    updated_at: at(spec.etd, -30),
    version: 2,
  };
}

function tasksOf(spec: Spec, id: string): Task[] {
  if (spec.status?.to === "cancelled" || spec.progress === "complete") return [];
  const mk = (i: number, title: string, dueH: number, status: Task["status"], who: DemoSubject, source: Task["source"] = "manual", priority: Task["priority"] = "normal", checklist: string[] = []): Task => {
    const tid = uid(`task:${spec.n}:${i}`);
    return {
      id: tid,
      subject_type: "shipment",
      subject_id: id,
      subject: { id, type: "shipment", label: spec.ref, type_label: "Shipment" },
      about_type: null,
      about_id: null,
      title,
      detail: null,
      status,
      status_label: { open: "Open", in_progress: "In progress", waiting_external: "Waiting on someone outside", blocked: "Blocked", done: "Done", cancelled: "Cancelled" }[status],
      priority,
      source,
      assignee_type: "human",
      assignee_user_id: member(who),
      due_at: iso(dueH * HOUR),
      remind_at: null,
      overdue: status !== "done" && dueH < 0,
      completed_at: status === "done" ? iso((dueH - 2) * HOUR) : null,
      checklist: checklist.map((label, j) => ({ id: uid(`chk:${spec.n}:${i}:${j}`), label, position: j, done: status === "done" || j === 0, done_at: status === "done" || j === 0 ? iso(-2 * HOUR) : null, done_by: status === "done" || j === 0 ? member(who) : null })),
      checklist_done: checklist.length ? (status === "done" ? checklist.length : 1) : 0,
      checklist_total: checklist.length,
      created_at: iso(-10 * DAY),
      created_by: member(spec.owner),
      archived_at: null,
      version: 1,
    };
  };
  const out: Task[] = [];
  const p = spec.progress;
  if (p === "planning" || p === "draft") {
    out.push(mk(1, "Get freight quotes from two forwarders", 30, "in_progress", spec.owner, "manual", "high"));
    out.push(mk(2, "Confirm cargo-ready date with the warehouse", -6, "open", spec.owner, "timer", "normal"));
  } else if (p === "booked" || p === "cargo_ready" || p === "gated_in") {
    out.push(mk(1, "Send shipping instructions to the carrier", p === "booked" ? 50 : -3, p === "booked" ? "open" : "done", spec.owner, "timer", "high", ["Check consignee and notify party", "Check marks and numbers", "Attach packing list"]));
    out.push(mk(2, "Book the container stuffing survey", 20, "open", spec.owner));
    if (spec.blocking) out.push(mk(3, "Fix the net weight mismatch between invoice and packing list", -4, "open", spec.owner, "ai", "urgent"));
  } else if (p === "sailed") {
    out.push(mk(1, "Send the buyer the BL draft for approval", -20, "done", spec.owner));
    out.push(mk(2, "Courier original documents to the bank", 26, "open", "demo_finance", "timer"));
    if (spec.exception) out.push(mk(3, "Tell the buyer about the new arrival date", 4, "open", spec.owner, "tracking", "high"));
  } else {
    out.push(mk(1, "Follow up the payment with the buyer", spec.overdueDays ? -30 : 48, "open", "demo_finance", "timer", spec.overdueDays ? "high" : "normal"));
  }
  return out;
}

function messagesOf(spec: Spec, id: string): (CommunicationEntry & { shipment_id: string })[] {
  if (spec.progress === "draft") return [];
  const contact = { rhein: "Katrin Weiss", veldhuis: "Marloes de Vries" } as Record<string, string>;
  const who = contact[spec.party.split("-")[0]] ?? "Logistics team";
  const mk = (i: number, direction: "inbound" | "outbound", channel: "email" | "whatsapp", subject: string | null, preview: string, h: number): CommunicationEntry & { shipment_id: string } => ({
    id: uid(`msg:${spec.n}:${i}`),
    shipment_id: id,
    thread_id: uid(`thread:${spec.n}:${channel}`),
    direction,
    channel,
    subject,
    preview,
    at: iso(h * HOUR),
    party_id: partyId(spec.party),
    from_name: direction === "inbound" ? who : DEMO_IDENTITIES[spec.owner].name,
    from_address: direction === "inbound" ? `logistics@${spec.party}.example` : DEMO_IDENTITIES[spec.owner].email,
    contacts: [],
    attachment_count: subject?.includes("draft") ? 1 : 0,
    status: direction === "outbound" ? "sent" : null,
    status_label: direction === "outbound" ? "Sent" : "Received",
    sent_by: direction === "outbound" ? member(spec.owner) : null,
    outbox_item_id: null,
  });
  return [
    mk(1, "inbound", "email", `${spec.ref} — please confirm ETD`, `Could you confirm the ETD and send the booking copy? Our warehouse needs to plan the unloading slot.`, -50),
    mk(2, "outbound", "email", `RE: ${spec.ref} — please confirm ETD`, `ETD is confirmed. Booking copy attached; we will share the BL draft as soon as the carrier issues it.`, -46),
    ...(reached(spec.progress, "sailed") ? [mk(3, "inbound", "whatsapp", null, `Thanks, BL draft looks fine from our side. Please release originals to the bank.`, -12)] : []),
  ];
}

function trackingOf(spec: Spec, id: string, containers: Container[]): { subs: TrackingSubscription[]; events: TrackingEvent[]; positions: VesselPosition[] } {
  if (!reached(spec.progress, "gated_in") || spec.mode === "air" || !spec.vessel) return { subs: [], events: [], positions: [] };
  const [vessel, voyage, imo] = spec.vessel;
  const sub: TrackingSubscription = {
    id: uid(`sub:${spec.n}`),
    shipment_id: id,
    provider: "dcsa",
    ref_type: "booking",
    ref_value: `OMCL${String(7_100_000 + spec.n * 3137).slice(0, 7)}`,
    carrier_scac: "OMCL",
    container_id: null,
    status: reached(spec.progress, "delivered") ? "stopped" : "active",
    status_label: reached(spec.progress, "delivered") ? "Stopped after delivery" : "Following the carrier's updates",
    failure_reason: null,
    created_at: at(spec.etd, -10 * 24),
    last_event_at: iso(-3 * HOUR),
    last_polled_at: iso(-40 * MIN),
    last_webhook_at: iso(-3 * HOUR),
  } as TrackingSubscription;
  const ev = (code: string, type: TrackingEvent["event_type"], label: string, h: number, role: TrackingEvent["location_role"], loc: string, cls: TrackingEvent["classifier"] = "ACT"): TrackingEvent => ({
    id: uid(`tev:${spec.n}:${code}:${h}`),
    event_code: code,
    event_type: type,
    classifier: cls,
    label,
    event_at: at(spec.etd, h),
    received_at: at(spec.etd, h + 0.5),
    location_role: role,
    location_unlocode: loc,
    location_name: PORTS[loc]?.name ?? loc,
    vessel_name: type === "transport" ? vessel : null,
    vessel_imo: type === "transport" ? imo : null,
    voyage_no: type === "transport" ? voyage : null,
    container_id: type === "equipment" ? (containers[0]?.id ?? null) : null,
    container_number: type === "equipment" ? (containers[0]?.container_number ?? null) : null,
    provider: "dcsa",
    source_event: null,
  });
  const events: TrackingEvent[] = [ev("GTIN", "equipment", "Gated in full", -40, "origin", spec.pol)];
  if (reached(spec.progress, "sailed")) {
    events.push(ev("LOAD", "equipment", "Loaded on vessel", -6, "origin", spec.pol), ev("DEPA", "transport", "Vessel departed", 0, "origin", spec.pol));
    if (spec.exception === "transshipment_delay") events.push(ev("ARRI", "transport", "Arrived at transhipment port", 8 * 24, "transshipment", "LKCMB"), ev("DEPA", "transport", "Feeder departure delayed", 11 * 24, "transshipment", "LKCMB", "EST"));
    if (reached(spec.progress, "arrived")) events.push(ev("ARRI", "transport", "Vessel arrived", spec.transit * 24, "destination", spec.pod), ev("DISC", "equipment", "Discharged", spec.transit * 24 + 10, "destination", spec.pod));
    else events.push(ev("ARRI", "transport", "Estimated arrival", spec.transit * 24 + (spec.etaSlipHours ?? 0), "destination", spec.pod, "EST"));
  }
  const positions: VesselPosition[] = [];
  if (spec.progress === "sailed") {
    const a = PORTS[spec.pol];
    const b = PORTS[spec.pod];
    const f = Math.min(0.95, Math.max(0.05, -spec.etd / spec.transit));
    for (let k = 3; k >= 0; k--) {
      const g = Math.max(0, f - k * 0.04);
      positions.push({ latitude: Number((a.latitude + (b.latitude - a.latitude) * g).toFixed(4)), longitude: Number((a.longitude + (b.longitude - a.longitude) * g).toFixed(4)), position_at: iso(-k * 6 * HOUR), speed_knots: 16.5, heading_degrees: 285, vessel_name: vessel, vessel_imo: imo });
    }
  }
  return { subs: [sub], events: events.filter((e) => e.classifier !== "ACT" || Date.parse(e.event_at) <= Date.now()), positions };
}

/** One per-diem per shipment (the selected quote's rate in the backend); some shipments have none known. */
const perDiemOf = (spec: Spec): FreeTime["per_diem"] => (spec.n % 2 === 1 ? { amount: "75.00", currency: "USD" } : null);
const costOf = (perDiem: FreeTime["per_diem"], over: number): FreeTime["cost_so_far"] => (perDiem ? { amount: dec.mul(perDiem.amount, String(over)), currency: perDiem.currency } : null);

/**
 * Free-time clocks. Origin detention runs from empty pick-up while the cargo is being packed (cargo_ready) and stops
 * once the box is gated in; the stopped origin clocks stay next to the destination clocks after arrival. Destination:
 * one demurrage clock per container (the first expired, 3 days over) and, on shipment 3, an overlapping combined clock.
 * days_left = last free day minus today (negative once expired); cost so far = per-diem x days over.
 */
function freeTimeOf(spec: Spec, containers: Container[]): FreeTime[] {
  if (!containers.length || !reached(spec.progress, "cargo_ready")) return [];
  const perDiem = perDiemOf(spec);
  const out: FreeTime[] = [];
  const stopped = reached(spec.progress, "gated_in");
  containers.forEach((c, i) => {
    const left = i === 0 ? 1 : 3;
    out.push({
      kind: "origin_detention",
      container_number: c.container_number,
      starts_at: iso(-5 * DAY),
      expires_at: stopped ? iso(-HOUR) : iso(left * DAY),
      last_free_day: stopped ? day(0) : day(left * DAY),
      free_days: 4,
      days_left: stopped ? 0 : left,
      days_over: 0,
      per_diem: perDiem,
      cost_so_far: costOf(perDiem, 0),
      running: !stopped,
      stopped_at: stopped ? iso(-DAY) : null,
    });
  });
  if (!reached(spec.progress, "arrived")) return out;
  const delivered = reached(spec.progress, "delivered");
  containers.forEach((c, i) => {
    const expired = i === 0 && !delivered;
    const left = expired ? -3 : Math.max(1, Math.ceil(spec.etd + spec.transit + 7));
    const over = expired ? 3 : 0;
    const base = {
      container_number: c.container_number,
      starts_at: at(spec.etd, spec.transit * 24 + 10),
      per_diem: perDiem,
      running: !delivered,
      stopped_at: delivered ? at(spec.etd, spec.transit * 24 + 72) : null,
    };
    out.push({ ...base, kind: "demurrage", expires_at: iso(left * DAY), last_free_day: day(left * DAY), free_days: 7, days_left: left, days_over: over, cost_so_far: costOf(perDiem, over) });
    if (spec.n === 3 && i === 0)
      out.push({ ...base, kind: "combined", expires_at: iso(-2 * DAY), last_free_day: day(-2 * DAY), free_days: 9, days_left: -2, days_over: 2, cost_so_far: costOf(perDiem, 2) });
  });
  return out;
}

function exceptionOf(spec: Spec, id: string, value: string): ShipmentException[] {
  if (!spec.exception) return [];
  return [
    {
      id: uid(`exc:${spec.n}`),
      shipment_id: id,
      kind: spec.exception,
      status: "open",
      summary: "The feeder from Colombo left without our container; arrival moves by about 2.5 days.",
      wording: "Transhipment delay at Colombo",
      facts: { transhipment_port: "LKCMB", delay_hours: spec.etaSlipHours ?? 60, cargo_value: value },
      note: null,
      outcome: {},
      chosen_option: null,
      chosen_at: null,
      chosen_by: null,
      created_at: iso(-18 * HOUR),
      version: 1,
      options: [
        {
          key: "inform_buyer",
          title: "Tell the buyer the new arrival date",
          detail: "Keep the next feeder and send the buyer the revised arrival with the tracking link.",
          buyer_impact: "minor",
          buyer_impact_label: "Arrives 2–3 days later than promised",
          delay_days: 3,
          new_eta: at(spec.etd, spec.transit * 24 + (spec.etaSlipHours ?? 60)),
          cost: null,
          cost_note: "No extra cost",
          follow_up_hours: [24, 72],
          quote_id: null,
          messages: [{ recipient: "customer", party_id: partyId(spec.party), topic: "Revised arrival", subject: `${spec.ref}: revised arrival date`, body: "Our container missed the planned feeder at Colombo and is now booked on the next one. The new arrival date is in the tracking link. We will confirm as soon as it is loaded.", action_type: "send_buyer_update" }],
          tasks: [{ title: "Confirm the container is loaded on the next feeder", due_in_hours: 30 }],
        },
        {
          key: "expedite_on_arrival",
          title: "Expedite at destination",
          detail: "Pay for priority discharge and a dedicated truck so delivery keeps the promised date.",
          buyer_impact: "none",
          buyer_impact_label: "Delivered on the promised date",
          delay_days: 0,
          new_eta: at(spec.etd, spec.transit * 24 + (spec.etaSlipHours ?? 60)),
          cost: { amount: dec.roundMoney("640", spec.currency), currency: spec.currency },
          cost_note: "Priority discharge and a dedicated truck at destination",
          follow_up_hours: [24],
          quote_id: null,
          messages: [{ recipient: "booked_carrier", party_id: partyId("oceanic-line"), topic: "Priority discharge", subject: `${spec.ref}: priority discharge request`, body: "Please arrange priority discharge for this container at Busan; we will cover the surcharge.", action_type: "send_message" }],
          tasks: [{ title: "Book a dedicated truck for delivery day", due_in_hours: 48 }],
        },
        {
          key: "monitor",
          title: "Watch and decide tomorrow",
          detail: "No action now; check the feeder schedule again in 12 hours.",
          buyer_impact: "minor",
          buyer_impact_label: "Buyer finds out from tracking",
          delay_days: 3,
          new_eta: at(spec.etd, spec.transit * 24 + (spec.etaSlipHours ?? 60)),
          cost: null,
          cost_note: "No extra cost",
          follow_up_hours: [12],
          quote_id: null,
          messages: [],
          tasks: [{ title: "Check the feeder schedule again", due_in_hours: 12 }],
        },
      ],
    },
  ];
}

const PRE_CARRIAGE_END: Record<string, { pin: string; region: string; km: number }> = {
  INMUN: { pin: "370421", region: "IN-GJ", km: 312 },
  INNSA: { pin: "400707", region: "IN-MH", km: 48 },
};

function tripsOf(spec: Spec, id: string, containers: Container[]): InlandTrip[] {
  if (!reached(spec.progress, "cargo_ready") || spec.dir === "import" || spec.mode === "air") return [];
  const delivered = reached(spec.progress, "gated_in");
  return [
    {
      id: uid(`trip:${spec.n}`),
      shipment_id: id,
      leg: "pre_carriage",
      // The port of exit's PIN, state and the road distance, for the e-way bill file.
      distance_km: PRE_CARRIAGE_END[spec.pol]?.km ?? null,
      to_postal_code: PRE_CARRIAGE_END[spec.pol]?.pin ?? null,
      to_region: PRE_CARRIAGE_END[spec.pol]?.region ?? null,
      transporter_party_id: partyId("mundra-cha"),
      transporter_name: PARTIES["mundra-cha"].name,
      vehicle_number: `MH 04 KT ${4100 + spec.n}`,
      driver_name: "Suresh Yadav",
      driver_phone: "+91 98200 11223",
      consignment_note_no: `LR-${88_000 + spec.n}`,
      transport_permit_no: `${331_000_000_000 + spec.n * 101}`,
      transport_permit_valid_until: at(spec.etd, 24),
      container_ids: containers.map((c) => c.id),
      from_place: "Meridian Exports, Bhiwandi warehouse",
      to_place: `${PORTS[spec.pol]?.name ?? spec.pol} terminal`,
      planned_departure_at: at(spec.etd, -48),
      departed_at: delivered ? at(spec.etd, -48) : null,
      arrived_at: delivered ? at(spec.etd, -41) : null,
      status: delivered ? "delivered" : "planned",
      notes: null,
      version: delivered ? 3 : 1,
      created_at: at(spec.etd, -7 * 24),
      updated_at: at(spec.etd, -41),
    },
  ];
}

const COST_CATEGORY_LABELS = { product_cost: "Product cost", freight: "Freight", customs_broker: "Customs broker", transport: "Transport", inspection: "Inspection", bank_charges: "Bank charges", insurance: "Insurance", port: "Port charges", other: "Other" } as const;

function costsOf(spec: Spec, lines: ShipmentLine[]): ShipmentCost[] {
  if (spec.progress === "draft" || !lines.length) return [];
  const sea = spec.mode !== "air";
  const actual = reached(spec.progress, "sailed");
  const mk = (i: number, category: ShipmentCost["category"], description: string, costed: [string, string] | null, act: [string, string] | null, party: string | null, rate: string | null): ShipmentCost => ({
    id: uid(`cost:${spec.n}:${i}`),
    category,
    category_label: COST_CATEGORY_LABELS[category as keyof typeof COST_CATEGORY_LABELS] ?? category,
    vendor_bill_id: null,
    description,
    costed: costed ? { amount: costed[0], currency: costed[1] } : null,
    actual: actual && act ? { amount: act[0], currency: act[1] } : null,
    fx_rate: rate,
    party_name: party,
    source_ref: actual && act ? `BILL-${spec.n}${i}` : null,
  });
  return [
    mk(1, "freight", sea ? "Ocean freight and surcharges" : "Air freight", ["1850.00", "USD"], ["1985.00", "USD"], spec.forwarder ? PARTIES[spec.forwarder].name : PARTIES["oceanic-line"].name, "83.33"),
    mk(2, "port", "Terminal handling and documentation", ["18500.00", "INR"], ["19240.00", "INR"], PARTIES["oceanic-line"].name, null),
    mk(3, "customs_broker", "Customs clearance", ["8500.00", "INR"], ["8500.00", "INR"], PARTIES["mundra-cha"].name, null),
    mk(4, "transport", "Warehouse to port", ["14000.00", "INR"], ["15600.00", "INR"], PARTIES["mundra-cha"].name, null),
    ...(spec.incoterm === "CIF" || spec.incoterm === "CIP" ? [mk(5, "insurance" as const, "Marine cargo insurance", ["210.00", "USD"], ["210.00", "USD"], PARTIES["lloyd-insure"].name, "83.33")] : []),
  ];
}

/* ---------------- freight quotes ---------------- */

function quote(n: number, i: number, shipment: string | null, provider: string, lane: [string, string], equipment: string, count: number, charges: [FreightQuote["lines"][number]["charge_code"], FreightQuote["lines"][number]["side"], string, string, ("per_container" | "per_bl")?][], extra: Partial<FreightQuote>): FreightQuote {
  const ch = charges.map(([code, side, unit, currency, basis]) => ({ code, side, unit_amount: unit, currency, basis: basis ?? ("per_container" as const), description: null }));
  const cost = ch.length ? landedCost(ch, count) : null;
  return {
    id: uid(`fq:${n}:${i}`),
    shipment_id: shipment,
    provider_party_id: partyId(provider),
    provider_name: PARTIES[provider]?.name ?? provider,
    carrier_name: "Oceanic Meridian Line",
    origin: lane[0],
    destination: lane[1],
    equipment,
    container_count: count,
    lines: cost ? toFreightLines(cost.lines) : [],
    totals: cost?.totals ?? [],
    by_side: cost ? { freight: cost.by_side.freight, origin: cost.by_side.origin, destination: cost.by_side.destination } : { freight: [], origin: [], destination: [] },
    landed: cost?.landed ?? null,
    pricing_issues: cost?.issues ?? [],
    transit_days: null,
    free_days_origin: null,
    free_days_destination: null,
    per_diem: null,
    valid_until: day(10 * DAY),
    status: ch.length ? "received" : "requested",
    source: "manual",
    source_message_id: null,
    needs_review: false,
    confidence: null,
    evidence: [],
    notes: null,
    received_at: ch.length ? iso(-1 * DAY - i * HOUR) : null,
    request_approval_id: null,
    booking_approval_id: null,
    created_at: iso(-3 * DAY),
    version: 1,
    ...extra,
  };
}

function quotesSeed(): FreightQuote[] {
  const s20 = shipmentId(20);
  const s8 = shipmentId(8);
  return [
    quote(20, 1, s20, "elbe-forwarding", ["INMUN", "ESVLC"], "LCL", 1, [["OCEAN", "freight", "62.00", "EUR", "per_bl"], ["BAF", "freight", "18.00", "EUR", "per_bl"], ["THC", "origin", "45.00", "EUR", "per_bl"], ["DO", "destination", "55.00", "EUR", "per_bl"]], { transit_days: 26, free_days_destination: 5, carrier_name: "Consolidated LCL service" }),
    quote(20, 2, s20, "gulf-cargo", ["INMUN", "ESVLC"], "LCL", 1, [["OCEAN", "freight", "58.00", "EUR", "per_bl"], ["BAF", "freight", "21.00", "EUR", "per_bl"], ["THC", "origin", "40.00", "EUR", "per_bl"], ["DO", "destination", "70.00", "EUR", "per_bl"]], { transit_days: 23, free_days_destination: 7, source: "ai", needs_review: true, confidence: "0.91", evidence: [{ field: "OCEAN", quote: "Ocean freight EUR 58 per shipment", source: "email" }] }),
    quote(20, 3, s20, "oceanic-line", ["INMUN", "ESVLC"], "LCL", 1, [], { status: "requested", carrier_name: null }),
    quote(8, 1, s8, "gulf-cargo", ["INMUN", "AEJEA"], "20GP", 2, [["OCEAN", "freight", "420.00", "USD"], ["BAF", "freight", "85.00", "USD"], ["THC", "origin", "160.00", "USD"], ["THC", "destination", "140.00", "USD"]], { transit_days: 5, free_days_destination: 14, per_diem: { amount: "35.00", currency: "USD" } }),
    quote(8, 2, s8, "elbe-forwarding", ["INMUN", "AEJEA"], "20GP", 2, [["OCEAN", "freight", "380.00", "USD"], ["BAF", "freight", "95.00", "USD"], ["THC", "origin", "160.00", "USD"], ["THC", "destination", "150.00", "USD"]], { transit_days: 6, free_days_destination: 7 }),
    quote(8, 3, s8, "oceanic-line", ["INMUN", "AEJEA"], "20GP", 2, [["OCEAN", "freight", "350.00", "USD"], ["THC", "origin", "160.00", "USD"]], { transit_days: 7, free_days_destination: 4, valid_until: day(-2 * DAY) }),
  ];
}

/* ---------------- assembly ---------------- */

function build(spec: Spec): Built {
  const id = shipmentId(spec.n);
  const lines = spec.lines.map((l, i) => lineOf(spec, id, i, l));
  const dg = spec.lines.some(([k]) => !!P[k].dg);
  const food = spec.lines.some(([k]) => P[k].category === "food" || P[k].category === "agri");
  const bookings = bookingOf(spec, id, dg);
  const containers = containersOf(spec, id, lines, bookings[0]);
  const milestones = milestonesOf(spec, id, dg);
  const { reqs, docs } = requirementsOf(spec, id, dg, food);
  const value = lines.length ? dec.sum(lines.map((l) => l.value_amount ?? "0")) : "0";
  const m = money(spec, id, value);
  const decls = declarationsOf(spec, id, value);
  const job = customsJobOf(spec, id, decls);
  const tracking = trackingOf(spec, id, containers);
  const exp = spec.dir !== "import";
  const p = PARTIES[spec.party];
  const created = at(spec.etd, -25 * 24);
  const sailedTransport = reached(spec.progress, "sailed") && spec.mode !== "air";
  const row: Shipment = {
    id,
    ref: spec.ref,
    customer_id: partyId(spec.party),
    trade_direction: exp ? "export" : "import",
    trade_flow: "direct",
    mode: spec.mode ?? "sea",
    is_fcl: spec.fcl ?? true,
    origin_country: exp ? "IN" : p.country,
    destination_country: exp ? p.country : "IN",
    pol: spec.pol,
    pod: spec.pod,
    place_of_receipt: exp ? "Bhiwandi, Maharashtra" : null,
    place_of_delivery: exp ? spec.place : "Bhiwandi, Maharashtra",
    incoterm: spec.incoterm,
    incoterm_place: spec.place,
    payment_method: spec.pay,
    payment_terms_days: spec.days ?? null,
    freight_terms: ["CFR", "CIF", "CPT", "CIP", "DAP", "DPU", "DDP"].includes(spec.incoterm) ? "prepaid" : "collect",
    insurance_responsibility: ["CIF", "CIP", "DAP", "DPU", "DDP"].includes(spec.incoterm) ? "seller" : "buyer",
    packing_material: spec.lines.some(([k]) => P[k].package === "Wooden case" || P[k].package === "Pallet") ? "wood_ispm15" : "non_wood",
    shipper_id: exp ? null : partyId(spec.party),
    consignee_id: exp ? partyId(spec.party) : null,
    consignee_text: exp ? null : "Meridian Exports Private Limited, Bhiwandi, Maharashtra, India",
    notify_party_id: null,
    notify_text: exp ? "Same as consignee" : null,
    forwarder_id: spec.forwarder ? partyId(spec.forwarder) : null,
    cha_id: spec.cha ? partyId(spec.cha) : null,
    lc_id: spec.pay === "lc_sight" || spec.pay === "lc_usance" ? uid(`lc:${spec.n}`) : null,
    sales_order_id: spec.salesOrder ? sid("so", spec.salesOrder) : null,
    owner_user_id: member(spec.owner),
    etd: at(spec.etd, 0),
    eta: at(spec.etd, spec.transit * 24 + (spec.etaSlipHours ?? 0)),
    notes: spec.notes ?? null,
    status: "open",
    status_since: created,
    hold_reason: null,
    cancel_reason: null,
    tracks: {
      ops: { state: "planning", label: "Planning", complete: false, since: created },
      documents: { state: "not_started", label: "Not started", complete: false, since: created },
      money: { state: "not_invoiced", label: "Not invoiced", complete: false, since: created },
      regulatory: { state: "not_started", label: "Not started", complete: false, since: created },
    },
    phase: "planning",
    stage: "planning",
    risk_level: "on_track",
    risk_reasons: [],
    risk_computed_at: null,
    open_blocking_discrepancies: spec.blocking ?? 0,
    payment_overdue: false,
    value_amount: lines.length ? dec.roundMoney(value, spec.currency) : null,
    value_currency: lines.length ? spec.currency : null,
    created_at: created,
    updated_at: iso(-2 * HOUR),
    version: 4 + spec.n % 5,
  };
  const record: ShipmentRecord = {
    row,
    lines,
    bookings,
    containers,
    milestones,
    requirements: reqs,
    requirements_computed_at: reqs.length ? at(spec.etd, -20 * 24) : null,
    rules_source: reqs.length ? (exp ? `Export starter pack v3 · India pack · ${p.country} buyer rules` : "Import starter pack v2 · India pack") : null,
    track_changes: [],
    activity: [{ at: created, kind: "event", type: "shipment.created", label: "Shipment created", actor_type: "human", payload: {} }],
    exceptions: exceptionOf(spec, id, value),
    subscriptions: tracking.subs,
    tracking_events: tracking.events,
    positions: tracking.positions,
    free_time: freeTimeOf(spec, containers),
    trips: tripsOf(spec, id, containers),
    costs: costsOf(spec, lines),
    flags: {
      transport_document: sailedTransport ? { id: uid(`td:${spec.n}`), number: `OMCL${spec.n}${spec.ref.slice(4)}`, status: reached(spec.progress, "arrived") ? "released" : "issued" } : null,
      documents_lodged: reached(spec.progress, "paid"),
      packing_list_status: reached(spec.progress, "gated_in") ? "final" : reached(spec.progress, "booked") ? "draft" : null,
      dg: dg ? (() => {
        const d = P[spec.lines.find(([k]) => P[k].dg)![0]].dg!;
        return { un: d.un, class: d.class, packing_group: d.packing_group };
      })() : null,
      cargo_category: spec.lines[0] ? P[spec.lines[0][0]].category : null,
    },
  };
  return {
    record,
    related: {
      tasks: tasksOf(spec, id),
      messages: messagesOf(spec, id),
      invoices: m.invoices,
      realisations: m.realisations,
      incentives: m.incentives,
      declarations: decls,
      customs_jobs: job ? [job] : [],
      documents: docs,
    },
  };
}

export interface Seed {
  records: ShipmentRecord[];
  related: RelatedState;
  quotes: FreightQuote[];
  shareLinks: ShareLink[];
  /** Specs whose status a person set (hold, cancel, close): applied after the tracks are derived. */
  statuses: { id: string; to: "on_hold" | "cancelled" | "closed"; reason: string | null }[];
}

export function seedShipments(): Seed {
  const built = SPECS.map(build);
  const related: RelatedState = { tasks: [], messages: [], invoices: [], realisations: [], incentives: [], declarations: [], customs_jobs: [], documents: [] };
  for (const b of built) for (const k of Object.keys(related) as (keyof RelatedState)[]) (related[k] as unknown[]).push(...((b.related[k] as unknown[]) ?? []));
  const shareLinks: ShareLink[] = [
    {
      id: uid("share:1"),
      subject_type: "shipment",
      subject_id: shipmentId(1),
      scope: "shipment",
      document_ids: [],
      show_amounts: false,
      url: "https://share.eximflow.example/s/7Kq2-demo-0418",
      token_hint: "7Kq2…0418",
      label: "Rhein Chemie logistics",
      expires_at: iso(9 * DAY),
      revoked_at: null,
      created_at: iso(-5 * DAY),
      created_by: member("demo_ops"),
      view_count: 6,
    },
  ];
  return {
    records: built.map((b) => b.record),
    related,
    quotes: quotesSeed(),
    shareLinks,
    statuses: SPECS.filter((s) => s.status).map((s) => ({ id: shipmentId(s.n), to: s.status!.to, reason: s.status!.reason ?? null })),
  };
}

const CATEGORY_PRODUCT: Partial<Record<ProductCategory, string>> = { chemicals: "dye", pharma: "api", textiles: "yarn", food: "rice", agri: "pepper", engineering: "castings", ceramics: "tiles", electronics: "sensors", other: "bottles" };

/**
 * The required documents for a shipment as the rule packs would compute them now (POST …/requirements/refresh):
 * statuses, waivers, owners and manual additions of documents already on the list are kept.
 */
export function requirementsForRecord(r: Pick<ShipmentRecord, "row" | "requirements" | "flags">): RequiredDocument[] {
  const row = r.row;
  const cat = r.flags.cargo_category;
  const spec: Spec = {
    n: 0,
    ref: row.ref,
    party: "",
    country: row.trade_direction === "export" ? row.destination_country : (row.origin_country ?? undefined),
    dir: row.trade_direction,
    mode: row.mode,
    pol: row.pol ?? "",
    pod: row.pod ?? "",
    incoterm: row.incoterm,
    place: row.incoterm_place ?? "",
    pay: row.payment_method,
    currency: row.value_currency ?? "USD",
    etd: row.etd ? (Date.parse(row.etd) - Date.now()) / DAY : 30,
    transit: 20,
    progress: "planning",
    lines: cat && CATEGORY_PRODUCT[cat] ? [[CATEGORY_PRODUCT[cat]!, 1, "0"]] : [],
    owner: "demo_ops",
  };
  const food = cat === "food" || cat === "agri";
  const fresh = requirementsOf(spec, row.id, !!r.flags.dg, food).reqs;
  const before = new Map(r.requirements.map((d) => [d.document_type_code, d]));
  const out = fresh.map((d) => {
    const old = before.get(d.document_type_code);
    return old ? { ...d, status: old.status, status_label: old.status_label, current_document_id: old.current_document_id, owner_user_id: old.owner_user_id ?? d.owner_user_id, due_at: old.due_at ?? d.due_at, waived_at: old.waived_at, waived_by: old.waived_by, waived_reason: old.waived_reason, note: old.note ?? null, overdue: old.overdue } : d;
  });
  for (const old of r.requirements) if (old.added_manually && !out.some((d) => d.document_type_code === old.document_type_code)) out.push(old);
  return out;
}

/** Lane and equipment defaults per shipment for the freight quote request form. */
export function defaultEquipment(r: Pick<ShipmentRecord, "row" | "containers">): string {
  if (!r.row.is_fcl) return "LCL";
  return r.containers[0]?.size_type?.startsWith("45") ? "40HC" : "20GP";
}
