/**
 * Synthetic records the pickers search in mock mode when the owning domain hasn't registered its own mock
 * operation yet (parties, products, members, payment terms, search). Global from day 1: many countries.
 */
import type { components } from "@/lib/api/schema";

type S = components["schemas"];
export type PartyRead = S["PartyRead"];
export type ContactRead = S["ContactRead"];
export type ProductRead = S["ProductRead"];
export type MemberRead = S["MemberRead"];
export type PaymentTermRead = S["PaymentTermRead"];
export type SearchHitRead = S["SearchHitRead"];
export type PartyRole = S["PartyRole"];

const T0 = "2026-06-01T09:00:00Z";

/** A tax id as the API reads it back when its pack didn't assess it (the backend's defaults). */
const taxId = (type: string, value: string): S["TaxIdRead"] => ({ type, value, status: "unverified", check: "none" });

function party(id: string, legal_name: string, country: string, roles: PartyRole[], extra: Partial<PartyRead> = {}): PartyRead {
  return {
    id,
    legal_name,
    display_name: extra.display_name ?? null,
    roles,
    country,
    tax_ids: extra.tax_ids ?? [],
    email_domains: extra.email_domains ?? [],
    website: null,
    default_currency: extra.default_currency ?? null,
    payment_terms_days: extra.payment_terms_days ?? null,
    credit_limit_amount: null,
    credit_limit_currency: null,
    preferred_channel: extra.preferred_channel ?? "email",
    language: extra.language ?? null,
    notes: null,
    is_active: true,
    version: 1,
    created_at: T0,
    updated_at: T0,
    archived_at: null,
    default_incoterm: extra.default_incoterm ?? null,
    default_incoterm_place: null,
    payment_term_id: null,
  } as PartyRead;
}

export const PICKER_PARTIES: PartyRead[] = [
  party("pty_rheinfeld", "Demo Rheinfeld Chemie GmbH", "DE", ["customer"], { display_name: "Demo Rheinfeld Chemie", tax_ids: [taxId("eu_vat", "DE 811 204 337")], default_currency: "EUR", language: "de" }),
  party("pty_noor", "Demo Noor Al Khaleej Trading LLC", "AE", ["customer"], { display_name: "Demo Noor Al Khaleej", tax_ids: [taxId("trn", "100 3349 8812 0003")], default_currency: "USD", language: "ar", preferred_channel: "whatsapp" }),
  party("pty_vale", "Demo Vale Verde Alimentos Ltda", "BR", ["customer"], { display_name: "Vale Verde", tax_ids: [taxId("cnpj", "12.345.678/0001-90")], default_currency: "USD", language: "pt" }),
  party("pty_savanna", "Demo Fresh Produce Ltd", "KE", ["customer", "consignee"], { display_name: "Savanna Fresh", default_currency: "USD" }),
  party("pty_mekong", "Mekong Textile JSC", "VN", ["supplier"], { display_name: "Mekong Textile", default_currency: "USD", language: "vi" }),
  party("pty_harbor", "Demo Harbor Imports Inc.", "US", ["customer", "notify_party"], { display_name: "Demo Harbor Imports", tax_ids: [taxId("ein", "84-2219031")], default_currency: "USD" }),
  party("pty_kestrel", "Demo Kestrel Freight Forwarding Pte Ltd", "SG", ["freight_forwarder"], { display_name: "Kestrel Freight" }),
  party("pty_azure", "Azure Line Shipping", "DK", ["shipping_line"], { display_name: "Azure Line" }),
  party("pty_atlas", "Atlas Customs Brokers", "IN", ["customs_broker"], { display_name: "Atlas Customs" }),
  party("pty_sakura", "Sakura Fine Foods K.K.", "JP", ["customer"], { display_name: "Sakura Fine Foods", default_currency: "JPY", language: "ja" }),
  party("pty_andes", "Demo Andes Minerales S.A.", "CL", ["supplier"], { display_name: "Demo Andes Minerales", default_currency: "USD", language: "es" }),
  party("pty_bosphorus", "Bosphorus Tekstil A.Ş.", "TR", ["customer"], { display_name: "Bosphorus Tekstil", default_currency: "EUR", language: "tr" }),
  party("pty_maple", "Demo Maple Ridge Distribution Ltd", "CA", ["customer"], { display_name: "Demo Maple Ridge", default_currency: "CAD" }),
  party("pty_coastal", "Coastal Commerce Bank", "GB", ["bank"], { display_name: "Coastal Commerce Bank" }),
  party("pty_lagos", "Demo Lagos Agro Exports Ltd", "NG", ["supplier"], { display_name: "Lagos Agro" }),
  party("pty_meridian_sp", "Demo Spices Pvt Ltd", "IN", ["supplier"], { display_name: "Demo Spices", default_currency: "INR" }),
];

function contact(id: string, party_id: string, name: string, title: string, email: string, extra: Partial<ContactRead> = {}): ContactRead {
  return { id, party_id, name, title, email, phone: extra.phone ?? null, whatsapp: extra.whatsapp ?? null, preferred_channel: extra.preferred_channel ?? "email", language: extra.language ?? null, is_primary: extra.is_primary ?? false, notes: null, archived_at: null };
}

export const PICKER_CONTACTS: ContactRead[] = [
  contact("con_1", "pty_rheinfeld", "Katrin Vogel", "Head of Purchasing", "k.vogel@rheinfeld.example", { is_primary: true, phone: "+49 621 555 0142" }),
  contact("con_2", "pty_rheinfeld", "Jonas Brandt", "Logistics", "j.brandt@rheinfeld.example"),
  contact("con_3", "pty_noor", "Omar Haddad", "Managing Partner", "omar@noorkhaleej.example", { is_primary: true, whatsapp: "+971 50 555 0187", preferred_channel: "whatsapp" }),
  contact("con_4", "pty_vale", "Beatriz Lima", "Compras", "beatriz@valeverde.example", { is_primary: true }),
  contact("con_5", "pty_savanna", "Wanjiru Kamau", "Operations", "wanjiru@savannafresh.example", { is_primary: true }),
  contact("con_6", "pty_harbor", "Dana Whitfield", "Import Manager", "dana@demo-harbor.example", { is_primary: true, phone: "+1 562 555 0110" }),
  contact("con_7", "pty_sakura", "Haruto Sato", "Buyer", "h.sato@sakurafoods.example", { is_primary: true }),
  contact("con_8", "pty_kestrel", "Mei Lin Tan", "Account Manager", "meilin@kestrel.example", { is_primary: true }),
];

function product(id: string, sku: string, name: string, hs_code: string, unit: string, category: ProductRead["category"], extra: Partial<ProductRead> = {}): ProductRead {
  return {
    id, sku, name, description: null, category, hs_code, hs_country: null, unit, default_packing: extra.default_packing ?? null, net_weight_per_unit: null, weight_unit: null,
    origin_country: extra.origin_country ?? "IN", is_dg: extra.is_dg ?? false, attributes: {}, version: 1, created_at: T0, updated_at: T0, archived_at: null,
    cas_number: extra.cas_number ?? null, customs_description: null, grade: extra.grade ?? null, technical_name: null, variant_of_id: null,
  } as ProductRead;
}

export const PICKER_PRODUCTS: ProductRead[] = [
  product("prd_cashew", "CSH-W320", "Cashew kernels W320", "080132", "KGM", "agri", { default_packing: "10 kg vacuum tins", grade: "W320" }),
  product("prd_turmeric", "SPC-TUR-5", "Turmeric powder 5% curcumin", "091030", "KGM", "food", { default_packing: "25 kg bags" }),
  product("prd_shrimp", "SEA-VAN-41", "Frozen vannamei shrimp 41/50", "030617", "KGM", "food", { default_packing: "10 × 1 kg cartons" }),
  product("prd_tio2", "CHM-TIO2-R", "Titanium dioxide rutile", "320611", "MTQ", "chemicals", { cas_number: "13463-67-7" }),
  product("prd_ipa", "CHM-IPA-99", "Isopropyl alcohol 99.9%", "290512", "LTR", "chemicals", { is_dg: true, cas_number: "67-63-0", default_packing: "160 kg drums" }),
  product("prd_denim", "TXT-DNM-12", "Denim fabric 12 oz", "520942", "MTR", "textiles", { origin_country: "VN" }),
  product("prd_tiles", "CER-PRC-60", "Porcelain tiles 60×60", "690722", "MTK", "ceramics"),
  product("prd_pump", "ENG-CPM-3", "Centrifugal pump 3 kW", "841370", "PCE", "engineering", { origin_country: "DE" }),
  product("prd_coffee", "AGR-ARB-G1", "Arabica coffee green, grade 1", "090111", "KGM", "agri", { origin_country: "BR" }),
  product("prd_api", "PHA-PCM-500", "Paracetamol API", "292429", "KGM", "pharma", { cas_number: "103-90-2" }),
];

function member(i: number, full_name: string, email: string, role: MemberRead["role"], status: MemberRead["status"] = "active"): MemberRead {
  return { membership_id: `mem_${i}`, user_id: `usr_${i}`, email, full_name, role, status, approval_limit_amount: null, approval_limit_currency: null };
}

export const PICKER_MEMBERS: MemberRead[] = [
  member(1, "Priya Kapoor", "priya@demo-exports.example", "owner"),
  member(2, "Arjun Mehta", "arjun@demo-exports.example", "sales"),
  member(3, "Sofia Romero", "sofia@demo-exports.example", "operations"),
  member(4, "Daniel Okafor", "daniel@demo-exports.example", "finance"),
  member(5, "Lena Fischer", "lena@demo-exports.example", "purchasing"),
  member(6, "Karim Nasser", "karim@demo-exports.example", "operations"),
  member(7, "Mai Nguyen", "mai@demo-exports.example", "sales", "invited"),
  member(8, "Tom Becker", "tom@demo-exports.example", "viewer", "disabled"),
];

function term(id: string, name: string, description: string, components: PaymentTermRead["components"], advance_percent = "0", credit_days: number | null = null): PaymentTermRead {
  return { id, name, description, components, advance_percent, credit_days, archived_at: null, created_at: T0, updated_at: T0, version: 1 };
}

export const PICKER_PAYMENT_TERMS: PaymentTermRead[] = [
  term("pt_adv100", "100% advance", "Full payment before dispatch", [{ kind: "advance", percent: "100", days: null, trigger: "order", label: null }], "100"),
  term("pt_30_70", "30% advance, 70% against BL", "30% with order, balance against copy of BL", [{ kind: "advance", percent: "30", days: null, trigger: "order", label: null }, { kind: "open_account", percent: "70", days: 0, trigger: "bl_date", label: null }], "30"),
  term("pt_lc_sight", "LC at sight", "Irrevocable letter of credit payable at sight", [{ kind: "lc_sight", percent: "100", days: 0, trigger: "sight", label: null }]),
  term("pt_lc_90", "LC 90 days from BL", "Usance LC, 90 days from BL date", [{ kind: "lc_usance", percent: "100", days: 90, trigger: "bl_date", label: null }], "0", 90),
  term("pt_dp", "D/P at sight", "Documents against payment", [{ kind: "dp", percent: "100", days: 0, trigger: "sight", label: null }]),
  term("pt_da60", "D/A 60 days", "Documents against acceptance, 60 days", [{ kind: "da", percent: "100", days: 60, trigger: "sight", label: null }], "0", 60),
  term("pt_oa30", "Net 30 from invoice", "Open account, 30 days from invoice", [{ kind: "open_account", percent: "100", days: 30, trigger: "invoice_date", label: null }], "0", 30),
  term("pt_oa60", "Net 60 from arrival", "Open account, 60 days from arrival", [{ kind: "open_account", percent: "100", days: 60, trigger: "arrival", label: null }], "0", 60),
];

type Subject = SearchHitRead["subject_type"];

function hit(type: Subject, type_label: string, id: string, label: string, matched: string): SearchHitRead {
  return { subject_type: type, subject_id: id, subject: { type, id, label, type_label }, matched_on: "reference", matched_on_label: "Reference", matched_text: matched, score: 1 };
}

export const PICKER_RECORDS: SearchHitRead[] = [
  hit("shipment", "Shipment", "shp_0418", "EXP-0418 · Demo Rheinfeld Chemie", "EXP-0418"),
  hit("shipment", "Shipment", "shp_0421", "EXP-0421 · Demo Noor Al Khaleej", "EXP-0421"),
  hit("shipment", "Shipment", "shp_0433", "IMP-0433 · Mekong Textile", "IMP-0433"),
  hit("sales_order", "Sales order", "so_0112", "SO-26-0112 · Vale Verde", "SO-26-0112"),
  hit("sales_order", "Sales order", "so_0115", "SO-26-0115 · Demo Harbor Imports", "SO-26-0115"),
  hit("quotation", "Quotation", "qt_0118", "QT-26-118 · Sakura Fine Foods", "QT-26-118"),
  hit("invoice", "Invoice", "inv_0091", "INV-26-0091 · Demo Rheinfeld Chemie", "INV-26-0091"),
  hit("invoice", "Invoice", "inv_0094", "INV-26-0094 · Savanna Fresh", "INV-26-0094"),
  hit("purchase_order", "Purchase order", "po_0057", "PO-26-0057 · Demo Andes Minerales", "PO-26-0057"),
  hit("document", "Document", "doc_bl_0418", "Bill of lading · EXP-0418", "MSCU 123456-7"),
  hit("letter_of_credit", "Letter of credit", "lc_0021", "LC 0021 · Coastal Commerce Bank", "LC-0021"),
  ...PICKER_PARTIES.slice(0, 6).map((p) => hit("party", "Party", p.id, p.display_name ?? p.legal_name, p.legal_name)),
  ...PICKER_PRODUCTS.slice(0, 4).map((p) => hit("product", "Product", p.id, `${p.sku} · ${p.name}`, p.sku)),
];
