/**
 * Synthetic purchase orders to suppliers in India, Türkiye and China, in INR, EUR and USD, one per status (and an
 * incomplete draft, a cancelled and an archived one), some linked to sales orders. Dates relative to today.
 */
import { DAY, dayFromNow, fromNow } from "@/lib/api/core/mock";
import { fixtureId } from "@/lib/api/products/mock-kit";
import { pid } from "@/lib/api/products/fixtures";
import { SUPPLIERS } from "@/lib/api/products/parties";
import type { PurchaseOrderStatus } from "./types";

export const PO = { order: 0x41, line: 0x42, payment: 0x43, salesOrder: 0x44, salesLine: 0x45, shipment: 0x46 } as const;
export const poId = (n: number) => fixtureId(PO.order, n);

/** Sales orders and shipments the purchasing and stock fixtures point at (owned by the sales and shipments modules). */
export const SALES_ORDERS = [
  { id: fixtureId(PO.salesOrder, 1), ref: "SO-26-0061", buyer: "Demo Bluewater Industrial Supply Inc" },
  { id: fixtureId(PO.salesOrder, 2), ref: "SO-26-0055", buyer: "Demo Noor Foodstuff Trading LLC" },
  { id: fixtureId(PO.salesOrder, 3), ref: "SO-26-0068", buyer: "Demo Savanna Home Supplies Ltd" },
  { id: fixtureId(PO.salesOrder, 4), ref: "SO-26-0070", buyer: "Mekong Ceramics JSC" },
  { id: fixtureId(PO.salesOrder, 5), ref: "SO-26-0064", buyer: "Demo Noor Foodstuff Trading LLC" },
];

export const SHIPMENTS = [
  { id: fixtureId(PO.shipment, 1), ref: "EXP-0421" },
  { id: fixtureId(PO.shipment, 2), ref: "EXP-0418" },
  { id: fixtureId(PO.shipment, 3), ref: "EXP-0433" },
];

export interface StoredPoLine {
  id: string;
  product_id: string;
  description: string;
  quantity: string;
  unit: string;
  packing: string | null;
  unit_price: string | null;
  discount_pct: string;
  sales_order_line_id: string | null;
}

export interface StoredPo {
  id: string;
  ref: string;
  status: PurchaseOrderStatus;
  status_reason: string | null;
  trade_direction: "export" | "import";
  trade_flow: "direct" | "re_export" | "transshipment" | "merchant";
  supplier_id: string;
  sales_order_id: string | null;
  currency: string;
  incoterm: string | null;
  incoterm_place: string | null;
  payment_terms: string | null;
  notes: string | null;
  order_date: string;
  cargo_ready_date: string | null;
  acknowledged_on: string | null;
  freight_amount: string | null;
  insurance_amount: string | null;
  insurance_rate_pct: string | null;
  insurance_cover_pct: string;
  discount_pct: string | null;
  discount_amount: string | null;
  lines: StoredPoLine[];
  version: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

let lineSeq = 0;
function line(productN: number, description: string, quantity: string, unit: string, price: string | null, o: Partial<StoredPoLine> = {}): StoredPoLine {
  lineSeq += 1;
  return { id: fixtureId(PO.line, lineSeq), product_id: pid(productN), description, quantity, unit, packing: null, unit_price: price, discount_pct: "0", sales_order_line_id: null, ...o };
}

function po(n: number, s: Partial<StoredPo> & Pick<StoredPo, "status" | "supplier_id" | "currency" | "lines">, ageDays: number): StoredPo {
  return {
    id: poId(n),
    ref: `PO-26-${String(30 + n).padStart(4, "0")}`,
    status_reason: null,
    trade_direction: "export",
    trade_flow: "direct",
    sales_order_id: null,
    incoterm: null,
    incoterm_place: null,
    payment_terms: "30 days from invoice",
    notes: null,
    order_date: dayFromNow(-ageDays),
    cargo_ready_date: null,
    acknowledged_on: null,
    freight_amount: null,
    insurance_amount: null,
    insurance_rate_pct: null,
    insurance_cover_pct: "110",
    discount_pct: null,
    discount_amount: null,
    version: 1 + (n % 3),
    created_at: fromNow(-ageDays * DAY),
    updated_at: fromNow(-Math.max(0.2, ageDays / 6) * DAY),
    archived_at: null,
    ...s,
  };
}

export function purchaseOrderFixtures(): StoredPo[] {
  lineSeq = 0;
  const [narmada, keralaSpice, coimbatore, morbi, anatolia, ningbo, rajkot] = SUPPLIERS;
  const [soIpa, soCardamom, soTowels, soTiles] = SALES_ORDERS;
  return [
    po(1, { status: "draft", supplier_id: narmada.id, currency: "INR", sales_order_id: soIpa.id, cargo_ready_date: dayFromNow(18), notes: "Pack in new HDPE drums, Bluewater marks.", lines: [line(1, "Isopropyl alcohol 99.9%, 160 kg HDPE drums", "16000", "KGM", "92.5000", { packing: "160 kg HDPE drum", sales_order_line_id: fixtureId(PO.salesLine, 1) })] }, 2),
    po(2, { status: "issued", supplier_id: keralaSpice.id, currency: "INR", cargo_ready_date: dayFromNow(10), payment_terms: "50% advance, balance before dispatch", lines: [line(4, "Black pepper 550 GL, machine cleaned, 25 kg PP bags", "14000", "KGM", "612.0000", { packing: "25 kg PP bag" })] }, 6),
    po(3, { status: "acknowledged", supplier_id: coimbatore.id, currency: "INR", acknowledged_on: dayFromNow(-3), cargo_ready_date: dayFromNow(20), lines: [line(7, "Cotton poplin 58\", dyed navy, 110 GSM", "12000", "MTR", "64.0000"), line(7, "Cotton poplin 58\", dyed white, 110 GSM", "8000", "MTR", "61.5000")] }, 12),
    po(4, { status: "in_production", supplier_id: morbi.id, currency: "INR", sales_order_id: soTiles.id, acknowledged_on: dayFromNow(-15), cargo_ready_date: dayFromNow(4), lines: [line(9, "GVT 600×600 Carrara, boxes of 4", "2880", "MTK", "410.0000", { packing: "Box of 4 (1.44 m²)", sales_order_line_id: fixtureId(PO.salesLine, 4) })] }, 20),
    po(5, { status: "ready", supplier_id: anatolia.id, currency: "EUR", trade_direction: "import", incoterm: "FCA", incoterm_place: "Izmir", acknowledged_on: dayFromNow(-30), cargo_ready_date: dayFromNow(-2), payment_terms: "30% advance, 70% against copy documents", lines: [line(10, "Centrifugal pump 5 HP, cast iron, 415 V", "40", "C62", "212.0000", { discount_pct: "2.5" })] }, 45),
    po(6, { status: "dispatched", supplier_id: ningbo.id, currency: "USD", trade_direction: "import", incoterm: "CIF", incoterm_place: "Nhava Sheva", acknowledged_on: dayFromNow(-40), cargo_ready_date: dayFromNow(-20), freight_amount: "420.00", insurance_rate_pct: "0.15", lines: [line(3, "Reactive Red 195, 150%, 25 kg cartons", "1000", "KGM", "6.8500")] }, 55),
    po(7, { status: "closed", supplier_id: keralaSpice.id, currency: "INR", sales_order_id: soCardamom.id, acknowledged_on: dayFromNow(-70), cargo_ready_date: dayFromNow(-60), lines: [line(5, "Green cardamom 8 mm bold, 10 kg cartons", "2000", "KGM", "2350.0000", { sales_order_line_id: fixtureId(PO.salesLine, 2) })] }, 80),
    po(8, { status: "cancelled", supplier_id: rajkot.id, currency: "INR", status_reason: "Buyer moved the project to next year.", lines: [line(11, "Weld-neck flange 4\" ANSI 150 A105", "400", "C62", "540.0000")] }, 35),
    po(9, { status: "draft", supplier_id: coimbatore.id, currency: "INR", sales_order_id: soTowels.id, cargo_ready_date: dayFromNow(35), notes: "Waiting for the mill's revised quote.", lines: [line(8, "Terry kitchen towel 50×70, 500 GSM, cartons of 120", "24000", "C62", null, { sales_order_line_id: fixtureId(PO.salesLine, 3) })] }, 1),
    po(10, { status: "issued", supplier_id: narmada.id, currency: "INR", cargo_ready_date: dayFromNow(7), discount_pct: "1", lines: [line(2, "Glacial acetic acid 99.85%, 1,000 kg IBC", "20000", "KGM", "48.7500", { packing: "1,000 kg IBC" })] }, 4),
    po(11, { status: "draft", supplier_id: rajkot.id, currency: "INR", archived_at: fromNow(-8 * DAY), lines: [line(11, "Weld-neck flange 4\" ANSI 150 A105 (duplicate)", "100", "C62", "545.0000")] }, 15),
  ];
}
