/**
 * The backend's English labels (`app/core/copy.py`) for the AI layer's enums. The API sends these in `*_label`
 * fields; the mock adapters use this table to fill them the same way. Screens render through the `ai` message
 * catalogue (`messages/en/ai.json`), which has a key for every value here (checked by a test).
 */
import type { ActionType, ApprovalStatus, AutomationKey, AutonomyLevel, DeskKey, RecipientClass, RouteReason } from "./catalogue";

export const ACTION_LABELS: Record<ActionType, string> = {
  send_message: "Send a message",
  send_reminder: "Send a reminder",
  send_document: "Send a document",
  send_buyer_update: "Send a shipment update to the buyer",
  request_amendment: "Request a correction",
  send_payment_reminder: "Send a payment reminder",
  submit_shipping_instructions: "Submit shipping instructions",
  finalize_document: "Finalize a document",
  select_freight_quote: "Choose a freight quote",
  move_money: "Move money",
  change_bank_details: "Change bank details",
  government_filing: "File with a government system",
  accept_lc_amendment: "Accept an LC amendment",
  change_buyer_commitment: "Change price, quantity or dates agreed with the buyer",
  delete_data: "Delete data",
  confirm_memory: "Remember a fact learned by AI",
  adopt_rule: "Add a suggested document rule",
  apply_record_change: "Update a record with what AI read",
  submit_lc_application: "Submit an LC application to the bank",
  save_to_drive: "Save documents to your drive",
  accept_lc_discrepancies: "Accept documents with discrepancies under an LC",
  submit_booking_request: "Send a booking request to a partner's AI",
  verify_agent_endpoint: "Verify a connected AI's address",
  approve_report_schedule: "Approve a report schedule to an outside address",
};

export const RECIPIENT_CLASS_LABELS: Record<RecipientClass, string> = {
  regular_forwarder: "Forwarders and logistics partners",
  customer: "Customers",
  supplier: "Suppliers",
  bank: "Banks",
  government: "Government systems",
  new_recipient: "New recipients",
  own_storage: "Your own drive",
  other: "Internal",
};

export const LEVEL_LABELS: Record<AutonomyLevel, string> = {
  always_ask: "Always ask",
  ask_if_unsure: "Ask if unsure",
  act_then_tell: "Act, then tell me",
};

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  pending: "Waiting for you",
  approved: "Approved",
  edited_and_approved: "Edited and approved",
  rejected: "Rejected",
  expired: "Expired",
  cancelled: "Undone",
};

export const ROUTE_REASON_LABELS: Record<RouteReason, string> = {
  never_automatic: "This always needs a person's approval.",
  first_contact: "This is the first message to this recipient.",
  sensitive_recipient: "Messages to this recipient always need approval.",
  risk_flags: "Suggested by AI, with something to check first.",
  no_policy: "You haven't allowed this to run on its own.",
  policy_mismatch: "You haven't allowed this to run on its own.",
  always_ask: "You asked to approve these yourself.",
  low_confidence: "The AI isn't sure enough to do this on its own.",
  conditions_not_met: "This falls outside what you allowed to run on its own.",
  policy_allows: "Done for you, as you allowed.",
  sent_by_person: "Written and sent by a person.",
  allowance_exhausted: "This month's allowance for automatic actions is used up, so this waits for you.",
  untrusted_trigger: "Prompted by an outside message or document, so a person checks it first.",
  ai_free_text: "Worded by AI rather than your own template, so a person reads it first.",
  no_gate: "This can't run on its own yet: it hasn't earned that level.",
  policy_daily_cap: "It reached today's limit for running on its own, so a person checks it.",
  workspace_daily_cap: "Your workspace reached today's limit for actions run on their own, so a person checks it.",
  anomaly_hold: "Far more ran on its own today than usual, so a person checks this one first.",
};

export const AUTOMATION_NAMES: Record<AutomationKey, string> = {
  smart_inbox: "Smart inbox",
  document_reading: "Document reading",
  document_check: "Document check",
  document_drafting: "Document drafting",
  follow_ups: "Follow-ups",
  freight_quotes: "Freight quotes",
  live_tracking: "Live tracking",
  collections: "Collections",
  purser: "Purser",
  documentation_desk: "Documentation desk",
  logistics_desk: "Logistics desk",
  collections_desk: "Collections desk",
  sales_desk: "Sales desk",
  external_agents: "Connected AI",
};

export const DESK_NAMES: Record<DeskKey, string> = {
  documentation: "Documentation desk",
  logistics: "Logistics desk",
  collections: "Collections desk",
  sales: "Sales desk",
};

/** Risk flags the platform and the scanners raise, with the labels the API sends in `risk_labels`. */
export const RISK_FLAG_LABELS: Record<string, string> = {
  first_contact: "First message to this recipient",
  scan_blocked: "Blocked by the outbound check",
  chat_draft: "Drafted in Purser at your request",
  untrusted_context: "Drafted after reading outside messages or documents: check it closely",
  untrusted_trigger: "Triggered by an outside message",
  ai_free_text: "Worded by AI, not from a template",
  above_limit: "Above your approval limit",
  owner_required: "Needs the owner: at or above the payment threshold",
  limit_currency: "Your approval limit is in another currency",
  large_payment: "At or above your payment threshold",
  bank_detail_change: "Changes bank details",
  payee_unverified: "The payee's bank account isn't verified",
  lookalike_domain: "Sender's address looks like a known contact's",
  urgency_pressure: "Pressure to act fast",
  voice_origin: "Drafted from a voice note",
  translated: "Translated by AI",
  other_customer_price: "Mentions a price quoted to another customer",
  bank_details_to_non_bank: "Contains bank details, and the recipient isn't a bank",
  unexpected_link: "Contains a link to an unknown website",
  injected_instructions: "Contains text that reads like instructions to the AI",
  blocking_discrepancy: "The document check found a blocking discrepancy",
};

export const LEVEL_SUGGESTION_TEXT = {
  raise: (count: number, level: AutonomyLevel) => `You approved the last ${count} without changes. Let it run as "${LEVEL_LABELS[level]}"?`,
  lower: (_count: number, level: AutonomyLevel) => `You rejected the last one. Switch to "${LEVEL_LABELS[level]}"?`,
};
