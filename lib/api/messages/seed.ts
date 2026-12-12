// Synthetic demo data only (CLAUDE.md rule 5). Times are relative to now. Buyers, suppliers and forwarders in
// many countries; the demo company is Demo Exports (India pack), but nothing here assumes India.
import { DAY, HOUR, MIN, fromNow } from "@/lib/api/core/mock";
import { MOCK_MEMBERS, uid } from "@/lib/api/operations/mock-kit";
import type { CommunicationEntry, Interaction, MessageTemplate, OutboundMessage } from "./types";
import type { MergeValues } from "./logic";
import type { SubjectType } from "@/lib/api/core";

/* ------------------------------------------------------------------ parties and contacts (master data) */

export interface SeedContact {
  id: string;
  name: string;
  role: string | null;
  email: string | null;
  whatsapp: string | null;
  /** We've sent to them before (otherwise a send needs `confirm_first_contact`). */
  written_before: boolean;
  /** Their last WhatsApp to us, ms from now (negative = past); null = never. */
  last_whatsapp_ms: number | null;
}

export interface SeedParty {
  id: string;
  name: string;
  country: string;
  active: boolean;
  contacts: SeedContact[];
}

let c = 0;
const contact = (name: string, role: string | null, email: string | null, whatsapp: string | null, written_before = true, last_whatsapp_ms: number | null = null): SeedContact => ({
  id: uid("cnt", ++c),
  name,
  role,
  email,
  whatsapp,
  written_before,
  last_whatsapp_ms,
});

export const PARTY = {
  rhein: uid("pty", 1),
  savannah: uid("pty", 2),
  hanseatic: uid("pty", 3),
  busan: uid("pty", 4),
  alSafa: uid("pty", 5),
  porto: uid("pty", 6),
  antwerp: uid("pty", 7),
  nairobi: uid("pty", 8),
  saigon: uid("pty", 9),
  monterrey: uid("pty", 10),
  osaka: uid("pty", 11),
  anand: uid("pty", 12),
  bluewave: uid("pty", 13),
  dormant: uid("pty", 14),
} as const;

export function partiesSeed(): SeedParty[] {
  c = 0;
  return [
    { id: PARTY.rhein, name: "Demo Chemie Handel GmbH", country: "DE", active: true, contacts: [contact("Jonas Becker", "Purchasing", "j.becker@rheinchemie.example", null), contact("Anja Krüger", "Accounts payable", "ap@rheinchemie.example", null, false)] },
    { id: PARTY.savannah, name: "Demo Auto Parts LLC", country: "US", active: true, contacts: [contact("Marcus Hill", "Procurement lead", "marcus.hill@savannahauto.example", "+19125550142", true, -30 * HOUR)] },
    { id: PARTY.hanseatic, name: "Demo Hanseatic Pharma Trading", country: "NL", active: true, contacts: [contact("Sanne de Vries", "QA manager", "s.devries@hanseaticpharma.example", null)] },
    { id: PARTY.busan, name: "Demo Textile Co.", country: "KR", active: true, contacts: [contact("Kim Ji-ho", "Import manager", "jiho.kim@busantextile.example", "+821055501234", true, -50 * HOUR)] },
    { id: PARTY.alSafa, name: "Demo Al Safa Foodstuff", country: "AE", active: true, contacts: [contact("Omar Haddad", "Owner", "omar@alsafa.example", "+971501234567", true, -3 * HOUR)] },
    { id: PARTY.porto, name: "Demo Porto Santos Bombas Ltda", country: "BR", active: true, contacts: [contact("Beatriz Costa", "Compras", "beatriz.costa@portosantosbombas.example", "+5513955501234", true, -2 * DAY), contact("Rafael Lima", "Financeiro", "financeiro@portosantosbombas.example", null)] },
    { id: PARTY.antwerp, name: "Antwerp Polymers NV", country: "BE", active: true, contacts: [contact("Pieter Janssens", "Logistics", "logistics@antwerppolymers.example", null)] },
    { id: PARTY.nairobi, name: "Demo Nairobi Agro Imports Ltd", country: "KE", active: true, contacts: [contact("Wanjiku Mwangi", "Director", "wanjiku@nairobiagro.example", "+254712555019", false, -5 * HOUR)] },
    { id: PARTY.saigon, name: "Saigon Freight Logistics", country: "VN", active: true, contacts: [contact("Nguyễn Thu Hà", "Export coordinator", "ha.nguyen@saigonfreight.example", "+84905550188", true, -1 * HOUR)] },
    { id: PARTY.monterrey, name: "Distribuidora Monterrey SA de CV", country: "MX", active: true, contacts: [contact("Lucía Garza", "Compras", "lucia.garza@dmonterrey.example", null)] },
    { id: PARTY.osaka, name: "Osaka Fine Foods KK", country: "JP", active: true, contacts: [contact("Tanaka Hiroshi", "Buyer", "h.tanaka@osakafinefoods.example", null, false)] },
    { id: PARTY.anand, name: "Demo Anand Organics Pvt Ltd", country: "IN", active: true, contacts: [contact("Rakesh Anand", "Sales", "rakesh@anandorganics.example", "+919825550111", true, -20 * HOUR)] },
    { id: PARTY.bluewave, name: "BlueWave Forwarding", country: "AE", active: true, contacts: [contact("Ravi Menon", "Ops", "ops@bluewave.example", "+971559876543", true, -40 * MIN)] },
    { id: PARTY.dormant, name: "Lagos Packaging Supplies", country: "NG", active: false, contacts: [contact("Chidi Okeke", "Sales", "chidi@lagospack.example", null)] },
  ];
}

/* ------------------------------------------------------------------ records the composer sends from (merge values) */

export interface SeedSubject {
  type: SubjectType;
  id: string;
  label: string;
  party_id: string | null;
  /** Merge values for the groups this record fills (missing fields are left out). */
  values: MergeValues;
}

export const SUBJECT = {
  exp0418: uid("shp", 418),
  exp0421: uid("shp", 421),
  exp0402: uid("shp", 402),
  exp0397: uid("shp", 397),
  so0231: uid("so", 231),
  qt0114: uid("quo", 114),
  inv0362: uid("inv", 362),
} as const;

export function subjectsSeed(): SeedSubject[] {
  return [
    {
      type: "shipment",
      id: SUBJECT.exp0418,
      label: "EXP-0418",
      party_id: PARTY.rhein,
      values: {
        shipment: { ref: "EXP-0418", customer: "Demo Chemie Handel GmbH", incoterm: "CIF", incoterm_place: "Hamburg", pol: "Nhava Sheva (INNSA)", pod: "Hamburg (DEHAM)", booking_number: "HLCUBO2611842", vessel: "Hamburg Express", voyage: "047W", etd: "2026-12-12", eta: "2027-01-04", containers: "4 × 20′ DG" },
        party: { name: "Demo Chemie Handel GmbH", country: "Germany" },
        sales_order: { ref: "SO-26-0231", pi_number: "PI-26-0231", customer_po: "4500-2231", currency: "EUR", total: "184,320.00" },
      },
    },
    {
      type: "shipment",
      id: SUBJECT.exp0421,
      label: "EXP-0421",
      party_id: PARTY.savannah,
      values: {
        shipment: { ref: "EXP-0421", customer: "Demo Auto Parts LLC", incoterm: "FOB", incoterm_place: "Mundra", pol: "Mundra (INMUN)", pod: "Savannah (USSAV)" },
        party: { name: "Demo Auto Parts LLC", country: "United States" },
      },
    },
    {
      type: "shipment",
      id: SUBJECT.exp0402,
      label: "EXP-0402",
      party_id: PARTY.alSafa,
      values: {
        shipment: { ref: "EXP-0402", customer: "Demo Al Safa Foodstuff", incoterm: "CFR", incoterm_place: "Jebel Ali", pol: "Mundra (INMUN)", pod: "Jebel Ali (AEJEA)", vessel: "MSC Aurora", voyage: "612E", etd: "2026-11-24", eta: "2026-12-06", containers: "1 × 40′ HC", bl_number: "MEDUJA412337" },
        party: { name: "Demo Al Safa Foodstuff", country: "United Arab Emirates" },
      },
    },
    {
      type: "shipment",
      id: SUBJECT.exp0397,
      label: "EXP-0397",
      party_id: PARTY.porto,
      values: {
        shipment: { ref: "EXP-0397", customer: "Demo Porto Santos Bombas Ltda", incoterm: "CIF", incoterm_place: "Santos", pol: "Nhava Sheva (INNSA)", pod: "Santos (BRSSZ)", vessel: "Maersk Kalmar", voyage: "248S", etd: "2026-11-20", eta: "2026-12-28", containers: "2 × 40′" },
        party: { name: "Demo Porto Santos Bombas Ltda", country: "Brazil" },
        letter_of_credit: { number: "LC-BR-77120", currency: "USD", amount: "212,000.00", expiry_date: "2027-01-31", latest_shipment_date: "2026-11-30" },
      },
    },
    { type: "sales_order", id: SUBJECT.so0231, label: "SO-26-0231", party_id: PARTY.rhein, values: { sales_order: { ref: "SO-26-0231", pi_number: "PI-26-0231", customer_po: "4500-2231", currency: "EUR", total: "184,320.00" }, party: { name: "Demo Chemie Handel GmbH", country: "Germany" } } },
    { type: "quotation", id: SUBJECT.qt0114, label: "QT-26-114", party_id: PARTY.nairobi, values: { quotation: { ref: "QT-26-114", currency: "USD", total: "48,600.00", valid_until: "2026-12-20" }, party: { name: "Demo Nairobi Agro Imports Ltd", country: "Kenya" } } },
    { type: "invoice", id: SUBJECT.inv0362, label: "INV-26-0362", party_id: PARTY.savannah, values: { invoice: { ref: "INV-26-0362", currency: "USD", total: "64,200.00", outstanding: "21,400.00", due_date: "2026-11-28" }, party: { name: "Demo Auto Parts LLC", country: "United States" } } },
  ];
}

/** company / sender / today, filled for every record. */
export function baseValues(senderName: string, senderEmail: string): MergeValues {
  return {
    company: { name: "Demo Exports", country: "India" },
    sender: { name: senderName, email: senderEmail },
    today: new Date().toISOString().slice(0, 10),
  };
}

/* ------------------------------------------------------------------ documents on records (attachments) */

export interface SeedDocument {
  id: string;
  subject_id: string;
  name: string;
  filename: string;
  document_type_code: string;
  mime_type: string;
  size_bytes: number;
  archived: boolean;
  is_current: boolean;
  /** A generated document's row (issued, flagged out of date): what the send-time rule reads (#551). Uploads have none. */
  generated?: { status: string; out_of_date: boolean };
  /** A merged document-set file: the documents merged into it. */
  set_item_ids?: string[];
}

export function documentsSeed(): SeedDocument[] {
  const d = (n: number, subject_id: string, name: string, filename: string, code: string, mime: string, size: number, archived = false, is_current = true): SeedDocument => ({
    id: uid("doc", n),
    subject_id,
    name,
    filename,
    document_type_code: code,
    mime_type: mime,
    size_bytes: size,
    archived,
    is_current,
  });
  const pdf = "application/pdf";
  return [
    d(1, SUBJECT.exp0418, "Commercial invoice", "CI-26-0418.pdf", "commercial_invoice", pdf, 182_000),
    d(2, SUBJECT.exp0418, "Packing list", "PL-26-0418.pdf", "packing_list", pdf, 96_000),
    d(3, SUBJECT.exp0418, "DG declaration (v1)", "DGD-0418-v1.pdf", "dg_declaration", pdf, 240_000, false, false),
    d(4, SUBJECT.exp0418, "DG declaration", "DGD-0418-v2.pdf", "dg_declaration", pdf, 251_000),
    d(5, SUBJECT.exp0402, "Bill of lading", "MEDUJA412337.pdf", "bill_of_lading", pdf, 310_000),
    d(6, SUBJECT.exp0402, "Phytosanitary certificate", "phyto-0402.jpg", "phytosanitary_certificate", "image/jpeg", 6_200_000),
    d(7, SUBJECT.exp0397, "Stowage photos", "stowage-0397.zip", "photos", "application/zip", 14_000_000),
    d(8, SUBJECT.exp0397, "Certificate of origin", "CoO-0397.pdf", "certificate_of_origin", pdf, 120_000),
    d(9, SUBJECT.exp0397, "Old proforma", "PI-0397-draft.pdf", "proforma_invoice", pdf, 80_000, true),
    d(10, SUBJECT.qt0114, "Quotation", "QT-26-114.pdf", "quotation", pdf, 140_000),
    d(11, SUBJECT.inv0362, "Invoice", "INV-26-0362.pdf", "commercial_invoice", pdf, 150_000),
  ];
}

/* ------------------------------------------------------------------ message templates (MSG-02) */

export function templatesSeed(): MessageTemplate[] {
  const t = (
    n: number,
    name: string,
    purpose: MessageTemplate["purpose"],
    purpose_label: string,
    channel: MessageTemplate["channel"],
    locale: string,
    subject_type: MessageTemplate["subject_type"],
    subject_template: string | null,
    body_template: string,
    extra: Partial<MessageTemplate> = {},
  ): MessageTemplate => ({
    id: uid("mtp", n),
    name,
    purpose,
    purpose_label,
    channel,
    locale,
    subject_type,
    description: null,
    subject_template,
    body_template,
    whatsapp_template_name: null,
    whatsapp_language: null,
    whatsapp_parameters: [],
    archived_at: null,
    created_at: fromNow(-60 * DAY + n * HOUR),
    updated_at: fromNow(-10 * DAY + n * HOUR),
    version: 1,
    ...extra,
  });
  return [
    t(1, "Quotation cover", "quote_cover", "Quotation cover", "email", "en", "quotation", "Quotation {{ quotation.ref }} from {{ company.name }}", "Dear {{ contact.name }},\n\nPlease find attached our quotation {{ quotation.ref }} for {{ quotation.currency }} {{ quotation.total }}, valid until {{ quotation.valid_until }}.\n\nBest regards,\n{{ sender.name }}\n{{ company.name }}", { description: "Cover email for a quotation PDF." }),
    t(2, "SI to forwarder", "si_to_forwarder", "Shipping instructions to forwarder", "email", "en", "shipment", "SI · {{ shipment.ref }} · booking {{ shipment.booking_number }}", "Hello,\n\nShipping instructions for {{ shipment.ref }} ({{ shipment.pol }} → {{ shipment.pod }}, {{ shipment.containers }}).\n{% if shipment.vessel %}Vessel: {{ shipment.vessel }} {{ shipment.voyage }}\n{% endif %}Please confirm the BL draft before the SI cut-off.\n\nRegards,\n{{ sender.name }}"),
    t(3, "Shipment advice", "shipment_advice", "Shipment advice", "email", "en", "shipment", "Shipment advice · {{ shipment.ref }}", "Dear {{ contact.name }},\n\nYour order has sailed on {{ shipment.vessel }} {{ shipment.voyage }} from {{ shipment.pol }} on {{ shipment.etd }}, ETA {{ shipment.pod }} {{ shipment.eta }}.\n{% if shipment.bl_number %}BL number: {{ shipment.bl_number }}\n{% endif %}\nBest regards,\n{{ sender.name }}"),
    t(4, "Versandanzeige", "shipment_advice", "Shipment advice", "email", "de-DE", "shipment", "Versandanzeige · {{ shipment.ref }}", "Sehr geehrte/r {{ contact.name }},\n\nIhre Ware ist mit {{ shipment.vessel }} {{ shipment.voyage }} am {{ shipment.etd }} ab {{ shipment.pol }} verschifft worden. ETA {{ shipment.pod }}: {{ shipment.eta }}.\n\nMit freundlichen Grüßen\n{{ sender.name }}", { description: "Shipment advice for German-speaking buyers." }),
    t(5, "Aviso de embarque", "shipment_advice", "Shipment advice", "email", "es-MX", "shipment", "Aviso de embarque · {{ shipment.ref }}", "Estimado/a {{ contact.name }}:\n\nSu pedido zarpó en {{ shipment.vessel }} el {{ shipment.etd }} desde {{ shipment.pol }}. Llegada estimada a {{ shipment.pod }}: {{ shipment.eta }}.\n\nSaludos cordiales,\n{{ sender.name }}"),
    t(6, "Payment reminder", "payment_reminder", "Payment reminder", "email", "en", "invoice", "Reminder: invoice {{ invoice.ref }} due {{ invoice.due_date }}", "Dear {{ contact.name }},\n\nA friendly reminder that {{ invoice.currency }} {{ invoice.outstanding }} on invoice {{ invoice.ref }} was due on {{ invoice.due_date }}.\n\nThank you,\n{{ sender.name }}"),
    t(7, "Payment reminder (WhatsApp)", "payment_reminder", "Payment reminder", "whatsapp", "en", "invoice", null, "Hi {{ contact.name }}, a reminder that {{ invoice.currency }} {{ invoice.outstanding }} on {{ invoice.ref }} is due. Thank you!", {
      whatsapp_template_name: "payment_reminder_v2",
      whatsapp_language: "en",
      whatsapp_parameters: ["contact.name", "invoice.ref", "invoice.outstanding"],
      description: "Approved by WhatsApp, so it can go outside the 24-hour window.",
    }),
    t(8, "Lembrete de pagamento", "payment_reminder", "Payment reminder", "email", "pt-BR", "invoice", "Lembrete: fatura {{ invoice.ref }}", "Prezado(a) {{ contact.name }},\n\nLembramos que {{ invoice.currency }} {{ invoice.outstanding }} da fatura {{ invoice.ref }} venceu em {{ invoice.due_date }}.\n\nAtenciosamente,\n{{ sender.name }}"),
    t(9, "Documents cover", "document_cover", "Documents cover", "email", "en", null, "Documents for {{ shipment.ref }}", "Dear {{ contact.name }},\n\nPlease find the documents attached.\n\nBest regards,\n{{ sender.name }}"),
    t(10, "Quick update (WhatsApp)", "general", "General", "whatsapp", "en", null, null, "Hi {{ contact.name }}, quick update on {{ shipment.ref }}: "),
    t(11, "Old reminder", "payment_reminder", "Payment reminder", "email", "en", "invoice", "Payment overdue", "Please pay invoice {{ invoice.ref }}.", { archived_at: fromNow(-20 * DAY), version: 3 }),
  ];
}

/* ------------------------------------------------------------------ sent messages and the communication log */

export function sentSeed(): OutboundMessage[] {
  const me = MOCK_MEMBERS[0];
  const msg = (n: number, subject_type: OutboundMessage["subject_type"], subject_id: string, party_id: string, party_name: string, channel: OutboundMessage["channel"], subject: string | null, body: string, sentAgoMs: number, contacts: { id: string; name: string }[], extra: Partial<OutboundMessage> = {}): OutboundMessage => ({
    id: uid("out", n),
    approval_id: uid("apr", 500 + n),
    outbox_item_id: uid("obx", n),
    subject_type,
    subject_id,
    channel,
    party_id,
    party_name,
    contacts,
    subject,
    body,
    attachments: [],
    template_id: null,
    whatsapp_template_name: null,
    thread_id: null,
    created_at: fromNow(-sentAgoMs - 30_000),
    send_at: null,
    sent_at: fromNow(-sentAgoMs),
    sent_by: me.id,
    status: "sent",
    status_label: "Sent",
    undo_until: null,
    error: null,
    ...extra,
  });
  const parties = partiesSeed();
  const first = (pid: string) => {
    const p = parties.find((x) => x.id === pid)!;
    return [{ id: p.contacts[0].id, name: p.contacts[0].name }];
  };
  return [
    msg(1, "shipment", SUBJECT.exp0418, PARTY.rhein, "Demo Chemie Handel GmbH", "email", "Booking confirmed · EXP-0418", "Dear Jonas,\n\nBooking HLCUBO2611842 is confirmed on Hamburg Express 047W.\n\nBest regards,\nAsha Mehta", 2 * DAY, first(PARTY.rhein)),
    msg(2, "shipment", SUBJECT.exp0402, PARTY.alSafa, "Demo Al Safa Foodstuff", "whatsapp", null, "Hi Omar, BL MEDUJA412337 is released. Original documents go by courier today.", 6 * HOUR, first(PARTY.alSafa)),
    msg(3, "invoice", SUBJECT.inv0362, PARTY.savannah, "Demo Auto Parts LLC", "email", "Reminder: invoice INV-26-0362 due 2026-11-28", "Dear Marcus,\n\nA friendly reminder that USD 21,400.00 on invoice INV-26-0362 was due on 2026-11-28.\n\nThank you,\nAsha Mehta", 1 * DAY, first(PARTY.savannah), { template_id: uid("mtp", 6) }),
    msg(4, "shipment", SUBJECT.exp0397, PARTY.porto, "Demo Porto Santos Bombas Ltda", "email", "Shipment advice · EXP-0397", "Dear Beatriz,\n\nYour order has sailed on Maersk Kalmar 248S.\n\nBest regards,\nAsha Mehta", 12 * DAY, first(PARTY.porto), {
      attachments: [{ document_id: uid("doc", 8), document_type_code: "certificate_of_origin", filename: "CoO-0397.pdf", out_of_date: false }],
    }),
    msg(5, "shipment", SUBJECT.exp0418, PARTY.rhein, "Demo Chemie Handel GmbH", "email", "DG declaration v1", "Dear Jonas, draft DG declaration attached.", 5 * DAY, first(PARTY.rhein), { status: "failed", status_label: "Not sent", sent_at: null, error: "The mailbox refused the message (550 mailbox full)." }),
  ];
}

/** Messages received about records (inbound side of the log), with the record each one is about. */
export function receivedSeed(): { about: string; entry: CommunicationEntry }[] {
  const r = (n: number, at: number, channel: CommunicationEntry["channel"], party_id: string, from_name: string, from_address: string, subject: string | null, preview: string, thread: number, attachments = 0): CommunicationEntry => ({
    id: uid("rcv", n),
    at: fromNow(at),
    channel,
    direction: "inbound",
    party_id,
    from_name,
    from_address,
    subject,
    preview,
    thread_id: uid("thr", thread),
    attachment_count: attachments,
    status: null,
    status_label: "Received",
  });
  return [
    { about: SUBJECT.exp0418, entry: r(1, -3 * HOUR, "email", PARTY.rhein, "Jonas Becker", "j.becker@rheinchemie.example", "PO 4500-2231 · ethyl acetate", "Please find our purchase order for 160 drums…", 1, 1) },
    { about: SUBJECT.exp0418, entry: r(2, -40 * MIN, "whatsapp", PARTY.bluewave, "Ravi Menon", "+971559876543", null, "DG declaration filed for EXP-0418, ref pending.", 2) },
    { about: SUBJECT.exp0402, entry: r(3, -3 * HOUR, "whatsapp", PARTY.alSafa, "Omar Haddad", "+971501234567", null, "Payment will go Thursday, inshallah.", 4) },
  ];
}

/* ------------------------------------------------------------------ interactions (INB-05) */

export function interactionsSeed(): Interaction[] {
  const me = MOCK_MEMBERS[0].id;
  const i = (n: number, subject_type: Interaction["subject_type"], subject_id: string, kind: Interaction["kind"], kind_label: string, direction: Interaction["direction"], agoMs: number, summary: string, extra: Partial<Interaction> = {}): Interaction => ({
    id: uid("int", n),
    subject_type,
    subject_id,
    kind,
    kind_label,
    direction,
    occurred_at: fromNow(-agoMs),
    summary,
    outcome: null,
    next_step: null,
    next_step_at: null,
    duration_minutes: null,
    contact_id: null,
    created_at: fromNow(-agoMs + 5 * MIN),
    created_by: me,
    created_by_name: MOCK_MEMBERS[0].name,
    archived_at: null,
    task_id: null,
    version: 1,
    ...extra,
  });
  return [
    i(1, "party", PARTY.nairobi, "call", "Call", "outbound", 2 * DAY, "Discussed sesame seed specs and lab report requirements for Mombasa.", { duration_minutes: 18, outcome: "Wants a quotation for 2 × 20′ by Friday", next_step: "Send quotation QT-26-114", next_step_at: fromNow(1 * DAY) }),
    i(2, "party", PARTY.rhein, "meeting", "Meeting", "internal", 9 * DAY, "Quarterly review with Demo Chemie at Hamburg office (Kiran).", { duration_minutes: 60, outcome: "Volume for Q1 confirmed at 640 drums" }),
    i(3, "shipment", SUBJECT.exp0402, "whatsapp", "WhatsApp", "inbound", 3 * HOUR, "Omar confirmed balance payment Thursday.", { next_step: "Check payment received", next_step_at: fromNow(2 * DAY) }),
    i(4, "party", PARTY.osaka, "visit", "Visit", "outbound", 20 * DAY, "Sample visit in Osaka; cumin and fennel samples left with buyer.", { outcome: "Awaiting lab results" }),
  ];
}
