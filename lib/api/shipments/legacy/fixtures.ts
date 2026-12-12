// Synthetic demo data only (CLAUDE.md rule 5). Times are relative to now.
// The first eight refs match `lib/api/operations/fixtures.ts` (customer, cargo, route, stage) so Operations links land here.
import { DAY, HOUR, MIN } from "@/lib/api/core/mock";
import type { Money, Tone } from "@/lib/api/core/types";
import { formatMoney } from "@/lib/format";
import type {
  Container,
  Party,
  Person,
  Port,
  RequiredDocument,
  ShipmentApproval,
  ShipmentDetail,
  ShipmentMessage,
  ShipmentRequirements,
  ShipmentRisk,
  ShipmentStage,
  ShipmentTask,
  StepState,
  TimelineStep,
} from "./types";

export const PEOPLE: Record<string, Person> = {
  PK: { id: "fixture_PK", initials: "PK", name: "Priya Kapoor" },
  AR: { id: "fixture_AR", initials: "AR", name: "Arjun Rao" },
  NS: { id: "fixture_NS", initials: "NS", name: "Neha Sharma" },
  RS: { id: "fixture_RS", initials: "RS", name: "Rahul Shah" },
  AM: { id: "fixture_AM", initials: "AM", name: "Anita Mehta" },
};

/** Make the signed-in demo person available as a shipment owner; returns the PEOPLE key (their user id). */
export function registerPerson(p: { id: string; name: string; initials: string }): string {
  PEOPLE[p.id] ??= { id: p.id, initials: p.initials, name: p.name };
  return p.id;
}

export const PORTS: Record<string, Port> = {
  INNSA: { code: "INNSA", name: "Nhava Sheva, IN", lat: 18.95, lon: 72.95 },
  INMUN: { code: "INMUN", name: "Mundra, IN", lat: 22.74, lon: 69.7 },
  INPAV: { code: "INPAV", name: "Pipavav, IN", lat: 20.92, lon: 71.5 },
  INMAA: { code: "INMAA", name: "Chennai, IN", lat: 13.1, lon: 80.3 },
  DEHAM: { code: "DEHAM", name: "Hamburg, DE", lat: 53.55, lon: 10.0 },
  KRPUS: { code: "KRPUS", name: "Busan, KR", lat: 35.1, lon: 129.0 },
  USSAV: { code: "USSAV", name: "Savannah, US", lat: 32.08, lon: -81.1 },
  AEJEA: { code: "AEJEA", name: "Jebel Ali, AE", lat: 25.0, lon: 55.06 },
  NLRTM: { code: "NLRTM", name: "Rotterdam, NL", lat: 51.9, lon: 4.1 },
  BRSSZ: { code: "BRSSZ", name: "Santos, BR", lat: -23.96, lon: -46.3 },
  BEANR: { code: "BEANR", name: "Antwerp, BE", lat: 51.23, lon: 4.4 },
  SAJED: { code: "SAJED", name: "Jeddah, SA", lat: 21.5, lon: 39.2 },
  JPUKB: { code: "JPUKB", name: "Kobe, JP", lat: 34.68, lon: 135.2 },
  PTLIS: { code: "PTLIS", name: "Lisbon, PT", lat: 38.7, lon: -9.1 },
  PLGDN: { code: "PLGDN", name: "Gdańsk, PL", lat: 54.4, lon: 18.6 },
  FRFOS: { code: "FRFOS", name: "Fos-sur-Mer, FR", lat: 43.4, lon: 4.9 },
  USHOU: { code: "USHOU", name: "Houston, US", lat: 29.7, lon: -95.0 },
  GBFXT: { code: "GBFXT", name: "Felixstowe, GB", lat: 51.96, lon: 1.35 },
  ZADUR: { code: "ZADUR", name: "Durban, ZA", lat: -29.87, lon: 31.03 },
};

export const ORIGIN_PORTS = ["INNSA", "INMUN", "INPAV", "INMAA"];
export const INCOTERMS = ["EXW", "FCA", "FOB", "CFR", "CIF", "CPT", "CIP", "DAP", "DPU", "DDP"];
export const PAYMENT_TERMS = ["Advance", "CAD", "DP", "DA 60 days", "LC at sight", "LC 60 days"];
export const CARGO_CLASSES = ["Chemicals", "Pharma", "Textiles", "Spices", "Engineering", "Building materials", "Food"];

/** One line per Incoterm (2020), for pickers. */
export const INCOTERM_INFO: Record<string, string> = {
  EXW: "Ex works, buyer collects",
  FCA: "Free carrier, we hand over",
  FOB: "Free on board, we load the vessel",
  CFR: "Cost and freight, we pay freight",
  CIF: "Cost, insurance and freight",
  CPT: "Carriage paid to destination",
  CIP: "Carriage and insurance paid",
  DAP: "Delivered at place",
  DPU: "Delivered and unloaded",
  DDP: "Delivered, duty paid",
};

export const PAYMENT_TERM_INFO: Record<string, string> = {
  Advance: "Paid before shipping",
  CAD: "Cash against documents",
  DP: "Documents against payment",
  "DA 60 days": "Docs against acceptance",
  "LC at sight": "Letter of credit, at sight",
  "LC 60 days": "Letter of credit, 60 days",
};

/** IMDG hazard classes and divisions. */
export const DG_CLASSES: { value: string; label: string }[] = [
  { value: "1", label: "Explosives" },
  { value: "2.1", label: "Flammable gases" },
  { value: "2.2", label: "Non-flammable gases" },
  { value: "2.3", label: "Toxic gases" },
  { value: "3", label: "Flammable liquids" },
  { value: "4.1", label: "Flammable solids" },
  { value: "4.2", label: "Spontaneously combustible" },
  { value: "4.3", label: "Dangerous when wet" },
  { value: "5.1", label: "Oxidisers" },
  { value: "5.2", label: "Organic peroxides" },
  { value: "6.1", label: "Toxic substances" },
  { value: "6.2", label: "Infectious substances" },
  { value: "7", label: "Radioactive" },
  { value: "8", label: "Corrosives" },
  { value: "9", label: "Miscellaneous" },
];

interface Seed {
  ref: string;
  customer: string;
  cargo: string;
  cls: string;
  dg?: { un: string; class: string; pg: string; name: string };
  pol: string;
  pod: string;
  stage: ShipmentStage;
  label: string;
  risk: ShipmentRisk;
  reason?: string;
  owner: keyof typeof PEOPLE;
  carrier?: string;
  vessel?: string;
  /** ETD offset from now (ms) and transit (days). */
  etd: number;
  transit: number;
  usd: number;
  incoterm: string;
  terms: string;
  packages: string;
  netKg: number;
  boxes: [number, string];
  hs: string;
  /** Explicit next deadline; ties to a plan step when `key` is set (that step is never done). */
  next?: { key: string; label: string; in: number };
  waiting?: string;
  /** Override step times (ms from now). */
  at?: Record<string, number>;
  /** Mark everything up to and including this step done (beyond the stage default). */
  doneThrough?: string;
  /** Pending approval that blocks this file. */
  ask?: { id: string; title: string; summary: string };
}

const S = (s: Seed) => s;

const SEEDS: Seed[] = [
  S({ ref: "EXP-0418", customer: "Demo Chemie Handel GmbH", cargo: "Ethyl acetate, 80 drums", cls: "Chemicals", dg: { un: "1173", class: "3", pg: "II", name: "Ethyl acetate" }, pol: "INNSA", pod: "DEHAM", stage: "docs", label: "Booked", risk: "blocking", reason: "The DG declaration is due to Hapag-Lloyd and the forwarder hasn't confirmed it", owner: "PK", carrier: "Hapag-Lloyd", vessel: "Northern Star 0471W", etd: 2 * DAY, transit: 26, usd: 96400, incoterm: "CIF", terms: "CAD", packages: "80 × 200 L drums", netKg: 14400, boxes: [2, "20′ DG"], hs: "2915.31", next: { key: "dg", label: "DG declaration", in: 14 * HOUR + 10 * MIN + 22_000 }, waiting: "Forwarder", at: { si: 18 * HOUR + 42 * MIN, vgm: 26 * HOUR, cargo_ready: 3 * HOUR }, ask: { id: "apr-0418-dg-chaser", title: "Chaser to Demo BlueWave Logistics: confirm DG declaration", summary: "Asks the forwarder to confirm the DGD with Hapag-Lloyd before the cut-off." } }),
  S({ ref: "EXP-0421", customer: "Demo Auto Parts LLC", cargo: "Forged crankshafts", cls: "Engineering", pol: "INMUN", pod: "USSAV", stage: "booking", label: "Booking", risk: "watch", reason: "Maersk hasn't confirmed space on the requested sailing", owner: "AR", carrier: "Maersk", etd: 12 * DAY, transit: 28, usd: 148000, incoterm: "FOB", terms: "DP", packages: "640 crankshafts on 32 pallets", netKg: 18200, boxes: [2, "20′ GP"], hs: "8483.10", next: { key: "booking", label: "Booking confirmation", in: 28 * HOUR }, waiting: "Carrier", ask: { id: "apr-0421-booking-chaser", title: "Chaser to Maersk: confirm booking", summary: "Asks the carrier to confirm space for 2 × 20′ on the requested week." } }),
  S({ ref: "EXP-0415", customer: "Demo Hanseatic Pharma Trading", cargo: "Paracetamol API, 12 MT", cls: "Pharma", pol: "INNSA", pod: "NLRTM", stage: "docs", label: "Docs pending", risk: "watch", reason: "COA and certificate of origin are still with the supplier", owner: "PK", carrier: "MSC", vessel: "Gülsün 2648W", etd: 5 * DAY, transit: 21, usd: 210000, incoterm: "CIF", terms: "LC at sight", packages: "480 × 25 kg fibre drums", netKg: 12000, boxes: [1, "20′ GP"], hs: "2924.29", next: { key: "supplier_docs", label: "COA + CoO from supplier", in: 33 * HOUR }, waiting: "Supplier", ask: { id: "apr-0415-supplier-reminder", title: "Reminder to Demo Deccan Fine Chem: COA + CoO", summary: "Asks the supplier for the batch COA and the certificate of origin." } }),
  S({ ref: "EXP-0409", customer: "Demo Textile Co.", cargo: "Combed cotton yarn 30s", cls: "Textiles", pol: "INMAA", pod: "KRPUS", stage: "customs", label: "Mismatch", risk: "blocking", reason: "The BL draft disagrees with the commercial invoice on consignee address and net weight", owner: "NS", carrier: "ONE", vessel: "Kota Ratu 112E", etd: 3 * DAY, transit: 14, usd: 82500, incoterm: "CFR", terms: "LC 60 days", packages: "760 cartons on 38 pallets", netKg: 19000, boxes: [1, "40′ HC"], hs: "5205.24", next: { key: "bl_draft", label: "BL draft approval", in: 2 * DAY }, waiting: "Us", at: { gate_in: 44 * HOUR }, doneThrough: "leo", ask: { id: "apr-0409-bl-correction", title: "Correction request to ONE: BL draft", summary: "Asks the carrier to fix the consignee address and net weight on the BL draft." } }),
  S({ ref: "EXP-0402", customer: "Demo Al Safa Foodstuff", cargo: "Whole cumin, 18 MT", cls: "Spices", pol: "INMUN", pod: "AEJEA", stage: "at_sea", label: "At sea", risk: "on_track", owner: "AR", carrier: "Maersk", vessel: "Seago Pune 247W", etd: -6.5 * DAY, transit: 10.5, usd: 54000, incoterm: "CFR", terms: "CAD", packages: "720 × 25 kg PP bags", netKg: 18000, boxes: [1, "20′ GP"], hs: "0909.31", next: { key: "arrival", label: "ETA Jebel Ali", in: 4 * DAY } }),
  S({ ref: "EXP-0397", customer: "Demo Porto Santos Bombas", cargo: "Centrifugal pumps", cls: "Engineering", pol: "INNSA", pod: "BRSSZ", stage: "at_sea", label: "At sea", risk: "watch", reason: "Original documents haven't been couriered to the bank yet", owner: "PK", carrier: "MSC", vessel: "Aurora 0447W", etd: -11 * DAY, transit: 32, usd: 186000, incoterm: "CIF", terms: "CAD", packages: "24 crates", netKg: 21600, boxes: [1, "40′ HC"], hs: "8413.70", next: { key: "docs_bank", label: "Docs to bank (CAD)", in: 2 * DAY }, waiting: "Us", ask: { id: "apr-0397-courier", title: "Courier pickup: original documents to Harbour Bank", summary: "Books the courier for the full set of originals under CAD." } }),
  S({ ref: "EXP-0391", customer: "Antwerp Polymers NV", cargo: "PVC resin, 4 × 40′", cls: "Chemicals", pol: "INPAV", pod: "BEANR", stage: "at_sea", label: "Arriving", risk: "on_track", owner: "NS", carrier: "Hapag-Lloyd", vessel: "Bremen Express 0412W", etd: -21 * DAY, transit: 22, usd: 128000, incoterm: "CIF", terms: "DP", packages: "4,000 × 25 kg bags", netKg: 100000, boxes: [4, "40′ HC"], hs: "3904.10", next: { key: "arrival", label: "ETA Antwerp", in: 1 * DAY } }),
  S({ ref: "EXP-0384", customer: "Jeddah Home Décor", cargo: "Glazed ceramic tiles", cls: "Building materials", pol: "INMUN", pod: "SAJED", stage: "payment", label: "Delivered", risk: "blocking", reason: "The balance payment of $47,600 is 3 days overdue", owner: "AR", carrier: "CMA CGM", vessel: "Jeddah Trader 0RA3", etd: -20 * DAY, transit: 10, usd: 68000, incoterm: "CFR", terms: "CAD", packages: "1,250 cartons on 50 pallets", netKg: 26000, boxes: [2, "20′ GP"], hs: "6908.90", next: { key: "payment", label: "Balance payment", in: -3 * DAY }, waiting: "Customer", ask: { id: "apr-0384-payment-reminder", title: "Payment reminder to Jeddah Home Décor", summary: "Second reminder for the $47,600 balance, with the bank's documents receipt attached." } }),

  S({ ref: "EXP-0412", customer: "Demo Noor Foodstuff LLC", cargo: "Cumin seeds, machine-cleaned", cls: "Spices", pol: "INMUN", pod: "AEJEA", stage: "customs", label: "Customs", risk: "watch", reason: "Let export order is still pending with customs", owner: "PK", carrier: "ONE", vessel: "Kota Ratu 113W", etd: 2 * DAY, transit: 6, usd: 47000, incoterm: "CFR", terms: "CAD", packages: "600 × 25 kg PP bags", netKg: 15000, boxes: [1, "20′ GP"], hs: "0909.31", next: { key: "leo", label: "Shipping bill LEO", in: 6 * HOUR }, waiting: "CHA · Shah & Co.", ask: { id: "apr-0412-cha-followup", title: "Follow-up to Shah & Co.: LEO status", summary: "Asks the CHA for the LEO status and any query raised by customs." } }),
  S({ ref: "EXP-0398", customer: "Scheldt Chemicals NV", cargo: "Isopropyl alcohol, 80 drums", cls: "Chemicals", dg: { un: "1219", class: "3", pg: "II", name: "Isopropanol" }, pol: "INNSA", pod: "BEANR", stage: "arrived", label: "Arrived", risk: "watch", reason: "Free days end soon and the buyer hasn't collected the delivery order", owner: "AM", carrier: "Hapag-Lloyd", vessel: "Bremen Express 0408W", etd: -26 * DAY, transit: 23, usd: 74000, incoterm: "CIF", terms: "DP", packages: "80 × 200 L drums", netKg: 12800, boxes: [1, "20′ DG"], hs: "2905.12", waiting: "Buyer (D/O)", ask: { id: "apr-0398-do-reminder", title: "Reminder to Scheldt Chemicals: collect D/O", summary: "Warns the buyer that free days end and detention starts after that." } }),
  S({ ref: "EXP-0425", customer: "Demo Nordtex GmbH", cargo: "Cotton yarn Ne 40/1 compact", cls: "Textiles", pol: "INNSA", pod: "DEHAM", stage: "planning", label: "Planning", risk: "on_track", owner: "PK", etd: 22 * DAY, transit: 26, usd: 118000, incoterm: "FOB", terms: "LC at sight", packages: "1,100 cartons on 44 pallets", netKg: 22000, boxes: [1, "40′ HC"], hs: "5205.26", next: { key: "order", label: "Proforma to buyer", in: 5 * DAY }, waiting: "Us" }),

  // at sea
  S({ ref: "EXP-0400", customer: "Kobe Precision Tools KK", cargo: "Machined valve bodies", cls: "Engineering", pol: "INNSA", pod: "JPUKB", stage: "at_sea", label: "At sea", risk: "on_track", owner: "RS", carrier: "ONE", vessel: "Harmony 031E", etd: -9 * DAY, transit: 18, usd: 132000, incoterm: "CIF", terms: "LC 60 days", packages: "36 crates", netKg: 16800, boxes: [1, "40′ HC"], hs: "8481.90" }),
  S({ ref: "EXP-0399", customer: "Demo Gulf Spice Traders LLC", cargo: "Black pepper, 12 MT", cls: "Spices", pol: "INMUN", pod: "AEJEA", stage: "at_sea", label: "At sea", risk: "on_track", owner: "AM", carrier: "Maersk", vessel: "Seago Pune 248W", etd: -3 * DAY, transit: 6, usd: 61000, incoterm: "CFR", terms: "CAD", packages: "480 × 25 kg jute bags", netKg: 12000, boxes: [1, "20′ GP"], hs: "0904.11" }),
  S({ ref: "EXP-0396", customer: "Lisbon Casa Ceramics", cargo: "Vitrified floor tiles", cls: "Building materials", pol: "INMUN", pod: "PTLIS", stage: "at_sea", label: "At sea", risk: "on_track", owner: "RS", carrier: "MSC", vessel: "Clorinda 0450W", etd: -12 * DAY, transit: 24, usd: 72000, incoterm: "FOB", terms: "DP", packages: "1,400 cartons on 56 pallets", netKg: 27500, boxes: [2, "20′ GP"], hs: "6907.21" }),
  S({ ref: "EXP-0394", customer: "Baltic Pharma Distribution", cargo: "Metformin HCl API, 10 MT", cls: "Pharma", pol: "INNSA", pod: "PLGDN", stage: "at_sea", label: "At sea", risk: "on_track", owner: "NS", carrier: "Maersk", vessel: "Edinburg 249W", etd: -14 * DAY, transit: 30, usd: 156000, incoterm: "CIF", terms: "LC at sight", packages: "400 × 25 kg fibre drums", netKg: 10000, boxes: [1, "20′ GP"], hs: "2925.29" }),
  S({ ref: "EXP-0393", customer: "Demo Chemie Handel GmbH", cargo: "Butyl acetate, 60 drums", cls: "Chemicals", dg: { un: "1123", class: "3", pg: "II", name: "Butyl acetate" }, pol: "INNSA", pod: "DEHAM", stage: "at_sea", label: "At sea", risk: "watch", reason: "The vessel is running 2 days behind schedule", owner: "PK", carrier: "Hapag-Lloyd", vessel: "Hamburg Express 0467W", etd: -10 * DAY, transit: 28, usd: 71000, incoterm: "CIF", terms: "CAD", packages: "60 × 200 L drums", netKg: 10500, boxes: [1, "20′ DG"], hs: "2915.33", ask: { id: "apr-0393-delay-notice", title: "Delay notice to Demo Chemie Handel GmbH", summary: "Tells the buyer the new ETA Hamburg, from carrier events." } }),
  S({ ref: "EXP-0390", customer: "Marseille Textile SARL", cargo: "Cotton twill fabric", cls: "Textiles", pol: "INNSA", pod: "FRFOS", stage: "at_sea", label: "At sea", risk: "on_track", owner: "AM", carrier: "CMA CGM", vessel: "Marco Polo 0FL7W", etd: -8 * DAY, transit: 22, usd: 93000, incoterm: "CIF", terms: "DA 60 days", packages: "310 rolls", netKg: 15500, boxes: [1, "40′ HC"], hs: "5208.32" }),
  S({ ref: "EXP-0389", customer: "Houston Pump Supply", cargo: "Pump impellers, cast", cls: "Engineering", pol: "INNSA", pod: "USHOU", stage: "at_sea", label: "At sea", risk: "on_track", owner: "RS", carrier: "Hapag-Lloyd", vessel: "Houston Express 052W", etd: -18 * DAY, transit: 34, usd: 118500, incoterm: "FOB", terms: "CAD", packages: "42 crates", netKg: 19800, boxes: [1, "40′ GP"], hs: "8413.91" }),
  S({ ref: "EXP-0388", customer: "Demo Jebel Ali Polymers FZE", cargo: "HDPE granules, 2 × 40′", cls: "Chemicals", pol: "INMUN", pod: "AEJEA", stage: "at_sea", label: "At sea", risk: "on_track", owner: "AR", carrier: "Evergreen", vessel: "Ever Lambent 0632W", etd: -2 * DAY, transit: 6, usd: 64000, incoterm: "CFR", terms: "Advance", packages: "2,200 × 25 kg bags", netKg: 55000, boxes: [2, "40′ HC"], hs: "3901.20" }),
  S({ ref: "EXP-0387", customer: "Felixstowe Fine Foods", cargo: "Basmati rice, 24 MT", cls: "Food", pol: "INMUN", pod: "GBFXT", stage: "at_sea", label: "At sea", risk: "on_track", owner: "NS", carrier: "Maersk", vessel: "Mumbai Express 246W", etd: -15 * DAY, transit: 27, usd: 38400, incoterm: "CIF", terms: "CAD", packages: "1,200 × 20 kg bags", netKg: 24000, boxes: [1, "20′ GP"], hs: "1006.30" }),
  S({ ref: "EXP-0386", customer: "Rotterdam Ingredients BV", cargo: "Turmeric powder, 16 MT", cls: "Spices", pol: "INNSA", pod: "NLRTM", stage: "at_sea", label: "At sea", risk: "on_track", owner: "PK", carrier: "MSC", vessel: "Gülsün 2646W", etd: -16 * DAY, transit: 24, usd: 44800, incoterm: "CFR", terms: "DP", packages: "640 × 25 kg bags", netKg: 16000, boxes: [1, "20′ GP"], hs: "0910.30" }),
  S({ ref: "EXP-0385", customer: "Durban Hardware Imports", cargo: "Forged hand tools", cls: "Engineering", pol: "INNSA", pod: "ZADUR", stage: "at_sea", label: "At sea", risk: "on_track", owner: "AR", carrier: "CMA CGM", vessel: "Durban Star 0DR2", etd: -7 * DAY, transit: 16, usd: 57300, incoterm: "FOB", terms: "CAD", packages: "860 cartons on 30 pallets", netKg: 14200, boxes: [1, "20′ GP"], hs: "8205.59" }),

  // planning
  S({ ref: "EXP-0429", customer: "Demo Textile Co.", cargo: "Polyester yarn 150D", cls: "Textiles", pol: "INMAA", pod: "KRPUS", stage: "planning", label: "Planning", risk: "on_track", owner: "NS", etd: 16 * DAY, transit: 14, usd: 69000, incoterm: "CFR", terms: "LC at sight", packages: "820 cartons on 41 pallets", netKg: 18000, boxes: [1, "40′ HC"], hs: "5402.47" }),
  S({ ref: "EXP-0428", customer: "Demo Hanseatic Pharma Trading", cargo: "Ibuprofen API, 8 MT", cls: "Pharma", pol: "INNSA", pod: "NLRTM", stage: "planning", label: "Planning", risk: "on_track", owner: "PK", etd: 18 * DAY, transit: 21, usd: 176000, incoterm: "CIF", terms: "LC at sight", packages: "320 × 25 kg fibre drums", netKg: 8000, boxes: [1, "20′ GP"], hs: "2916.39" }),
  S({ ref: "EXP-0427", customer: "Demo Gulf Spice Traders LLC", cargo: "Coriander seeds, 15 MT", cls: "Spices", pol: "INMUN", pod: "AEJEA", stage: "planning", label: "Planning", risk: "on_track", owner: "AM", etd: 14 * DAY, transit: 6, usd: 33000, incoterm: "CFR", terms: "CAD", packages: "600 × 25 kg bags", netKg: 15000, boxes: [1, "20′ GP"], hs: "0909.21" }),
  S({ ref: "EXP-0426", customer: "Demo Auto Parts LLC", cargo: "Steel flanges ASTM A105", cls: "Engineering", pol: "INMUN", pod: "USSAV", stage: "planning", label: "Planning", risk: "on_track", owner: "AR", etd: 20 * DAY, transit: 28, usd: 97000, incoterm: "FOB", terms: "DP", packages: "28 crates", netKg: 17500, boxes: [1, "20′ GP"], hs: "7307.91" }),

  // booking
  S({ ref: "EXP-0424", customer: "Lisbon Casa Ceramics", cargo: "Glazed wall tiles", cls: "Building materials", pol: "INMUN", pod: "PTLIS", stage: "booking", label: "Booking", risk: "on_track", owner: "RS", carrier: "MSC", etd: 9 * DAY, transit: 24, usd: 58000, incoterm: "FOB", terms: "DP", packages: "1,100 cartons on 44 pallets", netKg: 24000, boxes: [2, "20′ GP"], hs: "6908.90" }),
  S({ ref: "EXP-0423", customer: "Antwerp Polymers NV", cargo: "PVC resin, 2 × 40′", cls: "Chemicals", pol: "INPAV", pod: "BEANR", stage: "booking", label: "Booking", risk: "on_track", owner: "NS", carrier: "Hapag-Lloyd", etd: 10 * DAY, transit: 22, usd: 66000, incoterm: "CIF", terms: "DP", packages: "2,000 × 25 kg bags", netKg: 50000, boxes: [2, "40′ HC"], hs: "3904.10" }),
  S({ ref: "EXP-0422", customer: "Kobe Precision Tools KK", cargo: "Gear blanks, forged", cls: "Engineering", pol: "INNSA", pod: "JPUKB", stage: "booking", label: "Booking", risk: "on_track", owner: "RS", carrier: "ONE", etd: 8 * DAY, transit: 18, usd: 88000, incoterm: "CIF", terms: "LC 60 days", packages: "30 crates", netKg: 18900, boxes: [1, "20′ GP"], hs: "7326.19" }),

  // docs
  S({ ref: "EXP-0420", customer: "Demo Al Safa Foodstuff", cargo: "Fennel seeds, 10 MT", cls: "Spices", pol: "INMUN", pod: "AEJEA", stage: "docs", label: "Docs", risk: "on_track", owner: "AR", carrier: "Maersk", vessel: "Seago Pune 249W", etd: 6 * DAY, transit: 6, usd: 29500, incoterm: "CFR", terms: "CAD", packages: "400 × 25 kg bags", netKg: 10000, boxes: [1, "20′ GP"], hs: "0909.61" }),
  S({ ref: "EXP-0419", customer: "Marseille Textile SARL", cargo: "Linen-blend fabric", cls: "Textiles", pol: "INNSA", pod: "FRFOS", stage: "docs", label: "Docs", risk: "on_track", owner: "AM", carrier: "CMA CGM", vessel: "Marco Polo 0FL9W", etd: 7 * DAY, transit: 22, usd: 81000, incoterm: "CIF", terms: "DA 60 days", packages: "260 rolls", netKg: 13000, boxes: [1, "40′ GP"], hs: "5309.29" }),
  S({ ref: "EXP-0417", customer: "Baltic Pharma Distribution", cargo: "Amoxicillin trihydrate, 6 MT", cls: "Pharma", pol: "INNSA", pod: "PLGDN", stage: "docs", label: "Docs", risk: "on_track", owner: "NS", carrier: "Maersk", vessel: "Edinburg 251W", etd: 9 * DAY, transit: 30, usd: 142000, incoterm: "CIF", terms: "LC at sight", packages: "240 × 25 kg fibre drums", netKg: 6000, boxes: [1, "20′ GP"], hs: "2941.10" }),

  // customs
  S({ ref: "EXP-0416", customer: "Houston Pump Supply", cargo: "Mechanical seals", cls: "Engineering", pol: "INNSA", pod: "USHOU", stage: "customs", label: "Customs", risk: "on_track", owner: "RS", carrier: "Hapag-Lloyd", vessel: "Houston Express 054W", etd: 4 * DAY, transit: 34, usd: 76000, incoterm: "FOB", terms: "CAD", packages: "120 cartons on 12 pallets", netKg: 4200, boxes: [1, "20′ GP"], hs: "8484.20" }),
  S({ ref: "EXP-0414", customer: "Felixstowe Fine Foods", cargo: "Mango pulp, aseptic", cls: "Food", pol: "INMUN", pod: "GBFXT", stage: "customs", label: "Customs", risk: "on_track", owner: "NS", carrier: "Maersk", vessel: "Mumbai Express 248W", etd: 3.5 * DAY, transit: 27, usd: 45600, incoterm: "CIF", terms: "CAD", packages: "80 × 215 kg aseptic drums", netKg: 17200, boxes: [1, "20′ GP"], hs: "2008.99" }),

  // arrived
  S({ ref: "EXP-0395", customer: "Demo Jebel Ali Polymers FZE", cargo: "LLDPE film rolls", cls: "Chemicals", pol: "INMUN", pod: "AEJEA", stage: "arrived", label: "Arrived", risk: "on_track", owner: "AR", carrier: "Evergreen", vessel: "Ever Lambent 0630W", etd: -8 * DAY, transit: 6, usd: 52000, incoterm: "CFR", terms: "Advance", packages: "180 rolls on 45 pallets", netKg: 21000, boxes: [1, "40′ HC"], hs: "3920.10" }),
  S({ ref: "EXP-0392", customer: "Durban Hardware Imports", cargo: "Garden tools", cls: "Engineering", pol: "INNSA", pod: "ZADUR", stage: "arrived", label: "Arrived", risk: "on_track", owner: "AR", carrier: "CMA CGM", vessel: "Durban Star 0DR0", etd: -17 * DAY, transit: 16, usd: 49000, incoterm: "FOB", terms: "CAD", packages: "940 cartons on 32 pallets", netKg: 15600, boxes: [1, "20′ GP"], hs: "8201.90" }),

  // payment
  S({ ref: "EXP-0383", customer: "Rotterdam Ingredients BV", cargo: "Cumin powder, 14 MT", cls: "Spices", pol: "INNSA", pod: "NLRTM", stage: "payment", label: "Delivered", risk: "on_track", owner: "PK", carrier: "MSC", vessel: "Gülsün 2642W", etd: -32 * DAY, transit: 24, usd: 41000, incoterm: "CFR", terms: "DP", packages: "560 × 25 kg bags", netKg: 14000, boxes: [1, "20′ GP"], hs: "0909.32" }),
  S({ ref: "EXP-0381", customer: "Demo Porto Santos Bombas", cargo: "Submersible pumps", cls: "Engineering", pol: "INNSA", pod: "BRSSZ", stage: "payment", label: "Delivered", risk: "on_track", owner: "AR", carrier: "MSC", vessel: "Aurora 0443W", etd: -45 * DAY, transit: 32, usd: 163000, incoterm: "CIF", terms: "DA 60 days", packages: "36 crates", netKg: 24800, boxes: [1, "40′ HC"], hs: "8413.70" }),
];

// ---------- helpers ----------

const SUPPLIER: Record<string, string> = {
  Chemicals: "Demo Konkan Solvents Pvt Ltd",
  Pharma: "Demo Deccan Fine Chem Ltd",
  Spices: "Unjha Agro Processors",
  Textiles: "Coimbatore Spinning Mills",
  Engineering: "Demo Rajkot Forgings Pvt Ltd",
  "Building materials": "Morbi Tile Works",
  Food: "Karnal Agro Foods",
};

const SUPPLIER_DOCS: Record<string, [string, string]> = {
  Chemicals: ["SDS + COA received", "Supplier lot"],
  Pharma: ["COA + GMP certificate received", "Batch"],
  Spices: ["Lab report received", "Lot"],
  Textiles: ["Mill test report received", "Lot"],
  Engineering: ["Mill test certificates received", "Heat no."],
  "Building materials": ["Test report received", "Batch"],
  Food: ["Lab report received", "Lot"],
};

const CARRIER_PREFIX: Record<string, string> = { "Hapag-Lloyd": "HLXU", Maersk: "MSKU", MSC: "MSCU", "CMA CGM": "CMAU", ONE: "ONEU", Evergreen: "EGHU" };

function hash(s: string): number {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
}

/** ISO 6346 check digit for a 4-letter owner code + 6 digits. */
export function iso6346CheckDigit(code10: string): number {
  const letter: Record<string, number> = {};
  let v = 10;
  for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
    if (v % 11 === 0) v++;
    letter[ch] = v++;
  }
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const ch = code10[i];
    const n = /\d/.test(ch) ? Number(ch) : letter[ch];
    sum += n * 2 ** i;
  }
  return (sum % 11) % 10;
}

function containerNo(prefix: string, seed: number): string {
  const serial = String(seed % 1_000_000).padStart(6, "0");
  const body = prefix + serial;
  return body + iso6346CheckDigit(body);
}

function num(n: number): string {
  return n.toLocaleString("en-US");
}

function usd(n: number): Money {
  return { amount: `${n}.0000`, currency: "USD" };
}

function shortPort(code: string): string {
  return PORTS[code]?.name.split(",")[0] ?? code;
}

// ---------- plan steps ----------

const STAGE_DONE_THROUGH: Record<ShipmentStage, string | null> = {
  planning: null,
  booking: "supplier_docs",
  docs: "booking",
  customs: "vgm",
  at_sea: "sailed",
  arrived: "arrival",
  payment: "free_days",
};

interface StepDef {
  key: string;
  title: string;
  note: string;
  who: string;
  /** ms relative to ETD/ETA, resolved below. */
  at: number;
  cutoff?: boolean;
  /** Payment-side: shown on timeline/calendar as a payment date. */
  include: boolean;
}

function planSteps(s: Seed, etd: number, eta: number): StepDef[] {
  const piNo = `PI-${2600 + (hash(s.ref) % 400)}`;
  const [supTitle, lotLabel] = SUPPLIER_DOCS[s.cls] ?? ["Supplier documents received", "Lot"];
  const box = `${s.boxes[0]} × ${s.boxes[1]}`;
  const vessel = s.vessel ?? "Vessel to be confirmed";
  const terms = s.terms === "Advance" ? "Documents to buyer" : `Documents to bank (${s.terms.split(" ")[0]})`;
  return [
    { key: "order", title: "Order confirmed", note: s.netKg ? `${piNo} · ${num(s.netKg / 1000)} MT net` : `${piNo} · quantity not stated`, who: "Us", at: etd - 12 * DAY, include: true },
    { key: "supplier_docs", title: supTitle, note: `${lotLabel} ${s.ref.slice(4)}-${(hash(s.ref) % 90) + 10}`, who: "Supplier", at: etd - 8 * DAY, include: true },
    { key: "booking", title: "Booking confirmed", note: `${s.carrier ?? "Carrier to be chosen"}${s.dg ? " · DG acceptance granted" : " · space confirmed"}`, who: "Forwarder", at: etd - 6 * DAY, include: true },
    { key: "cargo_ready", title: s.dg ? "Drums labelled, cargo ready" : "Cargo ready", note: s.dg ? `Class ${s.dg.class} labels + UN marks photographed` : "Packed and photographed for the packing list", who: "Supplier", at: etd - 2 * DAY, include: true },
    { key: "dg", title: "DG declaration to carrier", note: "IMDG 5.4 · drafted, not yet confirmed", who: "Forwarder", at: etd - 34 * HOUR, cutoff: true, include: !!s.dg },
    { key: "si", title: "SI cut-off", note: "Generated from invoice + packing list", who: "Forwarder", at: etd - 29 * HOUR, cutoff: true, include: true },
    { key: "vgm", title: "VGM cut-off", note: `${box} · weighbridge booked`, who: "Forwarder", at: etd - 22 * HOUR, cutoff: true, include: true },
    { key: "leo", title: "Shipping bill · LEO", note: "CHA files from approved data pack", who: "CHA", at: etd - 12 * HOUR, include: true },
    { key: "gate_in", title: "Gate-in · loaded on board", note: vessel, who: "Carrier", at: etd - 6 * HOUR, cutoff: true, include: true },
    { key: "bl_draft", title: "BL draft approved", note: "Checked against invoice + packing list", who: "Us", at: etd - 2 * HOUR, include: true },
    { key: "insurance", title: "Insurance certificate", note: `${s.incoterm} · 110% of invoice value`, who: "Insurer", at: etd, include: s.incoterm === "CIF" || s.incoterm === "CIP" },
    { key: "sailed", title: "Sailed", note: `${s.carrier ?? "Carrier"} · ${vessel}`, who: "Carrier", at: etd, include: true },
    { key: "docs_bank", title: terms, note: "Courier originals after BL release", who: "Us", at: etd + 5 * DAY, include: true },
    { key: "arrival", title: `Arrival at ${shortPort(s.pod)}`, note: "Carrier events · 14 free days", who: "Carrier", at: eta, include: true },
    { key: "free_days", title: "Free days end", note: "Buyer collects the delivery order", who: "Buyer", at: eta + 6 * DAY, cutoff: true, include: true },
    { key: "payment", title: s.terms === "Advance" ? "Advance received" : "Payment received", note: `${formatMoney(usd(s.usd), { decimals: 0 })} · ${s.terms}`, who: "Buyer", at: eta + 20 * DAY, include: true },
  ];
}

function buildSteps(s: Seed, now: number): TimelineStep[] {
  const etd = now + s.etd;
  const eta = etd + s.transit * DAY;
  const defs = planSteps(s, etd, eta).filter((d) => d.include);
  for (const d of defs) {
    if (s.at?.[d.key] !== undefined) d.at = now + s.at[d.key];
    if (s.next?.key === d.key) d.at = now + s.next.in;
  }
  // Steps before the stage's checkpoint (or the explicit doneThrough) are done.
  const through = s.doneThrough ?? STAGE_DONE_THROUGH[s.stage];
  const throughIdx = through ? defs.findIndex((d) => d.key === through) : -1;
  let firstOpen = true;
  return defs.map((d, i) => {
    let done = i <= throughIdx;
    if (s.stage === "at_sea" && d.key === "docs_bank") done = d.at < now;
    if (s.next?.key === d.key) done = false;
    let state: StepState = done ? "done" : "next";
    if (!done) {
      const left = d.at - now;
      const forced = s.next?.key === d.key && s.risk !== "on_track";
      if (left < 0 || (d.cutoff && left < 24 * HOUR) || forced) state = "risk";
      else if (firstOpen) state = "now";
      firstOpen = false;
    }
    const note = d.key === "dg" && done ? "IMDG 5.4 · accepted by carrier" : d.note;
    // Done steps always happened in the past (e.g. VGM filed early for a shipment already in customs).
    const at = done ? Math.min(d.at, now - (throughIdx - i + 1) * 3 * HOUR) : d.at;
    return { key: d.key, title: d.title, note, who: d.who, at: new Date(at).toISOString(), state, cutoff: !!d.cutoff };
  });
}

// ---------- documents ----------

type DocDef = [key: string, name: string, owner: string, group: string, readyStep: string];

type DocRuleInput = Pick<Seed, "ref" | "cls" | "dg" | "pod" | "incoterm" | "terms">;

function docDefs(s: DocRuleInput): DocDef[] {
  const defs: DocDef[] = [
    ["ci", "Commercial invoice", "Us", "Commercial", "booking"],
    ["pl", "Packing list", "Us", "Commercial", "booking"],
  ];
  if (s.terms !== "Advance" && !s.terms.startsWith("LC")) defs.push(["boe", "Bill of exchange", "Us", "Commercial", "docs_bank"]);
  if (s.dg) defs.push(["dgd", "Dangerous goods declaration", "Forwarder", "Dangerous goods", "dg"], ["sds", "Safety data sheet (SDS)", "Supplier", "Dangerous goods", "supplier_docs"]);
  if (s.cls === "Pharma") defs.push(["coa", "Certificate of analysis", "Supplier", "Quality", "supplier_docs"], ["gmp", "GMP certificate", "Supplier", "Quality", "supplier_docs"]);
  if (s.cls === "Spices" || s.cls === "Food") defs.push(["phyto", "Phytosanitary certificate", "Plant quarantine", "Quality", "leo"], ["lab", "Lab analysis report", "Lab", "Quality", "supplier_docs"]);
  if (s.cls === "Engineering") defs.push(["mtc", "Mill test certificate 3.1", "Supplier", "Quality", "supplier_docs"]);
  if (s.cls === "Textiles") defs.push(["mtr", "Mill test report", "Supplier", "Quality", "supplier_docs"]);
  if (s.cls === "Building materials") defs.push(["test", "Test report", "Lab", "Quality", "supplier_docs"]);
  defs.push(
    ["si", "Shipping instructions", "Forwarder", "Transport & customs", "si"],
    ["bl", "BL draft", "Carrier", "Transport & customs", "bl_draft"],
    ["sb", "Shipping bill · LEO", "CHA", "Transport & customs", "leo"],
    ["coo", "Certificate of origin", "Chamber", "Origin & finance", s.ref === "EXP-0415" ? "supplier_docs" : "booking"],
  );
  if (s.incoterm === "CIF" || s.incoterm === "CIP") defs.push(["ins", "Insurance certificate", "Insurer", "Origin & finance", "insurance"]);
  return defs;
}

const GROUP_ORDER = ["Commercial", "Dangerous goods", "Quality", "Transport & customs", "Origin & finance"];

function rulePack(s: DocRuleInput): string {
  const region: Record<string, string> = { DE: "EU", NL: "EU", BE: "EU", PL: "EU", FR: "EU", PT: "EU", GB: "UK", US: "US", AE: "GCC", SA: "GCC", KR: "Korea", JP: "Japan", BR: "Mercosur", ZA: "SACU" };
  const to = region[s.pod.slice(0, 2)] ?? s.pod.slice(0, 2);
  const what = s.dg ? "DG chemicals" : s.cls === "Spices" || s.cls === "Food" ? "Food & agri" : s.cls;
  return `${what} → ${to}`;
}

function buildRequirements(s: Seed, steps: TimelineStep[], now: number): ShipmentRequirements {
  const byKey = new Map(steps.map((st) => [st.key, st]));
  const docs = docDefs(s).map(([key, name, owner, group, ready]): RequiredDocument & { group: string } => {
    const st = byKey.get(ready);
    let status: RequiredDocument["status"] = "todo";
    if (!st || st.state === "done") status = "verified";
    else if (st.state === "now" || st.state === "risk" || Date.parse(st.at) - now < 48 * HOUR) status = "awaited";
    if (s.ref === "EXP-0418" && key === "coo") status = "verified";
    if (s.ref === "EXP-0418" && (key === "si" || key === "bl")) status = "todo";
    let document_id: string | null = status === "todo" ? null : `doc-${key}-${s.ref.slice(4)}`;
    let note: string | undefined;
    if (s.ref === "EXP-0409" && key === "bl") {
      status = "mismatch";
      document_id = "doc-bl-0409";
      note = "2 fields disagree with the invoice";
    }
    if (status === "awaited" && owner === "Us") status = "todo";
    if (status === "todo") document_id = null;
    return { key, name, owner, status, document_id, note, group };
  });
  const groups = GROUP_ORDER.map((g) => ({ name: g, docs: docs.filter((d) => d.group === g).map((d): RequiredDocument => ({ key: d.key, name: d.name, owner: d.owner, status: d.status, document_id: d.document_id, note: d.note })) })).filter((g) => g.docs.length > 0);
  return { rule_pack: rulePack(s), verified: docs.filter((d) => d.status === "verified").length, total: docs.length, groups };
}

// ---------- messages, tasks, approvals ----------

const FORWARDER = "Demo BlueWave Logistics";
const CHA = "Shah Customs (CHA)";

function buildMessages(s: Seed, now: number): ShipmentMessage[] {
  const n = s.ref.slice(4);
  const out: ShipmentMessage[] = [];
  const add = (i: number, channel: ShipmentMessage["channel"], from: string, subject: string, snippet: string, hoursAgo: number, unread = false) =>
    out.push({ id: `msg-${n}-${i}`, thread_id: `thr-${n}-${i}`, channel, from, subject, snippet, at: new Date(now - hoursAgo * HOUR).toISOString(), unread });
  const order = ["planning", "booking", "docs", "customs", "at_sea", "arrived", "payment"].indexOf(s.stage);
  add(1, "email", s.customer, `PO for ${s.ref} · ${s.cargo}`, `Please find our purchase order attached. ${s.incoterm} ${shortPort(s.pod)}, ${s.terms}.`, 24 * 14);
  if (order >= 1) add(2, "email", FORWARDER, `Re: ${s.ref} booking · ${s.carrier ?? "carrier"}`, s.stage === "booking" ? "Space requested on the next sailing; waiting for the carrier to confirm." : `Booking confirmed with ${s.carrier}. Cut-offs attached.`, 24 * 6);
  if (s.dg) add(3, "email", FORWARDER, `DGD for ${s.ref}`, "Draft DG declaration attached for your check before we submit to the carrier.", 5, s.ref === "EXP-0418");
  if (order >= 2) add(4, "whatsapp", SUPPLIER[s.cls] ?? "Supplier", `${s.ref} cargo photos`, "Cargo packed and labelled, photos attached. Truck booked for stuffing.", 20);
  if (order >= 3) add(5, "email", CHA, `Checklist · ${s.ref}`, "Shipping bill checklist attached. Please confirm HS code and FOB value.", 30);
  if (s.ref === "EXP-0409") add(6, "email", "ONE Line · documentation", "BL draft · EXP-0409", "Please review the attached BL draft and confirm within 48 hours.", 9, true);
  if (order >= 4) add(7, "email", s.carrier ?? "Carrier", `${s.ref} · vessel sailed`, `${s.vessel} sailed. Tracking events will follow.`, Math.max(1, -s.etd / HOUR - 2));
  if (order >= 5) add(8, "email", s.customer, `${s.ref} arrived`, "Container discharged. Please send the original documents.", 30);
  if (s.ref === "EXP-0384") add(9, "whatsapp", s.customer, "Balance payment", "Payment will be released next week after our finance review.", 50, true);
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

function buildTasks(s: Seed, steps: TimelineStep[]): ShipmentTask[] {
  const owner = PEOPLE[s.owner];
  const n = s.ref.slice(4);
  const tasks: ShipmentTask[] = [];
  if (s.ask) tasks.push({ id: `task-${n}-ask`, title: `Review: ${s.ask.title}`, assignee: owner, due_at: steps.find((x) => x.state === "risk")?.at ?? steps.find((x) => x.state !== "done")?.at ?? steps[0].at, done: false, suggested_by_ai: true });
  const open = steps.filter((x) => x.state !== "done").slice(0, 3);
  for (const st of open) tasks.push({ id: `task-${n}-${st.key}`, title: st.who === "Us" ? st.title : `Follow up with ${st.who.toLowerCase()}: ${st.title.toLowerCase()}`, assignee: owner, due_at: st.at, done: false, suggested_by_ai: st.who !== "Us" });
  const done = steps.filter((x) => x.state === "done").slice(-2);
  for (const st of done) tasks.push({ id: `task-${n}-${st.key}`, title: `Confirm ${st.title.toLowerCase()}`, assignee: owner, due_at: st.at, done: true, suggested_by_ai: false });
  return tasks;
}

// ---------- the shipment file ----------

const STAGE_PILL_TONE: Record<ShipmentStage, Tone> = { planning: "neutral", booking: "info", docs: "info", customs: "warn", at_sea: "info", arrived: "ok", payment: "ok" };

const CONTACTS = ["Jonas Weber", "Lena Vogel", "Min-jun Park", "Omar Haddad", "Inês Costa", "Pieter de Vries", "Hiro Tanaka", "Claire Martin", "Sipho Ndlovu", "Tom Hughes", "Maria Lopez", "Anna Nowak"];

function buildFile(s: Seed, steps: TimelineStep[], req: ShipmentRequirements, now: number): ShipmentDetail {
  const etd = now + s.etd;
  const eta = etd + s.transit * DAY;
  const owner = PEOPLE[s.owner];
  const h = hash(s.ref);
  const open = steps.filter((x) => x.state !== "done");
  const firstOpen = open[0];
  const nextAt = s.next ? now + s.next.in : Date.parse(firstOpen?.at ?? new Date(eta).toISOString());
  const left = nextAt - now;
  const nextTone: Tone = left < 0 ? "block" : left < 24 * HOUR ? (s.risk === "blocking" ? "block" : "warn") : left < 72 * HOUR && s.risk !== "on_track" ? (s.risk === "blocking" ? "block" : "warn") : "neutral";
  const nextLabel = s.next?.label ?? (firstOpen ? shortStep(firstOpen) : "Closed");
  const waiting = s.waiting ?? (firstOpen ? (firstOpen.who === "Us" ? "Us" : firstOpen.who) : "—");
  const progress = s.stage === "at_sea" ? Math.min(1, Math.max(0, (now - etd) / (eta - etd))) : ["arrived", "payment"].includes(s.stage) ? 1 : 0;

  const pre = steps.filter((x) => ["order", "supplier_docs", "booking", "cargo_ready", "dg", "si", "vgm", "gate_in", "bl_draft"].includes(x.key));
  const preDone = pre.filter((x) => x.state === "done").length;
  const leo = steps.find((x) => x.key === "leo");
  const sailed = steps.find((x) => x.key === "sailed")?.state === "done";
  const mismatches = req.groups.flatMap((g) => g.docs).filter((d) => d.status === "mismatch");
  const arrived = steps.find((x) => x.key === "arrival")?.state === "done";
  const paid = steps.find((x) => x.key === "payment")?.state === "done";
  const phases: ShipmentDetail["phases"] = [
    { name: "Pre-shipment", status: `${preDone} of ${pre.length} done`, pct: preDone / pre.length, tone: preDone === pre.length ? "ok" : "action" },
    { name: "Export clearance", status: leo?.state === "done" ? "LEO granted" : "LEO pending", pct: leo?.state === "done" ? 1 : s.stage === "customs" || s.stage === "docs" ? 0.15 : 0, tone: leo?.state === "done" ? "ok" : s.stage === "customs" || s.stage === "docs" ? "warn" : "idle" },
    { name: "Ocean", status: arrived ? "Arrived" : sailed ? `${Math.round(progress * 100)}% of ${s.transit} days` : `${Math.round(s.transit)} days`, pct: arrived ? 1 : progress, tone: arrived ? "ok" : sailed ? "action" : "idle" },
    { name: "Payment", status: paid ? "Received" : s.stage === "payment" ? `${s.terms} · due` : `${s.terms} · after arrival`, pct: paid ? 1 : s.stage === "payment" ? 0.5 : 0, tone: paid ? "ok" : s.stage === "payment" ? (s.risk === "blocking" ? "warn" : "action") : "idle" },
  ];

  const buyerContact = CONTACTS[h % CONTACTS.length];
  const parties: Party[] = [
    { role: "Buyer", name: s.customer, contact: `${buyerContact} · purchasing`, id: slug(s.customer) },
    { role: "Supplier", name: SUPPLIER[s.cls] ?? "Supplier", contact: "Dispatch desk", id: slug(SUPPLIER[s.cls] ?? "supplier") },
    { role: "Forwarder", name: FORWARDER, contact: "Rohan Mehta · ops", id: "bluewave-logistics" },
    { role: "CHA", name: CHA, contact: "Kiran Shah", id: "shah-customs" },
  ];
  if (s.carrier) parties.push({ role: "Carrier", name: s.carrier, contact: "Export documentation", id: slug(s.carrier) });
  if (s.terms !== "Advance") parties.push({ role: "Bank", name: "Harbour Bank · Fort branch", contact: "Trade finance desk", id: "harbour-bank" });
  if (s.incoterm === "CIF" || s.incoterm === "CIP") parties.push({ role: "Insurer", name: "Coastline General Insurance", contact: "Marine cargo", id: "coastline-general" });

  const prefix = CARRIER_PREFIX[s.carrier ?? ""] ?? "TGHU";
  const stageIdx = ["planning", "booking", "docs", "customs", "at_sea", "arrived", "payment"].indexOf(s.stage);
  const boxStatus = ["Not released", "Not released", "Empty picked up", "Gated in", "On board", "Discharged", "Delivered"][stageIdx];
  const vgmDone = steps.find((x) => x.key === "vgm")?.state === "done";
  const perBox = s.netKg / s.boxes[0];
  const containers: Container[] =
    stageIdx < 2
      ? []
      : Array.from({ length: s.boxes[0] }, (_, i) => ({
          number: containerNo(prefix, (h >> 3) + i * 7919),
          type: s.boxes[1],
          seal: stageIdx >= 3 ? `SL${((h >> 5) + i * 131) % 900000 + 100000}` : null,
          vgm: vgmDone ? { value: num(Math.round(perBox * 1.08 + (s.boxes[1].startsWith("40") ? 3800 : 2200))), unit: "kg" } : null,
          status: boxStatus,
        }));

  const cutoffs = steps.filter((x) => x.cutoff).map((x) => ({ key: x.key, what: x.title.replace(" to carrier", "").replace(" · loaded on board", ""), at: x.at, done: x.state === "done" }));

  const approvals: ShipmentApproval[] = s.ask ? [{ id: s.ask.id, title: s.ask.title, summary: s.ask.summary, created_at: new Date(now - 2 * HOUR).toISOString() }] : [];

  const cifPlace = `${s.incoterm} ${shortPort(["EXW", "FCA", "FOB"].includes(s.incoterm) ? s.pol : s.pod)}`;
  const pills: ShipmentDetail["pills"] = [{ label: s.label, tone: s.risk === "blocking" && s.label === "Mismatch" ? "block" : STAGE_PILL_TONE[s.stage] }];
  if (s.dg) pills.push({ label: `DG · Class ${s.dg.class} · UN ${s.dg.un}`, tone: "block" });

  return {
    id: s.ref,
    ref: s.ref,
    customer: s.customer,
    cargo: s.cargo,
    cargo_class: s.cls,
    dg: !!s.dg,
    pol: s.pol,
    pod: s.pod,
    stage: s.stage,
    stage_label: s.label,
    risk: s.risk,
    risk_reason: s.reason ?? "",
    next_deadline: { label: nextLabel, at: new Date(nextAt).toISOString(), tone: nextTone },
    docs: { done: req.verified, total: req.total },
    waiting_on: waiting,
    owner,
    carrier: s.carrier ?? null,
    vessel: s.vessel ?? null,
    progress,
    etd: new Date(etd).toISOString(),
    eta: new Date(eta).toISOString(),
    value: usd(s.usd),
    incoterm: s.incoterm,
    payment_terms: s.terms,
    gates: {
      blocking_findings: mismatches.length,
      finding_document_id: mismatches[0]?.document_id ?? null,
      leo: leo?.state === "done",
      sailed,
    },

    pol_name: PORTS[s.pol]?.name ?? s.pol,
    pod_name: PORTS[s.pod]?.name ?? s.pod,
    dg_info: s.dg ? { un: s.dg.un, class: s.dg.class, packing_group: s.dg.pg } : null,
    pills,
    headline: `${s.customer} · ${s.dg ? s.cargo.replace(/(\d+) drums/, "$1 × 200 L drums") : s.cargo} · ${cifPlace} · ${s.terms}`,
    people: [
      { ...PEOPLE.PK, name: s.owner === "PK" ? "Priya Kapoor (you)" : "Priya Kapoor", role: "You" },
      ...(s.owner !== "PK" ? [{ ...owner, role: "Owner" }] : []),
      { initials: "BW", name: FORWARDER, role: "Forwarder" },
      { initials: "SC", name: CHA, role: "CHA" },
      { initials: initials(s.customer), name: s.customer, role: "Buyer" },
    ],
    people_note: s.owner === "PK" ? "You, forwarder, CHA, buyer" : `You, ${owner.name.split(" ")[0]}, forwarder, CHA, buyer`,
    ai_summary: summaryFor(s, firstOpen),
    voyage: s.carrier && s.vessel ? { carrier: s.carrier, vessel: s.vessel, transit_days: Math.round(s.transit) } : null,
    phases,
    parties,
    cargo_details: {
      description: s.dg ? `${s.dg.name} · UN ${s.dg.un} · Class ${s.dg.class} · PG ${s.dg.pg}` : s.cargo,
      hs_code: s.hs,
      packages: s.packages,
      net_weight: s.netKg ? { value: num(s.netKg), unit: "kg" } : { value: "Not stated", unit: "" },
      gross_weight: s.netKg ? { value: num(Math.round(s.netKg * 1.06)), unit: "kg" } : { value: "Not stated", unit: "" },
    },
    booking: s.carrier && s.vessel ? { number: `${prefix.slice(0, 3)}${(h % 9_000_000) + 1_000_000}`, carrier: s.carrier, vessel: s.vessel, confirmed_at: steps.find((x) => x.key === "booking")?.at ?? new Date(etd).toISOString() } : null,
    containers,
    cutoffs,
    approvals,
    counts: { messages: 0, tasks_open: 0 },
    last_check: null,
  };
}

function summaryFor(s: Seed, firstOpen?: TimelineStep): ShipmentDetail["ai_summary"] {
  const approval = s.ask ? { label: s.ask.title.startsWith("Chaser") ? "Approve chaser" : "Review in Approvals", href: `/approvals?id=${s.ask.id}` } : null;
  if (s.ref === "EXP-0418")
    return {
      headline: "On track, with one risk.",
      text: "The DG declaration is due to Hapag-Lloyd in 14 h and the forwarder hasn't confirmed it. All other cut-offs are covered. A chaser is drafted, and the DGD was checked against the SDS: UN number, class and packing group match.",
      action: approval,
    };
  if (s.ref === "EXP-0409")
    return {
      headline: "Needs action.",
      text: "The BL draft from ONE disagrees with the commercial invoice on consignee address and net weight. The LC needs them to match. A correction request to the carrier is drafted and waiting for you.",
      action: { label: "Review BL draft", href: "/documents/doc-bl-0409" },
    };
  if (s.risk === "blocking") return { headline: "Needs action.", text: `${s.reason}. A follow-up is drafted and waiting for you.`, action: approval };
  if (s.risk === "watch") return { headline: "On track, with one risk.", text: `${s.reason}. Everything else is covered.${s.ask ? " A follow-up is drafted." : ""}`, action: approval };
  return { headline: "On track.", text: `Every cut-off so far was met and the documents match.${firstOpen ? ` Next: ${firstOpen.title.toLowerCase()}.` : ""}`, action: null };
}

function shortStep(st: TimelineStep): string {
  const map: Record<string, string> = { order: "Order confirmation", supplier_docs: "Supplier documents", booking: "Booking confirmation", cargo_ready: "Cargo ready", leo: "Shipping bill LEO", arrival: `ETA ${st.title.replace("Arrival at ", "")}`, free_days: "Free days end", payment: "Payment due" };
  return map[st.key] ?? st.title;
}

function slug(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");
}

function initials(s: string): string {
  return s.split(/\s+/).filter((w) => /^[A-Z]/.test(w)).slice(0, 2).map((w) => w[0]).join("");
}

// ---------- public ----------

export interface ShipmentBundle {
  detail: ShipmentDetail;
  steps: TimelineStep[];
  requirements: ShipmentRequirements;
  messages: ShipmentMessage[];
  tasks: ShipmentTask[];
}

function bundle(s: Seed, now: number): ShipmentBundle {
  const steps = buildSteps(s, now);
  const requirements = buildRequirements(s, steps, now);
  const messages = buildMessages(s, now);
  const tasks = buildTasks(s, steps);
  const detail = buildFile(s, steps, requirements, now);
  detail.counts = { messages: messages.length, tasks_open: tasks.filter((t) => !t.done).length };
  return { detail, steps, requirements, messages, tasks };
}

/** Every demo shipment, built relative to `now`. */
export function shipmentBundles(now = Date.now()): ShipmentBundle[] {
  return SEEDS.map((s) => bundle(s, now));
}

/**
 * What the rule packs will ask for on a lane, before the shipment exists (New shipment form).
 * Same rules the demo files are built with: cargo class, DG, destination, Incoterm and payment terms.
 */
export function requiredDocuments(input: { cargo_class: string; dg: boolean; pod: string; incoterm: string; payment_terms: string }): { rule_pack: string; count: number; names: string[] } {
  const s: DocRuleInput = {
    ref: "new",
    cls: input.cargo_class,
    dg: input.dg ? { un: "", class: "", pg: "", name: "" } : undefined,
    pod: input.pod,
    incoterm: input.incoterm,
    terms: input.payment_terms,
  };
  const defs = docDefs(s);
  return { rule_pack: rulePack(s), count: defs.length, names: defs.map((d) => d[1]) };
}

/** A new shipment in planning, from the "New shipment" form. */
export function newShipmentBundle(
  ref: string,
  input: { customer: string; cargo: string; cargo_class: string; pol: string; pod: string; incoterm: string; payment_terms: string; usd: number; dg?: { un: string; class: string } | null },
  owner: keyof typeof PEOPLE,
  now = Date.now(),
): ShipmentBundle {
  return bundle(
    {
      ref,
      customer: input.customer,
      cargo: input.cargo,
      cls: input.cargo_class,
      dg: input.dg ? { un: input.dg.un, class: input.dg.class, pg: "Not stated", name: input.cargo } : undefined,
      pol: input.pol,
      pod: input.pod,
      stage: "planning",
      label: "Planning",
      risk: "on_track",
      owner,
      etd: 21 * DAY,
      transit: transitDays(input.pol, input.pod),
      usd: input.usd,
      incoterm: input.incoterm,
      terms: input.payment_terms,
      packages: "To be confirmed",
      netKg: 0,
      boxes: [1, "20′ GP"],
      hs: "Not stated",
      next: { key: "order", label: "Proforma to buyer", in: 2 * DAY },
      waiting: "Us",
    },
    now,
  );
}

/** Rough sea transit from great-circle distance at ~14 knots plus port time. */
export function transitDays(pol: string, pod: string): number {
  const a = PORTS[pol];
  const b = PORTS[pod];
  if (!a || !b) return 21;
  const rad = Math.PI / 180;
  const d = Math.acos(Math.min(1, Math.sin(a.lat * rad) * Math.sin(b.lat * rad) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((a.lon - b.lon) * rad))) * 3440;
  return Math.max(5, Math.round((d * 1.8) / (14 * 24) + 2));
}
