/**
 * Synthetic references shared by the customs, letters-of-credit and bank-submission mocks: shipments, parties
 * (customs brokers, banks, drawees), documents, sales orders and the company's bank accounts.
 *
 * Ids follow the other modules' fixture schemes so links land when everything is merged:
 * shipments `sid("sh", n)` and sales orders `sid("so", n)` (sales fixtures), parties `uid("party:<key>")`
 * (parties fixtures). Synthetic data only; nothing here is a real company's.
 *
 * // SHIPMENTS-BRIDGE: once lib/api/shipments' mock state lands (fe/ship-core), `shipmentFacts` should read it
 * // and `onShipmentFactsChanged` should call its `mutateShipment` so the regulatory and documents tracks move.
 */
import { DAY, dayFromNow } from "@/lib/api/core/mock";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";

/** `sid("sh", 3)` → "sh000000-0000-4000-8000-000000000003" (the sales fixtures' scheme). */
export function sid(kind: string, n: number): string {
  const head = (kind + "0000000").slice(0, 8);
  return `${head}-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function hash32(s: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Deterministic UUID (v4 layout) from a seed: the same function as the parties fixtures, so party ids match. */
export function uid(seed: string): string {
  const hex = [0, 1, 2, 3].map((i) => hash32(seed, Math.imul(i + 1, 0x9e3779b9)).toString(16).padStart(8, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${"89ab"[parseInt(hex[16], 16) % 4]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

let fresh = 0;
/** A fresh id for a record created in the demo (unique across resets). */
export function newId(kind: string): string {
  fresh += 1;
  return uid(`${kind}:new:${fresh}:${Date.now()}`);
}

export const partyId = (key: string) => uid(`party:${key}`);

/* ------------------------------------------------------------------ */
/* shipments                                                           */
/* ------------------------------------------------------------------ */

export type ShipmentStatus = "open" | "on_hold" | "closed" | "cancelled";

export interface DirectoryShipment {
  id: string;
  ref: string;
  status: ShipmentStatus;
  trade_direction: "export" | "import";
  origin_country: string;
  destination_country: string;
  /** The buyer (exports) or seller (imports). */
  counterparty: string;
  counterparty_country: string;
  port_of_loading: string;
  port_of_discharge: string;
  incoterm: string;
  currency: string;
  /** Invoice value in `currency`. */
  value: string;
  cargo: string;
  /** Date the goods were shipped on board (BL date), when they have been. */
  shipped_on: string | null;
  sales_order_id: string | null;
}

const S = (n: number, o: Omit<DirectoryShipment, "id">): DirectoryShipment => ({ id: sid("sh", n), ...o });

/** Shipments other modules own; the mocks here only read them. */
export const SHIPMENTS: readonly DirectoryShipment[] = [
  S(1, { ref: "EXP-0418", status: "open", trade_direction: "export", origin_country: "IN", destination_country: "AE", counterparty: "Demo Noor Foodstuff Trading LLC", counterparty_country: "AE", port_of_loading: "INMUN", port_of_discharge: "AEJEA", incoterm: "CFR", currency: "USD", value: "126450.00", cargo: "Whole cumin seeds, 40 MT", shipped_on: dayFromNow(-6), sales_order_id: sid("so", 2) }),
  S(2, { ref: "EXP-0431", status: "open", trade_direction: "export", origin_country: "IN", destination_country: "AE", counterparty: "Demo Noor Foodstuff Trading LLC", counterparty_country: "AE", port_of_loading: "INMUN", port_of_discharge: "AEJEA", incoterm: "CFR", currency: "USD", value: "63225.00", cargo: "Whole cumin seeds, 20 MT", shipped_on: null, sales_order_id: sid("so", 2) }),
  S(3, { ref: "EXP-0402", status: "open", trade_direction: "export", origin_country: "IN", destination_country: "JP", counterparty: "Demo Seimitsu Kabushiki Kaisha", counterparty_country: "JP", port_of_loading: "INNSA", port_of_discharge: "JPUKB", incoterm: "CIF", currency: "JPY", value: "14820000", cargo: "Machined valve bodies, 36 crates", shipped_on: dayFromNow(-24), sales_order_id: sid("so", 3) }),
  S(4, { ref: "EXP-0377", status: "closed", trade_direction: "export", origin_country: "IN", destination_country: "AE", counterparty: "Demo Noor Foodstuff Trading LLC", counterparty_country: "AE", port_of_loading: "INMUN", port_of_discharge: "AEJEA", incoterm: "CFR", currency: "USD", value: "94800.00", cargo: "Fennel seeds, 30 MT", shipped_on: dayFromNow(-78), sales_order_id: sid("so", 6) }),
  S(5, { ref: "EXP-0427", status: "open", trade_direction: "export", origin_country: "IN", destination_country: "AU", counterparty: "Demo Southern Cross Homewares Pty Ltd", counterparty_country: "AU", port_of_loading: "INNSA", port_of_discharge: "AUMEL", incoterm: "CIF", currency: "AUD", value: "48210.00", cargo: "Cotton terry towels, 9,000 pcs", shipped_on: null, sales_order_id: sid("so", 8) }),
  S(6, { ref: "EXP-0409", status: "open", trade_direction: "export", origin_country: "IN", destination_country: "KR", counterparty: "Demo Textile Co., Ltd.", counterparty_country: "KR", port_of_loading: "INMAA", port_of_discharge: "KRPUS", incoterm: "CFR", currency: "USD", value: "82500.00", cargo: "Combed cotton yarn 30s, 760 cartons", shipped_on: null, sales_order_id: null }),
  S(7, { ref: "EXP-0412", status: "open", trade_direction: "export", origin_country: "IN", destination_country: "AE", counterparty: "Demo Noor Foodstuff Trading LLC", counterparty_country: "AE", port_of_loading: "INMUN", port_of_discharge: "AEJEA", incoterm: "CFR", currency: "USD", value: "47000.00", cargo: "Cumin seeds, machine-cleaned, 15 MT", shipped_on: null, sales_order_id: null }),
  S(8, { ref: "EXP-0415", status: "open", trade_direction: "export", origin_country: "IN", destination_country: "NL", counterparty: "Demo Pharma B.V.", counterparty_country: "NL", port_of_loading: "INNSA", port_of_discharge: "NLRTM", incoterm: "CIF", currency: "EUR", value: "193400.00", cargo: "Paracetamol API, 12 MT", shipped_on: null, sales_order_id: null }),
  S(9, { ref: "EXP-0390", status: "open", trade_direction: "export", origin_country: "IN", destination_country: "FR", counterparty: "Demo Teintures SAS", counterparty_country: "FR", port_of_loading: "INNSA", port_of_discharge: "FRFOS", incoterm: "CIF", currency: "EUR", value: "85600.00", cargo: "Cotton twill fabric, 310 rolls", shipped_on: dayFromNow(-8), sales_order_id: null }),
  S(10, { ref: "EXP-0421", status: "open", trade_direction: "export", origin_country: "IN", destination_country: "US", counterparty: "Demo Auto Parts Inc.", counterparty_country: "US", port_of_loading: "INMUN", port_of_discharge: "USSAV", incoterm: "FOB", currency: "USD", value: "148000.00", cargo: "Forged crankshafts, 32 pallets", shipped_on: dayFromNow(-3), sales_order_id: null }),
  S(11, { ref: "EXP-0425", status: "open", trade_direction: "export", origin_country: "IN", destination_country: "DE", counterparty: "Demo Chemie Handels GmbH", counterparty_country: "DE", port_of_loading: "INNSA", port_of_discharge: "DEHAM", incoterm: "FOB", currency: "EUR", value: "108600.00", cargo: "Ethyl acetate, 80 drums (UN 1173)", shipped_on: null, sales_order_id: sid("so", 1) }),
  S(12, { ref: "IMP-0031", status: "open", trade_direction: "import", origin_country: "CN", destination_country: "IN", counterparty: "Demo Packaging Co., Ltd.", counterparty_country: "CN", port_of_loading: "CNNGB", port_of_discharge: "INNSA", incoterm: "CIF", currency: "USD", value: "18640.00", cargo: "HDPE drums and closures, 2,400 pcs", shipped_on: dayFromNow(-19), sales_order_id: null }),
  S(13, { ref: "USX-0007", status: "open", trade_direction: "export", origin_country: "US", destination_country: "MX", counterparty: "Demo Distribuidora Química S.A. de C.V.", counterparty_country: "MX", port_of_loading: "USHOU", port_of_discharge: "MXVER", incoterm: "FCA", currency: "USD", value: "61200.00", cargo: "Isopropyl alcohol, 64 drums (UN 1219)", shipped_on: dayFromNow(-2), sales_order_id: null }),
  S(14, { ref: "EUX-0012", status: "open", trade_direction: "export", origin_country: "DE", destination_country: "KE", counterparty: "Demo Fresh Produce Ltd", counterparty_country: "KE", port_of_loading: "DEHAM", port_of_discharge: "KEMBA", incoterm: "CIP", currency: "EUR", value: "39850.00", cargo: "Cold-chain packaging film, 18 pallets", shipped_on: null, sales_order_id: null }),
  S(15, { ref: "EXP-0435", status: "open", trade_direction: "export", origin_country: "IN", destination_country: "BR", counterparty: "Demo Comercial de Especiarias Ltda.", counterparty_country: "BR", port_of_loading: "INCOK", port_of_discharge: "BRSSZ", incoterm: "CFR", currency: "USD", value: "72300.00", cargo: "Black pepper, 12 MT", shipped_on: null, sales_order_id: null }),
  S(17, { ref: "EXP-0351", status: "open", trade_direction: "export", origin_country: "IN", destination_country: "FR", counterparty: "Demo Teintures SAS", counterparty_country: "FR", port_of_loading: "INNSA", port_of_discharge: "FRFOS", incoterm: "CIF", currency: "EUR", value: "64250.00", cargo: "Reactive dyes, 9.6 MT", shipped_on: dayFromNow(-72), sales_order_id: null }),
  S(16, { ref: "EXP-0380", status: "cancelled", trade_direction: "export", origin_country: "IN", destination_country: "VN", counterparty: "Hanoi Garments", counterparty_country: "VN", port_of_loading: "INMAA", port_of_discharge: "VNHPH", incoterm: "CFR", currency: "USD", value: "25400.00", cargo: "Polyester yarn 150D", shipped_on: null, sales_order_id: null }),
];

const TERMINAL: ReadonlySet<ShipmentStatus> = new Set(["closed", "cancelled"]);
export const isShipmentClosed = (s: DirectoryShipment) => TERMINAL.has(s.status);

export function shipmentFacts(id: string): DirectoryShipment | null {
  return SHIPMENTS.find((s) => s.id === id) ?? null;
}

export function shipmentRef(id: string): string | null {
  return shipmentFacts(id)?.ref ?? null;
}

/** Shipment refs → id ("EXP-0418" → sh…1). */
export const SHIPMENT_BY_REF: Readonly<Record<string, string>> = Object.fromEntries(SHIPMENTS.map((s) => [s.ref, s.id]));

/** Tell the rest of the demo that a shipment's facts changed (filing, clearance, documents lodged). */
export function onShipmentFactsChanged(shipmentId: string, reason: string): void {
  emitMockStreamEvent({ type: "shipment.updated", subject_type: "shipment", subject_id: shipmentId, payload: { reason } });
}

/* ------------------------------------------------------------------ */
/* sales orders                                                        */
/* ------------------------------------------------------------------ */

export const SALES_ORDERS: readonly { id: string; ref: string; customer: string }[] = [
  { id: sid("so", 1), ref: "SO-26-0042", customer: "Demo Chemie Handels GmbH" },
  { id: sid("so", 2), ref: "SO-26-0038", customer: "Demo Noor Foodstuff Trading LLC" },
  { id: sid("so", 3), ref: "SO-26-0031", customer: "Demo Seimitsu Kabushiki Kaisha" },
  { id: sid("so", 6), ref: "SO-26-0029", customer: "Demo Noor Foodstuff Trading LLC" },
  { id: sid("so", 8), ref: "SO-26-0040", customer: "Demo Southern Cross Homewares Pty Ltd" },
  { id: sid("so", 9), ref: "SO-26-0047", customer: "Demo Textile Co., Ltd." },
  { id: sid("so", 10), ref: "SO-26-0049", customer: "Demo Pharma B.V." },
];

export const salesOrderRef = (id: string) => SALES_ORDERS.find((o) => o.id === id)?.ref ?? null;

/* ------------------------------------------------------------------ */
/* parties                                                             */
/* ------------------------------------------------------------------ */

export type DirectoryRole = "customs_broker" | "bank" | "customer" | "supplier" | "freight_forwarder";

export interface DirectoryParty {
  id: string;
  key: string;
  name: string;
  country: string;
  roles: readonly DirectoryRole[];
  archived: boolean;
}

const P = (key: string, name: string, country: string, roles: DirectoryRole[], archived = false): DirectoryParty => ({ id: partyId(key), key, name, country, roles, archived });

export const PARTIES: readonly DirectoryParty[] = [
  P("mundra-cha", "Demo Customs Clearing Agency Private Limited", "IN", ["customs_broker"]),
  P("shah-cha", "Shah & Co. Customs Brokers", "IN", ["customs_broker"]),
  P("elbe-forwarding", "Demo Elbe Logistics & Forwarding GmbH", "DE", ["freight_forwarder", "customs_broker"]),
  P("gulfport-broker", "Demo Gulfport Customs Brokerage LLC", "US", ["customs_broker"]),
  P("gulf-cargo", "Demo Bridge Cargo Services FZE", "AE", ["freight_forwarder"]),
  P("old-cha", "Konkan Clearing House (closed)", "IN", ["customs_broker"], true),
  P("harbour-bank", "Demo Harbour Bank Ltd, Fort branch, Mumbai", "IN", ["bank"]),
  P("coromandel-bank", "Coromandel Commercial Bank, Chennai", "IN", ["bank"]),
  P("hansa-bank", "Demo Hansa Handelsbank AG, Hamburg", "DE", ["bank"]),
  P("al-noor", "Demo Noor Foodstuff Trading LLC", "AE", ["customer"]),
  P("savannah", "Demo Auto Parts Inc.", "US", ["customer"]),
  P("lyon", "Demo Teintures SAS", "FR", ["customer"]),
  P("osaka", "Demo Seimitsu Kabushiki Kaisha", "JP", ["customer"]),
  P("busan-textile", "Demo Textile Co., Ltd.", "KR", ["customer"]),
  P("veldhuis", "Demo Pharma B.V.", "NL", ["customer"]),
  P("sao-paulo", "Demo Comercial de Especiarias Ltda.", "BR", ["customer"]),
];

export const partyById = (id: string | null | undefined) => (id ? (PARTIES.find((p) => p.id === id) ?? null) : null);
export const PARTY = Object.fromEntries(PARTIES.map((p) => [p.key, p.id])) as Record<string, string>;

/* ------------------------------------------------------------------ */
/* company bank accounts                                               */
/* ------------------------------------------------------------------ */

export const COMPANY_ACCOUNTS: readonly { id: string; label: string; currency: string; archived: boolean }[] = [
  { id: uid("acct:harbour:usd"), label: "Harbour Bank · USD EEFC ••4471", currency: "USD", archived: false },
  { id: uid("acct:harbour:eur"), label: "Harbour Bank · EUR EEFC ••4489", currency: "EUR", archived: false },
  { id: uid("acct:coromandel:inr"), label: "Coromandel Commercial Bank · INR current ••0912", currency: "INR", archived: false },
  { id: uid("acct:old"), label: "Old current account ••1180 (closed)", currency: "INR", archived: true },
];

export const accountById = (id: string | null | undefined) => (id ? (COMPANY_ACCOUNTS.find((a) => a.id === id) ?? null) : null);

/* ------------------------------------------------------------------ */
/* documents                                                           */
/* ------------------------------------------------------------------ */

export interface DirectoryDocument {
  id: string;
  shipment_id: string | null;
  document_type_code: string;
  file_name: string;
  uploaded_at: string;
}

const D = (shipment: number, code: string, file: string, daysAgo: number): DirectoryDocument => ({
  id: uid(`doc:${shipment}:${code}:${file}`),
  shipment_id: sid("sh", shipment),
  document_type_code: code,
  file_name: file,
  uploaded_at: new Date(Date.now() - daysAgo * DAY).toISOString(),
});

const documents: DirectoryDocument[] = [
  D(1, "CI", "EXP-0418 Commercial invoice.pdf", 9),
  D(1, "PL", "EXP-0418 Packing list.pdf", 9),
  D(1, "BL", "EXP-0418 Bill of lading (3 originals).pdf", 5),
  D(1, "COO", "EXP-0418 Certificate of origin.pdf", 6),
  D(1, "DRAFT", "EXP-0418 Bill of exchange.pdf", 4),
  D(1, "CUSTOMS_CHECKLIST", "EXP-0418 CHA checklist v1.pdf", 12),
  D(1, "CUSTOMS_CHECKLIST", "EXP-0418 CHA checklist v2.pdf", 11),
  D(3, "CI", "EXP-0402 Commercial invoice.pdf", 26),
  D(3, "PL", "EXP-0402 Packing list.pdf", 26),
  D(3, "BL", "EXP-0402 Bill of lading.pdf", 23),
  D(3, "INS", "EXP-0402 Insurance certificate.pdf", 25),
  D(3, "COO", "EXP-0402 Certificate of origin.pdf", 24),
  D(6, "CI", "EXP-0409 Commercial invoice.pdf", 3),
  D(6, "PL", "EXP-0409 Packing list.pdf", 3),
  D(6, "CUSTOMS_CHECKLIST", "EXP-0409 CHA checklist v1.pdf", 1),
  D(7, "CI", "EXP-0412 Commercial invoice.pdf", 4),
  D(7, "PL", "EXP-0412 Packing list.pdf", 4),
  D(7, "CUSTOMS_CHECKLIST", "EXP-0412 Checklist from Shah & Co.pdf", 2),
  D(8, "CI", "EXP-0415 Commercial invoice.pdf", 2),
  D(8, "COA", "EXP-0415 Certificate of analysis batch 2611.pdf", 1),
  D(9, "CI", "EXP-0390 Commercial invoice.pdf", 10),
  D(9, "PL", "EXP-0390 Packing list.pdf", 10),
  D(9, "BL", "EXP-0390 Bill of lading.pdf", 7),
  D(9, "DRAFT", "EXP-0390 Bill of exchange 60 days.pdf", 6),
  D(10, "CI", "EXP-0421 Commercial invoice.pdf", 5),
  D(10, "PL", "EXP-0421 Packing list.pdf", 5),
  D(10, "BL", "EXP-0421 Bill of lading.pdf", 2),
  D(12, "CI", "IMP-0031 Supplier invoice.pdf", 20),
  D(12, "BL", "IMP-0031 Bill of lading.pdf", 18),
  D(13, "CI", "USX-0007 Commercial invoice.pdf", 3),
  D(14, "CI", "EUX-0012 Commercial invoice.pdf", 1),
  D(14, "PL", "EUX-0012 Packing list.pdf", 1),
  D(17, "CI", "EXP-0351 Commercial invoice.pdf", 74),
  D(17, "BL", "EXP-0351 Bill of lading.pdf", 71),
  D(17, "DRAFT", "EXP-0351 Bill of exchange 60 days.pdf", 70),
  D(16, "CI", "EXP-0380 Commercial invoice.pdf", 40),
];

export function documentById(id: string): DirectoryDocument | null {
  return documents.find((d) => d.id === id) ?? null;
}

export function documentsFor(shipmentId: string): DirectoryDocument[] {
  return documents.filter((d) => d.shipment_id === shipmentId);
}

/** A document uploaded in the demo (a new checklist version from a file). */
export function addDocument(doc: Omit<DirectoryDocument, "id" | "uploaded_at">): DirectoryDocument {
  const row: DirectoryDocument = { ...doc, id: newId("doc"), uploaded_at: new Date().toISOString() };
  documents.push(row);
  return row;
}

/** Ids of the seeded documents, by shipment number and code (`docId(1, "BL")`). */
export function docId(shipment: number, code: string, nth = 0): string {
  const match = documents.filter((d) => d.shipment_id === sid("sh", shipment) && d.document_type_code === code);
  const doc = match[nth];
  if (!doc) throw new Error(`No seeded document ${code} #${nth} on shipment ${shipment}`);
  return doc.id;
}

/* ------------------------------------------------------------------ */
/* the acting person (mock permissions)                                */
/* ------------------------------------------------------------------ */

/** Used for `created_by`/`decided_by` when no demo identity is signed in (unit tests). */
export const SYSTEM_USER = uid("user:demo-owner");
