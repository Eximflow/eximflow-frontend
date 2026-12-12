/**
 * Synthetic portal fixtures: outside accounts at Demo's forwarders (Singapore, Germany), customs brokers
 * (India, UAE), buyers (Germany, Brazil, Vietnam) and suppliers (China, Peru) in every state; their uploads; the
 * buyers' orders and invoices; the suppliers' purchase orders. All names are invented; times relative to now.
 */
import { DAY, dayFromNow, fromNow } from "@/lib/api/core/mock";
import { DEMO_IDENTITIES } from "@/lib/auth/demo";
import { money, mul, add } from "@/lib/api/risk/decimal";
import { omit } from "@/lib/api/risk/mock-kit";
import { PARTIES, SHIPMENTS, type PartyKey } from "@/lib/api/risk/mock/world";
import type { ExternalUser, ExternalUserKind, PortalInvoice, PortalOrder, PortalPoLine, PortalPurchaseOrder, PortalUpload } from "../types";

const owner = DEMO_IDENTITIES.demo_owner;
const ops = DEMO_IDENTITIES.demo_ops;

const uid = (n: number) => `0190f0d4-9000-7000-9000-${String(n).padStart(12, "0")}`;
const upid = (n: number) => `0190f0d4-9100-7000-9000-${String(n).padStart(12, "0")}`;
const poid = (n: number) => `0190f0d4-9200-7000-9000-${String(n).padStart(12, "0")}`;

export const EXTERNAL_USER_IDS = {
  forwarder: uid(1),
  forwarderDe: uid(2),
  cha: uid(3),
  chaAe: uid(4),
  buyer: uid(5),
  buyerBr: uid(6),
  supplier: uid(7),
  supplierPe: uid(8),
  archived: uid(9),
};

/** The demo viewer for each kind of portal (`setPortalMockViewer("buyer")`). */
export const PORTAL_DEMO_VIEWERS: Record<ExternalUserKind, string> = {
  forwarder: EXTERNAL_USER_IDS.forwarder,
  cha: EXTERNAL_USER_IDS.cha,
  buyer: EXTERNAL_USER_IDS.buyer,
  supplier: EXTERNAL_USER_IDS.supplier,
};

function user(n: string, over: Partial<ExternalUser> & Pick<ExternalUser, "email" | "name" | "kind"> & { party: PartyKey }): ExternalUser {
  const p = PARTIES[over.party];
  const rest = omit(over, ["party"]);
  return {
    id: n,
    party_id: p.id,
    party_name: p.name,
    party_country: p.country,
    access: { mode: "all_for_party", shipment_ids: [], purchase_order_ids: [] },
    language: "en",
    status: "active",
    invited_at: fromNow(-60 * DAY),
    invited_by_name: ops.name,
    invite_expires_at: null,
    last_seen_at: fromNow(-2 * 3_600_000),
    pending_uploads: 0,
    version: 2,
    archived_at: null,
    created_at: fromNow(-60 * DAY),
    updated_at: fromNow(-10 * DAY),
    ...rest,
  };
}

export function externalUsersSeed(): ExternalUser[] {
  const [s412, s418] = SHIPMENTS;
  return [
    user(EXTERNAL_USER_IDS.forwarder, { email: "weiling.tan@blueharbour-logistics.example", name: "Wei Ling Tan", kind: "forwarder", party: "blueharbour" }),
    user(EXTERNAL_USER_IDS.forwarderDe, { email: "j.ossenbrink@nordsee-spedition.example", name: "Jana Ossenbrink", kind: "forwarder", party: "northsea", language: "de", access: { mode: "selected", shipment_ids: [s412.id], purchase_order_ids: [] }, last_seen_at: fromNow(-3 * DAY) }),
    user(EXTERNAL_USER_IDS.cha, { email: "farhan.q@portline-customs.example", name: "Farhan Qureshi", kind: "cha", party: "portline" }),
    user(EXTERNAL_USER_IDS.chaAe, { email: "mariam@creekside-clearing.example", name: "Mariam Al Suwaidi", kind: "cha", party: "dubaicb", language: "ar", status: "invited", access: { mode: "selected", shipment_ids: [s418.id], purchase_order_ids: [] }, invited_at: fromNow(-2 * DAY), invite_expires_at: fromNow(5 * DAY), last_seen_at: null, version: 1 }),
    user(EXTERNAL_USER_IDS.buyer, { email: "jonas.becker@rheinwerk-chemie.example", name: "Jonas Becker", kind: "buyer", party: "rhein", language: "de", invited_by_name: owner.name }),
    user(EXTERNAL_USER_IDS.buyerBr, { email: "ana.ribeiro@verdecampo.example", name: "Ana Ribeiro", kind: "buyer", party: "verde", language: "pt-BR", last_seen_at: fromNow(-6 * DAY) }),
    user(EXTERNAL_USER_IDS.supplier, { email: "li.na@huaxin-finechem.example", name: "Li Na", kind: "supplier", party: "jiangsu", language: "zh-CN", invited_by_name: DEMO_IDENTITIES.demo_purchasing.name }),
    user(EXTERNAL_USER_IDS.supplierPe, { email: "rquispe@quimica-andina.example", name: "Rafael Quispe", kind: "supplier", party: "andes", language: "es", status: "suspended", last_seen_at: fromNow(-45 * DAY), invited_by_name: DEMO_IDENTITIES.demo_purchasing.name }),
    user(EXTERNAL_USER_IDS.archived, { email: "procurement@mekong-textile.example", name: "Tran Minh Chau", kind: "buyer", party: "mekong", language: "vi", archived_at: fromNow(-20 * DAY), last_seen_at: fromNow(-90 * DAY) }),
  ];
}

export function uploadsSeed(): PortalUpload[] {
  const [, s418, s399] = SHIPMENTS;
  const fwd = PARTIES.blueharbour.name;
  const cha = PARTIES.portline.name;
  return [
    { id: upid(1), shipment_id: s418.id, purchase_order_id: null, record_ref: s418.ref, kind: "booking_confirmation", file_name: "BHL booking 26-118E MUN-JEA.pdf", size_bytes: 210_000, content_type: "application/pdf", note: null, status: "accepted", review_note: null, uploaded_by_name: "Wei Ling Tan", uploaded_by_company: fwd, uploaded_at: fromNow(-9 * DAY), reviewed_at: fromNow(-9 * DAY + 3_600_000), reviewed_by_name: ops.name },
    { id: upid(2), shipment_id: s418.id, purchase_order_id: null, record_ref: s418.ref, kind: "checklist", file_name: "Checklist SB draft EXP-2026-0418 v1.pdf", size_bytes: 340_000, content_type: "application/pdf", note: "HS 3902 10 00; drawback claimed.", status: "rejected", review_note: "Net weight on the checklist is 24 800 kg; the packing list says 24 750 kg. Please correct.", uploaded_by_name: "Farhan Qureshi", uploaded_by_company: cha, uploaded_at: fromNow(-3 * DAY), reviewed_at: fromNow(-2.8 * DAY), reviewed_by_name: ops.name },
    { id: upid(3), shipment_id: s418.id, purchase_order_id: null, record_ref: s418.ref, kind: "checklist", file_name: "Checklist SB draft EXP-2026-0418 v2.pdf", size_bytes: 342_000, content_type: "application/pdf", note: "Net weight corrected to 24 750 kg.", status: "received_pending_review", review_note: null, uploaded_by_name: "Farhan Qureshi", uploaded_by_company: cha, uploaded_at: fromNow(-5 * 3_600_000), reviewed_at: null, reviewed_by_name: null },
    { id: upid(4), shipment_id: s399.id, purchase_order_id: null, record_ref: s399.ref, kind: "bl_draft", file_name: "BL draft OCL-NSA-88213.pdf", size_bytes: 180_000, content_type: "application/pdf", note: null, status: "accepted", review_note: null, uploaded_by_name: "Wei Ling Tan", uploaded_by_company: fwd, uploaded_at: fromNow(-41 * DAY), reviewed_at: fromNow(-41 * DAY + 7_200_000), reviewed_by_name: ops.name },
    { id: upid(5), shipment_id: null, purchase_order_id: poid(3), record_ref: "PO-2026-0150", kind: "coa", file_name: "COA HX-2611 lot 0391.pdf", size_bytes: 150_000, content_type: "application/pdf", note: null, status: "accepted", review_note: null, uploaded_by_name: "Li Na", uploaded_by_company: PARTIES.jiangsu.name, uploaded_at: fromNow(-6 * DAY), reviewed_at: fromNow(-5 * DAY), reviewed_by_name: DEMO_IDENTITIES.demo_purchasing.name },
  ];
}

export function ordersSeed(): Record<string, PortalOrder[]> {
  const [s412, , s399] = SHIPMENTS;
  return {
    [PARTIES.rhein.id]: [
      { id: "0190f0d4-9300-7000-9000-000000000001", ref: "SO-2026-0342", buyer_po_ref: "RW-PO-88390", order_date: dayFromNow(-9), status: "in_production", total: money("212500.00", "USD"), shipped_pct: 0, shipment_refs: [], next_eta: null, incoterm: "CIF" },
      { id: "0190f0d4-9300-7000-9000-000000000002", ref: s412.sales_order_ref, buyer_po_ref: s412.buyer_po_ref, order_date: dayFromNow(-40), status: "shipped", total: money("168400.00", "USD"), shipped_pct: 100, shipment_refs: [s412.ref], next_eta: s412.eta, incoterm: "CIF" },
      { id: "0190f0d4-9300-7000-9000-000000000003", ref: "SO-2026-0277", buyer_po_ref: "RW-PO-87711", order_date: dayFromNow(-120), status: "completed", total: money("154300.00", "USD"), shipped_pct: 100, shipment_refs: ["EXP-2026-0341"], next_eta: null, incoterm: "CIF" },
    ],
    [PARTIES.verde.id]: [
      { id: "0190f0d4-9300-7000-9000-000000000004", ref: s399.sales_order_ref, buyer_po_ref: s399.buyer_po_ref, order_date: dayFromNow(-70), status: "partly_shipped", total: money("128600.00", "USD"), shipped_pct: 50, shipment_refs: [s399.ref], next_eta: dayFromNow(35), incoterm: "FOB" },
    ],
  };
}

export function invoicesSeed(): Record<string, Omit<PortalInvoice, "balance" | "status">[]> {
  const [s412, , s399] = SHIPMENTS;
  return {
    [PARTIES.rhein.id]: [
      { id: "0190f0d4-9400-7000-9000-000000000001", number: s412.invoice_ref, order_ref: s412.sales_order_ref, shipment_ref: s412.ref, issued_on: s412.etd, due_on: dayFromNow(48), amount: money("168400.00", "USD"), paid: money("0", "USD"), document_id: null },
      { id: "0190f0d4-9400-7000-9000-000000000002", number: "INV-2026-0331", order_ref: "SO-2026-0277", shipment_ref: "EXP-2026-0341", issued_on: dayFromNow(-100), due_on: dayFromNow(-10), amount: money("154300.00", "USD"), paid: money("100000.00", "USD"), document_id: null },
      { id: "0190f0d4-9400-7000-9000-000000000003", number: "INV-2026-0290", order_ref: "SO-2026-0244", shipment_ref: "EXP-2026-0302", issued_on: dayFromNow(-150), due_on: dayFromNow(-60), amount: money("98250.00", "USD"), paid: money("98250.00", "USD"), document_id: null },
    ],
    [PARTIES.verde.id]: [
      { id: "0190f0d4-9400-7000-9000-000000000004", number: s399.invoice_ref, order_ref: s399.sales_order_ref, shipment_ref: s399.ref, issued_on: s399.etd, due_on: dayFromNow(20), amount: money("64300.00", "USD"), paid: money("20000.00", "USD"), document_id: null },
    ],
  };
}

function line(product: string, qty: string, unit: string, price: string, currency: string): PortalPoLine {
  return { product, quantity: { value: qty, unit }, unit_price: money(price, currency), amount: money(mul(qty, price, 8), currency) };
}

function po(n: number, ref: string, over: Partial<PortalPurchaseOrder> & { lines: PortalPoLine[] }): PortalPurchaseOrder {
  const cur = over.lines[0].amount.currency;
  return {
    id: poid(n),
    ref,
    order_date: dayFromNow(-10),
    required_by: dayFromNow(30),
    delivery_place: "Nhava Sheva, IN",
    incoterm: "CFR",
    status: "sent",
    total: money(add(over.lines.map((l) => l.amount.amount), 8), cur),
    promised_date: null,
    promised_late: false,
    acknowledged_at: null,
    decline_reason: null,
    cargo_ready_on: null,
    packages: null,
    gross_weight_kg: null,
    coa_required: true,
    coa_uploaded: false,
    uploads: [],
    version: 1,
    ...over,
  };
}

export function purchaseOrdersSeed(): Record<string, PortalPurchaseOrder[]> {
  return {
    [PARTIES.jiangsu.id]: [
      po(1, "PO-2026-0171", { order_date: dayFromNow(-1), required_by: dayFromNow(35), lines: [line("2-Amino-4-nitrophenol, 25 kg drums", "4000", "kg", "41.50", "CNY"), line("Sulphanilic acid, 50 kg bags", "6000", "kg", "18.20", "CNY")] }),
      po(2, "PO-2026-0163", { order_date: dayFromNow(-14), required_by: dayFromNow(16), status: "acknowledged", promised_date: dayFromNow(12), acknowledged_at: fromNow(-12 * DAY), version: 2, lines: [line("H-acid (1-amino-8-naphthol-3,6-disulfonic acid)", "8000", "kg", "36.80", "CNY")] }),
      po(3, "PO-2026-0150", { order_date: dayFromNow(-30), required_by: dayFromNow(2), status: "cargo_ready", promised_date: dayFromNow(1), acknowledged_at: fromNow(-28 * DAY), cargo_ready_on: dayFromNow(-1), packages: 320, gross_weight_kg: "8320.000", coa_uploaded: true, version: 4, lines: [line("Vinyl sulphone ester, 25 kg bags", "8000", "kg", "29.40", "CNY")] }),
      po(4, "PO-2026-0144", { order_date: dayFromNow(-95), required_by: dayFromNow(-60), status: "closed", promised_date: dayFromNow(-62), acknowledged_at: fromNow(-93 * DAY), cargo_ready_on: dayFromNow(-63), packages: 80, gross_weight_kg: "2080.000", coa_uploaded: true, version: 6, lines: [line("Intermediate JH-2608", "2000", "kg", "29.00", "CNY")] }),
    ],
    [PARTIES.andes.id]: [po(5, "PO-2026-0158", { incoterm: "FOB", delivery_place: "Callao, PE", lines: [line("Calcium nitrate tetrahydrate", "20000", "kg", "0.48", "USD")] })],
  };
}
