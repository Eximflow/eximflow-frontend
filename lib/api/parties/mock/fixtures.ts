/**
 * Synthetic parties for the demo workspace (Meridian Exports, India pack) — buyers, suppliers and service
 * providers on every continent. Synthetic data only (CLAUDE.md rule 5): names, numbers, emails and bank
 * details are invented; every identifier is computed to pass its check digits. Times are relative to now.
 */
import { DAY, HOUR, fromNow } from "@/lib/api/core/mock";
import { DEMO_IDENTITIES, type DemoIdentity } from "@/lib/auth/demo";
import type { Dependent } from "@/lib/api/core/errors";
import type {
  Address,
  AddressKind,
  Channel,
  Contact,
  DocumentRequirement,
  Incoterm,
  LearnedFact,
  Legalisation,
  MemoryKind,
  MemorySource,
  MemoryStatus,
  MoneyTotal,
  Party,
  PartyBankAccount,
  PartyCreditLimit,
  PartyRole,
  PartyScreening,
  RequirementLevel,
  RequirementStage,
  RuleConditions,
  RuleProvider,
  TaxId,
} from "../types";
import { deVat, esVat, frVat, gstin, iban, itVat, jpCorporate, mst, nlVat, plVat, uid, uscc } from "./ids";

/* ---------------- workspace members (who entered, changed and verified things) ---------------- */

/** The demo workspace's people (lib/auth/demo.ts), by the job they do in these fixtures. */
export const MEMBERS = {
  owner: DEMO_IDENTITIES.demo_owner,
  admin: DEMO_IDENTITIES.demo_admin,
  ops: DEMO_IDENTITIES.demo_ops,
  sales: DEMO_IDENTITIES.demo_sales,
  purchasing: DEMO_IDENTITIES.demo_purchasing,
  finance: DEMO_IDENTITIES.demo_finance,
  viewer: DEMO_IDENTITIES.demo_viewer,
} as const satisfies Record<string, DemoIdentity>;

export type MockMember = DemoIdentity;

export function memberName(id: string | null | undefined): string {
  return Object.values(DEMO_IDENTITIES).find((m) => m.userId === id)?.name ?? "Someone";
}

/* ---------------- raw specs ---------------- */

type RawContact = [name: string, title: string | null, email: string | null, phone: string | null, whatsapp: string | null, channel: Channel | null, language: string | null, primary?: boolean];
type RawAddress = [kind: AddressKind, line1: string, line2: string | null, city: string, region: string | null, postal: string | null, isDefault?: boolean, country?: string];

export interface Figures {
  open_quotations: number;
  open_sales_orders: number;
  open_sales_order_value: MoneyTotal[];
  open_purchase_orders: number;
  active_shipments: number;
  shipments_in_transit: number;
  receivables: MoneyTotal[];
  open_invoices: number;
  overdue_invoices: number;
  last_contact_at: string | null;
}

interface Spec {
  key: string;
  legal: string;
  display?: string;
  roles: PartyRole[];
  country: string;
  taxIds: TaxId[];
  domains: string[];
  website?: string;
  currency?: string;
  incoterm?: [Incoterm, string];
  terms?: number;
  limit?: [amount: string, currency: string];
  channel?: Channel;
  language?: string;
  notes?: string;
  inactive?: boolean;
  archivedDaysAgo?: number;
  createdDaysAgo: number;
  contacts: RawContact[];
  addresses: RawAddress[];
  figures?: Partial<Figures>;
  /** Open work that blocks archiving (W-04). */
  dependents?: Dependent[];
}

const total = (currency: string, amount: string, count: number, overdue = "0.00"): MoneyTotal => ({ currency, amount, count, overdue_amount: overdue });
const dep = (subject_type: string, label: string, refs: string[]): Dependent => ({ subject_type, label, count: refs.length, refs });

const SPECS: Spec[] = [
  {
    key: "rhein-chemie", legal: "Rhein Chemie Handels GmbH", display: "Rhein Chemie", roles: ["customer"], country: "DE",
    taxIds: [{ type: "VAT", value: deVat("81120455") }, { type: "EORI", value: "DE4471120098" }], domains: ["rhein-chemie.example"], website: "https://rhein-chemie.example",
    currency: "EUR", incoterm: ["CIF", "Hamburg"], terms: 60, limit: ["750000.00", "EUR"], channel: "email", language: "de", createdDaysAgo: 640,
    notes: "Buys dye intermediates for their Ludwigshafen plant. Sends POs on the 1st and 15th.",
    contacts: [
      ["Jonas Albrecht", "Head of purchasing", "j.albrecht@rhein-chemie.example", "+494030901122", null, "email", "de", true],
      ["Katrin Weiss", "Logistics", "k.weiss@rhein-chemie.example", "+494030901140", "+4915112345678", "whatsapp", "de"],
      ["Mehmet Yilmaz", "Accounts payable", "ap@rhein-chemie.example", null, null, "email", "de"],
    ],
    addresses: [
      ["registered", "Speicherstadt 14", null, "Hamburg", null, "20457", true],
      ["billing", "Postfach 11 04 22", null, "Hamburg", null, "20404", true],
      ["shipping", "Werk Ludwigshafen, Tor 3", "Industriestraße 88", "Ludwigshafen", "Rheinland-Pfalz", "67063", true],
    ],
    figures: { open_quotations: 1, open_sales_orders: 3, open_sales_order_value: [total("EUR", "286400.00", 3)], active_shipments: 2, shipments_in_transit: 1, receivables: [total("EUR", "198250.00", 4, "41200.00")], open_invoices: 4, overdue_invoices: 1, last_contact_at: fromNow(-3 * HOUR) },
    dependents: [dep("shipment", "Shipments", ["EXP-0418", "EXP-0421"]), dep("sales_order", "Sales orders", ["SO-0233", "SO-0240", "SO-0244"])],
  },
  {
    key: "veldhuis", legal: "Veldhuis Pharma B.V.", display: "Veldhuis Pharma", roles: ["customer", "consignee"], country: "NL",
    taxIds: [{ type: "VAT", value: nlVat("85901233") }], domains: ["veldhuis-pharma.example"], currency: "EUR", incoterm: ["FCA", "Nhava Sheva"], terms: 45, limit: ["400000.00", "EUR"],
    channel: "email", language: "en", createdDaysAgo: 410,
    contacts: [
      ["Marloes de Vries", "Purchasing", "m.devries@veldhuis-pharma.example", "+31104567890", null, "email", "nl", true],
      ["Pieter Smit", "QA manager", "p.smit@veldhuis-pharma.example", "+31104567811", null, "email", "nl"],
    ],
    addresses: [["registered", "Coolsingel 120", null, "Rotterdam", "Zuid-Holland", "3011 AG", true], ["shipping", "Distributiecentrum Botlek", "Welplaatweg 21", "Rotterdam", "Zuid-Holland", "3197 KS", true]],
    figures: { open_sales_orders: 1, open_sales_order_value: [total("EUR", "64800.00", 1)], active_shipments: 1, receivables: [total("EUR", "64800.00", 1)], open_invoices: 1, last_contact_at: fromNow(-2 * DAY) },
    dependents: [dep("shipment", "Shipments", ["EXP-0409"])],
  },
  {
    key: "busan-textile", legal: "Busan Textile Co., Ltd.", display: "Busan Textile", roles: ["customer"], country: "KR",
    taxIds: [{ type: "BRN", value: "6028144120" }], domains: ["busantextile.example"], currency: "USD", incoterm: ["CFR", "Busan"], terms: 30, limit: ["300000.00", "USD"],
    channel: "email", language: "ko", createdDaysAgo: 520,
    contacts: [["Park Min-jun", "Import manager", "mj.park@busantextile.example", "+82517001234", null, "email", "ko", true], ["Lee Seo-yeon", "Finance", "sy.lee@busantextile.example", "+82517001250", null, "email", "ko"]],
    addresses: [["registered", "45 Jungang-daero", "Dong-gu", "Busan", null, "48821", true]],
    figures: { open_sales_orders: 2, open_sales_order_value: [total("USD", "212000.00", 2)], active_shipments: 2, shipments_in_transit: 2, receivables: [total("USD", "88500.00", 2)], open_invoices: 2, last_contact_at: fromNow(-1 * DAY) },
    dependents: [dep("shipment", "Shipments", ["EXP-0377", "EXP-0391"])],
  },
  {
    key: "al-noor", legal: "Al Noor Foodstuff Trading LLC", display: "Al Noor Foodstuff", roles: ["customer", "consignee"], country: "AE",
    taxIds: [{ type: "TRN", value: "100244781900003" }], domains: ["alnoorfoods.example"], currency: "USD", incoterm: ["CIF", "Jebel Ali"], channel: "whatsapp", language: "ar", createdDaysAgo: 300,
    notes: "Pays by LC at sight. Requirements usually arrive as WhatsApp voice notes.",
    contacts: [["Yousef Haddad", "Owner", "yousef@alnoorfoods.example", "+97142345678", "+971501234567", "whatsapp", "ar", true], ["Fatima Al Zaabi", "Documentation", "docs@alnoorfoods.example", null, null, "email", "en"]],
    addresses: [["registered", "Warehouse 12, Al Ras", "Deira", "Dubai", "Dubai", null, true], ["shipping", "Plot S30212", "Jebel Ali Free Zone South", "Dubai", "Dubai", null, true]],
    figures: { open_quotations: 2, open_sales_orders: 1, open_sales_order_value: [total("USD", "48600.00", 1)], active_shipments: 1, receivables: [], last_contact_at: fromNow(-5 * HOUR) },
    dependents: [dep("shipment", "Shipments", ["EXP-0415"]), dep("requirement", "Enquiries", ["ENQ-0081", "ENQ-0084"])],
  },
  {
    key: "savannah", legal: "Savannah Auto Parts Inc.", roles: ["customer"], country: "US",
    taxIds: [{ type: "EIN", value: "582201947" }], domains: ["savannahparts.example"], website: "https://savannahparts.example", currency: "USD", incoterm: ["FOB", "Mundra"], terms: 45, limit: ["250000.00", "USD"],
    channel: "email", language: "en", createdDaysAgo: 220,
    contacts: [["Dana Whitfield", "Sourcing lead", "d.whitfield@savannahparts.example", "+19125550142", null, "email", "en", true], ["Marcus Bell", "Customs broker liaison", "m.bell@savannahparts.example", "+19125550177", null, "phone", "en"]],
    addresses: [["registered", "2100 Louisville Road", "Suite 400", "Savannah", "GA", "31415", true], ["shipping", "Garden City Terminal Warehouse 7", null, "Garden City", "GA", "31408", true]],
    figures: { open_sales_orders: 1, open_sales_order_value: [total("USD", "73400.00", 1)], active_shipments: 1, shipments_in_transit: 1, receivables: [total("USD", "212300.00", 3, "18400.00")], open_invoices: 3, overdue_invoices: 1, last_contact_at: fromNow(-4 * DAY) },
    dependents: [dep("shipment", "Shipments", ["EXP-0402"])],
  },
  {
    key: "sao-paulo", legal: "Comercial Paulista de Especiarias Ltda.", display: "Paulista Especiarias", roles: ["customer"], country: "BR",
    taxIds: [{ type: "CNPJ", value: "12345678000195" }], domains: ["paulista-especiarias.example"], currency: "USD", incoterm: ["CFR", "Santos"], terms: 90, channel: "email", language: "pt-BR", createdDaysAgo: 150,
    contacts: [["Beatriz Almeida", "Compras", "beatriz@paulista-especiarias.example", "+551130551234", "+5511987654321", "whatsapp", "pt", true]],
    addresses: [["registered", "Rua da Mooca, 1450", "Conjunto 32", "São Paulo", "SP", "03104-002", true]],
    figures: { open_quotations: 1, receivables: [total("USD", "36900.00", 1)], open_invoices: 1, last_contact_at: fromNow(-9 * DAY) },
  },
  {
    key: "nairobi", legal: "Savanna Fresh Produce Ltd", roles: ["customer"], country: "KE",
    taxIds: [{ type: "PIN", value: "P051234567X" }], domains: ["savannafresh.example"], currency: "USD", incoterm: ["CIF", "Mombasa"], terms: 30, limit: ["80000.00", "USD"],
    channel: "whatsapp", language: "en", createdDaysAgo: 95,
    contacts: [["Wanjiru Kamau", "Managing director", "wanjiru@savannafresh.example", "+254202345678", "+254712345678", "whatsapp", "sw", true]],
    addresses: [["registered", "Mombasa Road, Godown 9", "Industrial Area", "Nairobi", "Nairobi", "00100", true]],
    figures: { open_sales_orders: 1, open_sales_order_value: [total("USD", "41200.00", 1)], receivables: [total("USD", "29800.00", 1, "29800.00")], open_invoices: 1, overdue_invoices: 1, last_contact_at: fromNow(-6 * DAY) },
    dependents: [dep("sales_order", "Sales orders", ["SO-0251"])],
  },
  {
    key: "hanoi", legal: "Công ty TNHH Dệt May Hà Nội", display: "Hanoi Garments", roles: ["customer"], country: "VN",
    taxIds: [{ type: "MST", value: mst("010123456") }], domains: ["hanoigarments.example"], currency: "USD", incoterm: ["CFR", "Hai Phong"], terms: 30, channel: "email", language: "vi", createdDaysAgo: 60,
    contacts: [["Nguyễn Thị Lan", "Purchasing", "lan.nguyen@hanoigarments.example", "+842438251234", null, "email", "vi", true]],
    addresses: [["registered", "Số 18 Phố Lý Thường Kiệt", "Quận Hoàn Kiếm", "Hà Nội", null, "100000", true]],
    figures: { open_quotations: 1, last_contact_at: fromNow(-1 * DAY) },
  },
  {
    key: "osaka", legal: "Naniwa Seimitsu Kabushiki Kaisha", display: "Naniwa Seimitsu", roles: ["customer"], country: "JP",
    taxIds: [{ type: "CORPORATE_NUMBER", value: jpCorporate("120001077358") }], domains: ["naniwa-seimitsu.example"], currency: "JPY", incoterm: ["CIF", "Osaka"], terms: 60, limit: ["30000000", "JPY"],
    channel: "email", language: "ja", createdDaysAgo: 400,
    contacts: [["Sato Haruka", "Procurement", "h.sato@naniwa-seimitsu.example", "+81662012345", null, "email", "ja", true]],
    addresses: [["registered", "2-3-1 Nakanoshima", "Kita-ku", "Osaka", "Osaka", "530-0005", true]],
    figures: { open_sales_orders: 1, open_sales_order_value: [total("JPY", "8450000", 1)], active_shipments: 1, receivables: [total("JPY", "8450000", 1)], open_invoices: 1, last_contact_at: fromNow(-2 * DAY) },
    dependents: [dep("shipment", "Shipments", ["EXP-0425"])],
  },
  {
    key: "lyon", legal: "Teintures de Lyon SAS", display: "Teintures de Lyon", roles: ["customer"], country: "FR",
    taxIds: [{ type: "VAT", value: frVat("552081317") }], domains: ["teintures-lyon.example"], currency: "EUR", incoterm: ["DAP", "Lyon"], terms: 60, channel: "email", language: "fr", createdDaysAgo: 30,
    contacts: [["Camille Laurent", "Achats", "c.laurent@teintures-lyon.example", "+33478123456", null, "email", "fr", true]],
    addresses: [["registered", "12 Quai Saint-Antoine", null, "Lyon", null, "69002", true]],
    figures: { open_quotations: 1, last_contact_at: fromNow(-20 * HOUR) },
  },
  {
    key: "milano", legal: "Tessitura Lombarda S.p.A.", display: "Tessitura Lombarda", roles: ["customer"], country: "IT",
    taxIds: [{ type: "VAT", value: itVat("0123456") }], domains: ["tessituralombarda.example"], currency: "EUR", incoterm: ["CIF", "Genoa"], terms: 90, channel: "email", language: "it", createdDaysAgo: 700, inactive: true,
    notes: "No orders since last season; kept for the price history.",
    contacts: [["Giulia Ferrari", "Ufficio acquisti", "g.ferrari@tessituralombarda.example", "+390212345678", null, "email", "it", true]],
    addresses: [["registered", "Via Torino 48", null, "Milano", "MI", "20123", true]],
    figures: { last_contact_at: fromNow(-140 * DAY) },
  },
  {
    key: "valencia", legal: "Cerámicas del Turia S.L.", display: "Cerámicas del Turia", roles: ["customer"], country: "ES",
    taxIds: [{ type: "VAT", value: esVat("B", "4612345") }], domains: ["ceramicasturia.example"], currency: "EUR", incoterm: ["FOB", "Mundra"], terms: 45, channel: "email", language: "es", createdDaysAgo: 380, archivedDaysAgo: 40,
    contacts: [["Javier Moreno", "Compras", "javier@ceramicasturia.example", "+34961234567", null, "email", "es", true]],
    addresses: [["registered", "Avenida del Puerto 210", null, "València", "Valencia", "46023", true]],
  },
  {
    key: "manchester", legal: "Pennine Engineering Supplies Ltd", display: "Pennine Engineering", roles: ["customer"], country: "GB",
    taxIds: [{ type: "VAT", value: "GB123456782" }, { type: "EORI", value: "GB123456782000" }], domains: ["pennine-eng.example"], currency: "GBP", incoterm: ["DAP", "Manchester"], terms: 30, limit: ["120000.00", "GBP"],
    channel: "email", language: "en", createdDaysAgo: 260,
    contacts: [["Oliver Hughes", "Buyer", "o.hughes@pennine-eng.example", "+441612345678", null, "email", "en", true]],
    addresses: [["registered", "Unit 4, Trafford Park", "Westinghouse Road", "Manchester", "Greater Manchester", "M17 1PJ", true]],
    figures: { open_sales_orders: 1, open_sales_order_value: [total("GBP", "38200.00", 1)], receivables: [total("GBP", "102600.00", 2)], open_invoices: 2, last_contact_at: fromNow(-3 * DAY) },
    dependents: [dep("sales_order", "Sales orders", ["SO-0248"])],
  },
  {
    key: "cdmx", legal: "Distribuidora Química del Valle S.A. de C.V.", display: "Química del Valle", roles: ["customer"], country: "MX",
    taxIds: [{ type: "RFC", value: "DQV0601154K2" }], domains: ["quimicavalle.example"], currency: "USD", incoterm: ["CIF", "Manzanillo"], terms: 60, channel: "email", language: "es-MX", createdDaysAgo: 180,
    contacts: [["Alejandro Ríos", "Gerente de compras", "a.rios@quimicavalle.example", "+525512345678", "+525512345679", "email", "es", true]],
    addresses: [["registered", "Av. Insurgentes Sur 1602", "Piso 9", "Ciudad de México", "CDMX", "03940", true]],
    figures: { open_quotations: 1, receivables: [total("USD", "57000.00", 1)], open_invoices: 1, last_contact_at: fromNow(-7 * DAY) },
  },
  {
    key: "durban", legal: "Umhlanga Agri Imports (Pty) Ltd", display: "Umhlanga Agri", roles: ["customer"], country: "ZA",
    taxIds: [{ type: "VAT", value: "4123456789" }], domains: ["umhlanga-agri.example"], currency: "USD", incoterm: ["CFR", "Durban"], terms: 45, channel: "email", language: "en", createdDaysAgo: 75,
    contacts: [["Thandi Nkosi", "Import coordinator", "thandi@umhlanga-agri.example", "+27315551234", null, "email", "zu", true]],
    addresses: [["registered", "18 Umhlanga Rocks Drive", null, "Durban", "KwaZulu-Natal", "4320", true]],
    figures: { last_contact_at: fromNow(-12 * DAY) },
  },
  // ---- suppliers
  {
    key: "gujarat-dyes", legal: "Gujarat Dyestuff Industries Private Limited", display: "Gujarat Dyestuff", roles: ["supplier"], country: "IN",
    taxIds: [{ type: "GSTIN", value: gstin("24", "AAKCG4821Q") }, { type: "PAN", value: "AAKCG4821Q" }], domains: ["gujaratdyes.example"], currency: "INR", terms: 30, channel: "whatsapp", language: "gu", createdDaysAgo: 900,
    contacts: [["Hitesh Patel", "Sales", "hitesh@gujaratdyes.example", "+917926401234", "+919825012345", "whatsapp", "gu", true], ["Nirali Shah", "Accounts", "accounts@gujaratdyes.example", "+917926401250", null, "email", "en"]],
    addresses: [["registered", "Plot 2204, GIDC Phase IV", "Vatva", "Ahmedabad", "Gujarat", "382445", true], ["pickup", "Plot 2210, GIDC Phase IV", "Vatva", "Ahmedabad", "Gujarat", "382445", true]],
    figures: { open_purchase_orders: 2, active_shipments: 1, last_contact_at: fromNow(-8 * HOUR) },
    dependents: [dep("purchase_order", "Purchase orders", ["PO-0117", "PO-0121"])],
  },
  {
    key: "pune-castings", legal: "Deccan Precision Castings LLP", display: "Deccan Castings", roles: ["supplier"], country: "IN",
    taxIds: [{ type: "GSTIN", value: gstin("27", "AAFFD7310K") }, { type: "IEC", value: "AAFFD7310K" }], domains: ["deccancastings.example"], currency: "INR", terms: 45, channel: "email", language: "mr", createdDaysAgo: 330,
    contacts: [["Rohan Kulkarni", "Partner", "rohan@deccancastings.example", "+912027101234", "+919822012345", "phone", "mr", true]],
    addresses: [["registered", "Gat No. 418, Chakan MIDC", "Phase II", "Pune", "Maharashtra", "410501", true]],
    figures: { open_purchase_orders: 1, last_contact_at: fromNow(-2 * DAY) },
    dependents: [dep("purchase_order", "Purchase orders", ["PO-0124"])],
  },
  {
    key: "ningbo", legal: "Ningbo Haishu Packaging Co., Ltd.", display: "Ningbo Packaging", roles: ["supplier"], country: "CN",
    taxIds: [{ type: "USCC", value: uscc("91330203MA2H4K7L1") }], domains: ["nbhs-pack.example"], currency: "USD", incoterm: ["FOB", "Ningbo"], terms: 30, channel: "email", language: "zh", createdDaysAgo: 120,
    contacts: [["Chen Wei", "Export sales", "chen.wei@nbhs-pack.example", "+8657487651234", null, "email", "zh", true]],
    addresses: [["registered", "No. 88 Yinxian Avenue", "Haishu District", "Ningbo", "Zhejiang", "315000", true]],
    figures: { open_purchase_orders: 1, last_contact_at: fromNow(-1 * DAY) },
  },
  {
    key: "izmir", legal: "Ege Tekstil Boya Sanayi A.Ş.", display: "Ege Tekstil Boya", roles: ["supplier"], country: "TR",
    taxIds: [{ type: "VKN", value: "4560123456" }], domains: ["egetekstil.example"], currency: "EUR", incoterm: ["FCA", "Izmir"], terms: 60, channel: "email", language: "tr", createdDaysAgo: 210,
    contacts: [["Elif Demir", "Export manager", "elif.demir@egetekstil.example", "+902324561234", "+905321234567", "email", "tr", true]],
    addresses: [["registered", "Atatürk Organize Sanayi Bölgesi", "10001 Sokak No: 12", "Çiğli, İzmir", null, "35620", true]],
    figures: { open_purchase_orders: 1, last_contact_at: fromNow(-26 * HOUR) },
  },
  {
    key: "krakow", legal: "Polchem Surowce Sp. z o.o.", display: "Polchem Surowce", roles: ["supplier"], country: "PL",
    taxIds: [{ type: "VAT", value: plVat("677123456") }], domains: ["polchem.example"], currency: "EUR", terms: 30, channel: "email", language: "pl", createdDaysAgo: 45,
    contacts: [["Agnieszka Nowak", "Sprzedaż", "a.nowak@polchem.example", "+48123456789", null, "email", "pl", true]],
    addresses: [["registered", "ul. Półłanki 64", null, "Kraków", "Małopolskie", "30-740", true]],
  },
  // ---- service providers
  {
    key: "elbe-forwarding", legal: "Elbe Logistics & Forwarding GmbH", display: "Elbe Forwarding", roles: ["freight_forwarder", "customs_broker"], country: "DE",
    taxIds: [{ type: "VAT", value: deVat("29455117") }, { type: "EORI", value: "DE2945511700001" }], domains: ["elbe-forwarding.example"], currency: "EUR", terms: 30, channel: "email", language: "en", createdDaysAgo: 600,
    contacts: [["Sven Petersen", "Ocean export desk", "ocean@elbe-forwarding.example", "+494035521100", null, "email", "de", true]],
    addresses: [["registered", "Am Sandtorkai 41", null, "Hamburg", null, "20457", true]],
    figures: { active_shipments: 3, shipments_in_transit: 2, last_contact_at: fromNow(-30 * 60_000) },
    dependents: [dep("shipment", "Shipments", ["EXP-0418", "EXP-0421", "EXP-0409"])],
  },
  {
    key: "gulf-cargo", legal: "Gulf Bridge Cargo Services FZE", display: "Gulf Bridge Cargo", roles: ["freight_forwarder"], country: "AE",
    taxIds: [{ type: "TRN", value: "100398765400003" }], domains: ["gulfbridgecargo.example"], currency: "USD", terms: 15, channel: "whatsapp", language: "en", createdDaysAgo: 280,
    contacts: [["Imran Qureshi", "Operations", "ops@gulfbridgecargo.example", "+97148812345", "+971552345678", "whatsapp", "en", true]],
    addresses: [["registered", "Office 1204, JAFZA One", "Jebel Ali Free Zone", "Dubai", "Dubai", null, true]],
    figures: { active_shipments: 1, last_contact_at: fromNow(-2 * HOUR) },
  },
  {
    key: "mundra-cha", legal: "Kutch Customs Clearing Agency Private Limited", display: "Kutch Clearing", roles: ["customs_broker", "trucker"], country: "IN",
    taxIds: [{ type: "GSTIN", value: gstin("24", "AABCK5512M") }], domains: ["kutchclearing.example"], currency: "INR", terms: 7, channel: "whatsapp", language: "hi", createdDaysAgo: 800,
    contacts: [["Mahesh Thakkar", "Partner", "mahesh@kutchclearing.example", "+912838255123", "+919879012345", "whatsapp", "gu", true]],
    addresses: [["registered", "Office 14, Port User Building", "Mundra Port", "Mundra", "Gujarat", "370421", true]],
    figures: { active_shipments: 4, last_contact_at: fromNow(-50 * 60_000) },
    dependents: [dep("shipment", "Shipments", ["EXP-0415", "EXP-0418", "EXP-0421", "EXP-0425"])],
  },
  {
    key: "oceanic-line", legal: "Oceanic Meridian Container Line S.A.", display: "Oceanic Meridian Line", roles: ["shipping_line"], country: "CH",
    taxIds: [], domains: ["omcl.example"], currency: "USD", channel: "portal", language: "en", createdDaysAgo: 1000,
    contacts: [["Booking desk India", null, "bookings.in@omcl.example", "+41227001234", null, "email", "en", true]],
    addresses: [["registered", "Chemin de la Mousse 46", null, "Genève", null, "1225", true]],
    figures: { active_shipments: 3, shipments_in_transit: 2 },
  },
  {
    key: "lloyd-insure", legal: "Harbourside Marine Insurance plc", display: "Harbourside Marine", roles: ["insurer"], country: "GB",
    taxIds: [], domains: ["harbourside-marine.example"], currency: "USD", channel: "email", language: "en", createdDaysAgo: 500,
    contacts: [["Claims and certificates", null, "certs@harbourside-marine.example", "+442071234567", null, "email", "en", true]],
    addresses: [["registered", "1 Lime Street Passage", null, "London", null, "EC3M 7HA", true]],
  },
  {
    key: "pvoc-kenya", legal: "East Africa Conformity Inspection Services Ltd", display: "EACIS", roles: ["inspection_agency"], country: "KE",
    taxIds: [{ type: "PIN", value: "P052345678Y" }], domains: ["eacis.example"], currency: "USD", channel: "email", language: "en", createdDaysAgo: 90,
    contacts: [["Certificates desk", null, "coc@eacis.example", "+254207654321", null, "email", "en", true]],
    addresses: [["registered", "Upper Hill Road, Block C", null, "Nairobi", "Nairobi", "00100", true]],
  },
  {
    key: "dup-rhein", legal: "Rhein-Chemie Handels GmbH", roles: ["customer"], country: "DE",
    taxIds: [{ type: "EORI", value: "DE4471120098" }], domains: ["rhein-chemie.example"], currency: "EUR", channel: "email", language: "de", createdDaysAgo: 4,
    notes: "Created from an inbound email. Looks like a duplicate of Rhein Chemie Handels GmbH.",
    contacts: [["Katrin Weiss", "Logistics", "k.weiss@rhein-chemie.example", null, null, "email", "de", true]],
    addresses: [["shipping", "Industriestraße 88", null, "Ludwigshafen", "Rheinland-Pfalz", "67063", true]],
  },
];

/* ---------------- builders ---------------- */

const partyId = (key: string) => uid(`party:${key}`);
export const PARTY_IDS = Object.fromEntries(SPECS.map((s) => [s.key, partyId(s.key)])) as Record<string, string>;

/** A party as the mock stores it: registrations as written. The API assesses them on every read (`TaxIdRead`). */
export type StoredParty = Omit<Party, "tax_ids"> & { tax_ids: TaxId[] };

function buildParty(s: Spec): StoredParty {
  const created = fromNow(-s.createdDaysAgo * DAY);
  return {
    id: partyId(s.key),
    legal_name: s.legal,
    display_name: s.display ?? null,
    roles: s.roles,
    country: s.country,
    tax_ids: s.taxIds,
    email_domains: s.domains,
    website: s.website ?? null,
    default_currency: s.currency ?? null,
    default_incoterm: s.incoterm?.[0] ?? null,
    default_incoterm_place: s.incoterm?.[1] ?? null,
    payment_term_id: null,
    payment_terms_days: s.terms ?? null,
    credit_limit_amount: s.limit?.[0] ?? null,
    credit_limit_currency: s.limit?.[1] ?? null,
    preferred_channel: s.channel ?? null,
    language: s.language ?? null,
    notes: s.notes ?? null,
    is_active: !s.inactive,
    archived_at: s.archivedDaysAgo ? fromNow(-s.archivedDaysAgo * DAY) : null,
    version: 1 + (s.createdDaysAgo % 7),
    created_at: created,
    updated_at: fromNow(-Math.min(s.createdDaysAgo, 3 + (s.createdDaysAgo % 20)) * DAY),
  };
}

export type ContactRecord = Contact & { archived_at: string | null };
export type AddressRecord = Address & { archived_at: string | null };

function buildContacts(s: Spec): ContactRecord[] {
  return s.contacts.map(([name, title, email, phone, whatsapp, channel, language, primary], i) => ({
    id: uid(`contact:${s.key}:${i}`),
    party_id: partyId(s.key),
    name,
    title,
    email,
    phone,
    whatsapp,
    preferred_channel: channel,
    language,
    is_primary: !!primary,
    notes: null,
    archived_at: null,
  }));
}

function buildAddresses(s: Spec): AddressRecord[] {
  return s.addresses.map(([kind, line1, line2, city, region, postal, isDefault, country], i) => ({
    id: uid(`address:${s.key}:${i}`),
    party_id: partyId(s.key),
    kind,
    line1,
    line2,
    city,
    region,
    postal_code: postal,
    country: country ?? s.country,
    is_default: !!isDefault,
    archived_at: null,
  }));
}

/* ---------------- bank accounts ---------------- */

/** Stored record: full identifiers plus who created it. Reads mask and compute `payable` (mock state). */
export type BankRecord = Omit<PartyBankAccount, "account_last4" | "masked" | "recently_changed" | "payable"> & { created_by: string };

interface BankSpec {
  party: string;
  label: string;
  currency: string;
  country: string;
  holder: string;
  bank: string;
  bankAddress?: string;
  iban?: string;
  account?: string;
  swift?: string;
  routing?: [type: string, code: string];
  intermediary?: [bank: string, swift: string];
  isDefault?: boolean;
  createdBy: string;
  changedBy?: string;
  changedHoursAgo: number;
  verified?: { by: string; hoursAgo: number; method: PartyBankAccount["verification_method"]; note: string };
  archivedDaysAgo?: number;
}

const BANKS: BankSpec[] = [
  {
    party: "rhein-chemie", label: "EUR refunds", currency: "EUR", country: "DE", holder: "Rhein Chemie Handels GmbH", bank: "Hanse Handelsbank AG", bankAddress: "Ballindamm 7, 20095 Hamburg",
    iban: iban("DE", "200400600123456700"), swift: "HHBKDEHHXXX", isDefault: true, createdBy: MEMBERS.finance.userId, changedHoursAgo: 24 * 300,
    verified: { by: MEMBERS.owner.userId, hoursAgo: 24 * 299, method: "call_back", note: "Called Mehmet Yilmaz (AP) on +49 40 30901100 from their website; confirmed IBAN." },
  },
  {
    party: "gujarat-dyes", label: "INR current account", currency: "INR", country: "IN", holder: "Gujarat Dyestuff Industries Private Limited", bank: "Sabarmati Co-operative Bank", bankAddress: "Ashram Road, Ahmedabad 380009",
    account: "50200012345678", routing: ["IFSC", "SBCB0001234"], swift: "SBCBINBBXXX", isDefault: true, createdBy: MEMBERS.purchasing.userId, changedHoursAgo: 24 * 400,
    verified: { by: MEMBERS.finance.userId, hoursAgo: 24 * 399, method: "bank_letter", note: "Cancelled cheque and bank letter on file; matched with GST certificate name." },
  },
  {
    party: "gujarat-dyes", label: "New INR account (changed)", currency: "INR", country: "IN", holder: "Gujarat Dyestuff Industries Pvt Ltd", bank: "Narmada Commercial Bank", bankAddress: "CG Road, Ahmedabad 380006",
    account: "91802004567812", routing: ["IFSC", "NCBK0000456"], createdBy: MEMBERS.purchasing.userId, changedHoursAgo: 20,
  },
  {
    party: "pune-castings", label: "INR collections", currency: "INR", country: "IN", holder: "Deccan Precision Castings LLP", bank: "Sahyadri Bank", account: "001234567890", routing: ["IFSC", "SHYB0000418"],
    isDefault: true, createdBy: MEMBERS.owner.userId, changedHoursAgo: 30,
  },
  {
    party: "ningbo", label: "USD export proceeds", currency: "USD", country: "CN", holder: "Ningbo Haishu Packaging Co., Ltd.", bank: "Yongjiang Commercial Bank", bankAddress: "Zhongshan East Road, Ningbo",
    account: "3901234500012345", swift: "YJCBCNSHNBO", intermediary: ["Pacific Clearing Bank, New York", "PCBKUS33XXX"], isDefault: true, createdBy: MEMBERS.purchasing.userId, changedHoursAgo: 24 * 60,
    verified: { by: MEMBERS.finance.userId, hoursAgo: 24 * 59, method: "video_call", note: "Video call with Chen Wei and their finance head; account letter shown on screen." },
  },
  {
    party: "izmir", label: "EUR account", currency: "EUR", country: "TR", holder: "Ege Tekstil Boya Sanayi A.S.", bank: "Kordon Yatirim Bankasi", iban: iban("TR", "0006100519786457841326"), swift: "KYBKTRISXXX",
    isDefault: true, createdBy: MEMBERS.purchasing.userId, changedBy: MEMBERS.purchasing.userId, changedHoursAgo: 30,
    verified: { by: MEMBERS.finance.userId, hoursAgo: 6, method: "call_back", note: "Called Elif Demir on the number in our 2025 contract, not the one in the email." },
  },
  {
    party: "krakow", label: "EUR account", currency: "EUR", country: "PL", holder: "Polchem Surowce Sp. z o.o.", bank: "Wiślany Bank Spółdzielczy", iban: iban("PL", "109010140000071219812874"), swift: "WBSPPLPPXXX",
    isDefault: true, createdBy: MEMBERS.purchasing.userId, changedHoursAgo: 24 * 40,
  },
  {
    party: "elbe-forwarding", label: "EUR freight payments", currency: "EUR", country: "DE", holder: "Elbe Logistics & Forwarding GmbH", bank: "Alster Volksbank eG", iban: iban("DE", "200905000987654321"), swift: "ALVBDEHHXXX",
    isDefault: true, createdBy: MEMBERS.finance.userId, changedHoursAgo: 24 * 500,
    verified: { by: MEMBERS.owner.userId, hoursAgo: 24 * 499, method: "in_person", note: "Confirmed at their Hamburg office visit, signed bank confirmation." },
  },
  {
    party: "elbe-forwarding", label: "Old EUR account", currency: "EUR", country: "DE", holder: "Elbe Logistics & Forwarding GmbH", bank: "Hanse Handelsbank AG", iban: iban("DE", "200400600765432100"), swift: "HHBKDEHHXXX",
    createdBy: MEMBERS.finance.userId, changedHoursAgo: 24 * 900, archivedDaysAgo: 200,
    verified: { by: MEMBERS.owner.userId, hoursAgo: 24 * 899, method: "call_back", note: "Verified at onboarding." },
  },
  {
    party: "gulf-cargo", label: "USD account", currency: "USD", country: "AE", holder: "Gulf Bridge Cargo Services FZE", bank: "Creek National Bank", iban: iban("AE", "0330000012345678901"), swift: "CRNBAEADXXX",
    isDefault: true, createdBy: MEMBERS.ops.userId, changedHoursAgo: 24 * 100,
    verified: { by: MEMBERS.finance.userId, hoursAgo: 24 * 99, method: "call_back", note: "Called Imran Qureshi on the JAFZA landline." },
  },
  {
    party: "savannah", label: "USD refunds", currency: "USD", country: "US", holder: "Savannah Auto Parts Inc.", bank: "Low Country Bank & Trust", account: "004512398765", routing: ["ABA", "061000227"], swift: "LCBTUS44XXX",
    isDefault: true, createdBy: MEMBERS.finance.userId, changedHoursAgo: 24 * 150,
    verified: { by: MEMBERS.owner.userId, hoursAgo: 24 * 149, method: "call_back", note: "Called Dana Whitfield on the main switchboard." },
  },
  {
    party: "mundra-cha", label: "INR account", currency: "INR", country: "IN", holder: "Kutch Customs Clearing Agency Pvt Ltd", bank: "Kutch Mercantile Bank", account: "11223344556677", routing: ["IFSC", "KMBK0000221"],
    isDefault: true, createdBy: MEMBERS.ops.userId, changedHoursAgo: 24 * 220,
    verified: { by: MEMBERS.finance.userId, hoursAgo: 24 * 219, method: "bank_letter", note: "Bank letter on letterhead, matched GSTIN name." },
  },
];

function buildBank(b: BankSpec, i: number): BankRecord {
  const changedAt = fromNow(-b.changedHoursAgo * HOUR);
  return {
    id: uid(`bank:${b.party}:${i}`),
    party_id: partyId(b.party),
    label: b.label,
    currency: b.currency,
    country: b.country,
    account_holder: b.holder,
    bank_name: b.bank,
    bank_address: b.bankAddress ?? null,
    account_number: b.account ?? null,
    iban: b.iban ?? null,
    swift_bic: b.swift ?? null,
    routing_code: b.routing?.[1] ?? null,
    routing_type: b.routing?.[0] ?? null,
    intermediary_bank: b.intermediary?.[0] ?? null,
    intermediary_swift: b.intermediary?.[1] ?? null,
    is_default: !!b.isDefault && !b.archivedDaysAgo,
    archived_at: b.archivedDaysAgo ? fromNow(-b.archivedDaysAgo * DAY) : null,
    version: b.verified ? 2 : 1,
    created_at: fromNow(-(b.changedHoursAgo + 1) * HOUR),
    updated_at: b.verified ? fromNow(-b.verified.hoursAgo * HOUR) : changedAt,
    verification_status: b.verified ? "verified" : "unverified",
    verified_by: b.verified?.by ?? null,
    verified_at: b.verified ? fromNow(-b.verified.hoursAgo * HOUR) : null,
    verification_method: b.verified?.method ?? null,
    verification_note: b.verified?.note ?? null,
    details_changed_by: b.changedBy ?? b.createdBy,
    details_changed_at: changedAt,
    created_by: b.createdBy,
  };
}

/* ---------------- document requirements ---------------- */

interface RuleSpec {
  party: string;
  code: string;
  name?: string;
  level?: RequirementLevel;
  stage?: RequirementStage;
  provider?: RuleProvider;
  lead?: number;
  originals?: number;
  copies?: number;
  legalisation?: Legalisation;
  wording?: string;
  labelling?: string;
  notes?: string;
  conditions?: RuleConditions;
  archivedDaysAgo?: number;
}

const RULES: RuleSpec[] = [
  { party: "rhein-chemie", code: "CI", originals: 1, copies: 2, wording: "Show the UN number and packing group on every dangerous-goods line.", notes: "One combined PDF for the whole document set." },
  { party: "rhein-chemie", code: "DGD", provider: "seller", stage: "booking", lead: 3, conditions: { product_flags_any: ["dangerous_goods"] } , level: "conditional" },
  { party: "rhein-chemie", code: "SDS", copies: 1, wording: "German-language SDS (REACH Annex II format)." },
  { party: "rhein-chemie", code: "INS", originals: 2, wording: "Insured for CIF value + 10%, Institute Cargo Clauses (A).", conditions: { incoterms: ["CIF", "CIP"] }, level: "conditional" },
  { party: "veldhuis", code: "COA", originals: 1, wording: "Per batch, signed by the QA head, with retest date." },
  { party: "veldhuis", code: "API_WC", stage: "docs", lead: 10, provider: "authority", notes: "Written confirmation from the exporting country's regulator, per API." },
  { party: "veldhuis", code: "GMP_CERT", copies: 1, archivedDaysAgo: 60 },
  { party: "busan-textile", code: "COO_PREF", originals: 1, copies: 1, provider: "authority", lead: 2, notes: "Preferential origin under the bilateral trade agreement.", conditions: { preference_claimed: true }, level: "conditional" },
  { party: "al-noor", code: "HEALTH", originals: 1, legalisation: "embassy", lead: 7, provider: "authority" },
  { party: "al-noor", code: "COO", originals: 1, copies: 2, legalisation: "chamber_of_commerce", lead: 3 },
  { party: "al-noor", code: "CI", originals: 3, legalisation: "chamber_of_commerce", wording: "Invoice in English and Arabic; country of origin stated on the face." },
  { party: "al-noor", code: "HALAL", originals: 1, provider: "authority", lead: 5, conditions: { product_categories: ["food"] }, level: "conditional" },
  { party: "savannah", code: "ISF", stage: "booking", provider: "buyer", lead: 3, notes: "ISF data to their broker 72 h before loading." },
  { party: "savannah", code: "PL", labelling: "Part number and revision letter on every carton." },
  { party: "nairobi", code: "INSP", name: "Certificate of conformity (PVoC)", provider: "inspection_agency", stage: "customs", lead: 5, originals: 1 },
  { party: "nairobi", code: "PHYTO", provider: "authority", originals: 1, conditions: { product_flags_any: ["plant_origin"] }, level: "conditional" },
  { party: "sao-paulo", code: "CI", originals: 3, wording: "Invoice in Portuguese, with NCM codes and net/gross weight per line.", legalisation: "none" },
  { party: "hanoi", code: "COO_PREF", provider: "authority", originals: 1, notes: "Regional trade agreement origin form.", lead: 2 },
  { party: "osaka", code: "PL", labelling: "Japanese labelling per carton; lot number and manufacturing date." },
  { party: "manchester", code: "EXPORT_DECL", provider: "forwarder", stage: "customs", copies: 1 },
];

function buildRule(r: RuleSpec, i: number): DocumentRequirement {
  const created = fromNow(-(40 + i * 3) * DAY);
  return {
    id: uid(`rule:${r.party}:${r.code}:${i}`),
    party_id: partyId(r.party),
    document_type_code: r.code,
    document_type_name: r.name ?? "",
    name: r.name ?? null,
    level: r.level ?? "mandatory",
    needed_by_stage: r.stage ?? "docs",
    provider: r.provider ?? "seller",
    lead_time_days: r.lead ?? null,
    originals: r.originals ?? null,
    copies: r.copies ?? null,
    legalisation: r.legalisation ?? null,
    wording: r.wording ?? null,
    labelling: r.labelling ?? null,
    notes: r.notes ?? null,
    conditions: (r.conditions ?? {}) as Record<string, unknown>,
    is_active: !r.archivedDaysAgo,
    archived_at: r.archivedDaysAgo ? fromNow(-r.archivedDaysAgo * DAY) : null,
    version: 1 + (i % 3),
    created_at: created,
    updated_at: fromNow(-(10 + i) * DAY),
  };
}

/* ---------------- learned facts ---------------- */

interface FactSpec {
  party: string;
  text: string;
  kind?: MemoryKind;
  status: MemoryStatus;
  confidence: string;
  source?: MemorySource;
  evidence: { label: string; ref?: string; subject_type?: string }[];
  daysAgo: number;
  needsReview?: boolean;
  /** Confirming it adds this document rule (the fact's structured payload). */
  rule?: { document_type_code: string; wording?: string; notes?: string };
}

const FACTS: FactSpec[] = [
  { party: "rhein-chemie", text: "Wants all documents as one combined PDF.", kind: "preference", status: "confirmed", confidence: "0.97", evidence: [{ label: "Buyer email", ref: "Re: EXP-0352 documents", subject_type: "message_thread" }], daysAgo: 20 },
  { party: "rhein-chemie", text: "Their customs broker, Elbe Logistics & Forwarding, goes as notify party on every bill of lading.", status: "proposed", confidence: "0.91", source: "learning", evidence: [{ label: "Your correction", ref: "EXP-0352", subject_type: "shipment" }, { label: "Your correction", ref: "EXP-0371", subject_type: "shipment" }, { label: "Your correction", ref: "EXP-0384", subject_type: "shipment" }], daysAgo: 2, rule: { document_type_code: "BL_DRAFT", notes: "Notify party: Elbe Logistics & Forwarding GmbH." } },
  { party: "rhein-chemie", text: "Usually pays 4 days after the due date.", status: "proposed", confidence: "0.88", source: "learning", evidence: [{ label: "11 matched receipts since March" }], daysAgo: 5 },
  { party: "rhein-chemie", text: "Katrin Weiss answers faster on WhatsApp than on email.", kind: "preference", status: "confirmed", confidence: "0.93", evidence: [{ label: "Reply times on 14 threads" }], daysAgo: 40 },
  { party: "rhein-chemie", text: "Prefers invoices in German.", kind: "preference", status: "rejected", confidence: "0.62", evidence: [{ label: "One German email", ref: "Rechnung SO-0201", subject_type: "message_thread" }], daysAgo: 70 },
  { party: "veldhuis", text: "QA must approve the CoA before you ship.", kind: "procedure", status: "confirmed", confidence: "0.95", evidence: [{ label: "Email thread", ref: "CoA approval", subject_type: "message_thread" }], daysAgo: 60 },
  { party: "veldhuis", text: "Asks for the retest period on every quotation.", kind: "preference", status: "proposed", confidence: "0.90", evidence: [{ label: "4 of 4 enquiries", ref: "ENQ-0061", subject_type: "requirement" }], daysAgo: 3, needsReview: true },
  { party: "busan-textile", text: "Their customs broker goes as notify party on every bill of lading.", status: "confirmed", confidence: "0.96", evidence: [{ label: "3 corrections", ref: "EXP-0377", subject_type: "shipment" }], daysAgo: 90 },
  { party: "al-noor", text: "Sends requirements as WhatsApp voice notes, in Arabic.", kind: "preference", status: "proposed", confidence: "0.89", source: "purser", evidence: [{ label: "6 voice notes transcribed" }], daysAgo: 1 },
  { party: "al-noor", text: "Needs a halal certificate for every food shipment.", status: "proposed", confidence: "0.84", evidence: [{ label: "Buyer WhatsApp", ref: "ENQ-0081", subject_type: "requirement" }], daysAgo: 1, rule: { document_type_code: "HALAL" } },
  { party: "savannah", text: "Sends drawings as PDF with the revision letter in the file name.", status: "confirmed", confidence: "0.94", source: "learning", evidence: [{ label: "5 drawings read" }], daysAgo: 30 },
  { party: "gujarat-dyes", text: "Dispatches only after 30% advance is received.", kind: "procedure", status: "proposed", confidence: "0.86", evidence: [{ label: "3 purchase orders", ref: "PO-0117", subject_type: "purchase_order" }], daysAgo: 4 },
  { party: "gujarat-dyes", text: "Bank account changed to Narmada Commercial Bank.", status: "proposed", confidence: "0.71", source: "learning", evidence: [{ label: "Supplier email with a new account letter", ref: "Updated bank details", subject_type: "message_thread" }], daysAgo: 1, needsReview: true },
  { party: "nairobi", text: "Pays by bank transfer in two instalments.", status: "expired", confidence: "0.66", evidence: [{ label: "2 receipts" }], daysAgo: 120 },
];

function buildFact(f: FactSpec, i: number): LearnedFact {
  const created = fromNow(-f.daysAgo * DAY);
  const decided = f.status === "confirmed" || f.status === "rejected" ? fromNow(-(f.daysAgo - 0.5) * DAY) : null;
  return {
    id: uid(`fact:${f.party}:${i}`),
    scope: "party",
    scope_id: partyId(f.party),
    scope_key: null,
    kind: f.kind ?? "fact",
    text: f.text,
    structured: f.rule ? { kind: "document_requirement", ...f.rule } : {},
    status: f.status,
    source: f.source ?? "learning",
    provenance: f.evidence.map((e) => ({ ...e, at: created })),
    confidence: f.confidence,
    valid_from: created,
    valid_to: f.status === "proposed" ? fromNow((14 - f.daysAgo) * DAY) : null,
    approval_id: null,
    confirmed_at: f.status === "confirmed" ? decided : null,
    decided_at: decided,
    decision_note: f.status === "rejected" ? "Only one email was in German; keep English." : null,
    needs_review: !!f.needsReview,
    conflicts_with_ids: [],
    merged_into_id: null,
    version: f.status === "proposed" ? 1 : 2,
    created_at: created,
    updated_at: decided ?? created,
  };
}

/* ---------------- P1: screenings and credit limits ---------------- */

function buildScreenings(): PartyScreening[] {
  const s = (party: string, i: number, daysAgo: number, result: PartyScreening["result"], lists: string[], note: string | null, by: MockMember): PartyScreening => ({
    id: uid(`screening:${party}:${i}`),
    party_id: partyId(party),
    lists,
    screened_at: fromNow(-daysAgo * DAY),
    result,
    note,
    reference: `SCR-${String(1000 + i)}`,
    reviewer_id: by.userId,
    reviewer_name: by.name,
    created_at: fromNow(-daysAgo * DAY),
  });
  const all = ["UN Security Council consolidated", "OFAC SDN", "EU consolidated financial sanctions", "UK OFSI consolidated"];
  return [
    s("rhein-chemie", 1, 30, "clear", all, null, MEMBERS.finance),
    s("al-noor", 2, 200, "clear", all, null, MEMBERS.finance),
    s("al-noor", 3, 10, "potential_match", all, "Name similar to a listed entity in another emirate; different trade licence number. Asked for the licence copy.", MEMBERS.finance),
    s("ningbo", 4, 50, "clear", [...all, "US BIS Entity List"], null, MEMBERS.owner),
    s("gulf-cargo", 5, 120, "clear", all, null, MEMBERS.finance),
  ];
}

function buildCreditLimits(): PartyCreditLimit[] {
  const day = (d: number) => fromNow(d * DAY).slice(0, 10);
  const l = (party: string, i: number, amount: string, currency: string, source: PartyCreditLimit["source"], insurer: string | null, from: number, to: number | null, conditions: string | null = null): PartyCreditLimit => {
    const valid_from = day(from);
    const valid_to = to === null ? null : day(to);
    const t = fromNow(0).slice(0, 10);
    return {
      id: uid(`credit:${party}:${i}`),
      party_id: partyId(party),
      amount,
      currency,
      source,
      source_label: source === "internal" ? "Set by us" : "Credit insurer",
      insurer_name: insurer,
      policy_reference: insurer ? `POL-${2026}-${String(400 + i)}` : null,
      valid_from,
      valid_to,
      conditions,
      state: valid_from > t ? "upcoming" : valid_to && valid_to < t ? "expired" : "active",
      archived_at: null,
      version: 1,
      created_at: fromNow(from * DAY),
      updated_at: fromNow(from * DAY),
    };
  };
  return [
    l("rhein-chemie", 1, "500000.00", "EUR", "internal", null, -500, -200),
    l("rhein-chemie", 2, "750000.00", "EUR", "credit_insurer", "Continental Trade Credit Insurance", -200, 165, "Cover 90% of the invoice value; report overdues within 60 days."),
    l("savannah", 3, "250000.00", "USD", "credit_insurer", "National export credit agency", -100, 265),
    l("busan-textile", 4, "300000.00", "USD", "internal", null, -300, null),
    l("nairobi", 5, "80000.00", "USD", "internal", null, -60, 300, "Advance of 30% on orders above USD 40,000."),
    l("manchester", 6, "120000.00", "GBP", "internal", null, -30, null),
    l("osaka", 7, "30000000", "JPY", "credit_insurer", "Kansai regional bank guarantee", -90, 30),
  ];
}

/* ---------------- the seed ---------------- */

export interface PartiesSeed {
  parties: StoredParty[];
  contacts: ContactRecord[];
  addresses: AddressRecord[];
  bankAccounts: BankRecord[];
  rules: DocumentRequirement[];
  facts: LearnedFact[];
  screenings: PartyScreening[];
  creditLimits: PartyCreditLimit[];
  figures: Record<string, Figures>;
  dependents: Record<string, Dependent[]>;
}

const EMPTY_FIGURES: Figures = {
  open_quotations: 0,
  open_sales_orders: 0,
  open_sales_order_value: [],
  open_purchase_orders: 0,
  active_shipments: 0,
  shipments_in_transit: 0,
  receivables: [],
  open_invoices: 0,
  overdue_invoices: 0,
  last_contact_at: null,
};

/** A fresh copy of the whole seed (times computed from now). */
export function partiesSeed(): PartiesSeed {
  const facts = FACTS.map(buildFact);
  // The halal fact repeats a rule Al Noor already has: shown as a conflict to review.
  const halal = facts.find((f) => f.text.startsWith("Needs a halal"));
  const halalRule = RULES.findIndex((r) => r.party === "al-noor" && r.code === "HALAL");
  if (halal && halalRule >= 0) halal.conflicts_with_ids = [uid(`rule:al-noor:HALAL:${halalRule}`)];
  return {
    parties: SPECS.map(buildParty),
    contacts: SPECS.flatMap(buildContacts),
    addresses: SPECS.flatMap(buildAddresses),
    bankAccounts: BANKS.map(buildBank),
    rules: RULES.map(buildRule),
    facts,
    screenings: buildScreenings(),
    creditLimits: buildCreditLimits(),
    figures: Object.fromEntries(SPECS.map((s) => [partyId(s.key), { ...EMPTY_FIGURES, ...s.figures }])),
    dependents: Object.fromEntries(SPECS.map((s) => [partyId(s.key), s.dependents ?? []])),
  };
}

export { EMPTY_FIGURES };
