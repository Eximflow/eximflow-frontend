/** Samples: quotation, proforma invoice, purchase order, commercial invoice, customs invoice. */
import { lineAmount, minorUnits, percentOf, round, sum } from "../decimal";
import { declarationsFor } from "../packs";
import type {
  CommercialInvoiceData,
  CustomsInvoiceData,
  ProformaData,
  PrintSample,
  PurchaseOrderData,
  QuotationData,
  TradeLine,
} from "../types";
import {
  AL_NOOR,
  ANDINA,
  BANK_IN,
  BANK_US,
  BANK_VN,
  day,
  GUJARAT_SUPPLIER,
  HANSEATIC,
  HUAXIN,
  LONE_STAR,
  LYON_INGREDIENTS,
  MAPLE_RIDGE,
  MERIDIAN,
  MERIDIAN_WAREHOUSE,
  NORDHAFEN,
  NORDIC_TOOLS,
  PACIFIC_COAST,
  PORTO_ATLANTICO,
  RIYADH_POLY,
  SAIGON_DELTA,
  SERRA_VERDE,
  signer,
} from "./parties";

function subtotalOf(lines: TradeLine[], currency: string): string {
  return round(sum(lines.map((l) => lineAmount(l.quantity.value, l.unitPrice, currency))), minorUnits(currency));
}

// ---------------------------------------------------------------- lines

const CASTOR_LINES: TradeLine[] = [
  { description: "Castor oil, first special grade (FSG)", detail: "IS 1084 · 200 kg HDPE drums", sku: "CO-FSG-200", hs: "1515.30.90", origin: "IN", quantity: { value: "16.000", unit: "MT" }, unitPrice: "1685.50" },
  { description: "Hydrogenated castor oil flakes", detail: "Melting point 84–87 °C · 25 kg bags", sku: "HCO-FL-25", hs: "1516.20.91", origin: "IN", quantity: { value: "4.000", unit: "MT" }, unitPrice: "2140.00" },
  { description: "12-Hydroxystearic acid (12-HSA)", detail: "Flakes · acid value 175–185", sku: "HSA-12-25", hs: "2915.70.90", origin: "IN", quantity: { value: "2.500", unit: "MT" }, unitPrice: "2395.75" },
];

const GUAR_LINES: TradeLine[] = [
  { description: "Guar gum powder, food grade", detail: "Viscosity 5,000 cps · 25 kg multiwall bags", sku: "GG-FG-5000", hs: "1302.32.30", origin: "IN", quantity: { value: "18.400", unit: "MT" }, unitPrice: "1890.00" },
  { description: "Guar gum powder, industrial grade", detail: "Fast hydration · 25 kg bags", sku: "GG-IND-FH", hs: "1302.32.90", origin: "IN", quantity: { value: "6.000", unit: "MT" }, unitPrice: "1540.25" },
];

/** A long invoice for multi-page printing: 34 lines of laboratory and specialty chemicals. */
function manyLines(): TradeLine[] {
  const items = [
    ["Castor oil, pharma grade (USP)", "1515.30.10", "MT", "1985.00"],
    ["Ricinoleic acid 85%", "2916.19.90", "MT", "2810.40"],
    ["Sebacic acid, polymer grade", "2917.13.10", "MT", "3420.00"],
    ["Undecylenic acid", "2916.19.20", "KG", "18.75"],
    ["Heptaldehyde", "2912.19.90", "KG", "9.40"],
    ["Methyl 12-hydroxystearate", "2915.70.90", "MT", "2675.80"],
    ["Ethoxylated castor oil (40 EO)", "3402.42.00", "MT", "2290.00"],
    ["Dehydrated castor oil", "1518.00.39", "MT", "2155.25"],
    ["Castor wax, micronised", "1516.20.91", "KG", "4.85"],
    ["2-Octanol, 99%", "2905.16.00", "KG", "6.30"],
    ["Zinc ricinoleate", "2916.19.90", "KG", "7.95"],
    ["Polyol, castor-based", "3907.29.90", "MT", "2480.00"],
  ] as const;
  const out: TradeLine[] = [];
  for (let i = 0; i < 34; i++) {
    const [desc, hs, unit, price] = items[i % items.length];
    const lot = Math.floor(i / items.length) + 1;
    const qty = unit === "MT" ? (1.25 + ((i * 7) % 9) * 0.5).toFixed(3) : String(250 + ((i * 37) % 12) * 100);
    out.push({
      description: desc,
      detail: `Lot ${lot} · batch MX-${(2611 + i).toString()}${i % 5 === 0 ? " · packed in 210 L steel drums, UN-approved, palletised and shrink-wrapped" : ""}`,
      sku: `MX-${hs.slice(0, 4)}-${String(i + 1).padStart(2, "0")}`,
      hs,
      origin: "IN",
      quantity: { value: qty, unit },
      unitPrice: price,
    });
  }
  return out;
}

// ---------------------------------------------------------------- quotations (PRN-01)

const QT_IN_AE: QuotationData = {
  kind: "quotation",
  number: "QT-26-118",
  date: day(-2),
  lang: "en",
  paper: "A4",
  issuer: MERIDIAN,
  party: AL_NOOR,
  currency: "USD",
  lines: CASTOR_LINES,
  charges: [{ kind: "freight", amount: "1850.00" }, { kind: "insurance", amount: "96.40" }],
  incoterm: { code: "CIF", place: "Jebel Ali", version: "2020" },
  transport: { mode: "sea", pol: { name: "Mundra", code: "INMUN", country: "IN" }, pod: { name: "Jebel Ali", code: "AEJEA", country: "AE" } },
  paymentTerms: "30% advance by TT, balance against scanned BL",
  validUntil: day(28),
  leadTime: "3–4 weeks from advance",
  references: [{ label: "enquiry", value: "ANS/ENQ/2611" }],
  terms: [
    "Prices are firm for the validity period and the quantities quoted.",
    "Shipment in 1 × 20' container; partial shipments not allowed.",
    "Quality and quantity as per pre-shipment inspection by an independent surveyor at load port.",
  ],
  declarations: [],
  signatory: signer("Priya Raman", "Export Sales Manager", "Ahmedabad", day(-2)),
};

const QT_DE_FR: QuotationData = {
  kind: "quotation",
  number: "AN-2026-0457",
  date: day(-1),
  lang: "fr",
  paper: "A4",
  issuer: HANSEATIC,
  party: LYON_INGREDIENTS,
  currency: "EUR",
  lines: [
    { description: "Gomme xanthane E415, qualité alimentaire", detail: "Maille 80 · sacs de 25 kg", sku: "XG-80-25", hs: "3913.90.00", quantity: { value: "2400", unit: "kg" }, unitPrice: "6.85" },
    { description: "Pectine HM, rapide", detail: "Degré d'estérification 70 %", sku: "PEC-HM-R", hs: "1302.20.10", quantity: { value: "800", unit: "kg" }, unitPrice: "14.20" },
    { description: "Gomme arabique, pulvérisée", detail: "Acacia senegal · sacs de 25 kg", sku: "GA-SEN-25", hs: "1301.20.00", quantity: { value: "1000", unit: "kg" }, unitPrice: "5.95" },
  ],
  charges: [{ kind: "discount", rate: "2", amount: "-0" }],
  incoterm: { code: "DAP", place: "Lyon", version: "2020" },
  transport: { mode: "road", pol: { name: "Hamburg", code: "DEHAM", country: "DE" }, pod: { name: "Lyon", code: "FRLYS", country: "FR" } },
  paymentTerms: "30 jours fin de mois, par virement",
  validUntil: day(14),
  leadTime: "5 jours ouvrés",
  terms: ["Prix nets, hors TVA (livraison intracommunautaire).", "Certificat d'analyse fourni avec chaque lot."],
  declarations: [],
  signatory: signer("Jonas Petersen", "Vertrieb Export", "Hamburg", day(-1)),
};
// 2 % discount on the subtotal, computed exactly.
QT_DE_FR.charges = [{ kind: "discount", rate: "2", amount: `-${percentOf(subtotalOf(QT_DE_FR.lines, "EUR"), "2", "EUR")}` }];

// ---------------------------------------------------------------- proforma invoices (PRN-02)

const PI_IN_PE: ProformaData = {
  kind: "proforma-invoice",
  number: "PI/26-27/0093",
  date: day(-4),
  lang: "es",
  paper: "A4",
  issuer: MERIDIAN,
  party: ANDINA,
  currency: "USD",
  lines: GUAR_LINES,
  charges: [{ kind: "freight", amount: "3150.00" }],
  incoterm: { code: "CFR", place: "Callao", version: "2020" },
  transport: { mode: "sea", pol: { name: "Mundra", code: "INMUN", country: "IN" }, pod: { name: "Callao", code: "PECLL", country: "PE" }, finalDestination: "Lima" },
  paymentTerms: "30 % anticipo por transferencia, saldo contra copia del BL",
  validUntil: day(10),
  bank: BANK_IN,
  references: [{ label: "buyerPo", value: "OC-DA-4471" }],
  terms: ["Embarque: dentro de 21 días desde la recepción del anticipo.", "Tolerancia de cantidad: ±5 %."],
  declarations: [],
  signatory: signer("Priya Raman", "Export Sales Manager", "Ahmedabad", day(-4)),
};
{
  const sub = subtotalOf(PI_IN_PE.lines, "USD");
  const total = round(sum([sub, "3150.00"]), 2);
  const adv = percentOf(total, "30", "USD");
  PI_IN_PE.charges.push({ kind: "advance", rate: "30", amount: `-${adv}` });
  PI_IN_PE.advance = { rate: "30", amount: adv };
}

const PI_VN_US: ProformaData = {
  kind: "proforma-invoice",
  number: "SDF-PI-26-0218",
  date: day(-3),
  lang: "en",
  paper: "Letter",
  issuer: SAIGON_DELTA,
  party: PACIFIC_COAST,
  consignee: { ...PACIFIC_COAST, name: "Demo Pacific Coast Distributors Inc. — Oakland DC" },
  currency: "USD",
  lines: [
    { description: "Cashew kernels W240", detail: "Vacuum-packed, 2 × 11.34 kg tins per carton", sku: "CK-W240", hs: "0801.32.00", origin: "VN", quantity: { value: "15876", unit: "kg" }, unitPrice: "7.15" },
    { description: "Cashew kernels W320", detail: "Vacuum-packed, 2 × 11.34 kg tins per carton", sku: "CK-W320", hs: "0801.32.00", origin: "VN", quantity: { value: "7938", unit: "kg" }, unitPrice: "6.42" },
  ],
  charges: [],
  incoterm: { code: "FOB", place: "Cat Lai, Ho Chi Minh City", version: "2020" },
  transport: { mode: "sea", pol: { name: "Cat Lai", code: "VNCLI", country: "VN" }, pod: { name: "Oakland", code: "USOAK", country: "US" } },
  paymentTerms: "Irrevocable LC at sight",
  validUntil: day(21),
  bank: BANK_VN,
  lcBeneficiary: { name: "Saigon Delta Foods JSC", address: "128 Nguyen Tat Thanh Street, District 4, Ho Chi Minh City", advisingBank: "Mekong Commercial Joint Stock Bank", swift: "MKCBVNVXXXX" },
  declarations: [],
  signatory: signer("Nguyen Thi Lan", "Sales Director", "Ho Chi Minh City", day(-3)),
};

// ---------------------------------------------------------------- purchase orders (PRN-03)

const PO_IN: PurchaseOrderData = {
  kind: "purchase-order",
  number: "PO/26-27/0311",
  date: day(-6),
  lang: "en",
  paper: "A4",
  issuer: MERIDIAN,
  party: GUJARAT_SUPPLIER,
  deliverTo: MERIDIAN_WAREHOUSE,
  deliveryDate: day(9),
  quoteRef: "SCI/Q/1187",
  currency: "INR",
  wordsSystem: "indian",
  lines: [
    { description: "Castor oil, commercial grade", detail: "In customer-supplied drums", hs: "1515.30.90", quantity: { value: "16.000", unit: "MT" }, unitPrice: "128450.00" },
    { description: "HDPE drums, 200 L, UN-approved", hs: "3923.30.90", quantity: { value: "80", unit: "pcs" }, unitPrice: "1185.00" },
  ],
  charges: [],
  incoterm: { code: "DAP", place: "Mundra warehouse" },
  paymentTerms: "45 days from delivery",
  terms: ["Supply against export order EXP-0418; deliver with COA per batch.", "Weights verified at our weighbridge are final."],
  declarations: [],
  signatory: signer("Arjun Mehta", "Purchase Manager", "Ahmedabad", day(-6)),
};
{
  const sub = subtotalOf(PO_IN.lines, "INR");
  PO_IN.charges = [
    { kind: "tax", label: "IGST", rate: "5", amount: percentOf(sub, "5", "INR") },
  ];
}

const PO_US_SE: PurchaseOrderData = {
  kind: "purchase-order",
  number: "LS-PO-26-1042",
  date: day(-1),
  lang: "en",
  paper: "Letter",
  issuer: LONE_STAR,
  party: NORDIC_TOOLS,
  deliverTo: { ...PACIFIC_COAST, name: "Demo Lone Star Industrial Exports LLC — Houston yard", address: { lines: ["8100 Port Industrial Blvd"], city: "Houston", region: "TX", postcode: "77029", country: "US" } },
  deliveryDate: day(35),
  quoteRef: "GV-OFF-8812",
  currency: "SEK",
  lines: [
    { description: "Hydraulic torque wrench set, 1\" drive", sku: "GV-HTW-1", hs: "8467.29.85", quantity: { value: "12", unit: "sets" }, unitPrice: "18450.00" },
    { description: "Calibration kit, ISO 6789", sku: "GV-CAL-6789", hs: "9031.80.38", quantity: { value: "3", unit: "kits" }, unitPrice: "7225.50" },
  ],
  charges: [{ kind: "packing", amount: "2400.00" }],
  incoterm: { code: "FCA", place: "Göteborg", version: "2020" },
  paymentTerms: "Net 60 days",
  declarations: [],
  signatory: signer("Marcus Reed", "Procurement Lead", "Houston", day(-1)),
};

// ---------------------------------------------------------------- commercial invoices (PRN-04)

const CI_IN_DE: CommercialInvoiceData = {
  kind: "commercial-invoice",
  number: "EXP/26-27/0042",
  date: day(-1),
  lang: "de",
  paper: "A4",
  issuer: MERIDIAN,
  party: NORDHAFEN,
  consignee: NORDHAFEN,
  currency: "EUR",
  lines: manyLines(),
  charges: [],
  incoterm: { code: "FOB", place: "Mundra", version: "2020" },
  transport: { mode: "sea", pol: { name: "Mundra", code: "INMUN", country: "IN" }, pod: { name: "Hamburg", code: "DEHAM", country: "DE" }, vessel: "MSC Aurora", voyage: "FA614W", blNumber: "MEDUMN418822" },
  paymentTerms: "D/P 30 Tage nach Konnossement",
  countryOfOrigin: "IN",
  countryOfDestination: "DE",
  packages: "212 Fässer auf 53 Paletten",
  netKg: "38420.500",
  grossKg: "42115.800",
  marks: "NORDHAFEN / BREMEN\nPO NH-26-0771\nC/NO. 1–212\nMADE IN INDIA",
  bank: BANK_IN,
  references: [{ label: "buyerPo", value: "NH-26-0771" }, { label: "shippingBill", value: "SB 7338701" }],
  declarations: declarationsFor("IN", "commercial-invoice", { igstPaid: false, params: { arn: "AD240326019284K", lutDate: day(-210) } }),
  signatory: signer("Rohan Desai", "Director — Exports", "Ahmedabad", day(-1)),
};

const CI_IN_SA: CommercialInvoiceData = {
  kind: "commercial-invoice",
  number: "EXP/26-27/0047",
  date: day(0),
  lang: "ar",
  paper: "A4",
  issuer: MERIDIAN,
  party: RIYADH_POLY,
  consignee: RIYADH_POLY,
  notify: AL_NOOR,
  currency: "USD",
  lines: CASTOR_LINES,
  charges: [{ kind: "freight", amount: "2240.00" }, { kind: "insurance", amount: "118.75" }],
  incoterm: { code: "CIF", place: "Dammam", version: "2020" },
  transport: { mode: "sea", pol: { name: "Mundra", code: "INMUN", country: "IN" }, pod: { name: "Dammam", code: "SADMM", country: "SA" }, vessel: "Maersk Salalah", voyage: "247E", blNumber: "MAEU244118270" },
  paymentTerms: "LC 60 days from BL date",
  countryOfOrigin: "IN",
  countryOfDestination: "SA",
  packages: "80 drums + 260 bags",
  netKg: "22500.000",
  grossKg: "23610.400",
  references: [{ label: "lc", value: "LC/RPT/26/00418" }],
  declarations: declarationsFor("IN", "commercial-invoice", { igstPaid: true }),
  signatory: signer("Rohan Desai", "Director — Exports", "Ahmedabad", day(0)),
};

const CI_DE_CN: CommercialInvoiceData = {
  kind: "commercial-invoice",
  number: "RE-2026-11873",
  date: day(-2),
  lang: "zh",
  paper: "A4",
  issuer: HANSEATIC,
  party: HUAXIN,
  consignee: HUAXIN,
  currency: "EUR",
  lines: [
    { description: "Laboratory ball mill, planetary, 4 × 500 ml", sku: "HTS-PBM-4", hs: "8474.39.00", origin: "DE", quantity: { value: "2", unit: "units" }, unitPrice: "28450.00" },
    { description: "Zirconia grinding jars, 500 ml", sku: "HTS-ZJ-500", hs: "6909.12.00", origin: "DE", quantity: { value: "16", unit: "pcs" }, unitPrice: "612.40" },
    { description: "Spare parts kit", sku: "HTS-SPK", hs: "8474.90.90", origin: "DE", quantity: { value: "2", unit: "kits" }, unitPrice: "1875.95" },
  ],
  charges: [{ kind: "freight", amount: "3480.00" }, { kind: "insurance", amount: "212.30" }],
  incoterm: { code: "CIP", place: "Shenzhen", version: "2020" },
  transport: { mode: "air", pol: { name: "Hamburg Airport", code: "DEHAM", country: "DE" }, pod: { name: "Shenzhen Bao'an", code: "CNSZX", country: "CN" } },
  paymentTerms: "100% T/T in advance",
  countryOfOrigin: "DE",
  countryOfDestination: "CN",
  packages: "4 wooden crates",
  netKg: "612.000",
  grossKg: "798.500",
  declarations: declarationsFor("EU", "commercial-invoice", { zeroRated: true }),
  signatory: signer("Jonas Petersen", "Vertrieb Export", "Hamburg", day(-2)),
};

const CI_BR_PT: CommercialInvoiceData = {
  kind: "commercial-invoice",
  number: "SV-EXP-2026/0331",
  date: day(-3),
  lang: "pt",
  paper: "A4",
  issuer: SERRA_VERDE,
  party: PORTO_ATLANTICO,
  consignee: PORTO_ATLANTICO,
  currency: "BRL",
  lines: [
    { description: "Café arábica verde, tipo 2/3", detail: "Peneira 17/18 · sacas de 60 kg", sku: "CAF-AR-23", hs: "0901.11.10", origin: "BR", quantity: { value: "320", unit: "sacas" }, unitPrice: "1487.35" },
    { description: "Café arábica verde, especial", detail: "Pontuação SCA 84+", sku: "CAF-ESP-84", hs: "0901.11.10", origin: "BR", quantity: { value: "40", unit: "sacas" }, unitPrice: "2210.00" },
  ],
  charges: [{ kind: "freight", amount: "4800.00" }],
  incoterm: { code: "CPT", place: "Itajaí", version: "2020" },
  transport: { mode: "road", pol: { name: "Santos", code: "BRSSZ", country: "BR" }, pod: { name: "Itajaí", code: "BRITJ", country: "BR" } },
  paymentTerms: "28 dias da data da fatura",
  countryOfOrigin: "BR",
  countryOfDestination: "BR",
  packages: "360 sacas",
  netKg: "21600.000",
  grossKg: "21780.000",
  declarations: declarationsFor("BR", "commercial-invoice", { zeroRated: false }),
  signatory: signer("Ana Carolina Lima", "Gerente de Exportação", "Santos", day(-3)),
};

const CI_US_CA: CommercialInvoiceData = {
  kind: "commercial-invoice",
  number: "LSX-INV-26-0884",
  date: day(-1),
  lang: "en",
  paper: "Letter",
  issuer: LONE_STAR,
  party: MAPLE_RIDGE,
  consignee: MAPLE_RIDGE,
  currency: "USD",
  lines: [
    { description: "Industrial centrifugal pump, 75 kW", sku: "LS-CP-75", hs: "8413.70.20", origin: "US", quantity: { value: "4", unit: "units" }, unitPrice: "14820.00" },
    { description: "Mechanical seal kit", sku: "LS-MSK-75", hs: "8484.20.00", origin: "US", quantity: { value: "8", unit: "kits" }, unitPrice: "642.75" },
  ],
  charges: [{ kind: "freight", amount: "2150.00" }],
  incoterm: { code: "DAP", place: "Laval, QC", version: "2020" },
  transport: { mode: "road", pol: { name: "Houston", code: "USHOU", country: "US" }, pod: { name: "Laval", country: "CA" } },
  paymentTerms: "Net 30",
  countryOfOrigin: "US",
  countryOfDestination: "CA",
  packages: "6 crates",
  netKg: "3920.000",
  grossKg: "4310.000",
  bank: BANK_US,
  declarations: declarationsFor("US", "commercial-invoice", { usControlled: true }),
  signatory: signer("Marcus Reed", "Export Compliance", "Houston", day(-1)),
};

// ---------------------------------------------------------------- customs invoices (PRN-18)

const CUS_US_CA: CustomsInvoiceData = {
  kind: "customs-invoice",
  variant: "CA",
  number: "CCI-26-0884",
  date: day(-1),
  lang: "fr",
  paper: "Letter",
  issuer: LONE_STAR,
  party: MAPLE_RIDGE,
  consignee: MAPLE_RIDGE,
  currency: "USD",
  lines: CI_US_CA.lines,
  charges: [{ kind: "freight", amount: "2150.00" }],
  incoterm: CI_US_CA.incoterm,
  transport: CI_US_CA.transport,
  paymentTerms: "Net 30",
  countryOfOrigin: "US",
  countryOfDestination: "CA",
  relatedParties: false,
  includes: { transport: true, insurance: false, commissions: false, royalties: false },
  originalInvoice: "LSX-INV-26-0884",
  declarations: declarationsFor("US", "customs-invoice", {}),
  signatory: signer("Marcus Reed", "Export Compliance", "Houston", day(-1)),
};

const CUS_VN_AE: CustomsInvoiceData = {
  kind: "customs-invoice",
  variant: "generic",
  number: "SDF-CVD-26-071",
  date: day(-2),
  lang: "ar",
  paper: "A4",
  issuer: SAIGON_DELTA,
  party: AL_NOOR,
  consignee: AL_NOOR,
  currency: "AED",
  lines: [
    { description: "Robusta coffee beans, grade 1, wet polished", detail: "Screen 18 · 60 kg jute bags", sku: "RB-G1-18", hs: "0901.11.90", origin: "VN", quantity: { value: "19200", unit: "kg" }, unitPrice: "9.85" },
    { description: "Black pepper, 550 g/l", detail: "Machine cleaned · 50 kg PP bags", sku: "BP-550", hs: "0904.11.20", origin: "VN", quantity: { value: "4000", unit: "kg" }, unitPrice: "21.40" },
  ],
  charges: [{ kind: "freight", amount: "5420.00" }, { kind: "insurance", amount: "318.60" }],
  incoterm: { code: "CIF", place: "Jebel Ali", version: "2020" },
  transport: { mode: "sea", pol: { name: "Cat Lai", code: "VNCLI", country: "VN" }, pod: { name: "Jebel Ali", code: "AEJEA", country: "AE" } },
  paymentTerms: "CAD at sight",
  countryOfOrigin: "VN",
  countryOfDestination: "AE",
  relatedParties: false,
  includes: { transport: true, insurance: true, commissions: false, royalties: false },
  originalInvoice: "SDF-INV-26-0571",
  declarations: declarationsFor("VN", "customs-invoice", { zeroRated: true, params: { mst: "0312345678" } }),
  signatory: signer("Nguyen Thi Lan", "Sales Director", "Ho Chi Minh City", day(-2)),
};

const PO_DE: PurchaseOrderData = {
  kind: "purchase-order",
  number: "BE-2026-0219",
  date: day(-3),
  lang: "de",
  paper: "A4",
  issuer: HANSEATIC,
  party: { ...SERRA_VERDE, taxIds: SERRA_VERDE.taxIds },
  deliverTo: { name: "Demo Hanseatic Trade Supplies GmbH — Lager Waltershof", address: { lines: ["Köhlbranddeich 20"], city: "Hamburg", postcode: "21129", country: "DE" } },
  deliveryDate: day(42),
  quoteRef: "SV-COT-2026-118",
  currency: "USD",
  lines: [{ description: "Grüner Arabica-Rohkaffee, Typ 2/3", detail: "Siebgröße 17/18 · Säcke à 60 kg", hs: "0901.11.00", quantity: { value: "19200", unit: "kg" }, unitPrice: "4.92" }],
  charges: [],
  incoterm: { code: "FOB", place: "Santos", version: "2020" },
  paymentTerms: "Akkreditiv 30 Tage nach Konnossement",
  terms: ["Lieferung gemäß Mustervereinbarung vom Vormonat.", "Qualitätsprüfung durch unabhängigen Sachverständigen im Ladehafen."],
  declarations: [],
  signatory: signer("Jonas Petersen", "Einkauf", "Hamburg", day(-3)),
};

export const COMMERCIAL_SAMPLES: PrintSample[] = [
  { id: "qt-in-ae-118", summary: "India → UAE · CIF Jebel Ali · USD", data: QT_IN_AE },
  { id: "qt-de-fr-0457", summary: "Germany → France · DAP Lyon · EUR, 2% discount", data: QT_DE_FR },
  { id: "pi-in-pe-0093", summary: "India → Peru · CFR Callao · 30% advance", data: PI_IN_PE },
  { id: "pi-vn-us-0218", summary: "Vietnam → USA · FOB Cat Lai · LC beneficiary details", data: PI_VN_US },
  { id: "po-in-0311", summary: "India domestic supplier · INR · IGST 5%", data: PO_IN },
  { id: "po-us-se-1042", summary: "Sweden → USA · SEK · FCA Göteborg", data: PO_US_SE },
  { id: "po-de-br-0219", summary: "Brazil → Germany · USD · FOB Santos", data: PO_DE },
  { id: "ci-in-de-0042", summary: "India → Germany · 34 lines, 2+ pages · LUT", data: CI_IN_DE },
  { id: "ci-in-sa-0047", summary: "India → Saudi Arabia · IGST paid · Arabic", data: CI_IN_SA },
  { id: "ci-de-cn-11873", summary: "Germany → China · by air · EU export VAT", data: CI_DE_CN },
  { id: "ci-br-0331", summary: "Brazil · coffee · Portuguese", data: CI_BR_PT },
  { id: "ci-us-ca-0884", summary: "USA → Canada · Letter paper · EAR statement", data: CI_US_CA },
  { id: "cus-us-ca-0884", summary: "Canada Customs Invoice · French", data: CUS_US_CA },
  { id: "cus-vn-ae-071", summary: "Vietnam → UAE value declaration · AED", data: CUS_VN_AE },
];

