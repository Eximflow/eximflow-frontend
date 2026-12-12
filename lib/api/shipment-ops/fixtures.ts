/**
 * Synthetic shipments for the shipment-ops mocks (SHIP-CORE-STANDIN, see ./context.ts). Buyers in Germany, the
 * USA, the Netherlands, Korea, the UAE, Brazil, Kenya and Vietnam; the exporter is the demo company (Demo
 * Exports), but nothing here is India-specific beyond its ports of loading. All companies, people and numbers
 * are invented.
 */
import type { DGInfo, OpsLetterOfCredit, OpsParty, OpsPort, OpsShipment, ShipmentLine } from "./context";
import { uid } from "./ids";

const DAY = 86_400_000;
const dayFromNow = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);

/* ------------------------------------------------------------------ ports */

export const PORTS: Record<string, OpsPort> = {
  INNSA: { code: "INNSA", name: "Nhava Sheva", country: "IN", timezone: "Asia/Kolkata" },
  INMUN: { code: "INMUN", name: "Mundra", country: "IN", timezone: "Asia/Kolkata" },
  INMAA: { code: "INMAA", name: "Chennai", country: "IN", timezone: "Asia/Kolkata" },
  DEHAM: { code: "DEHAM", name: "Hamburg", country: "DE", timezone: "Europe/Berlin" },
  USSAV: { code: "USSAV", name: "Savannah", country: "US", timezone: "America/New_York" },
  NLRTM: { code: "NLRTM", name: "Rotterdam", country: "NL", timezone: "Europe/Amsterdam" },
  KRPUS: { code: "KRPUS", name: "Busan", country: "KR", timezone: "Asia/Seoul" },
  AEJEA: { code: "AEJEA", name: "Jebel Ali", country: "AE", timezone: "Asia/Dubai" },
  BRSSZ: { code: "BRSSZ", name: "Santos", country: "BR", timezone: "America/Sao_Paulo" },
  VNSGN: { code: "VNSGN", name: "Ho Chi Minh City", country: "VN", timezone: "Asia/Ho_Chi_Minh" },
  BOM: { code: "BOM", name: "Mumbai (air cargo)", country: "IN", timezone: "Asia/Kolkata" },
  NBO: { code: "NBO", name: "Nairobi (air cargo)", country: "KE", timezone: "Africa/Nairobi" },
};

/* ------------------------------------------------------------------ parties */

let contactSeq = 0;
function party(n: number, name: string, country: string, address: string, contacts: [string, string | null, string | null][], tax_id: string | null = null): OpsParty {
  return {
    id: uid("party", n),
    name,
    country,
    address,
    tax_id,
    contacts: contacts.map(([cname, email, whatsapp]) => ({ id: uid("contact", ++contactSeq), name: cname, email, whatsapp })),
  };
}

export const MERIDIAN = party(1, "Demo Exports Pvt Ltd", "IN", "Plot 14, Sector 3, Vashi\nNavi Mumbai 400703\nIndia", [["Priya Kulkarni", "priya.kulkarni@demo-exports.example", "+91 98200 11223"]], "27AAACM1234F1Z5");

export const PARTIES = {
  rhein: party(11, "Demo Chemie Handel GmbH", "DE", "Hafenstraße 41\n20457 Hamburg\nGermany", [["Jonas Weber", "j.weber@demo-chemie.example", null]], "DE298441176"),
  savannah: party(12, "Demo Auto Parts LLC", "US", "1200 Bay Street\nSavannah, GA 31401\nUnited States", [["Dana Brooks", "dana@savannah-auto.example", null]], "58-4417720"),
  hanseatic: party(13, "Demo Hanseatic Pharma Trading GmbH", "DE", "Spitalerstraße 9\n20095 Hamburg\nGermany", [["Lena Hoffmann", "l.hoffmann@hanseatic-pharma.example", null]], "DE311208843"),
  busan: party(14, "Demo Textile Co., Ltd.", "KR", "88 Jungang-daero, Jung-gu\nBusan 48939\nRepublic of Korea", [["Kim Min-jun", "mj.kim@busan-textile.example", null]], "602-81-44118"),
  alsafa: party(15, "Demo Al Safa Foodstuff Trading LLC", "AE", "Warehouse 7, Al Quoz Industrial 3\nDubai\nUnited Arab Emirates", [["Rashid Al Mansoori", "rashid@alsafa-food.example", "+971 50 118 2290"]], "100384471200003"),
  porto: party(16, "Demo Porto Santos Bombas Ltda.", "BR", "Av. Conselheiro Nébias, 700\nSantos - SP, 11045-002\nBrazil", [["Mariana Costa", "mariana.costa@portosantos.example", "+55 13 99812 4410"]], "12.345.678/0001-95"),
  afya: party(17, "Demo Afya Medical Supplies Ltd", "KE", "Mombasa Road, Godown 12\nNairobi 00100\nKenya", [["Wanjiru Kamau", "w.kamau@afya-medical.example", "+254 712 448 301"]], "P051447820K"),
  saigon: party(18, "Saigon Garment Materials JSC", "VN", "21 Nguyen Hue, District 1\nHo Chi Minh City\nViet Nam", [["Tran Thi Mai", "mai.tran@saigon-garment.example", null]], "0312447819"),
  nordbank: party(19, "Demo Nordbank Hamburg AG", "DE", "Ballindamm 12\n20095 Hamburg\nGermany", []),
  hanbank: party(20, "Hanil Commercial Bank", "KR", "50 Sogong-ro, Jung-gu\nSeoul 04637\nRepublic of Korea", []),
  // forwarders
  bluewave: party(31, "Demo BlueWave Logistics Pvt Ltd", "IN", "Unit 402, Sai Infotech, Turbhe\nNavi Mumbai 400705\nIndia", [["Meera Iyer", "meera.iyer@bluewave-logistics.example", "+91 98190 44871"], ["Ops desk", "ops@bluewave-logistics.example", null]]),
  atlas: party(32, "Demo Atlas Freight Forwarding LLC", "US", "300 W Bryan St, Suite 9\nSavannah, GA 31401\nUnited States", [["Carlos Ortega", "c.ortega@atlas-freight.example", null]]),
  coastline: party(33, "Coastline Cargo Movers", "IN", "Office 11, JNPT SEZ Road\nUran 400707\nIndia", [["Arjun Shetty", null, "+91 99670 12884"]]),
  bayofbengal: party(34, "Bay of Bengal Shipping Agencies", "IN", "45 Rajaji Salai\nChennai 600001\nIndia", [["S. Lakshmi", "lakshmi@bob-shipping.example", null]]),
  skyway: party(35, "Skyway Air Logistics", "IN", "Air Cargo Complex, Sahar\nMumbai 400099\nIndia", [["Imran Shaikh", "imran@skyway-air.example", "+91 98201 77310"]]),
  // carriers
  hapag: party(51, "Hapag-Lloyd AG", "DE", "Ballindamm 25\n20095 Hamburg\nGermany", []),
  maersk: party(52, "A.P. Moller - Maersk", "DK", "Esplanaden 50\n1263 Copenhagen\nDenmark", []),
  msc: party(53, "Mediterranean Shipping Company S.A.", "CH", "Chemin Rieu 12-14\n1208 Geneva\nSwitzerland", []),
  one: party(54, "Ocean Network Express Pte. Ltd.", "SG", "7 Straits View\nSingapore 018936\nSingapore", []),
  cma: party(55, "CMA CGM S.A.", "FR", "4 Quai d'Arenc\n13002 Marseille\nFrance", []),
  emirates: party(56, "Emirates SkyCargo", "AE", "Dubai World Central\nDubai\nUnited Arab Emirates", []),
};

/* ------------------------------------------------------------------ lines */

interface LineSeed {
  n: number;
  product: number;
  description: string;
  hs: string;
  qty: string;
  qtyUnit: string;
  packages: number | null;
  pkgType: string | null;
  net: string | null;
  gross: string | null;
  volume: string | null;
  value: string;
  currency: string;
  marks?: string | null;
}

function lines(shipmentN: number, seeds: LineSeed[]): ShipmentLine[] {
  return seeds.map((l, i) => ({
    id: uid("line", shipmentN * 10 + l.n),
    shipment_id: uid("shipment", shipmentN),
    line_no: i + 1,
    product_id: uid("product", l.product),
    sales_order_line_id: null,
    description: l.description,
    hs_code: l.hs,
    origin_country: "IN",
    quantity: l.qty,
    quantity_unit: l.qtyUnit,
    packages_count: l.packages,
    package_type: l.pkgType,
    net_weight: l.net,
    gross_weight: l.gross,
    weight_unit: l.net || l.gross ? "KGM" : null,
    volume: l.volume,
    volume_unit: l.volume ? "MTQ" : null,
    value_amount: l.value,
    value_currency: l.currency,
    marks_and_numbers: l.marks ?? null,
  }));
}

/* ------------------------------------------------------------------ dangerous goods (products' PRD-03d data) */

export const DG_DATA: Record<number, Omit<DGInfo, "product_id">> = {
  101: { un_number: "1173", proper_shipping_name: "ETHYL ACETATE", imdg_class: "3", subsidiary_risks: [], packing_group: "II", flash_point_c: "-4", ems: "F-E, S-D", marine_pollutant: false },
  109: { un_number: "1219", proper_shipping_name: "ISOPROPANOL", imdg_class: "3", subsidiary_risks: [], packing_group: "II", flash_point_c: "12", ems: "F-E, S-D", marine_pollutant: false },
};

function dgFor(products: number[]): Record<string, DGInfo> {
  const out: Record<string, DGInfo> = {};
  for (const p of products) if (DG_DATA[p]) out[uid("product", p)] = { product_id: uid("product", p), ...DG_DATA[p] };
  return out;
}

/* ------------------------------------------------------------------ letters of credit */

function lc(n: number, number: string, bank: OpsParty, applicant: OpsParty, originals: number, latestDays: number): OpsLetterOfCredit {
  return {
    id: uid("lc", n),
    number,
    issuing_bank: bank.name,
    consignee_wording: `To the order of ${bank.name}`,
    notify_wording: `${applicant.name}, ${applicant.address.split("\n").slice(-2).join(", ")}`,
    bl_wording: `Full set of ${originals}/${originals} clean on board ocean bills of lading made out to the order of ${bank.name}, marked freight prepaid and notify applicant.`,
    originals_required: originals,
    latest_shipment_date: dayFromNow(latestDays),
    presentation_days: 21,
  };
}

/* ------------------------------------------------------------------ shipments */

export const SHIPMENT_N = { s0418: 418, s0421: 421, s0415: 415, s0409: 409, s0402: 402, s0397: 397, s0431: 431, s0433: 433 } as const;

export const SHIPMENT_IDS = {
  s0418: uid("shipment", 418),
  s0421: uid("shipment", 421),
  s0415: uid("shipment", 415),
  s0409: uid("shipment", 409),
  s0402: uid("shipment", 402),
  s0397: uid("shipment", 397),
  s0431: uid("shipment", 431),
  s0433: uid("shipment", 433),
  s0379: uid("shipment", 379),
} as const;

export function SHIPMENT_FIXTURES(): OpsShipment[] {
  const P = PARTIES;
  const base = { shipper: MERIDIAN, place_of_receipt: null, place_of_delivery: null, gated_in_at: null, lc: null, dg: {} };
  return [
    {
      ...base,
      id: SHIPMENT_IDS.s0418, ref: "EXP-0418", version: 7, mode: "sea", is_fcl: true, ops_state: "booked",
      incoterm: "CIF", incoterm_place: "Hamburg", freight_terms: "prepaid",
      pol: PORTS.INNSA, pod: PORTS.DEHAM, customer_name: P.rhein.name,
      consignee: P.rhein, notify: P.rhein, forwarder: P.bluewave, carrier: P.hapag,
      lines: lines(418, [{ n: 1, product: 101, description: "Ethyl acetate 99.9%, in 200 L steel drums", hs: "2915.31", qty: "14400", qtyUnit: "KGM", packages: 80, pkgType: "DR", net: "14400.0000", gross: "15600.0000", volume: "17.6000", value: "96400.00", currency: "USD", marks: "RCH/HAM/0418\nUN 1173\nDRUM 1-80" }]),
      dg: dgFor([101]),
    },
    {
      ...base,
      id: SHIPMENT_IDS.s0421, ref: "EXP-0421", version: 3, mode: "sea", is_fcl: true, ops_state: "planning",
      incoterm: "FOB", incoterm_place: "Mundra", freight_terms: "collect",
      pol: PORTS.INMUN, pod: PORTS.USSAV, customer_name: P.savannah.name,
      consignee: P.savannah, notify: P.savannah, forwarder: P.atlas, carrier: P.maersk,
      lines: lines(421, [{ n: 1, product: 102, description: "Forged steel crankshafts, machined", hs: "8483.10", qty: "640", qtyUnit: "PCE", packages: 32, pkgType: "PX", net: "18200.0000", gross: "19100.0000", volume: "38.4000", value: "148000.00", currency: "USD" }]),
    },
    {
      ...base,
      id: SHIPMENT_IDS.s0415, ref: "EXP-0415", version: 12, mode: "sea", is_fcl: true, ops_state: "cargo_ready",
      incoterm: "CIF", incoterm_place: "Rotterdam", freight_terms: "prepaid",
      pol: PORTS.INNSA, pod: PORTS.NLRTM, customer_name: P.hanseatic.name,
      consignee: null, notify: P.hanseatic, forwarder: P.coastline, carrier: P.msc,
      lc: lc(415, "LC/NBH/2026/0193", P.nordbank, P.hanseatic, 3, 12),
      lines: lines(415, [{ n: 1, product: 103, description: "Paracetamol IP/BP/USP, active pharmaceutical ingredient", hs: "2924.29", qty: "12000", qtyUnit: "KGM", packages: 480, pkgType: "DR", net: "12000.0000", gross: "12960.0000", volume: "24.0000", value: "210000.00", currency: "EUR", marks: "HPT/RTM\nLC 0193\n1-480" }]),
    },
    {
      ...base,
      id: SHIPMENT_IDS.s0409, ref: "EXP-0409", version: 15, mode: "sea", is_fcl: true, ops_state: "gated_in",
      incoterm: "CFR", incoterm_place: "Busan", freight_terms: "prepaid",
      pol: PORTS.INMAA, pod: PORTS.KRPUS, customer_name: P.busan.name,
      consignee: null, notify: P.busan, forwarder: P.bayofbengal, carrier: P.one,
      lc: lc(409, "M0409-26-LC-118", P.hanbank, P.busan, 3, 6),
      gated_in_at: new Date(Date.now() - 20 * 3_600_000).toISOString(),
      lines: lines(409, [{ n: 1, product: 104, description: "Combed cotton yarn 30s Ne, for weaving", hs: "5205.24", qty: "19000", qtyUnit: "KGM", packages: 760, pkgType: "CT", net: "19000.0000", gross: "19760.0000", volume: "62.0000", value: "82500.00", currency: "USD", marks: "BTC/PUS\nC/NO 1-760" }]),
    },
    {
      ...base,
      id: SHIPMENT_IDS.s0402, ref: "EXP-0402", version: 21, mode: "sea", is_fcl: true, ops_state: "sailed",
      incoterm: "CFR", incoterm_place: "Jebel Ali", freight_terms: "prepaid",
      pol: PORTS.INMUN, pod: PORTS.AEJEA, customer_name: P.alsafa.name,
      consignee: P.alsafa, notify: P.alsafa, forwarder: P.bluewave, carrier: P.maersk,
      gated_in_at: new Date(Date.now() - 8 * DAY).toISOString(),
      lines: lines(402, [{ n: 1, product: 105, description: "Whole cumin seeds, machine-cleaned, 99.5% purity", hs: "0909.31", qty: "18000", qtyUnit: "KGM", packages: 720, pkgType: "BG", net: "18000.0000", gross: "18144.0000", volume: "30.0000", value: "54000.00", currency: "USD", marks: "ALSAFA/JEA\n1-720" }]),
    },
    {
      ...base,
      id: SHIPMENT_IDS.s0397, ref: "EXP-0397", version: 19, mode: "sea", is_fcl: true, ops_state: "sailed",
      incoterm: "CIF", incoterm_place: "Santos", freight_terms: "prepaid",
      pol: PORTS.INNSA, pod: PORTS.BRSSZ, customer_name: P.porto.name,
      consignee: P.porto, notify: P.porto, forwarder: P.coastline, carrier: P.msc,
      gated_in_at: new Date(Date.now() - 13 * DAY).toISOString(),
      lines: lines(397, [{ n: 1, product: 106, description: "Centrifugal pumps, cast iron, 75 kW", hs: "8413.70", qty: "48", qtyUnit: "PCE", packages: 24, pkgType: "CR", net: "21600.0000", gross: "23400.0000", volume: "52.0000", value: "186000.00", currency: "USD", marks: "PSB/SSZ\nCASE 1-24" }]),
    },
    {
      ...base,
      id: SHIPMENT_IDS.s0431, ref: "EXP-0431", version: 4, mode: "air", is_fcl: false, ops_state: "booked",
      incoterm: "CPT", incoterm_place: "Nairobi", freight_terms: "prepaid",
      pol: PORTS.BOM, pod: PORTS.NBO, customer_name: P.afya.name,
      consignee: P.afya, notify: P.afya, forwarder: P.skyway, carrier: P.emirates,
      lines: lines(431, [{ n: 1, product: 107, description: "Nitrile examination gloves, powder-free, size M", hs: "4015.12", qty: "120000", qtyUnit: "PCE", packages: 120, pkgType: "CT", net: "960.0000", gross: "1080.0000", volume: "7.2000", value: "21600.00", currency: "USD" }]),
    },
    {
      ...base,
      id: SHIPMENT_IDS.s0433, ref: "EXP-0433", version: 2, mode: "sea", is_fcl: true, ops_state: "planning",
      incoterm: "FOB", incoterm_place: "Chennai", freight_terms: "collect",
      pol: PORTS.INMAA, pod: PORTS.VNSGN, customer_name: P.saigon.name,
      consignee: P.saigon, notify: P.saigon, forwarder: P.bayofbengal, carrier: null,
      lines: lines(433, [
        { n: 1, product: 108, description: "Viscose filament yarn 120D, raw white", hs: "5403.31", qty: "9000", qtyUnit: "KGM", packages: 360, pkgType: "CT", net: "9000.0000", gross: "9540.0000", volume: "28.8000", value: "41400.00", currency: "USD" },
        { n: 2, product: 110, description: "Polyester DTY 150/48, dope-dyed black", hs: "5402.33", qty: "6000", qtyUnit: "KGM", packages: 240, pkgType: "CT", net: "6000.0000", gross: "6360.0000", volume: "19.2000", value: "10800.00", currency: "USD" },
      ]),
    },
    {
      // Delivered and closed: everything on the ops screens is read-only. Ref EXP-0377 matches ship-core's closed shipment.
      ...base,
      id: SHIPMENT_IDS.s0379, ref: "EXP-0377", version: 34, mode: "sea", is_fcl: true, ops_state: "arrived", status: "closed",
      incoterm: "CFR", incoterm_place: "Busan", freight_terms: "prepaid",
      pol: PORTS.INNSA, pod: PORTS.KRPUS, customer_name: P.busan.name,
      consignee: P.busan, notify: P.busan, forwarder: P.atlas, carrier: P.one,
      gated_in_at: new Date(Date.now() - 40 * DAY).toISOString(),
      lines: lines(379, [{ n: 1, product: 112, description: "Cotton grey fabric, 63 in width, in bales", hs: "5208.12", qty: "24000", qtyUnit: "KGM", packages: 960, pkgType: "BL", net: "24000.0000", gross: "24192.0000", volume: "36.0000", value: "86400.00", currency: "USD", marks: "BTC/PUS\nBALE 1-960" }]),
    },
  ];
}
