/**
 * Synthetic trade data the mock reports are computed from (rule 5: invented companies only). One coherent book
 * of business, so reports agree with each other: the export register's FOB values are the ageing report's
 * invoices, realisation follows the same declarations, margins use the same shipments' costs.
 *
 * Buyers are worldwide (Germany, UAE, Brazil, Kenya, Vietnam, USA, UK, Japan, Morocco, Singapore, South Africa,
 * Peru, Estonia, Switzerland…); the seller is the demo workspace (Demo Exports, India pack). Everything is
 * generated from fixed tables with index arithmetic, so totals are stable, and dates are relative to the moment
 * the dataset is built (`buildDataset(now)`), so deadlines and ageing stay live.
 */
import { DAY } from "@/lib/api/core/mock";
import { addDecimals, decToString, divDec, mulDecimals, roundDec, sumDecimals, toDec } from "@/components/patterns/decimal";
import { DEMO_IDENTITIES } from "@/lib/auth/demo";

/** A stable synthetic UUID: `uid("rpb", 3)` → "72706200-0000-4000-8000-000000000003". */
export function uid(ns: string, n: number): string {
  const hex = Array.from(ns.slice(0, 4).padEnd(4, "\0"))
    .map((c) => c.charCodeAt(0).toString(16).padStart(2, "0"))
    .join("");
  return `${hex}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

/* ------------------------------------------------------------------ reference tables */

export interface FxBuyer {
  id: string;
  name: string;
  country: string;
  currency: string;
  /** Payment terms in days from invoice date. */
  terms: number;
  /** Pays late by this many days on average (drives ageing and realisation). */
  lateness: number;
  salesperson: string;
}

const P = DEMO_IDENTITIES;
const SALES = [P.demo_sales.userId, P.demo_owner.userId, P.demo_admin.userId];

export const PEOPLE: Record<string, string> = Object.fromEntries(Object.values(P).map((p) => [p.userId, p.name]));

const BUYER_ROWS: [string, string, string, number, number][] = [
  ["Demo Chemie Handel GmbH", "DE", "EUR", 60, 4],
  ["Demo Noor Trading LLC", "AE", "USD", 45, 22],
  ["Demo Pacífico Alimentos Ltda", "BR", "USD", 90, 35],
  ["Demo Fresh Produce Ltd", "KE", "USD", 30, 61],
  ["Saigon Spice Import JSC", "VN", "USD", 60, 12],
  ["Demo Lakeshore Foods Inc.", "US", "USD", 30, 0],
  ["Demo Northbridge Textiles Ltd", "GB", "GBP", 60, 9],
  ["Kobe Fine Chemicals K.K.", "JP", "JPY", 90, 0],
  ["Atlas Distribution SARL", "MA", "EUR", 60, 48],
  ["Demo Golden Harbour Pte Ltd", "SG", "USD", 45, 3],
  ["Cape Agri Imports (Pty) Ltd", "ZA", "USD", 60, 95],
  ["Andes Química SAC", "PE", "USD", 90, 18],
  ["Baltic Trade OÜ", "EE", "EUR", 30, 2],
  ["Demo Alpine Feinkost AG", "CH", "CHF", 30, 0],
];

export const BUYERS: FxBuyer[] = BUYER_ROWS.map(([name, country, currency, terms, lateness], i) => ({
  id: uid("pty", i + 1),
  name,
  country,
  currency,
  terms,
  lateness,
  salesperson: SALES[i % SALES.length],
}));

export interface FxProduct {
  id: string;
  sku: string;
  name: string;
  hs: string;
  unit: string;
  category: string;
  /** Selling price per unit in USD. */
  price_usd: string;
  /** Costed purchase/production cost per unit in base currency of the seller (INR). */
  cost_inr: string;
  /** Typical quantity per order line. */
  qty: string;
  /** RoDTEP-style incentive rate on FOB (decimal), null = no scheme. */
  incentive_rate: string | null;
}

export const PRODUCTS: FxProduct[] = [
  ["TUR-P-01", "Turmeric powder, 3% curcumin", "0910.30", "MT", "agri", "2150.00", "142000.00", "18.400", "0.013"],
  ["PEP-B-550", "Black pepper 550 GL", "0904.11", "MT", "agri", "6400.00", "468000.00", "12.000", "0.010"],
  ["CUM-S-99", "Cumin seeds, 99% purity", "0909.31", "MT", "agri", "3900.00", "276000.00", "15.600", "0.012"],
  ["RIC-B-1121", "Basmati rice 1121, steam", "1006.30", "MT", "food", "1180.00", "79500.00", "24.000", null],
  ["YRN-C-30", "Cotton yarn 30s combed", "5205.23", "MT", "textiles", "3050.00", "221000.00", "20.000", "0.021"],
  ["GUA-P-200", "Guar gum powder, 200 mesh", "1302.32", "MT", "chemicals", "1650.00", "112000.00", "21.000", "0.008"],
  ["CAS-O-BP", "Castor oil BP grade", "1515.30", "MT", "chemicals", "1720.00", "121500.00", "19.200", "0.009"],
  ["FLG-SS-316", "Stainless steel flanges 316L", "7307.21", "PCS", "engineering", "42.50", "2710.00", "1800", "0.017"],
  ["PMP-CI-80", "Cast iron pump housings 80 mm", "8413.91", "PCS", "engineering", "118.00", "7650.00", "600", "0.015"],
  ["TEE-OC-180", "Organic cotton tees, 180 gsm", "6109.10", "PCS", "textiles", "3.85", "236.00", "12000", "0.043"],
].map(([sku, name, hs, unit, category, price_usd, cost_inr, qty, incentive_rate], i) => ({
  id: uid("prd", i + 1),
  sku: sku!,
  name: name!,
  hs: hs!,
  unit: unit!,
  category: category!,
  price_usd: price_usd!,
  cost_inr: cost_inr!,
  qty: qty!,
  incentive_rate: incentive_rate ?? null,
}));

/** Units of each currency per 1 INR are awkward; the table is INR per 1 unit (CHF is left out on purpose: a missing rate). */
export const INR_PER: Record<string, string> = { INR: "1", USD: "83.33", EUR: "90.12", GBP: "105.40", JPY: "0.5560", AED: "22.69" };
/** USD → selling currency for price lists. */
const PRICE_FX: Record<string, string> = { USD: "1", EUR: "0.9247", GBP: "0.7906", JPY: "149.9", CHF: "0.8810", AED: "3.6725" };
export const RATE_DATE_OFFSET_DAYS = -1;

/**
 * Rate to convert 1 unit of `from` into `to`, via INR, to 6 places (exact decimal), or null when either side
 * has no rate.
 */
export function fxRate(from: string, to: string): string | null {
  if (from === to) return "1";
  const a = INR_PER[from] ? toDec(INR_PER[from]) : null;
  const b = INR_PER[to] ? toDec(INR_PER[to]) : null;
  if (!a || !b) return null;
  const r = divDec(a, b, 6);
  return r ? decToString(r).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "") : null;
}

/** Ports by country (UN/LOCODE) and their names. */
export const PORTS: Record<string, string> = {
  INNSA: "Nhava Sheva",
  INMUN: "Mundra",
  INMAA: "Chennai",
  DEHAM: "Hamburg",
  AEJEA: "Jebel Ali",
  BRSSZ: "Santos",
  KEMBA: "Mombasa",
  VNSGN: "Ho Chi Minh City",
  USNYC: "New York",
  GBFXT: "Felixstowe",
  JPUKB: "Kobe",
  MACAS: "Casablanca",
  SGSIN: "Singapore",
  ZADUR: "Durban",
  PECLL: "Callao",
  EETLL: "Tallinn",
  CHBSL: "Basel (via Rotterdam)",
};

const POD_BY_COUNTRY: Record<string, string> = { DE: "DEHAM", AE: "AEJEA", BR: "BRSSZ", KE: "KEMBA", VN: "VNSGN", US: "USNYC", GB: "GBFXT", JP: "JPUKB", MA: "MACAS", SG: "SGSIN", ZA: "ZADUR", PE: "PECLL", EE: "EETLL", CH: "CHBSL" };
const POLS = ["INNSA", "INMUN", "INMAA"];
export const CARRIERS = ["Oceanic Line", "Blue Demo Shipping", "Demo Harbour Express", "Cascade Container Co."];
export const FORWARDERS = ["Swiftway Logistics", "Portside Freight", "Anchor Cargo Services"];
const BANKS = ["Banco Litoral do Brasil", "Gulf Commerce Bank", "Rhein-Main Handelsbank", "Coastal Bank of Kenya", "Pacific Rim Bank", "Andes Banco Comercial"];

/* ------------------------------------------------------------------ records */

export interface FxOrderLine {
  product: FxProduct;
  qty: string;
  price: string;
}

export interface FxOrder {
  id: string;
  number: string;
  buyer: FxBuyer;
  currency: string;
  order_date: string;
  promised: string;
  salesperson: string;
  lines: FxOrderLine[];
  /** Shipped quantity per line index. */
  shipped: string[];
}

export type FxPhase = "planning" | "pre_shipment" | "in_transit" | "post_shipment" | "closed" | "on_hold";
export type FxTrackState = "done" | "active" | "waiting" | "blocked" | "not_started";

export interface FxShipment {
  id: string;
  ref: string;
  order: FxOrder;
  buyer: FxBuyer;
  /** Per order line index → quantity on this shipment. */
  qty: string[];
  value: string;
  currency: string;
  mode: "sea_fcl" | "sea_lcl" | "air";
  pol: string;
  pod: string;
  carrier: string;
  forwarder: string;
  containers: number;
  teu: number;
  etd: string;
  eta: string;
  atd: string | null;
  ata: string | null;
  phase: FxPhase;
  tracks: { ops: FxTrackState; documents: FxTrackState; money: FxTrackState; regulatory: FxTrackState };
  exceptions: number;
  owner: string;
  /** Freight booked (costed) and paid (actual), USD. */
  freight_costed_usd: string;
  freight_actual_usd: string;
  local_usd: string;
  /** Purchase/production cost actual vs costed factor (e.g. "1.035"). */
  purchase_factor: string;
  incoterm: "FOB" | "CIF" | "CFR";
}

export interface FxInvoice {
  id: string;
  number: string;
  shipment: FxShipment;
  buyer: FxBuyer;
  currency: string;
  total: string;
  fob: string;
  issued: string;
  due: string;
  paid: string;
  /** Secured by an LC. */
  secured: boolean;
  declaration: string | null;
  declaration_date: string | null;
  bl: string | null;
  certificate: string | null;
}

export interface FxDocument {
  id: string;
  shipment: FxShipment;
  type: string;
  status: "missing" | "draft" | "in_review" | "rejected";
  owner: string;
  due_at: string;
  blocking: boolean;
}

export interface FxIncentive {
  id: string;
  invoice: FxInvoice;
  scheme: "rodtep" | "drawback" | "rosctl";
  /** Base currency (INR) amount. */
  amount_inr: string;
  status: "not_claimed" | "claimed" | "sanctioned" | "credited" | "rejected";
  claimed_on: string | null;
  credited_on: string | null;
}

export interface FxLc {
  id: string;
  number: string;
  buyer: FxBuyer;
  bank: string;
  currency: string;
  amount: string;
  utilised: string;
  latest_shipment: string;
  expiry: string;
  presentation_days: number;
  status: "received" | "accepted" | "utilized" | "closed" | "expired";
}

export interface FxLicence {
  id: string;
  number: string;
  type: "ADVANCE_AUTHORISATION" | "EPCG";
  issued: string;
  eo_required_inr: string;
  eo_fulfilled_inr: string;
  eo_deadline: string;
  status: "active" | "obligation_fulfilled" | "closed" | "expired";
}

export interface FxDataset {
  now: number;
  orders: FxOrder[];
  shipments: FxShipment[];
  invoices: FxInvoice[];
  documents: FxDocument[];
  incentives: FxIncentive[];
  lcs: FxLc[];
  licences: FxLicence[];
}

/* ------------------------------------------------------------------ generation */

const day = (now: number, offset: number) => new Date(now + offset * DAY).toISOString().slice(0, 10);
const at = (now: number, offsetDays: number, hourUtc = 12) => {
  const d = new Date(now + offsetDays * DAY);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d.toISOString();
};

/** Price of a product in a currency (exact, rounded to the currency's minor units). */
export function priceIn(product: FxProduct, currency: string): string {
  const fx = PRICE_FX[currency] ?? "1";
  const scale = currency === "JPY" ? 0 : 2;
  return mulDecimals(product.price_usd, fx, scale)!;
}

function scaleQty(qty: string, factor: string, unit: string): string {
  return mulDecimals(qty, factor, unit === "PCS" ? 0 : 3)!;
}

const ORDER_COUNT = 30;

export function buildDataset(now: number = Date.now()): FxDataset {
  const orders: FxOrder[] = [];
  const shipments: FxShipment[] = [];
  const invoices: FxInvoice[] = [];
  const documents: FxDocument[] = [];
  const incentives: FxIncentive[] = [];

  for (let i = 0; i < ORDER_COUNT; i++) {
    const buyer = BUYERS[i % BUYERS.length];
    const age = 8 + i * 9; // days since the order: 8 … 269
    const lineCount = 1 + (i % 3);
    const lines: FxOrderLine[] = [];
    for (let l = 0; l < lineCount; l++) {
      const product = PRODUCTS[(i * 3 + l * 7) % PRODUCTS.length];
      const factor = ["1", "1.5", "0.5", "2", "1.25"][(i + l) % 5];
      lines.push({ product, qty: scaleQty(product.qty, factor, product.unit), price: priceIn(product, buyer.currency) });
    }
    const order: FxOrder = {
      id: uid("sor", i + 1),
      number: `SO-${String(2410 + i).padStart(4, "0")}`,
      buyer,
      currency: buyer.currency,
      order_date: day(now, -age),
      promised: day(now, -age + 35 + (i % 4) * 7),
      salesperson: buyer.salesperson,
      lines,
      shipped: lines.map(() => "0"),
    };
    orders.push(order);

    // How much has shipped: old orders fully (in one or two lots), middle-aged ones partly, new ones not yet.
    const lots: string[] = age > 120 ? (i % 2 ? ["1"] : ["0.6", "0.4"]) : age > 40 ? ["0.5"] : age > 20 ? ["0.5"] : [];
    lots.forEach((share, lot) => {
      const n = shipments.length + 1;
      const etdOffset = age > 40 ? -age + 30 + lot * 25 : 2 + (i % 3) * 6; // past for old orders, upcoming for new
      const transit = 18 + (i % 4) * 6;
      const etaOffset = etdOffset + transit;
      const qty = lines.map((ln) => scaleQty(ln.qty, share, ln.product.unit));
      qty.forEach((q, li) => (order.shipped[li] = addDecimals(order.shipped[li], q, lineScale(lines[li]))));
      const value = sumDecimals(qty.map((q, li) => mulDecimals(q, lines[li].price, 2)), buyer.currency === "JPY" ? 0 : 2);
      const sailed = etdOffset <= 0;
      const arrived = etaOffset <= 0;
      const onHold = n % 17 === 0 && !arrived;
      const phase: FxPhase = onHold ? "on_hold" : arrived ? (etaOffset < -45 ? "closed" : "post_shipment") : sailed ? "in_transit" : etdOffset <= 10 ? "pre_shipment" : "planning";
      const exceptions = onHold ? 2 : n % 7 === 0 ? 1 : phase === "pre_shipment" && n % 3 === 0 ? 1 : 0;
      const air = lines.every((ln) => ln.product.unit === "PCS") && n % 4 === 0;
      const containers = air ? 0 : Math.max(1, Math.round(Number(sumDecimals(qty.map((q, li) => (lines[li].product.unit === "PCS" ? "0" : q)))) / 20) || 1);
      const lcl = !air && containers === 1 && n % 5 === 0;
      const teu = air || lcl ? 0 : containers * (n % 3 === 0 ? 2 : 1);
      const freightPer = ["1450", "1980", "2650", "3100"][n % 4];
      const freight = air ? "4200.00" : mulDecimals(freightPer, String(Math.max(1, containers)), 2)!;
      const freightActual = mulDecimals(freight, ["1", "1.08", "0.96", "1.21", "1.03"][n % 5], 2)!;
      const s: FxShipment = {
        id: uid("shp", n),
        ref: `EXP-${String(400 + n).padStart(4, "0")}`,
        order,
        buyer,
        qty,
        value,
        currency: buyer.currency,
        mode: air ? "air" : lcl ? "sea_lcl" : "sea_fcl",
        pol: POLS[n % POLS.length],
        pod: POD_BY_COUNTRY[buyer.country],
        carrier: air ? "Skybridge Cargo" : CARRIERS[n % CARRIERS.length],
        forwarder: FORWARDERS[n % FORWARDERS.length],
        containers,
        teu,
        etd: day(now, etdOffset),
        eta: day(now, etaOffset),
        atd: sailed ? day(now, etdOffset + (n % 3 === 0 ? 2 : 0)) : null,
        ata: arrived ? day(now, etaOffset + (n % 4 === 0 ? 3 : 0)) : null,
        phase,
        tracks: tracksFor(phase, exceptions),
        exceptions,
        owner: n % 2 ? P.demo_ops.userId : P.demo_ops2.userId,
        freight_costed_usd: freight,
        freight_actual_usd: arrived || sailed ? freightActual : freight,
        local_usd: mulDecimals("185", String(Math.max(1, containers)), 2)!,
        purchase_factor: ["1", "1.035", "0.985", "1.06", "1.012"][n % 5],
        incoterm: (["FOB", "CIF", "CFR"] as const)[n % 3],
      };
      shipments.push(s);

      if (phase !== "planning") documents.push(...documentsFor(s, now, n));

      // An invoice once goods are on their way (commercial invoice issued at sailing).
      if (sailed || phase === "pre_shipment") {
        const issuedOffset = Math.min(etdOffset, 0);
        const dueOffset = issuedOffset + buyer.terms;
        const daysPastDue = -dueOffset; // > 0 = overdue today
        const total = value;
        const freightFc = s.incoterm === "FOB" ? "0" : mulDecimals(freight, PRICE_FX[buyer.currency] ?? "1", buyer.currency === "JPY" ? 0 : 2)!;
        const fob = addDecimals(total, `-${freightFc}`, buyer.currency === "JPY" ? 0 : 2);
        // Paid in full when the buyer's usual lateness has passed; part-paid for some; nothing for the rest.
        const paidRatio = daysPastDue > buyer.lateness ? "1" : daysPastDue > 0 && n % 3 === 0 ? "0.4" : "0";
        const paid = mulDecimals(total, paidRatio, buyer.currency === "JPY" ? 0 : 2)!;
        const declared = sailed || etdOffset <= 2;
        const inv: FxInvoice = {
          id: uid("inv", n),
          number: `MX/${String(100 + n)}`,
          shipment: s,
          buyer,
          currency: buyer.currency,
          total,
          fob,
          issued: day(now, issuedOffset),
          due: day(now, dueOffset),
          paid,
          secured: n % 4 === 1,
          declaration: declared ? `${7_330_000 + n * 137}` : null,
          declaration_date: declared ? day(now, etdOffset - 1) : null,
          bl: sailed ? `${["OCLU", "BMSU", "HLXU", "CCCU"][n % 4]}${String(904_210 + n * 31)}` : null,
          certificate: paidRatio === "1" ? `EBRC${String(55_000 + n * 7)}` : null,
        };
        invoices.push(inv);

        if (inv.declaration) incentives.push(...incentivesFor(inv, now, n));
      }
    });
  }

  return { now, orders, shipments, invoices, documents, incentives, lcs: lcsFor(now), licences: licencesFor(now) };
}

function lineScale(line: FxOrderLine): number {
  return line.product.unit === "PCS" ? 0 : 3;
}

function tracksFor(phase: FxPhase, exceptions: number): FxShipment["tracks"] {
  const blocked = exceptions > 1;
  switch (phase) {
    case "planning":
      return { ops: "active", documents: "not_started", money: "not_started", regulatory: "not_started" };
    case "pre_shipment":
      return { ops: "active", documents: exceptions ? "blocked" : "active", money: "waiting", regulatory: "active" };
    case "in_transit":
      return { ops: "done", documents: "active", money: "waiting", regulatory: "done" };
    case "post_shipment":
      return { ops: "done", documents: "done", money: "active", regulatory: "active" };
    case "closed":
      return { ops: "done", documents: "done", money: "done", regulatory: "done" };
    case "on_hold":
      return { ops: blocked ? "blocked" : "waiting", documents: "waiting", money: "waiting", regulatory: "waiting" };
  }
}

function documentsFor(s: FxShipment, now: number, n: number): FxDocument[] {
  const etdOffset = Math.round((Date.parse(s.etd) - now) / DAY);
  const types: [string, number, boolean][] = [
    ["shipping_instructions", -3, true],
    ["vgm", -2, true],
    ["commercial_invoice", -1, true],
    ["packing_list", -1, true],
    ["certificate_of_origin", 4, false],
    ["phytosanitary", 1, false],
    ["insurance_certificate", 2, false],
    ["inspection_certificate", -4, true],
    ["bill_of_lading", 6, false],
  ];
  const out: FxDocument[] = [];
  types.forEach(([type, rel, blocking], k) => {
    // Documents already done disappear from "pending"; how many are left depends on the phase.
    const done =
      s.phase === "closed" ||
      (s.phase === "post_shipment" && k !== 4) ||
      (s.phase === "in_transit" && !["certificate_of_origin", "bill_of_lading", "insurance_certificate"].includes(type)) ||
      (s.phase === "pre_shipment" && (k + n) % 3 === 0);
    if (done) return;
    if (type === "phytosanitary" && !s.order.lines.some((l) => ["agri", "food"].includes(l.product.category))) return;
    const status = (["missing", "draft", "in_review", "rejected"] as const)[(k + n) % 4];
    out.push({
      id: uid("doc", n * 20 + k),
      shipment: s,
      type,
      status,
      owner: k % 2 ? s.owner : P.demo_ops.userId,
      due_at: at(now, etdOffset + rel, 11),
      blocking,
    });
  });
  return out;
}

function incentivesFor(inv: FxInvoice, now: number, n: number): FxIncentive[] {
  const fobInr = toBase(inv.fob, inv.currency, "INR");
  if (!fobInr) return [];
  const out: FxIncentive[] = [];
  const rate = inv.shipment.order.lines[0].product.incentive_rate;
  const shippedAgo = Math.round((now - Date.parse(inv.declaration_date!)) / DAY);
  const statusFor = (bias: number): FxIncentive["status"] =>
    shippedAgo < 20 ? "not_claimed" : shippedAgo < 60 + bias ? "claimed" : shippedAgo < 120 + bias ? (n % 6 === 0 ? "rejected" : "sanctioned") : "credited";
  if (rate) {
    const st = statusFor(0);
    out.push({
      id: uid("inc", n * 2),
      invoice: inv,
      scheme: inv.shipment.order.lines[0].product.category === "textiles" && n % 2 === 0 ? "rosctl" : "rodtep",
      amount_inr: roundTo(mulDecimals(fobInr, rate)!, 2),
      status: st,
      claimed_on: st === "not_claimed" ? null : day(now, -shippedAgo + 15),
      credited_on: st === "credited" ? day(now, -shippedAgo + 110) : null,
    });
  }
  if (n % 2 === 1) {
    const st = statusFor(20);
    out.push({
      id: uid("inc", n * 2 + 1),
      invoice: inv,
      scheme: "drawback",
      amount_inr: roundTo(mulDecimals(fobInr, "0.015")!, 2),
      status: st,
      claimed_on: st === "not_claimed" ? null : day(now, -shippedAgo + 7),
      credited_on: st === "credited" ? day(now, -shippedAgo + 95) : null,
    });
  }
  return out;
}

function lcsFor(now: number): FxLc[] {
  const rows: [number, string, number, number, number, number, FxLc["status"]][] = [
    // buyer index, amount, utilised share, latest shipment offset, expiry offset, presentation days, status
    [2, "486000.00", 0.4, 21, 42, 21, "utilized"],
    [1, "310500.00", 0, 9, 30, 21, "accepted"],
    [0, "228400.00", 1, -20, 12, 21, "closed"],
    [3, "142800.00", 0.5, 5, 19, 15, "utilized"],
    [10, "265000.00", 0, 40, 61, 21, "received"],
    [11, "198750.00", 0.25, 2, 16, 14, "utilized"],
    [4, "174300.00", 0.6, -12, -2, 21, "expired"],
  ];
  return rows.map(([b, amount, share, ls, exp, pres, status], i) => {
    const buyer = BUYERS[b];
    return {
      id: uid("lco", i + 1),
      number: `LC/${["BLB", "GCB", "RMH", "CBK", "PRB", "ABC", "PRB"][i]}/${2600 + i * 13}`,
      buyer,
      bank: BANKS[i % BANKS.length],
      currency: buyer.currency === "CHF" ? "USD" : buyer.currency,
      amount,
      utilised: mulDecimals(amount, String(share), 2)!,
      latest_shipment: day(now, ls),
      expiry: day(now, exp),
      presentation_days: pres,
      status,
    };
  });
}

function licencesFor(now: number): FxLicence[] {
  const rows: [FxLicence["type"], number, string, string, number, FxLicence["status"]][] = [
    ["ADVANCE_AUTHORISATION", -210, "84000000.00", "61320000.00", 155, "active"],
    ["ADVANCE_AUTHORISATION", -400, "52500000.00", "52500000.00", -35, "obligation_fulfilled"],
    ["EPCG", -900, "126000000.00", "48300000.00", 1290, "active"],
    ["ADVANCE_AUTHORISATION", -520, "38800000.00", "21900000.00", 18, "active"],
    ["EPCG", -2100, "94500000.00", "94500000.00", -60, "closed"],
  ];
  return rows.map(([type, issued, req, ful, deadline, status], i) => ({
    id: uid("lic", i + 1),
    number: `${type === "EPCG" ? "EPCG" : "AA"}-0310${String(4512 + i * 97)}`,
    type,
    issued: day(now, issued),
    eo_required_inr: req,
    eo_fulfilled_inr: ful,
    eo_deadline: day(now, deadline),
    status,
  }));
}

function roundTo(v: string, scale: number): string {
  const d = toDec(v);
  return d ? decToString(roundDec(d, scale)) : v;
}

/** Convert an amount to another currency at the fixture rate, to 2 places (0 for JPY). Null without a rate. */
export function toBase(amount: string, from: string, base: string): string | null {
  const rate = fxRate(from, base);
  if (!rate) return null;
  return mulDecimals(amount, rate, base === "JPY" ? 0 : 2);
}
