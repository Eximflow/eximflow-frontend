/**
 * Synthetic sales fixtures for the demo workspace (Demo Exports): enquiries from buyers in a
 * dozen countries, quotations at every status (with a revision chain, a counter-offer, a margin
 * below the floor, an incomplete CIF draft), and sales orders from draft to closed with proforma
 * invoices, amendments, a short-close, supplier POs and partial shipments. Times are relative to
 * now. Amounts are priced with the same code the mock writes use, so every total adds up.
 */
import { DAY, HOUR, dayFromNow, fromNow } from "@/lib/api/core/mock";
import { dec } from "../decimal";
import { calculateCosting } from "../costing";
import type { IncotermCode } from "../incoterms";
import { applyPricing } from "../mock/priced";
import { DEMO_IDENTITIES, type DemoSubject } from "@/lib/auth/demo";
import { APPROVAL_IDS } from "@/lib/api/approvals/mock/fixtures";
import { CUSTOMERS, MOCK_WORKSPACE, PRODUCTS, USD_PER, sid, type MockProduct } from "./directory";
import type {
  CostSheet,
  FieldAnalysisRead,
  FieldResult,
  Interaction,
  LineCancellation,
  PaymentMethod,
  PurchaseOrderDetail,
  Quotation,
  QuotationLine,
  QuotationResponse,
  Requirement,
  RequirementAnalysis,
  RequirementField,
  RequirementLine,
  RequirementSource,
  SalesOrder,
  SalesOrderLine,
  SalesOrderVersion,
} from "../types";
import type { QuotationStatus, RequirementStatus, SalesOrderStatus } from "../states";
import type { ShipmentLineFact } from "../mock/db";

const cust = (n: number) => CUSTOMERS[n - 1];
const prod = (n: number) => PRODUCTS[n - 1];

/** A USD amount in another currency, at a sensible precision for a unit price. */
function inCurrency(usd: string, currency: string): string {
  const places = currency === "JPY" ? 0 : currency === "KWD" ? 3 : 2;
  return dec(usd).div(USD_PER[currency] ?? "1").round(places).toString();
}

function costIn(p: MockProduct, currency: string): string {
  return dec(p.cost_usd).div(USD_PER[currency] ?? "1").round(4).toString();
}

/* ------------------------------------------------------------------ enquiries */

const ev = (quote: string, confidence: string | null = "0.96", status: FieldAnalysisRead["status"] = "stated"): FieldAnalysisRead => ({
  status,
  confidence,
  evidence: quote ? [{ source: "message", quote, page: null, ref_id: null }] : [],
});

interface ReqSpec {
  n: number;
  /** The member who handles it (a demo sign-in person); none = unassigned. */
  owner?: DemoSubject;
  customer: number | null;
  status: RequirementStatus;
  source: RequirementSource;
  receivedAgo: number;
  lines: { product: number | null; description?: string; qty: string | null; unit: string | null; target?: string; grade?: string; packing?: string }[];
  incoterm: IncotermCode | null;
  place: string | null;
  currency: string | null;
  destination: [string, string] | null;
  delivery?: [number, number];
  payment?: string;
  docs?: string[];
  notes?: string;
  analysis?: Partial<Record<RequirementField, FieldAnalysisRead>>;
  archived?: boolean;
  /** #150: an enquiry made from a lead (website form or marketplace): unverified lead block, source and repeat deliveries. */
  lead?: { source: string; duplicates: number; block: NonNullable<Requirement["lead"]> };
}

function requirement(s: ReqSpec): Requirement {
  const id = sid("r", s.n);
  const lines: RequirementLine[] = s.lines.map((l, i) => {
    const p = l.product ? prod(l.product) : null;
    return {
      id: sid("rl", s.n * 10 + i + 1),
      line_no: i + 1,
      product_id: p?.id ?? null,
      description: l.description ?? p?.name ?? "Item",
      grade: l.grade ?? null,
      packing: l.packing ?? p?.packing ?? null,
      quantity: l.qty,
      unit: l.unit,
      specs: null,
      target_price: l.target ?? null,
      analysis: {},
    };
  });
  const received = fromNow(-s.receivedAgo);
  return {
    id,
    ref: `RFQ-26-${String(230 + s.n).padStart(4, "0")}`,
    status: s.status,
    source_channel: s.source,
    lead_duplicates: s.lead?.duplicates ?? 0,
    lead: s.lead?.block ?? null,
    lead_source_id: s.lead ? sid("ls", s.n) : null,
    lead_source_name: s.lead?.source ?? null,
    source_message_id: s.source === "email" || s.source === "whatsapp" ? sid("m", s.n) : null,
    customer_id: s.customer ? cust(s.customer).id : null,
    customer_name: s.customer ? cust(s.customer).name : null,
    trade_direction: "export",
    received_at: received,
    created_at: received,
    updated_at: fromNow(-Math.max(s.receivedAgo - 2 * HOUR, HOUR / 2)),
    currency: s.currency,
    incoterm: s.incoterm,
    incoterm_place: s.place,
    destination_country: s.destination?.[0] ?? null,
    destination_port: s.destination?.[1] ?? null,
    delivery_from: s.delivery ? dayFromNow(s.delivery[0]) : null,
    delivery_to: s.delivery ? dayFromNow(s.delivery[1]) : null,
    payment_terms: s.payment ?? null,
    documents_requested: s.docs ?? [],
    notes: s.notes ?? null,
    analysis: s.analysis ?? {},
    lines,
    quotations: [],
    archived_at: s.archived ? fromNow(-DAY) : null,
    owner_user_id: s.owner ? DEMO_IDENTITIES[s.owner].userId : null,
    owner_name: s.owner ? DEMO_IDENTITIES[s.owner].name : null,
    version: 3,
  };
}

const REQUIREMENTS: ReqSpec[] = [
  {
    owner: "demo_owner",
    n: 1, customer: 1, status: "quoted", source: "email", receivedAgo: 12 * DAY,
    lines: [{ product: 1, qty: "19000", unit: "pcs", target: "2.70" }, { product: 8, qty: "4000", unit: "pcs" }],
    incoterm: "CIF", place: "Hamburg", currency: "EUR", destination: ["DE", "DEHAM"], delivery: [30, 45],
    payment: "30% advance, balance against documents", docs: ["Certificate of origin", "Packing list"],
    analysis: { quantity: ev("19,000 pcs of the 24 cm bowl"), incoterm: ev("CIF Hamburg please"), currency: ev("prices in EUR") },
  },
  {
    owner: "demo_sales",
    n: 2, customer: 2, status: "won", source: "whatsapp", receivedAgo: 30 * DAY,
    lines: [{ product: 2, qty: "50000", unit: "pcs", target: "2.30" }],
    incoterm: "CFR", place: "Jebel Ali", currency: "USD", destination: ["AE", "AEJEA"], payment: "LC at sight",
  },
  {
    owner: "demo_owner",
    n: 3, customer: 3, status: "quoted", source: "email", receivedAgo: 9 * DAY,
    lines: [{ product: 3, qty: "12000", unit: "pcs", target: "3.60", grade: "Combed cotton, white" }],
    incoterm: "FOB", place: "Nhava Sheva", currency: "USD", destination: ["BR", "BRSSZ"], delivery: [35, 50], payment: "CAD",
  },
  {
    owner: "demo_owner",
    n: 4, customer: 4, status: "new", source: "email", receivedAgo: 2 * HOUR,
    lines: [
      { product: 4, qty: "18000", unit: "kg", target: "2.45", grade: "Curcumin 3% min" },
      { product: 5, qty: "6000", unit: "kg", target: null as unknown as undefined },
    ],
    incoterm: "CIF", place: "Mombasa", currency: "USD", destination: ["KE", "KEMBA"],
    payment: "50% advance, 50% before shipment", docs: ["Phytosanitary certificate", "Certificate of origin", "Certificate of analysis"],
    notes: "Buyer asks for samples before confirming the cumin.",
    analysis: {
      customer: ev("Demo Savanna Fresh Foods, Nairobi"),
      product: ev("turmeric powder and cumin seed"),
      quantity: ev("18 MT turmeric, 6 MT cumin", "0.93"),
      packing: ev("", null, "not_stated"),
      delivery_window: ev("", null, "not_stated"),
      target_price: ev("USD 2.45/kg for turmeric", "0.88"),
      incoterm: ev("CIF Mombasa"),
    },
  },
  {
    owner: "demo_ops",
    n: 5, customer: 5, status: "analysing", source: "portal", receivedAgo: 2 * DAY,
    lines: [{ product: 6, qty: "3000", unit: "pcs", target: "8.60" }],
    incoterm: "DAP", place: "Ho Chi Minh City", currency: "USD", destination: ["VN", "VNSGN"], delivery: [40, 55], payment: "LC 60 days from BL",
    analysis: { quantity: ev("3,000 skillets"), incoterm: ev("DAP our warehouse HCMC", "0.81", "inferred") },
  },
  {
    owner: "demo_sales",
    n: 6, customer: 6, status: "won", source: "email", receivedAgo: 45 * DAY,
    lines: [{ product: 2, qty: "75000", unit: "pcs" }],
    incoterm: "FCA", place: "Nhava Sheva", currency: "USD", destination: ["US", "USNYC"], payment: "Net 45 from invoice",
  },
  {
    owner: "demo_owner",
    n: 7, customer: 7, status: "quoted", source: "email", receivedAgo: 5 * DAY,
    lines: [{ product: 3, qty: "8000", unit: "pcs", target: "2.95" }],
    incoterm: "CFR", place: "Felixstowe", currency: "GBP", destination: ["GB", "GBFXT"], payment: "30 days from BL date",
  },
  {
    owner: "demo_sales",
    n: 8, customer: 8, status: "won", source: "email", receivedAgo: 60 * DAY,
    lines: [{ product: 8, qty: "6000", unit: "pcs" }, { product: 1, qty: "6000", unit: "pcs" }],
    incoterm: "CIF", place: "Kobe", currency: "JPY", destination: ["JP", "JPUKB"], payment: "TT 30 days after arrival",
  },
  {
    owner: "demo_owner",
    n: 9, customer: 9, status: "quoted", source: "whatsapp", receivedAgo: 20 * DAY,
    lines: [{ product: 6, qty: "2000", unit: "pcs" }],
    incoterm: "CFR", place: "Shuwaikh", currency: "KWD", destination: ["KW", "KWSWK"], payment: "LC at sight",
  },
  {
    n: 10, customer: 10, status: "lost", source: "email", receivedAgo: 25 * DAY,
    lines: [{ product: 7, qty: "50000", unit: "pcs", target: "0.95" }],
    incoterm: "FOB", place: "Nhava Sheva", currency: "EUR", destination: ["NL", "NLRTM"],
    notes: "Lost: the buyer chose a supplier in Vietnam on price.",
  },
  {
    n: 11, customer: 11, status: "new", source: "whatsapp", receivedAgo: 1 * DAY,
    lines: [{ product: 3, qty: "5000", unit: "pcs" }, { product: 1, qty: null, unit: null, description: "Mixing bowls, mixed sizes" }],
    incoterm: null, place: null, currency: "USD", destination: ["MX", "MXZLO"],
  },
  {
    owner: "demo_owner",
    n: 12, customer: 12, status: "quoted", source: "email", receivedAgo: 4 * DAY,
    lines: [{ product: 8, qty: "2500", unit: "pcs" }, { product: 6, qty: "1200", unit: "pcs" }],
    incoterm: "CIF", place: "Melbourne", currency: "AUD", destination: ["AU", "AUMEL"], payment: "Net 30 from BL",
  },
  {
    n: 13, customer: null, status: "new", source: "phone", receivedAgo: 3 * HOUR,
    lines: [{ product: 7, qty: "30000", unit: "pcs" }],
    incoterm: "CFR", place: "Apapa", currency: "USD", destination: ["NG", "NGAPP"],
    notes: "Prospect: Demo Lagos Prime Merchants (called in, not yet set up as a customer).",
  },
  {
    owner: "demo_sales",
    n: 14, customer: 2, status: "cancelled", source: "email", receivedAgo: 15 * DAY,
    lines: [{ product: 5, qty: "10000", unit: "kg" }],
    incoterm: "CFR", place: "Jebel Ali", currency: "USD", destination: ["AE", "AEJEA"],
    notes: "Cancelled: the buyer's tender was withdrawn.",
  },
  {
    n: 15, customer: null, status: "new", source: "website", receivedAgo: 2 * HOUR,
    lines: [{ product: 5, description: "Cumin seeds, 2 FCL monthly", qty: null, unit: null }],
    incoterm: null, place: null, currency: null, destination: ["AE", "AEJEA"],
    lead: { source: "Website form", duplicates: 2, block: { contact_name: "Omar Synthetic", company: "Synthetic Foods LLC", country: "AE", email: "omar@synthetic.example", message: "Need 2 FCL cumin seeds monthly.", verified: false, via: "intake", source_name: "Website form" } },
  },
  {
    n: 16, customer: null, status: "new", source: "marketplace", receivedAgo: 5 * HOUR,
    lines: [{ product: 7, description: "Steel bowls", qty: null, unit: null }],
    incoterm: null, place: null, currency: null, destination: null,
    lead: { source: "IndiaMART", duplicates: 0, block: { contact_name: "Test Buyer", company: "Example Trading Co", country: "KE", phone: "+000 0000 0000", message: "Price for 5000 pcs?", verified: false, via: "intake", source_name: "IndiaMART" } },
  },
];

/* ------------------------------------------------------------------ quotations */

interface QLineSpec {
  product: number;
  qty: string;
  /** USD list price multiplier, or an explicit price in the quotation currency; null = not priced yet. */
  price?: string | null;
  discount?: string;
  noCost?: boolean;
}

interface QuoteSpec {
  id: string;
  ref: string;
  revision?: number;
  status: QuotationStatus;
  req: number | null;
  customer: number;
  currency: string;
  incoterm: IncotermCode;
  place: string;
  lines: QLineSpec[];
  freight?: string | null;
  insurance?: string | null;
  insuranceRate?: string | null;
  discountPct?: string | null;
  createdAgo: number;
  sentAgo?: number;
  decidedAgo?: number;
  decisionReason?: string;
  validDays?: number | null;
  supersedes?: string | null;
  revisionReason?: string;
  sourceApproval?: string;
  salesOrder?: string;
  marginApproval?: Quotation["margin_approval"];
  createdBy?: string;
  notes?: string;
  priceMarkup?: string;
}

function qline(qid: string, no: number, l: QLineSpec, currency: string, markup = "1"): QuotationLine {
  const p = prod(l.product);
  const unitPrice = l.price === null ? null : (l.price ?? dec(inCurrency(p.price_usd, currency)).mul(markup).round(currency === "JPY" ? 0 : 4).toString());
  return {
    id: `${qid.slice(0, 24)}${String(no).padStart(12, "0")}`,
    line_no: no,
    product_id: p.id,
    description: p.name,
    packing: p.packing,
    quantity: l.qty,
    unit: p.unit,
    unit_price: unitPrice,
    discount_pct: l.discount ?? "0",
    price_source: l.price === null ? "none" : "last_sales_order",
    price_source_ref: l.price === null ? null : "Last order price",
    unit_cost: l.noCost ? null : costIn(p, currency),
    cost_source: l.noCost ? null : "purchase_order",
    cost_source_ref: l.noCost ? null : "PO-26-0288",
    supplier_id: p.supplier_id,
    requirement_line_id: null,
    line_amount: null,
    line_discount: null,
    line_total: null,
  };
}

function quotation(s: QuoteSpec): Quotation {
  const lines = s.lines.map((l, i) => qline(s.id, i + 1, l, s.currency, s.priceMarkup));
  const created = fromNow(-s.createdAgo);
  const header = {
    id: s.id,
    ref: s.ref,
    revision: s.revision ?? 1,
    status: s.status,
    requirement_id: s.req ? sid("r", s.req) : null,
    customer_id: cust(s.customer).id,
    customer_name: cust(s.customer).name,
    trade_direction: "export" as const,
    currency: s.currency,
    incoterm: s.incoterm,
    incoterm_place: s.place,
    payment_terms: cust(s.customer).payment_terms,
    payment_term_id: null,
    payment_term_snapshot: null,
    notes: s.notes ?? null,
    freight_amount: s.freight ?? null,
    insurance_amount: s.insurance ?? null,
    insurance_rate_pct: s.insuranceRate ?? null,
    insurance_cover_pct: "110",
    discount_pct: s.discountPct ?? null,
    discount_amount: null,
    valid_until: s.validDays === null ? null : dayFromNow(s.validDays ?? 30 - Math.round(s.createdAgo / DAY)),
    sent_at: s.sentAgo !== undefined ? fromNow(-s.sentAgo) : null,
    decided_at: s.decidedAgo !== undefined ? fromNow(-s.decidedAgo) : null,
    decision_reason: s.decisionReason ?? null,
    supersedes_id: s.supersedes ?? null,
    revision_reason: s.revisionReason ?? null,
    source_approval_id: s.sourceApproval ?? null,
    sales_order_id: s.salesOrder ?? null,
    margin_approval: s.marginApproval ?? null,
    margin_approval_status: s.marginApproval?.status ?? null,
    document: s.sentAgo !== undefined ? { generated_document_id: sid("gd", Number(s.ref.slice(-3))), document_id: sid("d", Number(s.ref.slice(-3))), document_type_code: "QUOTATION" as const, doc_number: `${s.ref} r${s.revision ?? 1}`, document_version: 1, status: "issued" as const, created_at: fromNow(-s.sentAgo) } : null,
    costs_visible: true,
    minor_units: 2,
    revisions: [],
    responses: [],
    created_at: created,
    updated_at: fromNow(-Math.min(s.createdAgo, s.decidedAgo ?? s.sentAgo ?? s.createdAgo)),
    archived_at: null,
    version: 2,
    pricing_status: "incomplete" as const,
    pricing_missing: [],
    subtotal_amount: null,
    discount_total: null,
    goods_amount: null,
    insurance_total: null,
    total_amount: null,
    cost_total: null,
    margin_amount: null,
    margin_pct: null,
  } satisfies Omit<Quotation, "lines">;
  const priced = applyPricing({ ...header, minor_units: s.currency === "JPY" ? 0 : s.currency === "KWD" ? 3 : 2 }, lines);
  return { ...priced.header, lines: priced.lines };
}

const Q = (n: number) => sid("q", n);
const SO = (n: number) => sid("so", n);

const QUOTES: QuoteSpec[] = [
  // Sent, valid two more days (expiring soon), cost sheet saved.
  { id: Q(1), ref: "QT-26-0118", status: "sent", req: 1, customer: 1, currency: "EUR", incoterm: "CIF", place: "Hamburg", lines: [{ product: 1, qty: "19000" }, { product: 8, qty: "4000" }], freight: "4200.00", insuranceRate: "0.2", createdAgo: 10 * DAY, sentAgo: 8 * DAY, validDays: 2 },
  { id: Q(2), ref: "QT-26-0104", status: "accepted", req: 2, customer: 2, currency: "USD", incoterm: "CFR", place: "Jebel Ali", lines: [{ product: 2, qty: "50000" }], freight: "2600.00", createdAgo: 28 * DAY, sentAgo: 27 * DAY, decidedAgo: 20 * DAY, validDays: 3, salesOrder: SO(1) },
  // A revision chain: r1 countered by the buyer and superseded, r2 sent from the counter-offer.
  { id: Q(3), ref: "QT-26-0121", status: "superseded", req: 3, customer: 3, currency: "USD", incoterm: "FOB", place: "Nhava Sheva", lines: [{ product: 3, qty: "12000" }], createdAgo: 8 * DAY, sentAgo: 8 * DAY, validDays: 22 },
  { id: Q(4), ref: "QT-26-0121", revision: 2, status: "sent", req: 3, customer: 3, currency: "USD", incoterm: "FOB", place: "Nhava Sheva", lines: [{ product: 3, qty: "12000", price: "3.7500" }], createdAgo: 5 * DAY, sentAgo: 5 * DAY, validDays: 25, supersedes: Q(3), revisionReason: "Buyer's counter-offer on the towel price" },
  // Draft from the AI analysis, priced, waiting to be sent: Purser drafted it and a person approved it in Approvals (#255).
  { id: Q(5), ref: "QT-26-0125", status: "draft", req: 5, customer: 5, currency: "USD", incoterm: "DAP", place: "Ho Chi Minh City", lines: [{ product: 6, qty: "3000" }], freight: "1850.00", createdAgo: 1 * DAY, validDays: 29, sourceApproval: APPROVAL_IDS.quotationDrafted },
  { id: Q(6), ref: "QT-26-0097", status: "accepted", req: 6, customer: 6, currency: "USD", incoterm: "FCA", place: "Nhava Sheva", lines: [{ product: 2, qty: "75000" }], createdAgo: 44 * DAY, sentAgo: 43 * DAY, decidedAgo: 38 * DAY, validDays: -10, salesOrder: SO(2) },
  // Margin below the floor: approval requested by a colleague.
  {
    id: Q(7), ref: "QT-26-0122", status: "draft", req: 7, customer: 7, currency: "GBP", incoterm: "CFR", place: "Felixstowe", lines: [{ product: 3, qty: "8000" }], freight: "1900.00", priceMarkup: "0.86", createdAgo: 3 * DAY, validDays: 27,
    createdBy: MOCK_WORKSPACE.colleague,
    marginApproval: { status: "requested", label: "Approval requested", approved_margin_pct: null, note: "Buyer's target is £2.95; this keeps the account against a Turkish offer.", by: MOCK_WORKSPACE.colleague, at: fromNow(-5 * HOUR), floor_pct: null, below_floor: true, required: true },
  },
  { id: Q(8), ref: "QT-26-0089", status: "accepted", req: 8, customer: 8, currency: "JPY", incoterm: "CIF", place: "Kobe", lines: [{ product: 8, qty: "6000" }, { product: 1, qty: "6000" }], freight: "380000", insurance: "21000", createdAgo: 58 * DAY, sentAgo: 57 * DAY, decidedAgo: 52 * DAY, validDays: -25, salesOrder: SO(3) },
  { id: Q(9), ref: "QT-26-0112", status: "expired", req: 9, customer: 9, currency: "KWD", incoterm: "CFR", place: "Shuwaikh", lines: [{ product: 6, qty: "2000" }], freight: "420.500", createdAgo: 19 * DAY, sentAgo: 19 * DAY, validDays: -3 },
  { id: Q(10), ref: "QT-26-0109", status: "rejected", req: 10, customer: 10, currency: "EUR", incoterm: "FOB", place: "Nhava Sheva", lines: [{ product: 7, qty: "50000" }], createdAgo: 24 * DAY, sentAgo: 23 * DAY, decidedAgo: 18 * DAY, decisionReason: "Price 9% above the buyer's target", validDays: 6 },
  // Incomplete CIF draft: no insurance yet and line 2 not priced.
  { id: Q(11), ref: "QT-26-0124", status: "draft", req: 12, customer: 12, currency: "AUD", incoterm: "CIF", place: "Melbourne", lines: [{ product: 8, qty: "2500" }, { product: 6, qty: "1200", price: null }], freight: "2100.00", createdAgo: 2 * DAY, validDays: 28 },
  // A quotation sent without an enquiry (repeat buyer).
  { id: Q(12), ref: "QT-26-0126", status: "sent", req: null, customer: 6, currency: "USD", incoterm: "FOB", place: "Nhava Sheva", lines: [{ product: 7, qty: "40000", discount: "2.5" }, { product: 1, qty: "10000" }], createdAgo: 2 * DAY, sentAgo: 1 * DAY, validDays: 12 },
  { id: Q(13), ref: "QT-26-0128", status: "draft", req: null, customer: 8, currency: "JPY", incoterm: "FOB", place: "Nhava Sheva", lines: [{ product: 6, qty: "1500" }], createdAgo: 6 * HOUR, validDays: 30, notes: "Repeat order; same packing as SO-26-0031." },
];

/* ------------------------------------------------------------------ sales orders */

interface SoSpec {
  n: number;
  ref: string;
  status: SalesOrderStatus;
  quote?: number;
  customer: number;
  currency: string;
  incoterm: IncotermCode;
  place: string;
  lines?: QLineSpec[];
  freight?: string | null;
  insurance?: string | null;
  createdAgo: number;
  pi?: { number: string; ago: number };
  confirmedAgo?: number;
  poNumber?: string;
  paymentMethod: PaymentMethod;
  advancePct?: string;
  latestShipDays?: number;
  statusReason?: string;
  amendmentNo?: number;
  purchaseOrders?: { n: number; ref: string; status: PurchaseOrderDetail["status"]; supplier: string }[];
}

function salesOrder(s: SoSpec, quotes: Quotation[]): SalesOrder {
  const id = SO(s.n);
  const q = s.quote ? quotes.find((x) => x.id === Q(s.quote!)) : undefined;
  const base: QuotationLine[] = q ? q.lines : (s.lines ?? []).map((l, i) => qline(id, i + 1, l, s.currency));
  const lines: SalesOrderLine[] = base.map((l, i) => ({
    id: sid("sl", s.n * 10 + i + 1),
    line_no: i + 1,
    product_id: l.product_id as string,
    description: l.description,
    packing: l.packing,
    quantity: l.quantity,
    unit: l.unit,
    unit_price: l.unit_price,
    discount_pct: l.discount_pct,
    unit_cost: l.unit_cost ?? null,
    cost_source: l.cost_source ?? null,
    cost_source_ref: l.cost_source_ref ?? null,
    supplier_id: l.supplier_id ?? null,
    tax_rate_pct: i === 0 ? "18.0000" : i === 1 ? "0.0000" : null,
    quotation_line_id: q ? l.id : null,
    cancelled_qty: "0",
    opening_shipped_qty: "0",
    line_amount: null,
    line_discount: null,
    line_total: null,
  }));
  const created = fromNow(-s.createdAgo);
  const header = {
    id,
    ref: s.ref,
    status: s.status,
    status_reason: s.statusReason ?? null,
    quotation_id: q?.id ?? null,
    requirement_id: q?.requirement_id ?? null,
    customer_id: cust(s.customer).id,
    customer_name: cust(s.customer).name,
    customer_po_number: s.poNumber ?? null,
    customer_po_date: s.poNumber ? dayFromNow(-Math.round(s.createdAgo / DAY)) : null,
    trade_direction: "export" as const,
    trade_flow: "direct" as const,
    currency: s.currency,
    incoterm: s.incoterm,
    incoterm_place: s.place,
    payment_terms: cust(s.customer).payment_terms,
    payment_method: s.paymentMethod,
    payment_term_id: null,
    payment_term_snapshot: null,
    freight_amount: q ? q.freight_amount : (s.freight ?? null),
    insurance_amount: q ? q.insurance_amount : (s.insurance ?? null),
    insurance_rate_pct: q ? q.insurance_rate_pct : null,
    insurance_cover_pct: "110",
    discount_pct: q ? q.discount_pct : null,
    discount_amount: null,
    notes: null,
    latest_ship_date: s.latestShipDays !== undefined ? dayFromNow(s.latestShipDays) : null,
    partial_shipment_allowed: true,
    transhipment_allowed: false,
    pi_number: s.pi?.number ?? null,
    pi_date: s.pi ? dayFromNow(-Math.round(s.pi.ago / DAY)) : null,
    proforma_document: s.pi
      ? { generated_document_id: sid("gp", s.n), document_id: sid("dp", s.n), document_type_code: "PI" as const, doc_number: s.pi.number, document_version: (s.amendmentNo ?? 0) + 1, status: "issued" as const, created_at: fromNow(-s.pi.ago) }
      : null,
    confirmed_at: s.confirmedAgo !== undefined ? fromNow(-s.confirmedAgo) : null,
    amendment_no: s.amendmentNo ?? 0,
    purchase_orders: (s.purchaseOrders ?? []).map((p) => ({ id: sid("po", p.n), ref: p.ref, status: p.status, supplier_id: p.supplier })),
    advance_pct: s.advancePct ?? null,
    advance_amount: null as string | null,
    balance_amount: null as string | null,
    costs_visible: true,
    minor_units: 2,
    created_at: created,
    updated_at: fromNow(-Math.min(s.createdAgo, s.confirmedAgo ?? s.createdAgo)),
    archived_at: null,
    version: 4,
    pricing_status: "incomplete" as const,
    pricing_missing: [],
    subtotal_amount: null,
    discount_total: null,
    goods_amount: null,
    insurance_total: null,
    total_amount: null,
    cost_total: null,
    margin_amount: null,
    margin_pct: null,
  } satisfies Omit<SalesOrder, "lines">;
  const priced = applyPricing({ ...header, minor_units: s.currency === "JPY" ? 0 : s.currency === "KWD" ? 3 : 2 }, lines);
  const out: SalesOrder = { ...priced.header, lines: priced.lines };
  const places = out.minor_units;
  if (out.advance_pct && out.total_amount) out.advance_amount = dec(out.total_amount).mul(out.advance_pct).div(100).round(places).toFixed(places);
  // Balance after the advance (the backend's `balance_amount`), as the mock's applyAdvance keeps it.
  out.balance_amount = out.total_amount && out.advance_amount ? dec(out.total_amount).sub(out.advance_amount).toFixed(places) : out.total_amount;
  return out;
}

const SALES_ORDERS: SoSpec[] = [
  { n: 1, ref: "SO-26-0042", status: "confirmed", quote: 2, customer: 2, currency: "USD", incoterm: "CFR", place: "Jebel Ali", createdAgo: 20 * DAY, pi: { number: "PI-26-0071", ago: 18 * DAY }, confirmedAgo: 15 * DAY, poNumber: "ANT/PO/7781", paymentMethod: "lc_sight", latestShipDays: 21, purchaseOrders: [{ n: 1, ref: "PO-26-0311", status: "in_production", supplier: sid("s", 2) }] },
  { n: 2, ref: "SO-26-0038", status: "partially_shipped", quote: 6, customer: 6, currency: "USD", incoterm: "FCA", place: "Nhava Sheva", createdAgo: 38 * DAY, pi: { number: "PI-26-0066", ago: 37 * DAY }, confirmedAgo: 35 * DAY, poNumber: "GLIS-55120", paymentMethod: "open_account", latestShipDays: 10, amendmentNo: 1, purchaseOrders: [{ n: 2, ref: "PO-26-0297", status: "dispatched", supplier: sid("s", 2) }] },
  { n: 3, ref: "SO-26-0031", status: "shipped", quote: 8, customer: 8, currency: "JPY", incoterm: "CIF", place: "Kobe", createdAgo: 52 * DAY, pi: { number: "PI-26-0059", ago: 51 * DAY }, confirmedAgo: 50 * DAY, poNumber: "KK-2026-0419", paymentMethod: "open_account", purchaseOrders: [{ n: 3, ref: "PO-26-0270", status: "closed", supplier: sid("s", 1) }] },
  { n: 4, ref: "SO-26-0045", status: "pi_issued", customer: 7, currency: "GBP", incoterm: "CFR", place: "Felixstowe", lines: [{ product: 3, qty: "6000" }, { product: 7, qty: "20000" }], freight: "1650.00", createdAgo: 6 * DAY, pi: { number: "PI-26-0078", ago: 5 * DAY }, poNumber: "THI-PO-2231", paymentMethod: "advance", advancePct: "30", latestShipDays: 40 },
  { n: 5, ref: "SO-26-0046", status: "draft", customer: 11, currency: "USD", incoterm: "FOB", place: "Nhava Sheva", lines: [{ product: 3, qty: "5000" }, { product: 1, qty: "8000" }], createdAgo: 1 * DAY, paymentMethod: "mixed", advancePct: "50" },
  { n: 6, ref: "SO-26-0029", status: "closed", customer: 2, currency: "USD", incoterm: "CFR", place: "Jebel Ali", lines: [{ product: 2, qty: "30000" }], freight: "1900.00", createdAgo: 90 * DAY, pi: { number: "PI-26-0052", ago: 89 * DAY }, confirmedAgo: 88 * DAY, poNumber: "ANT/PO/7302", paymentMethod: "lc_sight" },
  { n: 7, ref: "SO-26-0044", status: "cancelled", customer: 5, currency: "USD", incoterm: "CFR", place: "Ho Chi Minh City", lines: [{ product: 6, qty: "1800" }], freight: "1400.00", createdAgo: 26 * DAY, pi: { number: "PI-26-0074", ago: 25 * DAY }, poNumber: "SPI-PO-118", paymentMethod: "lc_usance", statusReason: "LC not opened within 21 days" },
  { n: 8, ref: "SO-26-0040", status: "confirmed", customer: 12, currency: "AUD", incoterm: "CIF", place: "Melbourne", lines: [{ product: 1, qty: "6000" }, { product: 8, qty: "3000" }], freight: "2300.00", insurance: "48.20", createdAgo: 33 * DAY, pi: { number: "PI-26-0068", ago: 32 * DAY }, confirmedAgo: 30 * DAY, poNumber: "SCH-88210", paymentMethod: "open_account", latestShipDays: 14 },
  { n: 9, ref: "SO-26-0047", status: "confirmed", customer: 6, currency: "USD", incoterm: "FCA", place: "Nhava Sheva", lines: [{ product: 2, qty: "12000" }], createdAgo: 9 * DAY, pi: { number: "PI-26-0076", ago: 8 * DAY }, confirmedAgo: 7 * DAY, poNumber: "GLIS-55187", paymentMethod: "open_account", latestShipDays: 24 },
  { n: 10, ref: "SO-26-0061", status: "confirmed", customer: 4, currency: "USD", incoterm: "FCA", place: "Nhava Sheva", lines: [{ product: 9, qty: "6000" }], createdAgo: 3 * DAY, pi: { number: "PI-26-0079", ago: 2 * DAY }, confirmedAgo: 1 * DAY, poNumber: "SFF/PO/2061", paymentMethod: "open_account", latestShipDays: 30 },
];

/* ------------------------------------------------------------------ AI analyses (ENQ-06) */

const fr = (value: string | null, confidence: string | null, quote: string | null, status = "stated", issues: string[] = []): FieldResult => ({
  value,
  confidence,
  status,
  evidence: quote ? [{ found: true, quote }] : [],
  issues,
});

function analyses(): RequirementAnalysis[] {
  return [
    {
      requirement_id: sid("r", 4),
      status: "needs_review",
      analysed_at: fromNow(-90 * 60 * 1000),
      runs: 1,
      model: "claude-sonnet",
      prompt_version: "rfq-analysis@7",
      reason: "Packing and delivery window are not stated; cumin has no target price.",
      fields: {
        customer: fr("Demo Savanna Fresh Foods Ltd", "0.98", "From: Peter Otieno, Demo Savanna Fresh Foods, Nairobi"),
        product: fr("Turmeric powder; cumin seed", "0.95", "turmeric powder (curcumin 3% min) and machine-cleaned cumin seed"),
        grade: fr("Curcumin 3% min", "0.91", "curcumin 3% min"),
        quantity: fr("18,000 kg; 6,000 kg", "0.93", "18 MT turmeric and 6 MT cumin"),
        packing: fr(null, null, null, "not_stated"),
        incoterm: fr("CIF Mombasa", "0.97", "please quote CIF Mombasa"),
        delivery_window: fr(null, null, null, "not_stated"),
        payment_terms: fr("50% advance, 50% before shipment", "0.89", "usual terms, half in advance"),
        documents_requested: fr("Phytosanitary, CoO, CoA", "0.9", "with phyto, origin and analysis certificates"),
        destination: fr("Mombasa, Kenya", "0.97", "CIF Mombasa"),
        currency: fr("USD", "0.8", null, "inferred"),
        target_price: fr("USD 2.45/kg turmeric", "0.88", "we can do USD 2.45 per kg for the turmeric"),
      },
      gaps: ["packing", "delivery_window"],
      gap_labels: ["Packing", "Delivery window"],
      clarifying_question: "Could you confirm the packing you need (25 kg PP bags or 50 kg jute) and when the goods should arrive in Mombasa?",
      clarifying_approval_id: null,
      notes: ["Cumin has no target price; last order price used."],
      compliance_notes: ["Kenya requires a phytosanitary certificate and KEBS PVoC for spices."],
      credit: { currency: "USD", limit: "60000.00", open_amount: "21480.00", available: "38520.00", open_orders: 1, over_limit: false },
      product_matches: [
        { line_no: 1, requested: "turmeric powder", product_id: sid("p", 4), name: prod(4).name, sku: prod(4).sku, method: "exact", score: 0.97, alternatives: [] },
        { line_no: 2, requested: "cumin seed", product_id: sid("p", 5), name: prod(5).name, sku: prod(5).sku, method: "semantic", score: 0.86, alternatives: [] },
      ],
      required_documents: [
        { code: "PHYTO", name: "Phytosanitary certificate", level: "mandatory", provider: "authority", reasons: ["Plant products to Kenya"] },
        { code: "COO", name: "Certificate of origin", level: "mandatory", provider: "authority", reasons: ["Buyer asked for it"] },
        { code: "COA", name: "Certificate of analysis", level: "conditional", provider: "supplier", reasons: ["Curcumin content stated"] },
      ],
      term_deviations: [{ kind: "payment_days", message: "Usual terms for this buyer are 100% advance; they asked for 50% before shipment.", requested: "50% advance, 50% before shipment", usual: "100% advance" }],
      quotation_id: null,
      quotation_approval_id: null,
    },
    {
      requirement_id: sid("r", 5),
      status: "completed",
      analysed_at: fromNow(-46 * HOUR),
      runs: 2,
      model: "claude-sonnet",
      prompt_version: "rfq-analysis@7",
      reason: null,
      fields: {
        customer: fr("Saigon Pacific Import JSC", "0.99", "Saigon Pacific Import JSC — purchasing"),
        product: fr("Cast iron skillet 26 cm", "0.96", "pre-seasoned cast iron skillet, 26 cm"),
        grade: fr(null, null, null, "not_stated"),
        quantity: fr("3,000 pcs", "0.98", "3000 pieces"),
        packing: fr("Cartons of 6", "0.82", "export cartons, 6 per carton", "inferred"),
        incoterm: fr("DAP Ho Chi Minh City", "0.81", "delivered to our warehouse in HCMC", "inferred"),
        delivery_window: fr("6–8 weeks", "0.9", "arrival in 6 to 8 weeks"),
        payment_terms: fr("LC 60 days from BL", "0.95", "LC 60 days BL"),
        documents_requested: fr("CoO Form AI", "0.84", "origin certificate for ASEAN-India"),
        destination: fr("Ho Chi Minh City, Vietnam", "0.97", "HCMC"),
        currency: fr("USD", "0.95", "USD prices"),
        target_price: fr("USD 8.60/pc", "0.9", "target USD 8.60 delivered"),
      },
      gaps: [],
      gap_labels: [],
      clarifying_question: null,
      clarifying_approval_id: null,
      notes: ["Drafted quotation QT-26-0125 from the last order price."],
      compliance_notes: [],
      credit: { currency: "USD", limit: "90000.00", open_amount: "0.00", available: "90000.00", open_orders: 0, over_limit: false },
      product_matches: [{ line_no: 1, requested: "cast iron skillet 26cm", product_id: sid("p", 6), name: prod(6).name, sku: prod(6).sku, method: "exact", score: 0.99, alternatives: [] }],
      required_documents: [{ code: "COO", name: "Certificate of origin", level: "mandatory", provider: "authority", reasons: ["Preferential duty under AIFTA"] }],
      term_deviations: [{ kind: "incoterm", message: "This buyer usually buys CFR; DAP means we arrange delivery to the warehouse.", requested: "DAP", usual: "CFR" }],
      quotation_id: Q(5),
      quotation_approval_id: null,
    },
    {
      requirement_id: sid("r", 1),
      status: "completed",
      analysed_at: fromNow(-12 * DAY + HOUR),
      runs: 1,
      model: "claude-sonnet",
      prompt_version: "rfq-analysis@6",
      reason: null,
      fields: {
        customer: fr("Demo Rheinland Haustechnik GmbH", "0.99", "Demo Rheinland Haustechnik GmbH, Einkauf"),
        product: fr("Mixing bowl 24 cm; sauté pan 28 cm", "0.94", "bowls 24 cm and sauté pans 28 cm"),
        quantity: fr("19,000 pcs; 4,000 pcs", "0.97", "19,000 pcs of the 24 cm bowl, 4,000 pans"),
        incoterm: fr("CIF Hamburg", "0.99", "CIF Hamburg please"),
        currency: fr("EUR", "0.99", "prices in EUR"),
        target_price: fr("EUR 2.70/pc bowls", "0.86", "around 2.70 for the bowls"),
        delivery_window: fr("30–45 days", "0.9", "delivery in 30–45 days"),
        destination: fr("Hamburg, Germany", "0.99", "CIF Hamburg"),
      },
      gaps: [],
      gap_labels: [],
      clarifying_question: null,
      clarifying_approval_id: null,
      notes: [],
      compliance_notes: ["EU food-contact declaration (Reg. 1935/2004) for stainless steel kitchenware."],
      credit: { currency: "EUR", limit: "250000.00", open_amount: "0.00", available: "250000.00", open_orders: 0, over_limit: false },
      product_matches: [],
      required_documents: [],
      term_deviations: [],
      quotation_id: Q(1),
      quotation_approval_id: null,
    },
  ];
}

/* ------------------------------------------------------------------ the seed */

export interface SalesSeed {
  requirements: Requirement[];
  quotations: Quotation[];
  salesOrders: SalesOrder[];
  analyses: RequirementAnalysis[];
  responses: Map<string, QuotationResponse[]>;
  costSheets: CostSheet[];
  soVersions: Map<string, SalesOrderVersion[]>;
  cancellations: LineCancellation[];
  shipmentLines: ShipmentLineFact[];
  purchased: { sales_order_line_id: string; quantity: string; unit: string }[];
  purchaseOrders: PurchaseOrderDetail[];
  interactions: Interaction[];
  createdBy: Map<string, string>;
  counters: Record<"rfq" | "quotation" | "sales_order" | "proforma" | "purchase_order" | "shipment" | "document", number>;
}

function costSheetFor(q: Quotation): CostSheet {
  const elements = [
    { code: "inland_origin" as const, basis: "per_lot" as const, amount: "380" },
    { code: "export_clearance" as const, basis: "per_lot" as const, amount: "160" },
    { code: "origin_terminal" as const, basis: "per_lot" as const, amount: "240" },
    { code: "main_freight" as const, basis: "per_lot" as const, amount: "4200" },
    { code: "insurance" as const, basis: "percent" as const, rate_pct: "0.2" },
    { code: "commission" as const, basis: "percent" as const, rate_pct: "2" },
  ];
  const lines = q.lines.map((l) => ({ quotation_line_id: l.id, line_no: l.line_no, description: l.description, quantity: l.quantity, unit: l.unit, unit_cost: l.unit_cost ?? "0", packing_cost: "0.05", cost_currency: null, target_unit_price: null }));
  const incentives = [{ code: "RODTEP", name: "RoDTEP", rate_pct: "0.9" }];
  const outcome = calculateCosting({ currency: q.currency, incoterm: q.incoterm, margin_pct: "18", elements, lines: lines.map((l) => ({ ...l, ref: l.quotation_line_id })), incentives });
  return {
    quotation_id: q.id,
    exists: true,
    version: 2,
    currency: q.currency,
    incoterm: q.incoterm,
    target_incoterm: null,
    margin_pct: "18",
    elements,
    fx_rates: [],
    incentives,
    available_incentives: [{ code: "RODTEP", name: "RoDTEP" }, { code: "DBK", name: "Duty drawback" }],
    lines,
    result: outcome.read,
    computed_at: fromNow(-9 * DAY),
    applied_at: fromNow(-9 * DAY),
  };
}

export function seedSales(): SalesSeed {
  const requirements = REQUIREMENTS.map(requirement);
  const quotations = QUOTES.map(quotation);
  const salesOrders = SALES_ORDERS.map((s) => salesOrder(s, quotations));
  const createdBy = new Map<string, string>(QUOTES.map((q) => [q.id, q.createdBy ?? MOCK_WORKSPACE.me]));

  // QT-26-0121 r1: the buyer countered the towel price.
  const q3 = quotations.find((q) => q.id === Q(3))!;
  const responses = new Map<string, QuotationResponse[]>([
    [
      Q(3),
      [
        {
          id: sid("qr", 1),
          quotation_id: Q(3),
          outcome: "countered",
          outcome_label: "Counter-offer",
          channel: "email",
          received_at: fromNow(-6 * DAY),
          created_at: fromNow(-6 * DAY),
          created_by: MOCK_WORKSPACE.me,
          note: "Buyer can place the order at USD 3.75 if we hold the price for 25 days.",
          lines: [{ line_id: q3.lines[0].id, line_no: 1, decision: "counter", decision_label: "Counter-offer", counter_unit_price: "3.7500", counter_quantity: null, note: null }],
        },
      ],
    ],
  ]);

  // SO-26-0038: amended once (quantity 70,000 → 75,000), two shipments (one sailed, one booked).
  const so2 = salesOrders.find((s) => s.id === SO(2))!;
  const so2Line = so2.lines[0];
  const soVersions = new Map<string, SalesOrderVersion[]>([
    [
      SO(2),
      [
        { version_no: 0, reason: null, changes: {}, snapshot: { order: { ref: so2.ref }, lines: [{ ...so2Line, quantity: "70000" }] }, created_at: fromNow(-36 * DAY), created_by: MOCK_WORKSPACE.me },
        { version_no: 1, reason: "Buyer increased the order on their revised PO", changes: { "lines.1.quantity": { from: "70000", to: "75000" } }, snapshot: { order: { ref: so2.ref }, lines: [so2Line] }, created_at: fromNow(-30 * DAY), created_by: MOCK_WORKSPACE.me },
      ],
    ],
  ]);

  const so1 = salesOrders.find((s) => s.id === SO(1))!;
  const so3 = salesOrders.find((s) => s.id === SO(3))!;
  const so6 = salesOrders.find((s) => s.id === SO(6))!;
  const so8 = salesOrders.find((s) => s.id === SO(8))!;
  const fact = (line: SalesOrderLine, n: number, ref: string, ops: string, qty: string, status = "open"): ShipmentLineFact => ({
    sales_order_line_id: line.id,
    shipment_id: sid("sh", n),
    shipment_ref: ref,
    shipment_status: status,
    ops_state: ops,
    quantity: qty,
    unit: line.unit,
  });
  const shipmentLines: ShipmentLineFact[] = [
    fact(so2Line, 1, "EXP-0418", "sailed", "40000"),
    fact(so2Line, 2, "EXP-0431", "booked", "20000"),
    fact(so3.lines[0], 3, "EXP-0402", "arrived", "6000"),
    fact(so3.lines[1], 3, "EXP-0402", "arrived", "6000"),
    fact(so6.lines[0], 4, "EXP-0377", "delivered", "30000", "closed"),
    fact(so8.lines[0], 5, "EXP-0427", "cargo_ready", "3000"),
  ];

  const cancellations: LineCancellation[] = [
    { id: sid("lc", 1), sales_order_line_id: so8.lines[1].id, kind: "cancel", quantity: "500", unit: so8.lines[1].unit, reason: "Buyer reduced the pans after a range review", created_at: fromNow(-12 * DAY), created_by: MOCK_WORKSPACE.me },
  ];
  so8.lines[1] = { ...so8.lines[1], cancelled_qty: "500" };

  const purchased = [
    { sales_order_line_id: so1.lines[0].id, quantity: so1.lines[0].quantity, unit: so1.lines[0].unit },
    { sales_order_line_id: so2Line.id, quantity: "75000", unit: so2Line.unit },
    ...so3.lines.map((l) => ({ sales_order_line_id: l.id, quantity: l.quantity, unit: l.unit })),
  ];

  const interactions: Interaction[] = [
    { id: sid("i", 1), subject_type: "requirement", subject_id: sid("r", 1), kind: "call", kind_label: "Call", direction: "outbound", summary: "Jonas wants the bowl price closer to EUR 2.70; asked for the pans' gauge.", outcome: "Will review after the cost sheet", next_step: "Send a revised offer if freight drops", next_step_at: fromNow(1 * DAY), occurred_at: fromNow(-3 * DAY), duration_minutes: 14, contact_id: cust(1).contact.id, created_at: fromNow(-3 * DAY), created_by: MOCK_WORKSPACE.me, version: 1 },
    { id: sid("i", 2), subject_type: "requirement", subject_id: sid("r", 3), kind: "email", kind_label: "Email", direction: "inbound", summary: "Counter-offer at USD 3.75 received.", outcome: "Revised quotation sent", next_step: "Chase for the PO", next_step_at: fromNow(-1 * DAY), occurred_at: fromNow(-6 * DAY), duration_minutes: null, contact_id: cust(3).contact.id, created_at: fromNow(-6 * DAY), created_by: MOCK_WORKSPACE.me, version: 1 },
    { id: sid("i", 3), subject_type: "requirement", subject_id: sid("r", 4), kind: "follow_up", kind_label: "Follow-up", direction: "internal", summary: "Ask Malabar Spice Collective for a cumin sample.", outcome: null, next_step: "Courier sample to Nairobi", next_step_at: fromNow(2 * DAY), occurred_at: fromNow(-1 * HOUR), duration_minutes: null, contact_id: null, created_at: fromNow(-1 * HOUR), created_by: MOCK_WORKSPACE.colleague, version: 1 },
    { id: sid("i", 4), subject_type: "quotation", subject_id: Q(7), kind: "meeting", kind_label: "Meeting", direction: "outbound", summary: "Video call with Oliver: they have a Turkish offer at £2.90.", outcome: "Price below floor needs approval", next_step: "Answer by Friday", next_step_at: fromNow(3 * DAY), occurred_at: fromNow(-2 * DAY), duration_minutes: 30, contact_id: cust(7).contact.id, created_at: fromNow(-2 * DAY), created_by: MOCK_WORKSPACE.colleague, version: 1 },
  ];

  const purchaseOrders: PurchaseOrderDetail[] = [];
  const costSheets = [costSheetFor(quotations.find((q) => q.id === Q(1))!)];

  return {
    requirements,
    quotations,
    salesOrders,
    analyses: analyses(),
    responses,
    costSheets,
    soVersions,
    cancellations,
    shipmentLines,
    purchased,
    purchaseOrders,
    interactions,
    createdBy,
    counters: { rfq: 244, quotation: 128, sales_order: 47, proforma: 78, purchase_order: 311, shipment: 431, document: 900 },
  };
}
