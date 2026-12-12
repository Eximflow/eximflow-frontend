/** Samples: packing list, shipping instructions, VGM, shipment advice, labels, insurance declaration. */
import type {
  Container,
  InsuranceDeclarationData,
  LabelsData,
  PackingLine,
  PackingListData,
  PrintSample,
  ShipmentAdviceData,
  ShippingInstructionsData,
  VgmData,
} from "../types";
import {
  ANDINA,
  day,
  JAKARTA_FOODS,
  MERIDIAN,
  NORDHAFEN,
  RIFT_VALLEY,
  ROTTERDAM_FLOWERS,
  SAIGON_DELTA,
  signer,
} from "./parties";

const MUNDRA = { name: "Mundra", code: "INMUN", country: "IN" };
const HAMBURG = { name: "Hamburg", code: "DEHAM", country: "DE" };

const CTRS_IN_DE: Container[] = [
  { number: "MSCU 418822-7", seal: "ML-IN 0448127", type: "40' HC", packages: 108, netKg: "19420.500", grossKg: "21290.800", cbm: "61.420", tareKg: "3900" },
  { number: "MSCU 418836-4", seal: "ML-IN 0448131", type: "40' HC", packages: 104, netKg: "19000.000", grossKg: "20825.000", cbm: "59.870", tareKg: "3880" },
];

function plLines(): PackingLine[] {
  const items = [
    ["Castor oil, pharma grade (USP)", "210 L steel drums", "drums", "190.000", "208.500", "0.290"],
    ["Ricinoleic acid 85%", "210 L steel drums", "drums", "185.000", "203.000", "0.290"],
    ["Sebacic acid, polymer grade", "25 kg bags on pallets", "pallets", "1000.000", "1032.000", "1.680"],
    ["Hydrogenated castor oil flakes", "25 kg bags on pallets", "pallets", "1000.000", "1028.500", "1.650"],
    ["12-Hydroxystearic acid", "25 kg bags on pallets", "pallets", "1000.000", "1030.000", "1.660"],
  ] as const;
  const out: PackingLine[] = [];
  let next = 1;
  for (let i = 0; i < 40; i++) {
    const [desc, detail, type, net, gross, cbm] = items[i % items.length];
    const count = type === "drums" ? 4 + (i % 3) : 1 + (i % 2);
    const from = next;
    const to = next + count - 1;
    next = to + 1;
    const mul = (v: string) => (Number(v) * count).toFixed(3);
    out.push({
      description: desc,
      detail,
      packageRange: from === to ? String(from) : `${from}–${to}`,
      packageCount: count,
      packageType: type,
      quantity: { value: type === "drums" ? (count * 190).toFixed(0) : (count * 1000).toFixed(0), unit: "kg" },
      netKg: mul(net),
      grossKg: mul(gross),
      cbm: mul(cbm),
      batch: `MX-${2611 + i}`,
      container: i < 20 ? CTRS_IN_DE[0].number : CTRS_IN_DE[1].number,
    });
  }
  return out;
}

const PL_IN_DE: PackingListData = {
  kind: "packing-list",
  number: "PL/26-27/0042",
  date: day(-1),
  lang: "de",
  paper: "A4",
  issuer: MERIDIAN,
  buyer: NORDHAFEN,
  consignee: NORDHAFEN,
  invoiceRef: "EXP/26-27/0042",
  transport: { mode: "sea", pol: MUNDRA, pod: HAMBURG, vessel: "MSC Aurora", voyage: "FA614W", bookingNumber: "MSC-BKG-7720418", etd: "" },
  lines: plLines(),
  containers: CTRS_IN_DE,
  marks: "NORDHAFEN / BREMEN\nPO NH-26-0771\nC/NO. 1–212\nMADE IN INDIA",
  declarations: [],
  signatory: signer("Rohan Desai", "Director — Exports", "Ahmedabad", day(-1)),
};
PL_IN_DE.transport.etd = day(5);

const PL_KE_NL: PackingListData = {
  kind: "packing-list",
  number: "RVH-PL-26-0907",
  date: day(0),
  lang: "en",
  paper: "A4",
  issuer: RIFT_VALLEY,
  buyer: ROTTERDAM_FLOWERS,
  consignee: ROTTERDAM_FLOWERS,
  invoiceRef: "RVH-INV-26-0907",
  transport: { mode: "air", pol: { name: "Nairobi JKIA", code: "KENBO", country: "KE" }, pod: { name: "Amsterdam Schiphol", code: "NLAMS", country: "NL" }, vessel: "KQ 112", bookingNumber: "AWB 706-44182207", etd: day(1) },
  lines: [
    { description: "Roses, Red Naomi, 60 cm", detail: "Cut flowers, 10 stems per bunch", packageRange: "1–24", packageCount: 24, packageType: "boxes", quantity: { value: "4800", unit: "stems" }, netKg: "312.000", grossKg: "384.000", cbm: "2.880", batch: "RV-1207A" },
    { description: "Roses, Athena, 50 cm", packageRange: "25–40", packageCount: 16, packageType: "boxes", quantity: { value: "3200", unit: "stems" }, netKg: "198.400", grossKg: "246.400", cbm: "1.920", batch: "RV-1207B" },
    { description: "Spray roses, mixed", packageRange: "41–52", packageCount: 12, packageType: "boxes", quantity: { value: "1800", unit: "stems" }, netKg: "140.400", grossKg: "176.400", cbm: "1.440", batch: "RV-1207C" },
  ],
  containers: [{ number: "AKE 41882 KQ", seal: "KQ-SL 220481", type: "ULD AKE", packages: 52, netKg: "650.800", grossKg: "806.800", cbm: "6.240" }],
  marks: "WESTLAND BLOEMEN\nAMS\n1–52",
  declarations: [],
  signatory: signer("Wanjiru Kamau", "Logistics Lead", "Nairobi", day(0)),
};

const SI_IN_DE: ShippingInstructionsData = {
  kind: "shipping-instructions",
  number: "SI/26-27/0042",
  date: day(-3),
  lang: "en",
  paper: "A4",
  issuer: MERIDIAN,
  shipper: MERIDIAN,
  consignee: { name: "TO ORDER OF DEMO ELBUFER HANDELSBANK AG, HAMBURG", address: { lines: [], city: "Hamburg", country: "DE" } },
  notify: NORDHAFEN,
  carrier: "MSC Mediterranean Shipping",
  transport: { mode: "sea", pol: MUNDRA, pod: HAMBURG, vessel: "MSC Aurora", voyage: "FA614W", bookingNumber: "MSC-BKG-7720418" },
  blType: "original",
  originals: 3,
  copies: 3,
  freight: "collect",
  freightPayableAt: "Hamburg",
  goodsDescription: [
    "CASTOR OIL DERIVATIVES AND SPECIALTY CHEMICALS",
    "AS PER INVOICE EXP/26-27/0042 DATED " + day(-1),
    "NON-HAZARDOUS FOR SEA TRANSPORT",
    "SHIPPING BILL NO. 7338701",
  ],
  marks: "NORDHAFEN / BREMEN\nPO NH-26-0771\nC/NO. 1–212\nMADE IN INDIA",
  hs: ["1515.30", "2916.19", "2917.13", "1516.20"],
  containers: CTRS_IN_DE,
  totalPackages: "212 PACKAGES (TWO HUNDRED TWELVE ONLY) ON 53 PALLETS",
  specialInstructions: ["Show 14 days free detention at destination on the BL.", "Do not show freight amount on the BL.", "Send draft BL to docs@demo-exports.example for approval before release."],
  declarations: [],
  signatory: signer("Kavita Shah", "Logistics Executive", "Ahmedabad", day(-3)),
};

const SI_VN_ID: ShippingInstructionsData = {
  kind: "shipping-instructions",
  number: "SDF-SI-26-0144",
  date: day(-2),
  lang: "en",
  paper: "A4",
  issuer: SAIGON_DELTA,
  shipper: SAIGON_DELTA,
  consignee: JAKARTA_FOODS,
  notify: JAKARTA_FOODS,
  carrier: "Evergreen Line",
  transport: { mode: "sea", pol: { name: "Cat Lai", code: "VNCLI", country: "VN" }, pod: { name: "Tanjung Priok", code: "IDTPP", country: "ID" }, vessel: "Ever Lucent", voyage: "0418-012S", bookingNumber: "EGLV 041800233871" },
  blType: "seaway",
  originals: 0,
  copies: 2,
  freight: "prepaid",
  freightPayableAt: "Ho Chi Minh City",
  goodsDescription: ["CASHEW KERNELS W320", "1,400 CARTONS × 22.68 KG NET", "HS 0801.32"],
  marks: "NPS / JAKARTA\nW320\n1–1400",
  hs: ["0801.32"],
  containers: [{ number: "EGHU 902118-3", seal: "EMC 7721840", type: "20' DV", packages: 1400, grossKg: "33600.000", cbm: "28.400" }],
  totalPackages: "1,400 CARTONS",
  declarations: [],
  signatory: signer("Tran Minh Duc", "Export Operations", "Ho Chi Minh City", day(-2)),
};

const VGM_IN: VgmData = {
  kind: "vgm",
  number: "VGM/26-27/0042",
  date: day(-1),
  lang: "en",
  paper: "A4",
  issuer: MERIDIAN,
  shipper: MERIDIAN,
  bookingNumber: "MSC-BKG-7720418",
  vessel: "MSC Aurora",
  voyage: "FA614W",
  pol: MUNDRA,
  method: 1,
  weighbridge: { name: "Mundra CFS Weighbridge No. 3 (legal metrology certified)", certificate: "WB-MUN-26-118822", date: day(-1) },
  containers: [
    { ...CTRS_IN_DE[0], cargoKg: "21290", vgmKg: "25190" },
    { ...CTRS_IN_DE[1], cargoKg: "20825", vgmKg: "24705" },
  ],
  maxGrossKg: "32500",
  declarations: [],
  signatory: signer("Kavita Shah", "Logistics Executive", "Mundra", day(-1)),
};

const VGM_KE: VgmData = {
  kind: "vgm",
  number: "RVH-VGM-26-031",
  date: day(-2),
  lang: "en",
  paper: "A4",
  issuer: RIFT_VALLEY,
  shipper: RIFT_VALLEY,
  bookingNumber: "MAEU 262041188",
  vessel: "Maersk Kensington",
  voyage: "251N",
  pol: { name: "Mombasa", code: "KEMBA", country: "KE" },
  method: 2,
  containers: [{ number: "MNBU 302184-1", seal: "ML-KE 118402", type: "40' RF", cargoKg: "18940", tareKg: "4680", vgmKg: "23620" }],
  maxGrossKg: "34000",
  declarations: [],
  signatory: signer("Wanjiru Kamau", "Logistics Lead", "Mombasa", day(-2)),
};

const ADV_IN_DE: ShipmentAdviceData = {
  kind: "shipment-advice",
  number: "SA/26-27/0042",
  date: day(6),
  lang: "de",
  paper: "A4",
  issuer: MERIDIAN,
  to: NORDHAFEN,
  audience: "buyer",
  invoiceRef: "EXP/26-27/0042",
  transport: { mode: "sea", pol: MUNDRA, pod: HAMBURG, vessel: "MSC Aurora", voyage: "FA614W", carrier: "MSC", etd: day(5), eta: day(27), blNumber: "MEDUMN418822", finalDestination: "Bremen" },
  containers: CTRS_IN_DE,
  goods: "Rizinusölderivate und Spezialchemikalien",
  value: { amount: "248716.94", currency: "EUR" },
  packages: "212 Fässer auf 53 Paletten",
  grossKg: "42115.800",
  declarations: [],
  signatory: signer("Rohan Desai", "Director — Exports", "Ahmedabad", day(6)),
};

const ADV_VN_INS: ShipmentAdviceData = {
  kind: "shipment-advice",
  number: "SDF-SA-26-0144",
  date: day(1),
  lang: "en",
  paper: "A4",
  issuer: SAIGON_DELTA,
  to: { name: "Demo Lotus Marine Insurance Corporation", address: { lines: ["9th Floor, 22 Hai Ba Trung"], city: "Ho Chi Minh City", country: "VN" }, contact: { name: "Cargo Claims Desk" } },
  audience: "insurer",
  invoiceRef: "SDF-INV-26-0144",
  policyRef: "OP-MC-2026-00418",
  transport: { mode: "sea", pol: { name: "Cat Lai", code: "VNCLI", country: "VN" }, pod: { name: "Tanjung Priok", code: "IDTPP", country: "ID" }, vessel: "Ever Lucent", voyage: "0418-012S", carrier: "Evergreen Line", etd: day(0), eta: day(6), blNumber: "EGLV041800233871" },
  containers: SI_VN_ID.containers,
  goods: "Cashew kernels W320",
  value: { amount: "203841.36", currency: "USD" },
  packages: "1,400 cartons",
  grossKg: "33600.000",
  declarations: [],
  signatory: signer("Tran Minh Duc", "Export Operations", "Ho Chi Minh City", day(1)),
};

const LABELS_VN: LabelsData = {
  kind: "labels",
  number: "LBL-SDF-26-0144",
  date: day(-2),
  lang: "en",
  paper: "A4",
  issuer: SAIGON_DELTA,
  consignee: JAKARTA_FOODS,
  orderRef: "NPS-PO-8812",
  destination: { name: "Tanjung Priok", code: "IDTPP", country: "ID" },
  product: "Cashew kernels W320 — 2 × 11.34 kg tins",
  sku: "CK-W320",
  labels: [
    { from: 1, to: 6, netKg: "22.68", grossKg: "24.10", batch: "SD-W320-1188", dims: "41 × 24 × 26 cm" },
    { from: 7, to: 10, netKg: "22.68", grossKg: "24.10", batch: "SD-W320-1189", dims: "41 × 24 × 26 cm" },
  ],
  totalPackages: 1400,
  handling: ["keep-dry", "this-way-up", "no-hooks"],
  perSheet: 6,
  declarations: [],
  signatory: signer("Tran Minh Duc", "Export Operations", "Ho Chi Minh City", day(-2)),
};

const LABELS_IN_ES: LabelsData = {
  kind: "labels",
  number: "LBL/26-27/0093",
  date: day(-1),
  lang: "es",
  paper: "A4",
  issuer: MERIDIAN,
  consignee: ANDINA,
  orderRef: "OC-DA-4471",
  destination: { name: "Callao", code: "PECLL", country: "PE" },
  product: "Goma guar en polvo, grado alimenticio",
  sku: "GG-FG-5000",
  labels: [{ from: 1, to: 4, netKg: "25.00", grossKg: "25.30", batch: "GG-2611", dims: "60 × 40 × 14 cm" }],
  totalPackages: 976,
  handling: ["keep-dry", "no-hooks"],
  perSheet: 4,
  declarations: [],
  signatory: signer("Kavita Shah", "Logistics Executive", "Ahmedabad", day(-1)),
};

const INS_IN_AE: InsuranceDeclarationData = {
  kind: "insurance-declaration",
  number: "INS-D/26-27/0118",
  date: day(0),
  lang: "en",
  paper: "A4",
  issuer: MERIDIAN,
  insurer: { name: "Demo Saffron General Insurance Co. Ltd — Marine Cargo", address: { lines: ["Ellisbridge"], city: "Ahmedabad", postcode: "380006", country: "IN" } },
  policyNumber: "MOP/2026/GJ/004418",
  declarationNumber: "D-0118",
  insured: "Demo Exports Pvt Ltd and/or Demo Noor Industrial Supplies LLC",
  subject: "Castor oil derivatives — 80 drums and 260 bags",
  packages: "1 × 20' container MRKU 662041-8",
  transport: { mode: "sea", pol: MUNDRA, pod: { name: "Jebel Ali", code: "AEJEA", country: "AE" }, vessel: "Maersk Salalah", voyage: "247E", etd: day(3), blNumber: "MAEU244118270", finalDestination: "Dubai warehouse", carrier: "Maersk" },
  invoiceValue: { amount: "41964.40", currency: "USD" },
  uplift: "10",
  clauses: ["Institute Cargo Clauses (A) 1/1/2009", "Institute War Clauses (Cargo)", "Institute Strikes Clauses (Cargo)", "Warehouse to warehouse"],
  claimsPayableAt: "Dubai, UAE, in USD",
  declarations: [],
  signatory: signer("Rohan Desai", "Director — Exports", "Ahmedabad", day(0)),
};

const INS_KE: InsuranceDeclarationData = {
  kind: "insurance-declaration",
  number: "RVH-INS-26-0907",
  date: day(0),
  lang: "en",
  paper: "A4",
  issuer: RIFT_VALLEY,
  insurer: { name: "Demo Kilimanjaro Assurance Ltd — Marine", address: { lines: ["Upper Hill Road"], city: "Nairobi", country: "KE" } },
  policyNumber: "KAL/MOC/26/1182",
  declarationNumber: "D-0907",
  insured: "Demo Rift Valley Horticulture Ltd",
  subject: "Cut roses, 52 boxes, temperature-controlled",
  packages: "ULD AKE 41882 KQ",
  transport: PL_KE_NL.transport,
  invoiceValue: { amount: "18420.00", currency: "EUR" },
  uplift: "10",
  clauses: ["Institute Cargo Clauses (Air) 1/1/2009", "Temperature deviation extension"],
  claimsPayableAt: "Amsterdam, in EUR",
  declarations: [],
  signatory: signer("Wanjiru Kamau", "Logistics Lead", "Nairobi", day(0)),
};

export const SHIPPING_SAMPLES: PrintSample[] = [
  { id: "pl-in-de-0042", summary: "India → Germany · 40 lines, 2 containers, multi-page", data: PL_IN_DE },
  { id: "pl-ke-nl-0907", summary: "Kenya → Netherlands · air · flowers", data: PL_KE_NL },
  { id: "si-in-de-0042", summary: "India → Germany · to order of bank · 3/3 originals", data: SI_IN_DE },
  { id: "si-vn-id-0144", summary: "Vietnam → Indonesia · sea waybill · prepaid", data: SI_VN_ID },
  { id: "vgm-in-0042", summary: "Mundra · method 1 · two 40' HC", data: VGM_IN },
  { id: "vgm-ke-031", summary: "Mombasa · method 2 · reefer", data: VGM_KE },
  { id: "adv-in-de-0042", summary: "To the buyer · German", data: ADV_IN_DE },
  { id: "adv-vn-ins-0144", summary: "To the insurer under open policy", data: ADV_VN_INS },
  { id: "lbl-vn-0144", summary: "Carton labels · 10 of 1,400", data: LABELS_VN },
  { id: "lbl-in-pe-0093", summary: "Bag labels · Spanish", data: LABELS_IN_ES },
  { id: "ins-in-ae-0118", summary: "Open policy declaration · CIF + 10%", data: INS_IN_AE },
  { id: "ins-ke-0907", summary: "Air cargo · EUR · temperature clause", data: INS_KE },
];
