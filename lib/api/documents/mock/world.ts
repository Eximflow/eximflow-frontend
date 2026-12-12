/**
 * The synthetic trade world behind the documents demo: Demo Exports (India pack) shipping to buyers in Germany,
 * the UAE, Brazil, Kenya, Vietnam, the USA and Peru, and importing from Japan. Every name, number and address is
 * invented; container numbers carry valid ISO 6346 check digits, waybills valid courier check digits.
 *
 * Catalogues (document types, canonical fields), the document check's rules, and the mappings from a shipment's
 * master data / a generated document's data / a received document's fields to check values live here too.
 */
import { sumDecimals } from "../logic/decimal";
import type { CheckRuleDef, CheckValue } from "../logic/consistency";
import type { CanonicalField, ComposeDocType, DocumentCategory, DocumentType, FieldDataType, FieldGroup, Json } from "../types";
import { partyId, purchaseOrderId, quotationId, salesOrderId, shipmentId } from "./ids";

/* ---------------- ISO 6346 container numbers ---------------- */

const LETTER_VALUES: Record<string, number> = (() => {
  const out: Record<string, number> = {};
  let v = 10;
  for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
    if (v % 11 === 0) v++;
    out[c] = v++;
  }
  return out;
})();

export function iso6346CheckDigit(first10: string): number {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const c = first10[i];
    const v = /\d/.test(c) ? Number(c) : LETTER_VALUES[c];
    sum += v * 2 ** i;
  }
  return (sum % 11) % 10;
}

export const container = (owner4: string, serial6: string) => `${owner4}${serial6}${iso6346CheckDigit(owner4 + serial6)}`;

/* ---------------- parties ---------------- */

export interface PartySpec {
  key: string;
  name: string;
  country: string;
  city: string;
  address: string[];
  postal: string | null;
  tax: { type: string; value: string } | null;
  /** The language this party's documents print in. */
  language: string;
}

export const MERIDIAN: PartySpec = {
  key: "meridian",
  name: "Demo Exports Private Limited",
  country: "IN",
  city: "Mumbai",
  address: ["Unit 1204, Tower B, Lotus Corporate Park", "Western Express Highway, Goregaon (E)"],
  postal: "400063",
  tax: { type: "GSTIN", value: "27AAJCM4821K1Z7" },
  language: "en",
};

const P = (key: string, name: string, country: string, city: string, address: string[], postal: string | null, tax: PartySpec["tax"], language: string): PartySpec => ({ key, name, country, city, address, postal, tax, language });

export const PARTIES = {
  rhein: P("rhein", "Demo Chemie Handel GmbH", "DE", "Hamburg", ["Am Sandtorkai 41"], "20457", { type: "EU_VAT", value: "DE318275643" }, "de"),
  alnoor: P("alnoor", "Demo Noor Trading LLC", "AE", "Dubai", ["Office 2207, Jumeirah Business Centre 3", "Jumeirah Lakes Towers"], null, { type: "TRN", value: "100384712900003" }, "ar"),
  paulista: P("paulista", "Demo Paulista Química Ltda", "BR", "São Paulo", ["Av. das Nações Unidas, 12901, 18º andar", "Brooklin Paulista"], "04578-910", { type: "CNPJ", value: "11.444.777/0001-61" }, "pt-BR"),
  savanna: P("savanna", "Demo Savanna Agro Supplies Ltd", "KE", "Nairobi", ["Mombasa Road, Godown 14, Syokimau"], "00200", { type: "KRA_PIN", value: "P051736284Q" }, "en"),
  saigon: P("saigon", "Saigon Coatings JSC", "VN", "Ho Chi Minh City", ["Lot C4, Tan Thuan Export Processing Zone", "District 7"], "700000", { type: "MST", value: "0312847569" }, "vi"),
  greatlakes: P("greatlakes", "Demo Great Lakes Polymers Inc.", "US", "Chicago", ["2200 W. Fulton Market, Suite 410"], "IL 60612", { type: "EIN", value: "36-4821937" }, "en-US"),
  andes: P("andes", "Demo Andes Industrial S.A.C.", "PE", "Lima", ["Av. Javier Prado Este 4600, Of. 1102", "Santiago de Surco"], "15023", { type: "RUC", value: "20604837215" }, "es"),
  kansai: P("kansai", "Demo Kansai Resin Co., Ltd.", "JP", "Osaka", ["3-6-1 Dosho-machi, Chuo-ku"], "541-0045", { type: "CORPORATE_NUMBER", value: "5120001184672" }, "ja"),
  gujarat: P("gujarat", "Gujarat Minerals & Oxides Pvt Ltd", "IN", "Vadodara", ["Plot 118, GIDC Estate, Makarpura"], "390010", { type: "GSTIN", value: "24AAGCG5129L1Z3" }, "en"),
} satisfies Record<string, PartySpec>;

export type PartyKey = keyof typeof PARTIES;

/* ---------------- shipments ---------------- */

export interface LineSpec {
  description: string;
  hs: string;
  qty: string;
  unit: string;
  packages: number;
  package_type: string;
  net_kg: string;
  gross_kg: string;
  cbm: string;
  unit_price: string;
  amount: string;
  origin: string;
  marks: string;
  sku: string;
  /** new document types: dangerous goods data on the line (UN number); absent = not dangerous. */
  dg?: { un: string };
}

export interface LcSpec {
  number: string;
  bank: string;
  bank_city: string;
  consignee: string[];
  goods_description: string;
  latest_shipment_days: number;
  expiry_days: number;
  amount: string;
  tolerance_pct: string;
  required: string[];
}

export interface ShipmentSpec {
  ref: string;
  id: string;
  direction: "export" | "import";
  seller: PartySpec;
  buyer: PartySpec;
  consignee: string[];
  notify: string[];
  incoterm: string;
  incoterm_place: string;
  payment_method: "advance" | "lc_sight" | "lc_usance" | "dp" | "da" | "open_account";
  payment_terms: string;
  currency: string;
  mode: "sea" | "air";
  pol: string;
  pod: string;
  pol_name: string;
  pod_name: string;
  lines: LineSpec[];
  containers: { number: string; size_type: string; seals: string[] }[];
  carrier: string | null;
  vessel: string | null;
  voyage: string | null;
  bl_number: string | null;
  etd_days: number;
  eta_days: number;
  lc: LcSpec | null;
  so_ref: string;
  sales_order_id: string;
  pi_number: string;
  customer_po: string | null;
  freight: string | null;
  insurance: string | null;
  freight_terms: string;
  /** new document types: what the shipment records for the pack documents. Absent = recorded; null = not recorded. */
  forwarder?: string | null;
  customs_broker?: string | null;
  /** "wood_ispm15" | "no_wood" | "bulk"; null = not set. */
  packing_material?: string | null;
  shipping_bill?: string | null;
  remittance_allocated?: boolean;
}

function ship(s: Omit<ShipmentSpec, "id" | "sales_order_id">): ShipmentSpec {
  return { ...s, id: shipmentId(s.ref), sales_order_id: salesOrderId(s.so_ref) };
}

const L = (description: string, hs: string, qty: string, unit: string, packages: number, package_type: string, net_kg: string, gross_kg: string, cbm: string, unit_price: string, amount: string, marks: string, sku: string, origin = "IN"): LineSpec => ({
  description,
  hs,
  qty,
  unit,
  packages,
  package_type,
  net_kg,
  gross_kg,
  cbm,
  unit_price,
  amount,
  origin,
  marks,
  sku,
});

export const SHIPMENTS: ShipmentSpec[] = [
  ship({
    ref: "EXP-0409",
    direction: "export",
    seller: MERIDIAN,
    buyer: PARTIES.rhein,
    consignee: ["TO THE ORDER OF DEMO NORDBANK AG", "HAMBURG BRANCH, GERMANY"],
    notify: ["Demo Chemie Handel GmbH", "Am Sandtorkai 41, 20457 Hamburg, Germany", "Tel +49 40 5550 1820"],
    incoterm: "CIF",
    incoterm_place: "Hamburg",
    payment_method: "lc_sight",
    payment_terms: "Irrevocable LC at sight",
    currency: "EUR",
    mode: "sea",
    pol: "INNSA",
    pod: "DEHAM",
    pol_name: "Nhava Sheva, India",
    pod_name: "Hamburg, Germany",
    lines: [L("Titanium dioxide rutile grade R-902, 25 kg bags", "3206.11", "18.400", "MT", 736, "bags", "18400.000", "18584.000", "24.60", "2310.00", "42504.00", "RCH/HAM/0409 1-736", "TIO2-R902")],
    containers: [{ number: container("MSKU", "418273"), size_type: "20GP", seals: ["ML-4482719"] }],
    carrier: "Maersk",
    vessel: "MAERSK ELBA",
    voyage: "448W",
    bl_number: "MAEU244870193",
    etd_days: 3,
    eta_days: 27,
    lc: {
      number: "NBHH-LC-26-00841",
      bank: "Demo Nordbank AG",
      bank_city: "Hamburg",
      consignee: ["TO THE ORDER OF DEMO NORDBANK AG", "HAMBURG BRANCH, GERMANY"],
      goods_description: "TITANIUM DIOXIDE RUTILE GRADE R-902, 18.400 MT, CIF HAMBURG",
      latest_shipment_days: 12,
      expiry_days: 33,
      amount: "42504.00",
      tolerance_pct: "5",
      required: ["CI", "PL", "BL", "COO", "INS", "COA", "DRAFT"],
    },
    so_ref: "SO-2026-0141",
    pi_number: "PI/2026/0141",
    customer_po: "RCH-PO-88213",
    freight: "1450.00",
    insurance: "52.00",
    freight_terms: "Freight prepaid",
  }),
  ship({
    ref: "EXP-0415",
    direction: "export",
    seller: MERIDIAN,
    buyer: PARTIES.alnoor,
    consignee: ["Demo Noor Trading LLC", "Office 2207, Jumeirah Business Centre 3, JLT, Dubai, UAE"],
    notify: ["Same as consignee"],
    incoterm: "CFR",
    incoterm_place: "Jebel Ali",
    payment_method: "advance",
    payment_terms: "100% advance by TT",
    currency: "USD",
    mode: "sea",
    pol: "INMUN",
    pod: "AEJEA",
    pol_name: "Mundra, India",
    pod_name: "Jebel Ali, UAE",
    lines: [
      L("Pigment Red 57:1 (Lithol Rubine BK), 25 kg fibre drums", "3204.17", "6.000", "MT", 240, "drums", "6000.000", "6312.000", "11.80", "6850.00", "41100.00", "ANT/JEA 1-240", "PR57-1"),
      L("Pigment Yellow 12, 20 kg cartons", "3204.17", "2.000", "MT", 100, "cartons", "2000.000", "2090.000", "4.10", "5480.00", "10960.00", "ANT/JEA 241-340", "PY12"),
    ],
    containers: [{ number: container("CMAU", "702146"), size_type: "20GP", seals: ["CM-1100482"] }],
    carrier: "CMA CGM",
    vessel: "CMA CGM TAGE",
    voyage: "0FL3RW1MA",
    bl_number: "CMDUMUN2611804",
    etd_days: -12,
    eta_days: -3,
    lc: null,
    so_ref: "SO-2026-0152",
    pi_number: "PI/2026/0152",
    customer_po: "ANT-7781",
    freight: "980.00",
    insurance: null,
    freight_terms: "Freight prepaid",
  }),
  ship({
    ref: "EXP-0418",
    direction: "export",
    // new document types: not shipped yet, so no shipping bill, and no customs broker named
    shipping_bill: null,
    customs_broker: null,
    seller: MERIDIAN,
    buyer: PARTIES.paulista,
    consignee: ["Demo Paulista Química Ltda", "Av. das Nações Unidas, 12901, 18º andar, São Paulo - SP, Brasil", "CNPJ 11.444.777/0001-61"],
    notify: ["Demo Despachos Santista Ltda", "Rua Frei Gaspar, 22, Santos - SP, Brasil"],
    incoterm: "FOB",
    incoterm_place: "Nhava Sheva",
    payment_method: "dp",
    payment_terms: "Documents against payment (D/P at sight)",
    currency: "USD",
    mode: "sea",
    pol: "INNSA",
    pod: "BRSSZ",
    pol_name: "Nhava Sheva, India",
    pod_name: "Santos, Brazil",
    lines: [L("Phthalocyanine blue 15:3, 25 kg bags on pallets", "3204.17", "12.000", "MT", 480, "bags", "12000.000", "12360.000", "19.20", "8950.00", "107400.00", "PQL/SSZ 1-480", "PB15-3")],
    containers: [
      { number: container("HLXU", "330917"), size_type: "20GP", seals: ["HL-7732108"] },
      { number: container("HLXU", "330925"), size_type: "20GP", seals: ["HL-7732109"] },
    ],
    carrier: "Hapag-Lloyd",
    vessel: "SANTOS EXPRESS",
    voyage: "2614S",
    bl_number: null,
    etd_days: 9,
    eta_days: 41,
    lc: null,
    so_ref: "SO-2026-0158",
    pi_number: "PI/2026/0158",
    customer_po: "PQ-2026-0419",
    freight: null,
    insurance: null,
    freight_terms: "Freight collect",
  }),
  ship({
    ref: "EXP-0421",
    direction: "export",
    // new document types: agricultural zinc sulphate is UN 3077 (environmentally hazardous), packed on ISPM 15 pallets
    packing_material: "wood_ispm15",
    seller: MERIDIAN,
    buyer: PARTIES.savanna,
    consignee: ["Demo Savanna Agro Supplies Ltd", "Mombasa Road, Godown 14, Syokimau, Nairobi, Kenya", "KRA PIN P051736284Q"],
    notify: ["Demo Savanna Agro Supplies Ltd", "Tel +254 20 555 0193"],
    incoterm: "CIF",
    incoterm_place: "Mombasa",
    payment_method: "open_account",
    payment_terms: "60 days from BL date",
    currency: "USD",
    mode: "sea",
    pol: "INMAA",
    pod: "KEMBA",
    pol_name: "Chennai, India",
    pod_name: "Mombasa, Kenya",
    lines: [{ ...L("Zinc sulphate monohydrate 33% Zn, agricultural grade, 50 kg bags", "2833.29", "24.000", "MT", 480, "bags", "24000.000", "24240.000", "26.00", "905.00", "21720.00", "SAS/MBA 1-480", "ZNSO4-33"), dg: { un: "3077" } }],
    containers: [{ number: container("MSCU", "557213"), size_type: "20GP", seals: ["MS-0091273"] }],
    carrier: "MSC",
    vessel: "MSC ARUSHA",
    voyage: "FX614R",
    bl_number: "MEDUCH118842",
    etd_days: -6,
    eta_days: 14,
    lc: null,
    so_ref: "SO-2026-0160",
    pi_number: "PI/2026/0160",
    customer_po: "SAS/PO/2026/118",
    freight: "1240.00",
    insurance: "28.00",
    freight_terms: "Freight prepaid",
  }),
  ship({
    ref: "EXP-0402",
    direction: "export",
    seller: MERIDIAN,
    buyer: PARTIES.saigon,
    consignee: ["TO ORDER OF MEKONG COMMERCIAL BANK", "HO CHI MINH CITY BRANCH"],
    notify: ["Saigon Coatings JSC", "Lot C4, Tan Thuan EPZ, District 7, Ho Chi Minh City, Vietnam"],
    incoterm: "CFR",
    incoterm_place: "Cat Lai, Ho Chi Minh City",
    payment_method: "lc_usance",
    payment_terms: "LC 90 days from BL date",
    currency: "USD",
    mode: "sea",
    pol: "INNSA",
    pod: "VNCLI",
    pol_name: "Nhava Sheva, India",
    pod_name: "Cat Lai, Vietnam",
    lines: [L("Titanium dioxide anatase grade A-100, 25 kg bags", "3206.11", "20.000", "MT", 800, "bags", "20000.000", "20200.000", "27.00", "2140.00", "42800.00", "SGC/CLI 1-800", "TIO2-A100")],
    containers: [{ number: container("ONEU", "184320"), size_type: "20GP", seals: ["ON-5521730"] }],
    carrier: "ONE",
    vessel: "ONE COSMOS",
    voyage: "031E",
    bl_number: "ONEYBOMF81273400",
    etd_days: -30,
    eta_days: -14,
    lc: {
      number: "MCB-ILC-2026-1187",
      bank: "Mekong Commercial Bank",
      bank_city: "Ho Chi Minh City",
      consignee: ["TO ORDER OF MEKONG COMMERCIAL BANK", "HO CHI MINH CITY BRANCH"],
      goods_description: "TITANIUM DIOXIDE ANATASE GRADE A-100, 20.000 MT, CFR CAT LAI",
      latest_shipment_days: -25,
      expiry_days: 20,
      amount: "42800.00",
      tolerance_pct: "10",
      required: ["CI", "PL", "BL", "COO", "DRAFT"],
    },
    so_ref: "SO-2026-0122",
    pi_number: "PI/2026/0122",
    customer_po: "SGC-PO-2026-044",
    freight: "1180.00",
    insurance: null,
    freight_terms: "Freight prepaid",
  }),
  ship({
    ref: "EXP-0425",
    direction: "export",
    seller: MERIDIAN,
    buyer: PARTIES.greatlakes,
    consignee: ["Demo Great Lakes Polymers Inc.", "2200 W. Fulton Market, Suite 410, Chicago, IL 60612, USA"],
    notify: ["Lakeshore Customs Brokerage", "O'Hare International Cargo Center, Chicago, IL"],
    incoterm: "FCA",
    incoterm_place: "Mumbai Airport",
    payment_method: "open_account",
    payment_terms: "45 days from invoice",
    currency: "USD",
    mode: "air",
    pol: "INBOM",
    pod: "USORD",
    pol_name: "Mumbai (BOM), India",
    pod_name: "Chicago O'Hare (ORD), USA",
    lines: [L("Optical brightener OB-1 (CAS 1533-45-5), 20 kg fibre drums", "3204.20", "0.400", "MT", 20, "drums", "400.000", "438.000", "1.10", "31.40", "12560.00", "GLP/ORD 1-20", "OB1")],
    containers: [],
    carrier: "Lufthansa Cargo",
    vessel: null,
    voyage: "LH8411",
    bl_number: "020-48213375",
    etd_days: 2,
    eta_days: 3,
    lc: null,
    so_ref: "SO-2026-0163",
    pi_number: "PI/2026/0163",
    customer_po: "GLP-55120",
    freight: null,
    insurance: null,
    freight_terms: "Freight collect",
  }),
  ship({
    ref: "EXP-0430",
    direction: "export",
    // new document types: not booked yet (no carrier, no forwarder), packing material not set, no remittance allocated
    packing_material: null,
    remittance_allocated: false,
    seller: MERIDIAN,
    buyer: PARTIES.andes,
    consignee: ["A LA ORDEN DE BANCO ANDINO DEL PERÚ", "LIMA, PERÚ"],
    notify: ["Demo Andes Industrial S.A.C.", "Av. Javier Prado Este 4600, Of. 1102, Lima, Perú"],
    incoterm: "CIF",
    incoterm_place: "Callao",
    payment_method: "lc_sight",
    payment_terms: "Carta de crédito a la vista",
    currency: "USD",
    mode: "sea",
    pol: "INNSA",
    pod: "PECLL",
    pol_name: "Nhava Sheva, India",
    pod_name: "Callao, Peru",
    lines: [L("Iron oxide red 130, 25 kg bags", "2821.10", "16.000", "MT", 640, "bags", "16000.000", "16320.000", "21.50", "1180.00", "18880.00", "AIS/CLL 1-640", "FE2O3-130")],
    containers: [{ number: container("EGLV", "091534"), size_type: "20GP", seals: ["EG-2213870"] }],
    carrier: null,
    vessel: null,
    voyage: null,
    bl_number: null,
    etd_days: 16,
    eta_days: 52,
    lc: {
      number: "BAP-LC-0026-5531",
      bank: "Banco Andino del Perú",
      bank_city: "Lima",
      consignee: ["A LA ORDEN DE BANCO ANDINO DEL PERÚ", "LIMA, PERÚ"],
      goods_description: "IRON OXIDE RED 130, 16.000 MT, CIF CALLAO",
      latest_shipment_days: 30,
      expiry_days: 51,
      amount: "18880.00",
      tolerance_pct: "5",
      required: ["CI", "PL", "BL", "COO", "INS"],
    },
    so_ref: "SO-2026-0171",
    pi_number: "PI/2026/0171",
    customer_po: "AIS-OC-2026-0310",
    freight: "1620.00",
    insurance: "24.00",
    freight_terms: "Freight prepaid",
  }),
  ship({
    ref: "IMP-0107",
    direction: "import",
    seller: PARTIES.kansai,
    buyer: MERIDIAN,
    consignee: ["Demo Exports Private Limited", "Unit 1204, Tower B, Lotus Corporate Park, Goregaon (E), Mumbai 400063, India", "GSTIN 27AAJCM4821K1Z7"],
    notify: ["Same as consignee"],
    incoterm: "CIF",
    incoterm_place: "Nhava Sheva",
    payment_method: "open_account",
    payment_terms: "30 days from BL date",
    currency: "JPY",
    mode: "sea",
    pol: "JPOSA",
    pod: "INNSA",
    pol_name: "Osaka, Japan",
    pod_name: "Nhava Sheva, India",
    lines: [
      L("Acrylic resin binder KR-540, 200 kg drums", "3906.90", "8.000", "MT", 40, "drums", "8000.000", "8480.000", "14.40", "412000", "3296000", "MER/NSA 1-40", "KR-540", "JP"),
      L("Silicone additive KS-12, 18 kg pails", "3910.00", "0.720", "MT", 40, "pails", "720.000", "792.000", "1.30", "1850000", "1332000", "MER/NSA 41-80", "KS-12", "JP"),
    ],
    containers: [{ number: container("NYKU", "552908"), size_type: "20GP", seals: ["NY-8810341"] }],
    carrier: "ONE",
    vessel: "ONE HARBOUR",
    voyage: "114W",
    bl_number: "ONEYOSAF20581900",
    etd_days: -9,
    eta_days: 6,
    lc: null,
    so_ref: "PO-2026-0077",
    pi_number: "KRC-INV-26-0388",
    customer_po: "PO-2026-0077",
    freight: "185000",
    insurance: "9800",
    freight_terms: "Freight prepaid",
  }),
];

export function shipmentSpec(idOrRef: string): ShipmentSpec | undefined {
  return SHIPMENTS.find((s) => s.id === idOrRef || s.ref === idOrRef);
}

export const SALES_ORDERS = SHIPMENTS.filter((s) => s.direction === "export").map((s) => ({ id: s.sales_order_id, ref: s.so_ref, shipment: s }));
export const QUOTATIONS = [{ id: quotationId("QUO-2026-0188"), ref: "QUO-2026-0188", revision: 2, buyer: PARTIES.alnoor, shipment: SHIPMENTS[1] }];
export const PURCHASE_ORDERS = [{ id: purchaseOrderId("PO-2026-0081"), ref: "PO-2026-0081", supplier: PARTIES.gujarat, shipment: SHIPMENTS[0] }];

export const partyIdOf = (p: PartySpec) => partyId(p.key);

/* ---------------- catalogues ---------------- */

type TypeRow = [code: string, name: string, category: DocumentCategory, issuer: string | null, we_generate: boolean, expected: string[]];

const BL_FIELDS = ["shipper.name", "consignee.text", "notify.text", "transport.vessel", "transport.voyage", "transport.pol", "transport.pod", "transport.bl_number", "container.numbers", "container.seals", "goods.description", "goods.hs_code", "goods.packages_count", "goods.gross_weight_kg", "goods.volume_cbm", "goods.marks", "transport.freight_terms"];

export const EXPECTED_FIELDS: Record<string, string[]> = {
  BL_DRAFT: BL_FIELDS,
  BL: [...BL_FIELDS, "transport.shipped_on_board_date"],
  BKG: ["transport.vessel", "transport.voyage", "transport.pol", "transport.pod", "transport.etd", "container.equipment"],
  AWB: ["shipper.name", "consignee.text", "transport.bl_number", "transport.pol", "transport.pod", "goods.description", "goods.packages_count", "goods.gross_weight_kg"],
  COO: ["shipper.name", "consignee.text", "invoice.number", "invoice.date", "goods.description", "goods.hs_code", "goods.packages_count", "goods.gross_weight_kg", "goods.origin_country", "transport.pol", "transport.pod"],
  COA: ["shipper.name", "consignee.text", "goods.description", "goods.quantity", "goods.origin_country"],
  PHYTO: ["shipper.name", "consignee.text", "goods.description", "goods.quantity", "goods.origin_country", "transport.pod"],
  INSP: ["invoice.number", "goods.description", "goods.packages_count", "goods.gross_weight_kg"],
  INS: ["invoice.number", "invoice.amount", "invoice.currency", "transport.pol", "transport.pod", "goods.description"],
  CI: ["shipper.name", "consignee.text", "invoice.number", "invoice.date", "invoice.amount", "invoice.currency", "incoterm", "goods.description", "goods.hs_code", "goods.quantity", "goods.net_weight_kg", "goods.gross_weight_kg"],
  PL: ["shipper.name", "consignee.text", "invoice.number", "goods.packages_count", "goods.net_weight_kg", "goods.gross_weight_kg", "container.numbers", "goods.marks"],
};

const TYPE_ROWS: TypeRow[] = [
  ["PI", "Proforma invoice", "commercial", "seller", true, []],
  ["CI", "Commercial invoice", "commercial", "seller", true, EXPECTED_FIELDS.CI],
  ["PL", "Packing list", "commercial", "seller", true, EXPECTED_FIELDS.PL],
  ["SI", "Shipping instructions", "transport", "seller", true, []],
  ["VGM", "Verified gross mass declaration", "transport", "seller", true, []],
  ["LC_COVER", "Bank covering letter (LC presentation or collection)", "financial", "seller", true, []],
  ["QUOTATION", "Quotation", "commercial", "seller", true, []],
  ["SUPPLIER_PO", "Purchase order to supplier", "commercial", "buyer", true, []],
  ["DRAFT", "Bill of exchange (draft)", "financial", "seller", true, []],
  ["BKG", "Booking confirmation", "transport", "carrier", false, EXPECTED_FIELDS.BKG],
  ["BL_DRAFT", "Bill of lading (draft)", "transport", "carrier", false, EXPECTED_FIELDS.BL_DRAFT],
  ["BL", "Bill of lading", "transport", "carrier", false, EXPECTED_FIELDS.BL],
  ["AWB", "Air waybill", "transport", "carrier", false, EXPECTED_FIELDS.AWB],
  ["COO", "Certificate of origin (non-preferential)", "origin", "chamber", true, EXPECTED_FIELDS.COO],
  ["COO_PREF", "Certificate or statement of origin (preferential)", "origin", "authority", false, EXPECTED_FIELDS.COO],
  ["PHYTO", "Phytosanitary certificate", "regulatory", "authority", false, EXPECTED_FIELDS.PHYTO],
  ["FUMIG", "Fumigation / ISPM 15 treatment certificate", "regulatory", "inspection_agency", false, []],
  ["DGD", "Dangerous goods declaration", "transport", "seller", true, []],
  ["SDS", "Safety data sheet", "regulatory", "seller", false, []],
  ["COA", "Certificate of analysis", "inspection", "seller", false, EXPECTED_FIELDS.COA],
  ["INS", "Insurance certificate", "insurance", "insurer", true, EXPECTED_FIELDS.INS],
  ["INSP", "Inspection certificate", "inspection", "inspection_agency", false, EXPECTED_FIELDS.INSP],
  ["BC", "Beneficiary certificate", "financial", "seller", false, []],
  ["HALAL", "Halal certificate", "regulatory", "authority", false, []],
  ["EXPORT_DECL", "Export customs declaration", "customs", "authority", false, []],
  ["IMPORT_DECL", "Import customs declaration", "customs", "authority", false, []],
  ["SHIPPING_ADVICE", "Shipping advice", "commercial", "seller", false, []],
  // new document types
  ["CUSTOMS_INV", "Customs invoice", "customs", "seller", true, []],
  ["SLI", "Shipper's letter of instruction", "transport", "seller", true, []],
  ["NON_HAZ", "Non-hazardous cargo declaration", "transport", "seller", true, []],
  ["NWPD", "Wood packaging declaration", "regulatory", null, true, []],
  ["EVD", "Export value declaration", "customs", "seller", true, []],
  ["CB_AUTH", "Letter of authority to the customs broker", "customs", "seller", true, []],
  ["AD_LETTER", "Letter to the AD bank", "financial", "seller", true, []],
  // end new document types
  ["OTHER", "Other document", "internal", null, false, []],
];

export const DOCUMENT_TYPES: DocumentType[] = TYPE_ROWS.map(([code, name, category, issuer, we_generate, expected]) => ({
  code,
  name,
  category,
  default_issuer_role: issuer,
  description: null,
  directions: ["export", "import"],
  expected_fields: expected,
  pack_code: "CORE",
  we_generate,
}));
// new document types
for (const t of DOCUMENT_TYPES) if (t.code === "EVD" || t.code === "CB_AUTH" || t.code === "AD_LETTER") t.pack_code = "IN";
// end new document types

export const typeName = (code: string) => DOCUMENT_TYPES.find((t) => t.code === code)?.name ?? code;

type FieldRow = [key: string, label: string, group: FieldGroup, type: FieldDataType, highStakes: boolean, row?: boolean];

const FIELD_ROWS: FieldRow[] = [
  ["shipper.name", "Shipper", "parties", "text", false],
  ["shipper.address", "Shipper address", "parties", "address", false],
  ["consignee.text", "Consignee", "parties", "address", true],
  ["notify.text", "Notify party", "parties", "address", false],
  ["invoice.number", "Invoice number", "references", "code", true],
  ["invoice.date", "Invoice date", "references", "date", false],
  ["invoice.amount", "Invoice amount", "commercial", "money", true],
  ["invoice.currency", "Currency", "commercial", "code", true],
  ["incoterm", "Incoterm", "commercial", "code", false],
  ["goods.description", "Goods description", "goods", "text", true],
  ["goods.hs_code", "HS code", "goods", "code", true],
  ["goods.quantity", "Quantity", "goods", "number", false],
  ["goods.packages_count", "Number of packages", "goods", "number", true],
  ["goods.net_weight_kg", "Net weight (kg)", "goods", "number", false],
  ["goods.gross_weight_kg", "Gross weight (kg)", "goods", "number", true],
  ["goods.volume_cbm", "Volume (cbm)", "goods", "number", false],
  ["goods.marks", "Marks and numbers", "goods", "text", false],
  ["goods.origin_country", "Country of origin", "goods", "code", true],
  ["lines.description", "Line description", "lines", "text", false, true],
  ["lines.quantity", "Line quantity", "lines", "number", false, true],
  ["container.numbers", "Container numbers", "equipment", "list", true],
  ["container.seals", "Seal numbers", "equipment", "list", false],
  ["container.equipment", "Equipment", "equipment", "text", false],
  ["transport.vessel", "Vessel", "transport", "text", false],
  ["transport.voyage", "Voyage", "transport", "code", false],
  ["transport.pol", "Port of loading", "transport", "text", true],
  ["transport.pod", "Port of discharge", "transport", "text", true],
  ["transport.etd", "Departure date", "transport", "date", false],
  ["transport.shipped_on_board_date", "On-board date", "transport", "date", true],
  ["transport.bl_number", "BL number", "transport", "code", true],
  ["transport.freight_terms", "Freight terms", "transport", "text", false],
  ["lc.number", "LC number", "letter_of_credit", "code", true],
];

export const CANONICAL_FIELDS: CanonicalField[] = FIELD_ROWS.map(([key, label, field_group, data_type, is_high_stakes, row]) => ({
  key,
  label,
  field_group,
  data_type,
  is_high_stakes,
  is_row_field: !!row,
  is_sensitive: false,
  master_source: null,
  normalizer: data_type === "number" || data_type === "money" ? "decimal" : data_type === "date" ? "date" : null,
}));

export const fieldMeta = (key: string) => CANONICAL_FIELDS.find((f) => f.key === key);

/* ---------------- check values ---------------- */

const totalOf = (s: ShipmentSpec) => sumDecimals([sumDecimals(s.lines.map((l) => l.amount)), s.freight, s.insurance]);
export const goodsTotal = (s: ShipmentSpec) => sumDecimals(s.lines.map((l) => l.amount));
export const invoiceTotal = totalOf;

const hsSet = (s: ShipmentSpec) => [...new Set(s.lines.map((l) => l.hs))].join(", ");
const goodsDescription = (s: ShipmentSpec) => (s.lc ? s.lc.goods_description : s.lines.map((l) => l.description).join("; "));

/** What the shipment's records say, as the check's MASTER source. */
export function masterValues(s: ShipmentSpec): Record<string, CheckValue> {
  return {
    "shipper.name": s.seller.name,
    "consignee.text": s.consignee.join("\n"),
    "notify.text": s.notify.join("\n"),
    "invoice.amount": totalOf(s),
    "invoice.currency": s.currency,
    incoterm: s.incoterm,
    "goods.hs_code": hsSet(s),
    "goods.packages_count": String(s.lines.reduce((n, l) => n + l.packages, 0)),
    "goods.gross_weight_kg": sumDecimals(s.lines.map((l) => l.gross_kg)),
    "goods.net_weight_kg": sumDecimals(s.lines.map((l) => l.net_kg)),
    "container.numbers": s.containers.map((c) => c.number),
    "transport.pol": s.pol_name,
    "transport.pod": s.pod_name,
    "transport.vessel": s.vessel,
  };
}

/** The letter of credit's terms, as the check's LC source. */
export function lcValues(s: ShipmentSpec, today = new Date()): Record<string, CheckValue> | null {
  if (!s.lc) return null;
  const latest = new Date(today.getTime() + s.lc.latest_shipment_days * 86_400_000).toISOString().slice(0, 10);
  return {
    "consignee.text": s.lc.consignee.join("\n"),
    "goods.description": s.lc.goods_description,
    "transport.pol": s.pol_name,
    "transport.pod": s.pod_name,
    "transport.shipped_on_board_date": latest,
    "lc.number": s.lc.number,
    "invoice.currency": s.currency,
  };
}

/** The values a received document of `type` states, before any per-document twist. */
export function receivedBaseValues(s: ShipmentSpec, type: string, today = new Date()): Record<string, string | null> {
  const day = (d: number) => new Date(today.getTime() + d * 86_400_000).toISOString().slice(0, 10);
  const all: Record<string, string | null> = {
    "shipper.name": s.seller.name,
    "consignee.text": s.consignee.join("\n"),
    "notify.text": s.notify.join("\n"),
    "invoice.number": `${s.direction === "import" ? s.pi_number : `INV/${s.ref.slice(4)}/26`}`,
    "invoice.date": day(s.etd_days - 2),
    "invoice.amount": totalOf(s),
    "invoice.currency": s.currency,
    incoterm: `${s.incoterm} ${s.incoterm_place}`,
    "goods.description": goodsDescription(s),
    "goods.hs_code": hsSet(s),
    "goods.quantity": `${sumDecimals(s.lines.map((l) => l.qty))} ${s.lines[0]?.unit ?? ""}`.trim(),
    "goods.packages_count": String(s.lines.reduce((n, l) => n + l.packages, 0)),
    "goods.net_weight_kg": sumDecimals(s.lines.map((l) => l.net_kg)),
    "goods.gross_weight_kg": sumDecimals(s.lines.map((l) => l.gross_kg)),
    "goods.volume_cbm": sumDecimals(s.lines.map((l) => l.cbm)),
    "goods.marks": s.lines.map((l) => l.marks).join("; "),
    "goods.origin_country": s.lines[0]?.origin === "JP" ? "Japan" : "India",
    "container.numbers": s.containers.map((c) => c.number).join(", "),
    "container.seals": s.containers.flatMap((c) => c.seals).join(", "),
    "container.equipment": s.containers.length ? `${s.containers.length} x ${s.containers[0].size_type}` : null,
    "transport.vessel": s.vessel,
    "transport.voyage": s.voyage,
    "transport.pol": s.pol_name,
    "transport.pod": s.pod_name,
    "transport.etd": day(s.etd_days),
    "transport.shipped_on_board_date": day(s.etd_days),
    "transport.bl_number": s.bl_number,
    "transport.freight_terms": s.freight_terms,
  };
  const keys = EXPECTED_FIELDS[type] ?? [];
  return Object.fromEntries(keys.map((k) => [k, all[k] ?? null]));
}

/** The values a generated document prints (its data), mapped to the check's field keys. */
export function printedValues(type: ComposeDocType, data: Json): Record<string, CheckValue> {
  const d = data as Record<string, Json>;
  const m = (d.master ?? {}) as Record<string, Json>;
  const lines = (Array.isArray(m.lines) ? m.lines : []) as Record<string, Json>[];
  const str = (v: Json | undefined) => (v === null || v === undefined ? null : Array.isArray(v) ? v.join("\n") : String(v));
  const out: Record<string, CheckValue> = {
    "consignee.text": str(m.consignee_lines),
    "notify.text": str(m.notify_lines),
    "shipper.name": str((m.seller as Record<string, Json> | undefined)?.name),
    incoterm: str(m.incoterm),
  };
  if (type === "CI" || type === "PI" || type === "QUOTATION") {
    out["invoice.amount"] = str((m.totals as Record<string, Json> | undefined)?.total);
    out["invoice.currency"] = str(m.currency);
    out["goods.hs_code"] = [...new Set(lines.map((l) => str(l.hs_code)).filter((v): v is string => !!v))].join(", ");
    if (d.goods_description) out["goods.description"] = str(d.goods_description);
  }
  if (type === "CI" || type === "PL" || type === "COO") {
    out["goods.gross_weight_kg"] = sumDecimals(lines.map((l) => str(l.gross_weight)));
    out["goods.net_weight_kg"] = sumDecimals(lines.map((l) => str(l.net_weight)));
    out["goods.packages_count"] = String(lines.reduce((n, l) => n + Number(l.packages_count ?? 0), 0));
  }
  if (type === "CI" || type === "LC_COVER" || type === "DRAFT") {
    const lc = m.lc as Record<string, Json> | null | undefined;
    if (lc) out["lc.number"] = str(lc.lc_number);
  }
  if (type === "PL" || type === "SI" || type === "VGM") {
    const cs = (Array.isArray(m.containers) ? m.containers : []) as Record<string, Json>[];
    out["container.numbers"] = cs.map((c) => str(c.number) ?? "").filter(Boolean);
  }
  if (type === "SI" || type === "COO" || type === "INS") {
    out["transport.pol"] = str(m.pol_name);
    out["transport.pod"] = str(m.pod_name);
  }
  return out;
}

/* ---------------- the document check's rules ---------------- */

const R = (rule_key: string, rule_name: string, field_key: string, label: string, operator: CheckRuleDef["operator"], severity: CheckRuleDef["severity"], reference: string, extra: Partial<CheckRuleDef> = {}): CheckRuleDef => ({ rule_key, rule_name, field_key, label, operator, severity, reference, ...extra });

/** Starter rules (the backend's starter check rules, simplified): MASTER and LC are the references. */
export const CHECK_RULES: CheckRuleDef[] = [
  R("consignee_matches_lc", "Consignee as the LC requires", "consignee.text", "Consignee", "normalized_text", "blocking", "LC", { subjects: ["BL_DRAFT", "BL", "CI", "PL", "COO", "INS"] }),
  R("consignee_matches_order", "Consignee as on the order", "consignee.text", "Consignee", "normalized_text", "blocking", "MASTER", { subjects: ["BL_DRAFT", "BL", "AWB", "CI", "PL", "COO", "PHYTO", "COA"], skip_when: "LC" }),
  R("notify_matches_order", "Notify party as instructed", "notify.text", "Notify party", "normalized_text", "warning", "MASTER", { subjects: ["BL_DRAFT", "BL", "CI"] }),
  R("shipper_name", "Shipper is the seller", "shipper.name", "Shipper", "fuzzy_text", "warning", "MASTER"),
  R("hs_code_matches", "HS code as on the invoice", "goods.hs_code", "HS code", "as_set", "blocking", "MASTER", { subjects: ["BL_DRAFT", "BL", "CI", "COO"], suggested_fix: "Ask the issuer to print the HS code from the commercial invoice." }),
  R("packages_match", "Number of packages agrees", "goods.packages_count", "Number of packages", "numeric_tolerance", "blocking", "MASTER", { subjects: ["BL_DRAFT", "BL", "AWB", "CI", "PL", "COO", "INSP"] }),
  R("gross_weight_tolerance", "Gross weight within 0.5%", "goods.gross_weight_kg", "Gross weight (kg)", "numeric_tolerance", "warning", "MASTER", { tolerance_pct: "0.5" }),
  R("net_weight_matches", "Net weight agrees", "goods.net_weight_kg", "Net weight (kg)", "numeric_tolerance", "warning", "MASTER", { subjects: ["CI", "PL", "COO"] }),
  R("invoice_amount", "Invoice amount as on the order", "invoice.amount", "Invoice amount", "numeric_tolerance", "blocking", "MASTER", { subjects: ["CI"] }),
  R("currency_matches", "Currency agrees", "invoice.currency", "Currency", "exact", "blocking", "MASTER"),
  R("containers_match", "Container numbers agree", "container.numbers", "Container numbers", "as_set", "blocking", "MASTER", { subjects: ["BL_DRAFT", "BL", "PL", "VGM", "SI"] }),
  R("pol_matches_lc", "Port of loading as the LC requires", "transport.pol", "Port of loading", "normalized_text", "blocking", "LC"),
  R("pod_matches_lc", "Port of discharge as the LC requires", "transport.pod", "Port of discharge", "normalized_text", "blocking", "LC"),
  R("goods_description_lc", "Goods description as in the LC (45A)", "goods.description", "Goods description", "normalized_text", "blocking", "LC", { subjects: ["CI"] }),
  R("shipped_by_latest_date", "Shipped by the LC's latest shipment date", "transport.shipped_on_board_date", "On-board date", "date_order", "blocking", "LC", { subjects: ["BL"] }),
  R("lc_number_quoted", "LC number quoted", "lc.number", "LC number", "exact", "warning", "LC", { subjects: ["CI", "LC_COVER", "DRAFT"] }),
  R("vessel_matches", "Vessel as booked", "transport.vessel", "Vessel", "normalized_text", "info", "MASTER", { subjects: ["BL_DRAFT", "BL", "BKG"] }),
];
