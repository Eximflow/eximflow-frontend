/**
 * Synthetic directory the money mock adapter hangs off: customers in many countries, their sales orders and
 * shipments, the workspace's bank accounts, vendors, and recorded FX rates. Invented names only; the demo company
 * is Demo Exports on the India pack, but buyers, currencies and rules span the world.
 */
import { dayFromNow } from "@/lib/api/core/mock";
import type { RateRow } from "../logic";

/** A deterministic UUID per kind and number, e.g. uid(3, 7) → "00000000-0000-4000-8003-000000000007". */
export function uid(kind: number, n: number): string {
  return `00000000-0000-4000-8${String(kind).padStart(3, "0")}-${String(n).padStart(12, "0")}`;
}

export const KIND = {
  customer: 1,
  order: 2,
  shipment: 3,
  invoice: 4,
  payment: 5,
  allocation: 6,
  note: 7,
  reminder: 8,
  approval: 9,
  realisation: 10,
  remittance: 11,
  remittanceAllocation: 12,
  certificate: 13,
  incentive: 14,
  fxRate: 15,
  bankAccount: 16,
  vendor: 17,
  vendorBill: 18,
  forward: 19,
  request: 20,
  scrip: 21,
  licence: 22,
  declaration: 23,
  document: 24,
  broker: 25,
  message: 26,
} as const;

export interface Customer {
  id: string;
  name: string;
  country: string;
  /** Reminder contact; null means "add a contact first". */
  contact: string | null;
  /** Earlier settled invoices (due vs paid), for "usually pays N days late". */
  history: { due_offset: number; paid_offset: number }[];
}

const history = (late: number, n = 5) => Array.from({ length: n }, (_, i) => ({ due_offset: -400 + i * 60, paid_offset: -400 + i * 60 + late + (i % 2) }));

export const CUSTOMERS: readonly Customer[] = [
  { id: uid(KIND.customer, 1), name: "Demo Chemie Handel GmbH", country: "DE", contact: "Jana Vogel", history: history(0) },
  { id: uid(KIND.customer, 2), name: "Demo Noor Trading LLC", country: "AE", contact: "Omar Haddad", history: history(4) },
  { id: uid(KIND.customer, 3), name: "Sabor do Demo Campo Alimentos Ltda", country: "BR", contact: "Luiza Prado", history: history(12) },
  { id: uid(KIND.customer, 4), name: "Demo Savannah Agro Supplies Ltd", country: "KE", contact: "Wanjiru Kamau", history: history(21, 4) },
  { id: uid(KIND.customer, 5), name: "Mekong Textiles JSC", country: "VN", contact: "Tran Minh Anh", history: history(-2) },
  { id: uid(KIND.customer, 6), name: "Demo Great Lakes Industrial Supply Inc.", country: "US", contact: "Megan Doyle", history: history(1) },
  { id: uid(KIND.customer, 7), name: "Demo Thames Valley Foods Ltd", country: "GB", contact: "Oliver Grant", history: history(3, 2) },
  { id: uid(KIND.customer, 8), name: "Hokuto Trading KK", country: "JP", contact: null, history: history(6) },
];

export function customer(id: string | null | undefined): Customer | null {
  return CUSTOMERS.find((c) => c.id === id) ?? null;
}

export interface SalesOrderRef {
  id: string;
  ref: string;
  customer_id: string;
  currency: string;
  total: string;
  payment_terms_days: number;
  /** Advance asked on the proforma, percent of the total. */
  advance_pct: string;
}

export interface ShipmentRef {
  id: string;
  ref: string;
  customer_id: string;
  sales_order_id: string;
  /** Export declaration (pack term: shipping bill in India). */
  declaration_id: string;
  declaration_ref: string;
  declaration_date: string;
  port_code: string;
  /** Facts the declaration carries (incentive rules read them). */
  declaration: Record<string, unknown>;
  /** LC-backed or credit-insured: counts as secured in ageing. */
  secured: boolean;
}

const so = (n: number, c: number, currency: string, total: string, terms: number, advance = "0"): SalesOrderRef => ({
  id: uid(KIND.order, n),
  ref: `SO-2026-${String(400 + n).padStart(4, "0")}`,
  customer_id: uid(KIND.customer, c),
  currency,
  total,
  payment_terms_days: terms,
  advance_pct: advance,
});

export const SALES_ORDERS: readonly SalesOrderRef[] = [
  so(1, 1, "EUR", "48600.00", 45),
  so(2, 2, "USD", "36250.00", 30),
  so(3, 3, "USD", "52400.00", 60),
  so(4, 4, "USD", "18900.00", 30),
  so(5, 5, "USD", "35780.00", 30, "22.36"),
  so(6, 6, "USD", "73500.00", 30),
  so(7, 7, "GBP", "21340.00", 60),
  so(8, 8, "JPY", "4860000", 5),
  so(9, 1, "EUR", "12000.00", 30),
  so(10, 2, "AED", "88500.00", 45),
  so(11, 3, "USD", "14200.00", 3),
  so(12, 7, "GBP", "15000.00", 30),
];

export function salesOrder(id: string | null | undefined): SalesOrderRef | null {
  return SALES_ORDERS.find((o) => o.id === id) ?? null;
}

const ship = (n: number, order: number, sb: string, sbDay: number, port: string, declaration: Record<string, unknown>, secured = false): ShipmentRef => {
  const o = SALES_ORDERS[order - 1];
  return {
    id: uid(KIND.shipment, n),
    ref: `EXP-${String(410 + n).padStart(4, "0")}`,
    customer_id: o.customer_id,
    sales_order_id: o.id,
    declaration_id: uid(KIND.declaration, n),
    declaration_ref: sb,
    declaration_date: dayFromNow(sbDay),
    port_code: port,
    declaration,
    secured,
  };
};

export const SHIPMENTS: readonly ShipmentRef[] = [
  ship(1, 1, "7338701", -74, "INNSA1", { rodtep_claimed: true, drawback_claimed: false, egm_filed: true, invoice_value: "48600.00", invoice_currency: "EUR" }),
  ship(2, 2, "7338702", -49, "INMUN1", { rodtep_claimed: true, egm_filed: true, invoice_value: "36250.00", invoice_currency: "USD" }),
  ship(3, 3, "7338703", -99, "INNSA1", { rodtep_claimed: true, egm_filed: false, invoice_value: "52000.00", invoice_currency: "USD" }),
  ship(4, 4, "7338704", -139, "INMUN1", { rodtep_claimed: true, egm_filed: true, invoice_value: "18900.00", invoice_currency: "USD" }),
  ship(5, 5, "7338705", -19, "INNSA1", { rodtep_claimed: true, egm_filed: true, invoice_value: "27780.00", invoice_currency: "USD" }, true),
  ship(6, 6, "7338706", -34, "INMAA1", { rodtep_claimed: true, drawback_claimed: true, egm_filed: true, invoice_value: "64000.00", invoice_currency: "USD" }),
  ship(7, 7, "7338707", -9, "INNSA1", { rodtep_claimed: true, egm_filed: false, invoice_value: "21340.00", invoice_currency: "GBP" }, true),
  ship(8, 8, "7338708", -69, "INMUN1", { rodtep_claimed: false, egm_filed: true, invoice_value: "4860000", invoice_currency: "JPY" }),
  ship(9, 9, "7338709", -39, "INNSA1", { rodtep_claimed: true, egm_filed: true, invoice_value: "12000.00", invoice_currency: "EUR" }),
  ship(10, 11, "7338710", -1, "INMUN1", { rodtep_claimed: true, egm_filed: false, invoice_value: "14200.00", invoice_currency: "USD" }),
  ship(11, 12, "7338591", -199, "INNSA1", { rodtep_claimed: true, drawback_claimed: true, egm_filed: true, invoice_value: "15000.00", invoice_currency: "GBP" }),
];

export function shipment(id: string | null | undefined): ShipmentRef | null {
  return SHIPMENTS.find((s) => s.id === id) ?? null;
}

export function shipmentByDeclaration(ref: string | null | undefined): ShipmentRef | null {
  return SHIPMENTS.find((s) => s.declaration_ref === ref) ?? null;
}

export interface BankAccountRef {
  id: string;
  name: string;
  currency: string;
}

export const BANK_ACCOUNTS: readonly BankAccountRef[] = [
  { id: uid(KIND.bankAccount, 1), name: "HDFC Bank EEFC · USD", currency: "USD" },
  { id: uid(KIND.bankAccount, 2), name: "HDFC Bank EEFC · EUR", currency: "EUR" },
  { id: uid(KIND.bankAccount, 3), name: "ICICI Bank EEFC · GBP", currency: "GBP" },
  { id: uid(KIND.bankAccount, 4), name: "ICICI Bank current · INR", currency: "INR" },
];

export interface VendorRef {
  id: string;
  name: string;
  country: string;
}

export const VENDORS: readonly VendorRef[] = [
  { id: uid(KIND.vendor, 1), name: "Demo Bluewater Freight Forwarders Pvt Ltd", country: "IN" },
  { id: uid(KIND.vendor, 2), name: "Demo Harbour Customs Brokers", country: "IN" },
  { id: uid(KIND.vendor, 3), name: "Konkan Road Carriers", country: "IN" },
  { id: uid(KIND.vendor, 4), name: "Veritas Inspection Services", country: "IN" },
  { id: uid(KIND.vendor, 5), name: "HDFC Bank trade services", country: "IN" },
];

/** The customs broker amendment requests go to. */
export const BROKER_ID = uid(KIND.broker, 1);

const rate = (n: number, base: string, quote: string, value: string, day: number, source: RateRow["source"] = "reference"): RateRow => ({
  id: uid(KIND.fxRate, n),
  base,
  quote,
  rate: value,
  rate_date: dayFromNow(day),
  source,
});

/** Recorded rates (Settings › FX rates owns them; the money mock reads a copy to convert). */
export const FX_RATES: readonly RateRow[] = [
  rate(1, "USD", "INR", "84.1250", -1),
  rate(2, "USD", "INR", "84.0100", -8),
  rate(3, "USD", "INR", "83.8800", -30, "bank"),
  rate(4, "EUR", "INR", "89.4400", -1),
  rate(5, "EUR", "INR", "89.1200", -29, "bank"),
  rate(6, "GBP", "INR", "106.2000", -1),
  rate(7, "JPY", "INR", "0.5612", -2),
  rate(8, "AED", "INR", "22.9050", -1),
  rate(9, "EUR", "GBP", "0.8420", -3, "bank"),
  rate(10, "GBP", "INR", "105.6000", -170, "bank"),
];

export const WORKSPACE = { company: "Demo Exports", pack: "IN", baseCurrency: "INR", timeZone: "Asia/Kolkata" } as const;
