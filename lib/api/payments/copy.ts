/**
 * The backend's own words for money (app/core/copy.py: PAYMENTS, *_LABELS, MATCH_REASONS, REMINDER_TEMPLATES).
 * The mock adapter answers with exactly these, so a refused action reads the same in demo and in production.
 * Screens show the server's `detail` / `*_label`; their own copy lives in messages/en/{money,proceeds}.json.
 */

export const MONEY_COPY = {
  invoice_not_found: "We couldn't find that invoice.",
  payment_not_found: "We couldn't find that payment.",
  realisation_not_found: "We couldn't find that realisation record.",
  incentive_not_found: "We couldn't find that incentive claim.",
  sales_order_not_found: "We couldn't find that sales order.",
  shipment_not_found: "We couldn't find that shipment.",
  order_not_invoiceable: "Invoice an order once it has a proforma or is confirmed.",
  over_invoiced: "That would invoice more than the order total ({remaining} left to invoice).",
  shipment_other_customer: "That shipment is for a different customer.",
  shipment_other_order: "That shipment belongs to a different order.",
  amount_precision: "{currency} amounts can't have that many decimal places.",
  bank_account_invalid: "Choose one of your {currency} bank accounts.",
  fx_incomplete: "Give the converted amount, its currency, the rate and the rate date together.",
  fx_inconsistent: "The converted amount doesn't match the amount times the rate.",
  duplicate_payment: "This payment is already recorded (same bank reference, amount and date).",
  payer_not_found: "We couldn't find that payer.",
  nothing_left: "Everything on this payment is already matched.",
  allocation_exceeds_payment: "These lines add up to more than is left on the payment.",
  allocation_exceeds_invoice: "That settles more than is still due on {invoice}.",
  allocation_invoice_closed: "Invoice {invoice} isn't open.",
  allocation_duplicate_invoice: "Each invoice can appear once.",
  allocation_needs_rate: "{invoice} is in {to}; add a {from}→{to} exchange rate for {date} first.",
  allocation_charges_too_high: "{charges} is more than bank charges usually are on {invoice}. Record a part payment instead.",
  allocation_currency: "Give amounts in the payment's currency ({currency}).",
  statement_unreadable: "We couldn't read this statement: {detail}",
  statement_empty: "This statement has no incoming payments.",
  no_reminder_contact: "Add a contact with an email address or WhatsApp number for {customer} first.",
  invoice_settled: "This invoice is already settled.",
  reminder_not_due: "No reminder is due for this invoice yet.",
  fx_same_currency: "Choose two different currencies.",
  stage_unknown: "{stage} isn't a step of this realisation.",
  stage_out_of_order: "Record {expected} first.",
  stage_automatic: "{stage} is recorded when the payment is matched.",
  realisation_complete: "This realisation is already complete.",
  realisation_cancelled: "Cancelled (payment match undone)",
  programme_unknown: "{programme} isn't an incentive programme of your country pack.",
  no_programmes: "Your country pack has no incentive programmes.",
  broker_not_found: "We couldn't find that customs broker.",
  incentive_amounts_currency: "Give a currency with the amounts.",
  settings_threshold_currency: "Give the auto-apply limit and its currency together.",
  duplicate_claim: "This shipment already has a {programme} claim.",
  status_computed: "Ready to claim and Blocked follow from the blockers.",
  claim_blocked: "Resolve the blockers before claiming.",
  invoice_other_shipment: "That invoice belongs to another shipment.",
  invoice_locked: "This invoice is issued and locked. Use a credit or debit note instead.",
  invoice_not_draft: "Only a draft invoice can be finalised.",
  invoice_cancelled: "This invoice is cancelled.",
  invoice_is_draft: "Finalise the invoice before adding notes to it.",
  invoice_has_allocations: "Undo the payments matched to this invoice before cancelling it.",
  invoice_has_notes: "Cancel the credit and debit notes of this invoice first.",
  invoice_has_remittances: "Undo the inward remittances mapped to this invoice first.",
  cancel_reason_required: "Give a reason for cancelling.",
  due_before_issue: "The due date can't be before the issue date.",
  note_not_found: "We couldn't find that note.",
  note_cancelled: "This note is cancelled.",
  credit_exceeds_outstanding: "A credit note can't be more than is still owed ({outstanding}). A larger credit is a refund.",
  note_tax_exceeds_amount: "The tax part can't be more than the note's amount.",
  note_reduces_below_settled: "That would leave less on the invoice than has already been received ({settled}).",
  amount_not_positive: "Give an amount above zero.",
  allocation_not_found: "We couldn't find that match on this payment.",
  allocation_reversed: "This match was already undone.",
  realisation_in_progress:
    "A realisation step after the payment is already recorded for this match. Correct the realisation (and the certificate, if one was issued) first.",
  remittances_not_in_pack: "Your country pack has no inward remittance messages.",
  remittance_not_found: "We couldn't find that inward remittance.",
  duplicate_remittance: "An inward remittance with this reference is already recorded.",
  remittance_reference_format: "{label} doesn't look right.",
  remittance_bank_code_format: "{label} doesn't look right.",
  remittance_branch_code_format: "{label} doesn't look right.",
  remittance_purpose_format: "Purpose codes look like P0102.",
  remittance_payment_currency: "That payment is in another currency.",
  remittance_exceeds_available: "These lines add up to more than is left on the remittance ({available}).",
  remittance_currency: "{invoice} is in {currency}; map remittances in the same currency.",
  remittance_exceeds_invoice: "That maps more to {invoice} than its value.",
  remittance_invoice_not_issued: "Invoice {invoice} isn't issued.",
  remittance_needs_target: "Name an invoice or a shipping bill for each line.",
  remittance_allocation_not_found: "We couldn't find that mapping on this remittance.",
  remittance_allocation_reversed: "This mapping was already undone.",
  certificates_not_in_pack: "Your country pack has no realisation certificate to import.",
  certificate_unreadable: "We couldn't read this file: {detail}",
  certificate_columns: "This file doesn't have the certificate columns we expect: {detail}",
  certificate_empty: "This file has no certificates.",
  credit_amount_required: "Record the amount credited before marking the claim received.",
  // P1 resources (not in openapi.json yet): the same voice.
  forward_not_found: "We couldn't find that forward contract.",
  forward_closed: "This forward contract is {status}.",
  forward_exceeds_balance: "That uses more than is left on the contract ({balance}).",
  forward_matured: "This contract matured on {date}. Roll it over or cancel it.",
  forward_rollover_date: "Roll over to a date after the current maturity ({date}).",
  forward_maturity_before_booking: "The maturity date can't be before the booking date.",
  forward_payment_currency: "That payment is in {currency}; this contract sells {base}.",
  forward_utilisation_not_found: "We couldn't find that utilisation.",
  exceeds_payment: "That uses more than is left on the receipt ({amount}).",
  fx_contract_dates: "The maturity date can't be before the booking date.",
  fx_contract_currencies: "Choose two different ISO 4217 currencies: the one sold forward and the one bought.",
  rollover_date: "Roll over to a date after the current maturity, {date}.",
  payment_currency_mismatch: "That payment is in {currency}; this contract sells {base}.",
  vendor_bill_not_found: "We couldn't find that vendor bill.",
  vendor_bill_duplicate: "Bill {bill_no} from this vendor is already recorded.",
  vendor_bill_allocation_total: "Allocations add up to {allocated}; the bill is {total}.",
  vendor_bill_no_lines: "Add at least one charge line.",
  vendor_bill_paid_exceeds: "That's more than the bill ({total}).",
  vendor_bill_has_allocations: "This bill is allocated to closed shipments.",
  request_not_found: "We couldn't find that request.",
  request_needs_declarations: "Choose at least one shipping bill.",
  request_extension_date: "Ask for a date after the current deadline ({deadline}).",
  request_amount_exceeds: "That's more than is still to be realised ({outstanding}).",
  request_reason_required: "Give a reason for the request.",
  request_closed: "This request is already {status}.",
  request_not_draft: "Only a draft request can be changed or sent.",
  request_not_in_pack: "Your country pack has no rule for this kind of request yet.",
  request_contacts_required: "Choose at least one contact at the bank.",
  letter_missing: "Draft the letter first.",
  letter_not_final: "Finalise the letter first.",
  bank_party_role: "Choose a party that is a bank.",
  scrip_not_found: "We couldn't find that scrip.",
  scrip_expired: "This scrip expired on {date}.",
  scrip_exceeds_balance: "That uses more than is left on the scrip ({balance}).",
  licence_not_found: "We couldn't find that licence.",
  licence_link_duplicate: "This line is already linked to the licence.",
  licence_link_exceeds: "That imports more than the licence allows ({remaining} left).",
  licence_expired: "The licence's import validity ended on {date}.",
} as const;

export type MoneyCopyKey = keyof typeof MONEY_COPY;

export const INVOICE_STATUS_LABELS = {
  draft: "Draft",
  open: "Open",
  partially_paid: "Partly paid",
  paid: "Paid",
  credited: "Fully credited",
  cancelled: "Cancelled",
} as const;

export const INVOICE_NOTE_KIND_LABELS = { credit: "Credit note", debit: "Debit note" } as const;
export const INVOICE_NOTE_STATUS_LABELS = { issued: "Issued", cancelled: "Cancelled" } as const;
export const PAYMENT_STATUS_LABELS = { unallocated: "Not matched yet", partially_allocated: "Partly matched", allocated: "Matched" } as const;
export const REMITTANCE_STATUS_LABELS = { unallocated: "Not mapped yet", partially_allocated: "Partly mapped", allocated: "Mapped" } as const;
export const CERTIFICATE_STATUS_LABELS = { active: "Active", cancelled: "Cancelled by the issuer" } as const;
export const CERTIFICATE_MATCH_LABELS = {
  matched: "Matched",
  unmatched: "Not matched yet",
  ambiguous: "Matches more than one way",
  skipped: "Not matched (cancelled)",
} as const;
export const CERTIFICATE_MATCH_NOTES = {
  no_record: "No open realisation has this shipping bill or invoice number in {currency}.",
  amount_mismatch: "The realised value doesn't add up to the open realisations it names.",
  ambiguous: "More than one set of realisations adds up to this value; record it by hand.",
  cancelled: "The issuer cancelled this certificate.",
} as const;
export const REMINDER_STATE_LABELS = { due: "Due soon", overdue: "Overdue" } as const;
export const BUCKET_LABELS = {
  current: "Not due yet",
  "1_30": "1-30 days late",
  "31_60": "31-60 days late",
  "61_90": "61-90 days late",
  "90_plus": "Over 90 days late",
} as const;
export const INCENTIVE_STATUS_LABELS = {
  eligible: "Ready to claim",
  blocked: "Blocked",
  claimed: "Claimed",
  sanctioned: "Sanctioned",
  received: "Received",
  rejected: "Rejected",
  expired: "Expired",
} as const;
export const MATCH_KIND_LABELS = {
  exact: "Exact match",
  bank_charges: "Short by bank charges",
  partial: "Part payment",
  multi_invoice: "Pays several invoices",
  overpayment: "Pays more than is due",
  currency_mismatch: "Different currency",
} as const;
export const MATCH_REASONS = {
  amount_exact: "Amount matches exactly",
  short_bank_charges: "Short {shortfall} · bank charges, confirm",
  partial_payment: "Part payment, {remaining} still due",
  overpayment: "{excess} more than is due, kept as a credit",
  several_invoices: "Covers {count} invoices",
  reference_match: "Mentions {reference}",
  buyer_match: "Paid by {buyer}",
  payer_name_match: "Payer name looks like {buyer}",
  fx_converted: "Converted from {from} to {to} at the recorded rate",
  no_fx_rate: "Paid in {from}, invoiced in {to}: add an exchange rate first",
  duplicate_reference: "Another payment has the same bank reference",
  other_buyer: "Paid by someone other than {buyer}",
} as const;
export const PATTERN_LABELS = {
  not_enough_history: "Not enough payment history yet",
  on_time: "Usually pays on time",
  late: "Usually pays {days} days late",
  early: "Usually pays {days} days early",
} as const;
export const REMINDER_TONE_LABELS = {
  courtesy: "Friendly heads-up",
  friendly: "Friendly reminder",
  firm: "Firm reminder",
  final: "Final reminder",
} as const;
export const REALISATION_STATUS_LABELS = { open: "In progress", complete: "Complete", cancelled: "Cancelled (payment match undone)" } as const;

/** Deterministic reminder drafts (backend REMINDER_TEMPLATES). Never include bank details. */
export const REMINDER_TEMPLATES = {
  courtesy: {
    subject: "Invoice {invoice} is due on {due}",
    body: "Dear {greeting},\n\nA quick note that invoice {invoice} for {amount} is due on {due}. If payment is already on its way, thank you.\n\nKind regards,\n{company}",
  },
  friendly: {
    subject: "Reminder: invoice {invoice} ({amount})",
    body: "Dear {greeting},\n\nOur records show invoice {invoice} for {amount}, due on {due}, is still open ({days} days past due). Could you let us know when we can expect payment? If it has already been sent, please share the bank reference.\n\nKind regards,\n{company}",
  },
  firm: {
    subject: "Overdue: invoice {invoice} ({amount}), {days} days past due",
    body: "Dear {greeting},\n\nInvoice {invoice} for {amount} was due on {due} and is now {days} days overdue. Please arrange payment this week and send us the remittance details.\n\nRegards,\n{company}",
  },
  final: {
    subject: "Final reminder: invoice {invoice} ({amount}) is {days} days overdue",
    body: "Dear {greeting},\n\nDespite our earlier reminders, invoice {invoice} for {amount}, due on {due}, remains unpaid after {days} days. Please settle it within 7 days or contact us to agree a date; otherwise we will have to hold further shipments.\n\nRegards,\n{company}",
  },
} as const;

/** Fill `{name}` placeholders. */
export function fillCopy(text: string, params: Record<string, string | number> = {}): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => (k in params ? String(params[k]) : `{${k}}`));
}
