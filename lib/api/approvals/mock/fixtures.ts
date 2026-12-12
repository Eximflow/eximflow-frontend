/**
 * Synthetic approvals for the demo workspace (Demo Exports, selling and buying worldwide): what each desk is
 * waiting on, plus decided history (approved, edited, rejected, undone, expired, done automatically).
 * Times are relative to now so countdowns stay live. Ids are stable for deep links and tests.
 */
import { DAY, HOUR, MIN, fromNow } from "@/lib/api/core/mock";
import { DEMO_IDENTITIES } from "@/lib/auth/demo";
import { ACTION_SPECS, NEVER_AUTOMATIC, type ActionType, type AutomationKey, type Channel, type ContentProvenance, type DeskKey, type Provenance, type RecipientClass, type RouteReason } from "@/lib/api/autonomy/catalogue";
import { ACTION_LABELS, APPROVAL_STATUS_LABELS, AUTOMATION_NAMES, RECIPIENT_CLASS_LABELS, RISK_FLAG_LABELS, ROUTE_REASON_LABELS } from "@/lib/api/autonomy/labels";
import { fixtureId } from "@/lib/api/autonomy/mock/actor";
import { POLICY_IDS } from "@/lib/api/autonomy/mock/fixtures";
import { AI_PARTIES as P, type MockParty } from "@/lib/api/autonomy/mock/parties";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { MEMORY_IDS } from "@/lib/api/memory/mock/fixtures";
import type { Approval, ApprovalLimits, ApprovalStatus, FindingRead, OutboxItemRead } from "../types";

export const APPROVAL_IDS = {
  blCorrection: fixtureId(0xa1, 1),
  vgmWhatsapp: fixtureId(0xa1, 2),
  cargoReady: fixtureId(0xa1, 3),
  phyto: fixtureId(0xa1, 4),
  etaPaulista: fixtureId(0xa1, 5),
  freightQuote: fixtureId(0xa1, 6),
  paymentReminder: fixtureId(0xa1, 7),
  filing: fixtureId(0xa1, 8),
  invoiceGerman: fixtureId(0xa1, 9),
  rfqAndes: fixtureId(0xa1, 10),
  osakaLink: fixtureId(0xa1, 11),
  payFreight: fixtureId(0xa1, 12),
  bankChange: fixtureId(0xa1, 13),
  memorySortex: fixtureId(0xa1, 14),
  ruleSortex: fixtureId(0xa1, 15),
  finalizePl: fixtureId(0xa1, 16),
  lcAmendment: fixtureId(0xa1, 17),
  siGulf: fixtureId(0xa1, 18),
  bankAdvice: fixtureId(0xa1, 19), // #367
  // decided
  autoOpen: fixtureId(0xa1, 31),
  autoSent: fixtureId(0xa1, 32),
  approvedPriya: fixtureId(0xa1, 33),
  editedAsha: fixtureId(0xa1, 34),
  rejected: fixtureId(0xa1, 35),
  undone: fixtureId(0xa1, 36),
  expired: fixtureId(0xa1, 37),
  quotationDrafted: fixtureId(0xa1, 38),
} as const;

export const SHIPMENT_IDS: Record<string, string> = {
  "EXP-0418": fixtureId(0xd0, 418),
  "EXP-0419": fixtureId(0xd0, 419),
  "EXP-0422": fixtureId(0xd0, 422),
  "EXP-0425": fixtureId(0xd0, 425),
  "EXP-0427": fixtureId(0xd0, 427),
  "EXP-0431": fixtureId(0xd0, 431),
  "EXP-0402": fixtureId(0xd0, 402),
  "EXP-0409": fixtureId(0xd0, 409),
  "EXP-0412": fixtureId(0xd0, 412),
  "IMP-0107": fixtureId(0xd0, 107),
};
export const INVOICE_IDS: Record<string, string> = { "INV-26-0091": fixtureId(0xd1, 91), "INV-26-0084": fixtureId(0xd1, 84), "INV-26-0077": fixtureId(0xd1, 77) };
/** #367: INV-2026-0144 of the money demo workspace (90+ days late); its USD 18,900 payment has no IRM in the seed, so the Collections desk chases the bank for it. */
export const BANK_CHASE_INVOICE_ID = "00000000-0000-4000-8004-000000005004";
export const OTHER_SUBJECT_IDS = { "PO-26-0033": fixtureId(0xd2, 33), "ENQ-26-0144": fixtureId(0xd3, 144), "LC-26-0012": fixtureId(0xd4, 12), "THR-0931": fixtureId(0xd5, 931) };

interface Seed {
  id: string;
  automation: AutomationKey | null;
  action: ActionType;
  summary: string;
  desk: DeskKey | null;
  subject?: { type: string; id: string; ref: string } | null;
  party?: MockParty | null;
  contactIdx?: number[];
  rc?: RecipientClass | null;
  firstContact?: boolean;
  channel?: Channel | null;
  targetSystem?: string | null;
  payload: Record<string, unknown>;
  reasoning: Record<string, unknown>;
  confidence: string | null;
  risk?: string[];
  findings?: FindingRead[];
  money?: { amount: string; currency: string } | null;
  expiresIn?: number | null;
  createdAgo: number;
  route?: Approval["route"];
  reason: RouteReason;
  policyId?: string | null;
  trigger?: Provenance | null;
  content?: ContentProvenance | null;
  status?: ApprovalStatus;
  decidedBy?: string | null;
  decidedAgo?: number;
  byPolicy?: boolean;
  finalPayload?: Record<string, unknown> | null;
  editDiff?: Record<string, unknown> | null;
  rejectReason?: string | null;
  rejectCode?: Approval["reject_reason_code"];
  outboxId?: string | null;
  outboxHoldMs?: number;
}

const shipment = (ref: string) => ({ type: "shipment", id: SHIPMENT_IDS[ref], ref });
const invoice = (ref: string) => ({ type: "invoice", id: INVOICE_IDS[ref], ref });
const ev = (source_label: string, extra: Record<string, unknown> = {}) => ({ source_label, ...extra });

function build(s: Seed): Approval {
  const party = s.party ?? null;
  const rc = s.rc ?? party?.recipient_class ?? null;
  const effective: RecipientClass | null = s.firstContact ? "new_recipient" : rc;
  const status: ApprovalStatus = s.status ?? "pending";
  const decided = status !== "pending";
  const risk = [...(s.risk ?? []), ...(s.firstContact ? ["first_contact"] : [])];
  return {
    id: s.id,
    automation: s.automation,
    automation_name: s.automation ? AUTOMATION_NAMES[s.automation] : "Purser",
    action_type: s.action,
    action_label: ACTION_LABELS[s.action],
    summary: s.summary,
    subject_type: s.subject?.type ?? null,
    subject_id: s.subject?.id ?? null,
    subject_ref: s.subject?.ref ?? null,
    channel: s.channel ?? (ACTION_SPECS[s.action].sendsMessage ? "email" : null),
    recipient: {
      party_id: party?.id ?? null,
      party_name: party?.name ?? null,
      contacts: party ? (s.contactIdx ?? [0]).map((i) => party.contacts[i]).filter(Boolean) : [],
      recipient_class: rc,
      effective_class: effective,
      class_label: effective ? RECIPIENT_CLASS_LABELS[effective] : null,
      first_contact: !!s.firstContact,
    },
    recipient_country: party?.country ?? null,
    target_system: s.targetSystem ?? null,
    payload: s.payload,
    reasoning: s.reasoning,
    confidence: s.confidence,
    risk_flags: risk,
    risk_labels: risk.map((f) => RISK_FLAG_LABELS[f] ?? f),
    scan_findings: s.findings ?? [],
    money: s.money ?? null,
    expires_at: s.expiresIn === undefined || s.expiresIn === null ? null : fromNow(s.expiresIn),
    route: s.route ?? "require_approval",
    route_reason: s.reason,
    route_reason_label: ROUTE_REASON_LABELS[s.reason],
    status,
    status_label: APPROVAL_STATUS_LABELS[status],
    decided_by: decided ? (s.decidedBy ?? null) : null,
    decided_at: decided && s.decidedAgo !== undefined ? fromNow(-s.decidedAgo) : null,
    decided_by_policy: !!s.byPolicy,
    final_payload: s.finalPayload ?? null,
    edit_diff: s.editDiff ?? null,
    reject_reason: s.rejectReason ?? null,
    reject_reason_code: s.rejectCode ?? null,
    ai_run_id: s.automation || s.desk ? fixtureId(0xe1, Number.parseInt(s.id.slice(-4), 16)) : null,
    outbox_item_id: s.outboxId ?? null,
    outbox_not_before: s.outboxId && s.outboxHoldMs !== undefined ? fromNow(s.outboxHoldMs) : null,
    never_automatic: NEVER_AUTOMATIC.has(s.action),
    sent_by_person: false,
    created_at: fromNow(-s.createdAgo),
    version: decided ? 2 : 1,
    desk: s.desk,
    desk_case_id: s.desk && s.subject ? fixtureId(0xdc, Number.parseInt(s.subject.id.slice(-4), 16)) : null,
    desk_turn_id: null,
    trigger_provenance: s.trigger ?? null,
    content_provenance: s.content ?? (ACTION_SPECS[s.action].sendsMessage ? "template" : null),
    autonomy_policy_id: s.policyId ?? null,
    decided_via: decided && s.decidedBy ? "web" : null,
  };
}

const A = APPROVAL_IDS;
const ASHA = DEMO_IDENTITIES.demo_owner.userId;
const PRIYA = DEMO_IDENTITIES.demo_ops.userId;

function pending(): Seed[] {
  return [
    {
      id: A.blCorrection, automation: "document_check", action: "request_amendment", desk: "documentation", subject: shipment("EXP-0418"), party: P.blueWave,
      summary: "Request BL corrections for EXP-0418 from Demo BlueWave Logistics",
      payload: { subject: "EXP-0418 · draft BL corrections before release", body: "Hi Ravi,\n\nPlease correct the draft BL for EXP-0418 before release:\n1. Consignee: Demo Noor Foodstuff Trading LLC (not “Al-Noor Trading”), as in LC-26-0012.\n2. Gross weight: 18,400.000 kg (packing list), not 18,040.\n3. Add the LC number in the description of goods.\n\nThanks,\nPriya", attachments: [], template: "bl_correction" },
      reasoning: { trigger: "Draft BL received from Demo BlueWave Logistics", reasoning: "Three fields on the draft BL differ from the LC and the packing list; the bank will refuse the documents if the consignee name differs.", if_approved: "Emails the correction request to Ravi Menon at Demo BlueWave Logistics.", evidence: [ev("Draft BL, page 1", { document_id: fixtureId(0xf0, 1), page: 1, quote: "Consignee: Al-Noor Trading" }), ev("LC-26-0012, field 59", { document_id: fixtureId(0xf0, 2), page: 2 })] },
      confidence: "0.9400", expiresIn: 5 * HOUR, createdAgo: 40 * MIN, reason: "always_ask", policyId: POLICY_IDS.amendmentsForwarders, trigger: "external_system",
    },
    {
      id: A.vgmWhatsapp, automation: "follow_ups", action: "send_reminder", desk: "logistics", subject: shipment("EXP-0422"), party: P.gulfLine, channel: "whatsapp",
      summary: "Chase the VGM for EXP-0422 from Gulf Line Agencies",
      payload: { body: "Hello Imran, a reminder that the VGM for EXP-0422 (MSKU 4821137) is due before the terminal cut-off tomorrow 14:00 Jebel Ali time. Could you confirm it has been submitted? Thank you.", template: "vgm_reminder", language: "en" },
      reasoning: { trigger: "VGM not received; terminal cut-off in 20 h", reasoning: "Reminders to Gulf Line run automatically by email only; this one is on WhatsApp because their email bounced yesterday.", if_approved: "Sends the reminder on WhatsApp to Imran Qureshi." },
      confidence: "0.9700", expiresIn: 20 * HOUR, createdAgo: 2 * HOUR, reason: "conditions_not_met", policyId: POLICY_IDS.remindersForwarders, trigger: "deterministic",
    },
    {
      id: A.cargoReady, automation: "follow_ups", action: "send_reminder", desk: "logistics", subject: { type: "purchase_order", id: OTHER_SUBJECT_IDS["PO-26-0033"], ref: "PO-26-0033" }, party: P.hcmSpice,
      summary: "Ask Ho Chi Minh Spice Co. for the cargo-ready date on PO-26-0033",
      payload: { subject: "PO-26-0033 · cargo-ready date", body: "Dear Ms Lan,\n\nCould you confirm the cargo-ready date for PO-26-0033 (black pepper 550 g/l, 18 MT)? We need it to book space on the 18 Dec sailing.\n\nBest regards,\nDemo Exports", template: "cargo_ready_request" },
      reasoning: { trigger: "No cargo-ready date 10 days before the planned booking", reasoning: "Supplier reminders run on their own above 92% confidence; this one is at 88% because the PO was amended yesterday.", if_approved: "Emails Nguyen Thi Lan at Ho Chi Minh Spice Co." },
      confidence: "0.8800", expiresIn: 40 * HOUR, createdAgo: 3 * HOUR, reason: "low_confidence", policyId: POLICY_IDS.remindersSuppliers, trigger: "deterministic",
    },
    {
      id: A.phyto, automation: "follow_ups", action: "send_reminder", desk: "documentation", subject: shipment("EXP-0419"), party: P.mombasaInspect,
      summary: "Chase the phytosanitary certificate for EXP-0419 from Mombasa Agro Inspect",
      payload: { subject: "EXP-0419 · phytosanitary certificate", body: "Dear Peter,\n\nA reminder that the phytosanitary certificate for EXP-0419 (avocados, 2 × 40' reefer) is needed two days before loading, on Thursday. Please share the scanned copy when ready.\n\nKind regards,\nDemo Exports", template: "document_request" },
      reasoning: { trigger: "Certificate due in 2 days; not received", reasoning: "You asked to approve reminders to inspection agencies yourself.", if_approved: "Emails Peter Otieno at Mombasa Agro Inspect." },
      confidence: "0.9600", expiresIn: 30 * HOUR, createdAgo: 5 * HOUR, reason: "always_ask", policyId: POLICY_IDS.remindersOther, trigger: "deterministic",
    },
    {
      id: A.etaPaulista, automation: "live_tracking", action: "send_buyer_update", desk: "logistics", subject: shipment("EXP-0431"), party: P.paulista,
      summary: "Tell Demo Paulista Importadora the ETA for EXP-0431 moved to 19 Dec",
      payload: { subject: "EXP-0431 · nova previsão de chegada", body: "Prezada Camila,\n\nO navio do embarque EXP-0431 atrasou em Colombo. A nova previsão de chegada em Santos é 19 de dezembro (antes: 16 de dezembro).\n\nAtenciosamente,\nDemo Exports", template: "eta_update", language: "pt-BR" },
      reasoning: { trigger: "Carrier ETA moved by 3 days (vessel delayed in Colombo)", reasoning: "Buyer updates run on their own only for Demo Chemie Handel and Demo Lakeshore Gourmet.", if_approved: "Emails Camila Souza at Demo Paulista Importadora in Portuguese.", evidence: [ev("Carrier event 2 Dec, 06:10 UTC", { quote: "ETA SSZ 19-DEC" })] },
      confidence: "0.9800", expiresIn: null, createdAgo: 1 * HOUR, reason: "conditions_not_met", policyId: POLICY_IDS.buyerUpdates, trigger: "external_system",
    },
    {
      id: A.freightQuote, automation: "freight_quotes", action: "select_freight_quote", desk: "logistics", subject: shipment("EXP-0425"), party: P.blueWave,
      summary: "Choose a freight quote for EXP-0425, Mundra to Savannah",
      payload: { options: [
        { provider: "Demo BlueWave Logistics", price: { amount: "2350.00", currency: "USD" }, basis: "per 40' HC", transit_days: 31, free_days: 14, valid_until: fromNow(4 * DAY), recommended: true },
        { provider: "Gulf Line Agencies", price: { amount: "2180.00", currency: "USD" }, basis: "per 40' HC", transit_days: 38, free_days: 7, valid_until: fromNow(2 * DAY), recommended: false },
        { provider: "Hamburg Süd Agency Services", price: { amount: "2490.00", currency: "USD" }, basis: "per 40' HC", transit_days: 29, free_days: 10, valid_until: fromNow(5 * DAY), recommended: false },
      ] },
      reasoning: { trigger: "Three quotes received for INMUN → USSAV", reasoning: "BlueWave is USD 170 more than the cheapest but 7 days faster with 14 free days; the buyer's LC expires 12 Jan.", if_approved: "Books Demo BlueWave Logistics at USD 2,350.00 per 40' HC." },
      confidence: "0.8200", money: { amount: "2350.00", currency: "USD" }, expiresIn: 2 * DAY, createdAgo: 4 * HOUR, reason: "always_ask", policyId: POLICY_IDS.freightChoice, trigger: "ai_trusted_input",
    },
    {
      id: A.paymentReminder, automation: "collections", action: "send_payment_reminder", desk: "collections", subject: invoice("INV-26-0091"), party: P.alNoor,
      summary: "Send a payment reminder for INV-26-0091 to Demo Noor Foodstuff Trading",
      payload: { subject: "INV-26-0091 · payment reminder", body: "Dear Fatima,\n\nOur invoice INV-26-0091 for USD 48,200.00 was due on 27 Nov. Could you let us know when the payment is scheduled?\n\nKind regards,\nDemo Exports", template: "payment_reminder_1" },
      reasoning: { trigger: "Invoice 5 days overdue", reasoning: "Payment reminders run on their own only up to USD 25,000.", if_approved: "Emails Fatima Al Mansoori at Demo Noor Foodstuff Trading (first reminder)." },
      confidence: "0.9500", money: { amount: "48200.00", currency: "USD" }, expiresIn: 3 * DAY, createdAgo: 6 * HOUR, reason: "conditions_not_met", policyId: POLICY_IDS.paymentReminders, trigger: "deterministic",
    },
    {
      id: A.filing, automation: "collections", action: "government_filing", desk: "documentation", subject: shipment("EXP-0402"), rc: "government", targetSystem: "Customs export system (IN)",
      summary: "File the export declaration correction for EXP-0402",
      payload: { form: "export_declaration_amendment", changes: [{ field: "fob_value", from: "41,850.00 USD", to: "42,150.00 USD" }] },
      reasoning: { trigger: "Invoice amended after the declaration was filed", reasoning: "The declared value must match the final invoice for the export incentive claim.", if_approved: "Files the amendment with the customs system under your name." },
      confidence: "0.9100", expiresIn: 4 * DAY, createdAgo: 1 * DAY, reason: "never_automatic", trigger: "deterministic",
    },
    {
      id: A.invoiceGerman, automation: "document_drafting", action: "send_document", desk: "documentation", subject: shipment("EXP-0409"), party: P.rhein,
      summary: "Send the commercial invoice and packing list for EXP-0409 to Demo Chemie Handel",
      payload: { subject: "EXP-0409 · Handelsrechnung und Packliste", body: "Sehr geehrter Herr Weber,\n\nanbei die Handelsrechnung und die Packliste für EXP-0409. Die Originale gehen heute per Kurier an Ihre Bank.\n\nMit freundlichen Grüßen\nDemo Exports", attachments: [fixtureId(0xf0, 11), fixtureId(0xf0, 12)], attachment_names: ["CI_EXP-0409.pdf", "PL_EXP-0409.pdf"], language: "de", out_of_date_document_ids: [fixtureId(0xf0, 12)] },
      reasoning: { trigger: "Documents finalized", reasoning: "Documents to customers always need your approval. Written in German from a learned preference.", if_approved: "Emails Jonas Weber with both PDFs attached." },
      confidence: "0.9300", expiresIn: 2 * DAY, createdAgo: 30 * MIN, reason: "always_ask", policyId: POLICY_IDS.documentsToCustomers, trigger: "deterministic", content: "ai_text", risk: ["ai_free_text"],
    },
    {
      id: A.rfqAndes, automation: "smart_inbox", action: "send_message", desk: null, subject: { type: "requirement", id: OTHER_SUBJECT_IDS["ENQ-26-0144"], ref: "ENQ-26-0144" }, party: P.andesFoods, firstContact: true,
      summary: "Reply to Demo Andes Foods' enquiry for cumin and black pepper",
      payload: { subject: "RE: Cotización comino y pimienta negra", body: "Estimada Lucía,\n\nGracias por su consulta. Para preparar la cotización necesitamos confirmar: cantidad por embarque, puerto de destino (¿Callao?) e Incoterm preferido.\n\nSaludos cordiales,\nDemo Exports", language: "es" },
      reasoning: { trigger: "New enquiry by email from lucia.paredes@andes-foods.example", reasoning: "First message to this contact; the enquiry leaves out quantity and port.", if_approved: "Emails Lucía Paredes in Spanish." },
      confidence: "0.9000", expiresIn: 3 * DAY, createdAgo: 50 * MIN, reason: "first_contact", trigger: "ai_untrusted_input", content: "ai_text_untrusted_context", risk: ["untrusted_context"],
    },
    {
      id: A.osakaLink, automation: "smart_inbox", action: "send_message", desk: null, subject: { type: "message_thread", id: OTHER_SUBJECT_IDS["THR-0931"], ref: "THR-0931" }, party: P.osakaTrading,
      summary: "Reply to Osaka Kitchen Trading about the sample shipment",
      payload: { subject: "RE: Samples for January", body: "Dear Mr Sato,\n\nThe samples left Nhava Sheva today. You can track them at https://track-parcel-now.example/7781 and we will confirm arrival.\n\nBest regards,\nDemo Exports" },
      reasoning: { trigger: "Buyer asked for the sample tracking link", reasoning: "Drafted from the buyer's email; the link came from that email.", if_approved: "Emails Haruto Sato." },
      confidence: "0.8400", expiresIn: 26 * HOUR, createdAgo: 70 * MIN, reason: "risk_flags", trigger: "ai_untrusted_input", content: "ai_text_untrusted_context",
      risk: ["scan_blocked"], findings: [{ code: "unexpected_link", label: RISK_FLAG_LABELS.unexpected_link, excerpt: "https://track-parcel-now.example/7781" }],
    },
    {
      id: A.payFreight, automation: "purser", action: "move_money", desk: null, subject: invoice("INV-26-0084"), party: P.saigonCargo,
      summary: "Pay Saigon Cargo Partners' freight invoice SCP-7781",
      payload: { payee_bank_account: "•••• 4471 (Vietcombank)", reference: "SCP-7781 / IMP-0107" },
      reasoning: { trigger: "You asked Purser to prepare this payment", reasoning: "Matched to the freight invoice and the delivery order of IMP-0107.", if_approved: "Creates the payment for Meera to release in the bank portal." },
      confidence: "0.9900", money: { amount: "3480.00", currency: "USD" }, expiresIn: 2 * DAY, createdAgo: 20 * MIN, reason: "never_automatic", trigger: "person", risk: ["chat_draft", "payee_unverified"],
    },
    {
      id: A.bankChange, automation: "smart_inbox", action: "change_bank_details", desk: null, party: P.hamburgAgency, rc: "regular_forwarder",
      summary: "Change Hamburg Süd Agency Services' bank account",
      payload: { party_bank_account: { iban_last4: "9921", bank: "Demo Nordbank Kiel", country: "DE" }, from_message: "Email 2 Dec, 07:42" },
      reasoning: { trigger: "Email asking to pay into a new account from now on", reasoning: "The sender's domain is one letter off the agency's usual domain and the email asks for urgency.", if_approved: "Marks the new account verified for payments. A second person must confirm." },
      confidence: "0.4100", expiresIn: 5 * DAY, createdAgo: 90 * MIN, reason: "never_automatic", trigger: "ai_untrusted_input", risk: ["bank_detail_change", "lookalike_domain", "urgency_pressure"],
    },
    {
      id: A.memorySortex, automation: "smart_inbox", action: "confirm_memory", desk: null, subject: { type: "memory", id: MEMORY_IDS.alNoorSortex, ref: "Demo Noor · Sortex report" }, party: P.alNoor, rc: "other",
      summary: "Remember: Demo Noor Foodstuff Trading wants a Sortex report with every cumin shipment",
      payload: { memory_id: MEMORY_IDS.alNoorSortex }, reasoning: { trigger: "Learned from three corrections", reasoning: "You added the Sortex report to three correction requests for this buyer.", if_approved: "Adds it to what the AI knows about Demo Noor Foodstuff Trading." },
      confidence: "0.8800", expiresIn: null, createdAgo: 5 * HOUR, reason: "never_automatic",
    },
    {
      id: A.ruleSortex, automation: "document_check", action: "adopt_rule", desk: "documentation", party: P.alNoor, rc: "other",
      summary: "Add a document rule: Sortex report for Demo Noor cumin orders",
      payload: { rule: { party_id: P.alNoor.id, document_type: "SORTEX_REPORT", product: "cumin", level: "mandatory" } },
      reasoning: { trigger: "Same correction made on three shipments", reasoning: "A rule would make Document check expect it on every cumin shipment to this buyer.", if_approved: "Adds the rule to Demo Noor's document rules." },
      confidence: "0.8000", expiresIn: null, createdAgo: 4 * HOUR, reason: "never_automatic",
    },
    {
      id: A.finalizePl, automation: "document_reading", action: "finalize_document", desk: "documentation", subject: shipment("EXP-0427"), rc: "other",
      summary: "Finalize the packing list for EXP-0427",
      payload: { document_id: fixtureId(0xf0, 27), document_title: "Packing list EXP-0427 v2" },
      reasoning: { trigger: "Packing list v2 read and checked", reasoning: "All fields match the order; the net weight was read at 93% confidence.", if_approved: "Locks version 2 of the packing list.", evidence: [ev("Packing list v2, page 1", { document_id: fixtureId(0xf0, 27), page: 1, quote: "Net weight 17,960.000 kg" })] },
      confidence: "0.9300", expiresIn: 30 * HOUR, createdAgo: 2 * HOUR, reason: "low_confidence", policyId: POLICY_IDS.finalizeRead, trigger: "external_system",
    },
    {
      id: A.lcAmendment, automation: "purser", action: "accept_lc_amendment", desk: "documentation", subject: { type: "letter_of_credit", id: OTHER_SUBJECT_IDS["LC-26-0012"], ref: "LC-26-0012" }, party: P.harbourBank,
      summary: "Accept LC-26-0012 amendment 2: latest shipment date 20 Dec",
      payload: { amendment: 2, changes: [{ field: "latest_shipment_date", from: "12 Dec", to: "20 Dec" }, { field: "expiry", from: "02 Jan", to: "10 Jan" }] },
      reasoning: { trigger: "Amendment advised by Harbour Trade Bank", reasoning: "It gives the 8 days the delayed booking needs; amount and documents unchanged.", if_approved: "Tells the bank you accept amendment 2." },
      confidence: "0.9600", money: { amount: "184500.00", currency: "USD" }, expiresIn: 3 * DAY, createdAgo: 8 * HOUR, reason: "never_automatic", trigger: "external_system",
    },
    {
      id: A.siGulf, automation: "document_drafting", action: "submit_shipping_instructions", desk: "logistics", subject: shipment("EXP-0422"), party: P.gulfLine,
      summary: "Submit shipping instructions for EXP-0422 to Gulf Line Agencies",
      payload: { subject: "EXP-0422 · shipping instructions", body: "Dear Imran,\n\nPlease find the shipping instructions for EXP-0422 attached. Consignee and notify party as per LC-26-0019.\n\nRegards,\nDemo Exports", attachments: [fixtureId(0xf0, 22)], attachment_names: ["SI_EXP-0422.pdf"], template: "si_cover" },
      reasoning: { trigger: "Booking confirmed; SI cut-off in 3 days", reasoning: "Shipping instructions went back to asking first after a wrong consignee 3 days ago.", if_approved: "Emails the SI to Imran Qureshi." },
      confidence: "0.9500", expiresIn: 3 * DAY, createdAgo: 3 * HOUR, reason: "always_ask", policyId: POLICY_IDS.shippingInstructions, trigger: "deterministic",
    },
    // --- #367 bank advice chase: round 1 of the desk's ask to the bank (the document name comes from the country pack)
    {
      id: A.bankAdvice, automation: "collections", action: "send_message", desk: "collections", subject: { type: "invoice", id: BANK_CHASE_INVOICE_ID, ref: "INV-2026-0144" }, party: P.harbourBank,
      summary: "Ask Harbour Trade Bank for the inward remittance message (IRM) for INV-2026-0144",
      payload: { subject: "INV-2026-0144 · inward remittance message (IRM)", body: "Dear Trade services desk,\n\nWe received a payment of USD 18,900.00 against invoice INV-2026-0144 but the inward remittance message (IRM) has not reached us. Could you please send it so we can complete the export realisation?\n\nKind regards,\nDemo Exports" },
      reasoning: { trigger: "USD 18,900.00 was received and the inward remittance message (IRM) is not mapped yet.", reasoning: "The bank issues the message for a payment it received; the export realisation waits for it.", if_approved: "Emails the Trade services desk at Harbour Trade Bank (first reminder)." },
      confidence: "0.9400", money: { amount: "18900.00", currency: "USD" }, expiresIn: 3 * DAY, createdAgo: 2 * HOUR, reason: "always_ask", trigger: "deterministic",
    },
    // --- end #367
  ];
}

function decidedSeeds(): Seed[] {
  return [
    {
      id: A.autoOpen, automation: "follow_ups", action: "send_reminder", desk: "logistics", subject: shipment("EXP-0418"), party: P.blueWave,
      summary: "Reminder to Demo BlueWave Logistics: SI for EXP-0418 due in 30 h",
      payload: { subject: "EXP-0418 · shipping instructions due", body: "Hi Ravi, a reminder that the SI for EXP-0418 is due by tomorrow 18:00 IST. Thanks, Demo Exports", template: "si_reminder" },
      reasoning: { trigger: "SI cut-off in 30 h", reasoning: "Reminders to forwarders by email run on their own.", if_approved: "Emails Ravi Menon." },
      confidence: "0.9800", createdAgo: 15 * 1000, route: "auto_with_undo", reason: "policy_allows", policyId: POLICY_IDS.remindersForwarders, trigger: "deterministic",
      status: "approved", decidedBy: null, decidedAgo: 15 * 1000, byPolicy: true, outboxId: fixtureId(0xa2, 31), outboxHoldMs: 25 * 1000,
    },
    {
      id: A.autoSent, automation: "follow_ups", action: "send_reminder", desk: "logistics", subject: shipment("EXP-0412"), party: P.saigonCargo,
      summary: "Reminder to Saigon Cargo Partners: delivery order for IMP-0107",
      payload: { body: "Dear Minh, please share the delivery order for IMP-0107. Thank you.", template: "do_reminder" },
      reasoning: { trigger: "Vessel arrived; delivery order not received", reasoning: "Reminders to forwarders by email run on their own.", if_approved: "Emails Tran Van Minh." },
      confidence: "0.9700", createdAgo: 2 * HOUR, route: "auto_with_undo", reason: "policy_allows", policyId: POLICY_IDS.remindersForwarders, trigger: "deterministic",
      status: "approved", decidedBy: null, decidedAgo: 2 * HOUR, byPolicy: true, outboxId: fixtureId(0xa2, 32), outboxHoldMs: -2 * HOUR + 30_000,
    },
    {
      id: A.approvedPriya, automation: "document_check", action: "request_amendment", desk: "documentation", subject: shipment("EXP-0419"), party: P.nairobi,
      summary: "Request a corrected certificate of origin from Demo Nairobi Fresh Produce",
      payload: { subject: "EXP-0419 · certificate of origin", body: "Dear Wanjiru, the certificate of origin shows 1,180 cartons; the packing list has 1,200. Could you issue a corrected one?" },
      reasoning: { trigger: "Certificate of origin read", reasoning: "Carton count differs from the packing list.", if_approved: "Emails Wanjiru Kamau." },
      confidence: "0.9500", createdAgo: 5 * HOUR, reason: "always_ask", policyId: POLICY_IDS.amendmentsSuppliers, status: "approved", decidedBy: PRIYA, decidedAgo: 1 * HOUR, outboxId: fixtureId(0xa2, 33), outboxHoldMs: -HOUR,
    },
    {
      id: A.editedAsha, automation: "live_tracking", action: "send_buyer_update", desk: "logistics", subject: shipment("EXP-0412"), party: P.lakeshore,
      summary: "Tell Demo Lakeshore Gourmet the vessel for EXP-0412 departed",
      payload: { subject: "EXP-0412 departed", body: "Dear Ethan, the vessel carrying EXP-0412 departed Nhava Sheva today. ETA Savannah 6 Jan." },
      finalPayload: { subject: "EXP-0412 departed Nhava Sheva", body: "Dear Ethan, the vessel carrying EXP-0412 departed Nhava Sheva today. ETA Savannah 6 Jan; we will send the original BL by courier on Friday." },
      editDiff: { subject: { from: "EXP-0412 departed", to: "EXP-0412 departed Nhava Sheva" }, body: { added: "we will send the original BL by courier on Friday." } },
      reasoning: { trigger: "Departure event from the carrier", reasoning: "Lakeshore asked for departure updates.", if_approved: "Emails Ethan Brooks." },
      confidence: "0.9600", createdAgo: 26 * HOUR, reason: "low_confidence", policyId: POLICY_IDS.buyerUpdates, status: "edited_and_approved", decidedBy: ASHA, decidedAgo: 25 * HOUR, outboxId: fixtureId(0xa2, 34), outboxHoldMs: -25 * HOUR,
    },
    {
      id: A.rejected, automation: "collections", action: "send_payment_reminder", desk: "collections", subject: invoice("INV-26-0084"), party: P.paulista,
      summary: "Send a second payment reminder for INV-26-0084 to Demo Paulista Importadora",
      payload: { body: "Dear Camila, our invoice INV-26-0084 is now 18 days overdue. Please arrange payment." },
      reasoning: { trigger: "Invoice 18 days overdue", reasoning: "Second rung of the reminder ladder.", if_approved: "Emails Camila Souza." },
      confidence: "0.9300", money: { amount: "26450.00", currency: "USD" }, createdAgo: 22 * HOUR, reason: "conditions_not_met", policyId: POLICY_IDS.paymentReminders,
      status: "rejected", decidedBy: DEMO_IDENTITIES.demo_finance.userId, decidedAgo: 20 * HOUR, rejectReason: "A dispute about short shipment is open; finance is talking to the buyer.", rejectCode: "not_needed",
    },
    {
      id: A.undone, automation: "follow_ups", action: "send_reminder", desk: "logistics", subject: shipment("EXP-0409"), party: P.hamburgAgency,
      summary: "Reminder to Hamburg Süd Agency Services: reefer plug-in confirmation",
      payload: { body: "Hello Lena, could you confirm the reefer plug-in for EXP-0409 at the terminal?" },
      reasoning: { trigger: "Reefer gate-in recorded", reasoning: "Reminders to forwarders by email run on their own.", if_approved: "Emails Lena Fischer." },
      confidence: "0.9600", createdAgo: 30 * HOUR, route: "auto_with_undo", reason: "policy_allows", policyId: POLICY_IDS.remindersForwarders,
      status: "cancelled", decidedBy: null, decidedAgo: 30 * HOUR, byPolicy: true, rejectReason: "undone", outboxId: fixtureId(0xa2, 36),
    },
    {
      id: A.expired, automation: "follow_ups", action: "send_reminder", desk: "documentation", subject: shipment("EXP-0402"), party: P.santosBroker,
      summary: "Chase the import declaration copy for EXP-0402 from Santos Customs Brokers",
      payload: { body: "Olá Rafael, could you send the copy of the import declaration for EXP-0402?" },
      reasoning: { trigger: "Declaration copy not received", reasoning: "Needed for the export incentive claim.", if_approved: "Emails Rafael Lima." },
      confidence: "0.9100", createdAgo: 3 * DAY, expiresIn: -2 * HOUR, reason: "always_ask", policyId: POLICY_IDS.remindersOther, status: "expired", decidedAgo: 2 * HOUR,
    },
    {
      // The approval behind the Purser-drafted quotation QT-26-0125 (its `source_approval_id`, #255).
      id: A.quotationDrafted, automation: "purser", action: "change_buyer_commitment", desk: null, subject: { type: "quotation", id: sid("q", 5), ref: "QT-26-0125" },
      summary: "Draft quotation QT-26-0125 from the buyer's enquiry",
      payload: { quotation_ref: "QT-26-0125", note: "Drafted with Purser; prices from the last sales order." },
      reasoning: { trigger: "You asked Purser to draft a quotation from the enquiry", reasoning: "Lines and prices follow the enquiry and the last order price.", if_approved: "Creates a draft quotation for you to review and send." },
      confidence: "0.9400", createdAgo: 1 * DAY + 20 * MIN, reason: "never_automatic", trigger: "person", status: "approved", decidedBy: ASHA, decidedAgo: 1 * DAY,
    },
  ];
}

export function approvalFixtures(): Approval[] {
  return [...pending(), ...decidedSeeds()].map(build);
}

/** Outbox items behind decided message approvals (undo windows). */
export function outboxFixtures(approvals: readonly Approval[]): OutboxItemRead[] {
  return approvals
    .filter((a) => a.outbox_item_id)
    .map((a) => {
      const hold = a.outbox_not_before;
      const sent = a.status === "cancelled" ? null : hold && Date.parse(hold) <= Date.now() ? hold : null;
      return {
        id: a.outbox_item_id!,
        approval_id: a.id,
        attempts: sent ? 1 : 0,
        kind: ACTION_SPECS[a.action_type].sendsMessage ? "message.send" : `approval.${a.action_type}`,
        last_error: null,
        next_attempt_at: hold ?? a.created_at,
        not_before: hold ?? null,
        provider_message_id: sent ? `mock-${a.id.slice(-6)}` : null,
        sent_at: sent,
        status: a.status === "cancelled" ? "cancelled" : sent ? "sent" : "pending",
      };
    });
}

/** Approval limits of the demo workspace (SET-08): role limits and the owner-only payment threshold. */
export function limitsFixture(): ApprovalLimits {
  return {
    role_limits: [
      { role: "admin", amount: "100000.00", currency: "USD" },
      { role: "finance", amount: "250000.00", currency: "USD" },
      { role: "operations", amount: "25000.00", currency: "USD" },
      { role: "sales", amount: "10000.00", currency: "USD" },
    ],
    margin_floor_pct: "8.00",
    payment_threshold: { amount: "50000.00", currency: "USD" },
    version: 3,
    updated_at: fromNow(-30 * DAY),
  };
}

