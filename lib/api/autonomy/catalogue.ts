/**
 * The fixed vocabulary of the AI layer, mirrored from the backend so screens and mocks apply the same rules:
 * `app/core/approval_constants.py` (action specs, NEVER_AUTOMATIC, what each automation may propose, the level
 * ladder) and ADR 0210 (desks, feature keys, autonomy gates). Pure data, no I/O.
 *
 * If the backend adds a value, the exhaustiveness checks at the bottom fail to compile until it is added here.
 */
import type { Schema } from "@/lib/api/core/typed";

export type ActionType = Schema<"ActionType">;
export type AutomationKey = Schema<"AutomationKey">;
export type RecipientClass = Schema<"RecipientClass">;
export type AutonomyLevel = Schema<"AutonomyLevel">;
export type ApprovalStatus = Schema<"ApprovalStatus">;
export type ApprovalRoute = Schema<"ApprovalRoute">;
export type RouteReason = Schema<"RouteReason">;
export type ApprovalTab = Schema<"ApprovalTab">;
export type Channel = Schema<"Channel">;
export type AIFeature = Schema<"AIFeature">;

/* ------------------------------------------------------------------ lists */

export const ACTION_TYPES = [
  "send_message",
  "send_reminder",
  "send_document",
  "send_buyer_update",
  "request_amendment",
  "send_payment_reminder",
  "submit_shipping_instructions",
  "finalize_document",
  "select_freight_quote",
  "move_money",
  "change_bank_details",
  "government_filing",
  "accept_lc_amendment",
  "change_buyer_commitment",
  "delete_data",
  "confirm_memory",
  "adopt_rule",
  "apply_record_change",
  "submit_lc_application",
  "save_to_drive",
  "accept_lc_discrepancies",
  "submit_booking_request",
  "verify_agent_endpoint",
  "approve_report_schedule",
] as const satisfies readonly ActionType[];

export const AUTOMATION_KEYS = [
  "smart_inbox",
  "document_reading",
  "document_check",
  "document_drafting",
  "follow_ups",
  "freight_quotes",
  "live_tracking",
  "collections",
  "purser",
] as const satisfies readonly AutomationKey[];

/** The four desk switches the backend also lists as automation keys (ADR 0456). Not shown as automations. */
export const DESK_AUTOMATION_KEYS = ["documentation_desk", "logistics_desk", "collections_desk", "sales_desk"] as const satisfies readonly AutomationKey[];

/** Automation keys that are neither a desk nor a per-record automation: outside AI agents talking to us. Not shown as automations. */
export const OTHER_AUTOMATION_KEYS = ["external_agents"] as const satisfies readonly AutomationKey[];

/** Most permissive last in the matrix columns: people first, then partners, then the sensitive classes. */
export const RECIPIENT_CLASSES = ["regular_forwarder", "supplier", "customer", "bank", "other", "government", "new_recipient", "own_storage"] as const satisfies readonly RecipientClass[];

/** Most cautious first; earned-autonomy suggestions move one step along this ladder (backend LEVEL_LADDER). */
export const LEVEL_LADDER = ["always_ask", "ask_if_unsure", "act_then_tell"] as const satisfies readonly AutonomyLevel[];

export const APPROVAL_STATUSES = ["pending", "approved", "edited_and_approved", "rejected", "expired", "cancelled"] as const satisfies readonly ApprovalStatus[];
export const APPROVED_STATUSES: ReadonlySet<ApprovalStatus> = new Set(["approved", "edited_and_approved"]);

export const ROUTE_REASONS = [
  "never_automatic",
  "first_contact",
  "sensitive_recipient",
  "risk_flags",
  "no_policy",
  "policy_mismatch",
  "always_ask",
  "low_confidence",
  "conditions_not_met",
  "policy_allows",
  "sent_by_person",
  "allowance_exhausted",
  "untrusted_trigger",
  "ai_free_text",
  "no_gate",
  "policy_daily_cap",
  "workspace_daily_cap",
  "anomaly_hold",
] as const satisfies readonly RouteReason[];

export const APPROVAL_TABS = ["all", "deadline_risk", "money", "decisions"] as const satisfies readonly ApprovalTab[];

/* ------------------------------------------------------------------ rules */

/** Never automatic, whatever the policy (ADR 0026 §3, ADR 0210 §11). Shown permanently on the autonomy screen. */
export const NEVER_AUTOMATIC: ReadonlySet<ActionType> = new Set<ActionType>([
  "move_money",
  "change_bank_details",
  "government_filing",
  "accept_lc_amendment",
  "change_buyer_commitment",
  "delete_data",
  "confirm_memory",
  "adopt_rule",
  "submit_lc_application",
  "accept_lc_discrepancies",
  "submit_booking_request",
  "verify_agent_endpoint",
  "approve_report_schedule",
]);

/** Recipient classes no policy may make automatic. */
export const SENSITIVE_RECIPIENT_CLASSES: ReadonlySet<RecipientClass> = new Set<RecipientClass>(["government", "new_recipient"]);

export interface ActionSpec {
  sendsMessage: boolean;
  /** Carries a money value; approvers' limits apply. */
  affectsMoney: boolean;
  /** A decision (Approvals "Decisions" tab) rather than a message. */
  isDecision: boolean;
  /** Applied inside EximFlow when approved (no outbox item, so no undo window). */
  appliesInternally: boolean;
}

const spec = (sendsMessage: boolean, o: Partial<Omit<ActionSpec, "sendsMessage">> = {}): ActionSpec => ({
  sendsMessage,
  affectsMoney: o.affectsMoney ?? false,
  isDecision: o.isDecision ?? false,
  appliesInternally: o.appliesInternally ?? false,
});

export const ACTION_SPECS: Record<ActionType, ActionSpec> = {
  send_message: spec(true),
  send_reminder: spec(true),
  send_document: spec(true),
  send_buyer_update: spec(true),
  request_amendment: spec(true),
  send_payment_reminder: spec(true),
  submit_shipping_instructions: spec(true),
  finalize_document: spec(false, { isDecision: true }),
  select_freight_quote: spec(false, { affectsMoney: true, isDecision: true }),
  move_money: spec(false, { affectsMoney: true, isDecision: true }),
  change_bank_details: spec(false, { isDecision: true, appliesInternally: true }),
  government_filing: spec(false, { isDecision: true }),
  accept_lc_amendment: spec(false, { affectsMoney: true, isDecision: true }),
  change_buyer_commitment: spec(false, { affectsMoney: true, isDecision: true }),
  delete_data: spec(false, { isDecision: true }),
  confirm_memory: spec(false, { isDecision: true, appliesInternally: true }),
  adopt_rule: spec(false, { isDecision: true, appliesInternally: true }),
  apply_record_change: spec(false, { isDecision: true, appliesInternally: true }),
  submit_lc_application: spec(false, { affectsMoney: true, isDecision: true, appliesInternally: true }),
  save_to_drive: spec(false),
  accept_lc_discrepancies: spec(false, { affectsMoney: true, isDecision: true, appliesInternally: true }),
  submit_booking_request: spec(false, { affectsMoney: true, isDecision: true }),
  verify_agent_endpoint: spec(false, { isDecision: true, appliesInternally: true }),
  approve_report_schedule: spec(false, { isDecision: true, appliesInternally: true }),
};

/** Message fields a person may change while approving (backend MESSAGE_EDITABLE_FIELDS). Recipients never. */
export const MESSAGE_EDITABLE_FIELDS = ["subject", "body", "attachments"] as const;

/** What each automation may propose (backend AUTOMATION_ACTIONS). Purser drafts on request, so anything. */
export const AUTOMATION_ACTIONS: Record<AutomationKey, readonly ActionType[]> = {
  smart_inbox: ["send_message"],
  document_reading: ["finalize_document"],
  document_check: ["request_amendment", "send_message"],
  document_drafting: ["send_document", "finalize_document", "submit_shipping_instructions", "government_filing", "save_to_drive"],
  follow_ups: ["send_reminder", "send_message"],
  freight_quotes: ["select_freight_quote", "send_message"],
  live_tracking: ["send_buyer_update", "send_message"],
  collections: ["send_payment_reminder", "request_amendment", "government_filing", "submit_lc_application"],
  purser: ACTION_TYPES,
  documentation_desk: ["request_amendment", "send_document", "send_message", "send_reminder", "finalize_document", "apply_record_change", "government_filing"],
  logistics_desk: ["send_reminder", "send_message", "submit_shipping_instructions", "send_buyer_update", "select_freight_quote", "apply_record_change"],
  collections_desk: ["send_payment_reminder", "request_amendment", "send_message"],
  sales_desk: ["send_message", "send_reminder", "send_document"],
  external_agents: ["send_message", "send_buyer_update", "send_document"],
};

export function mayPropose(automation: AutomationKey, action: ActionType): boolean {
  return AUTOMATION_ACTIONS[automation].includes(action);
}

/** Default `ask_if_unsure` threshold when a policy sets none (backend DEFAULT_CONFIDENCE_THRESHOLD). */
export const DEFAULT_CONFIDENCE_THRESHOLD = "0.90";
/** Approvals in a row without edits before a raise is suggested (backend DEFAULT_RAISE_AFTER). */
export const DEFAULT_RAISE_AFTER = 20;
/** Condition keys a policy may use; anything else makes it not match (fail closed). */
export const CONDITION_KEYS: ReadonlySet<string> = new Set(["channels", "party_ids", "max_amount", "currency"]);
/** Automatic actions wait this long in the outbox before sending (backend outbox_undo_window_s). */
export const UNDO_WINDOW_SECONDS = 30;
/** The Approvals "Deadline risk" tab: expiring within this many hours (backend DEADLINE_RISK_WINDOW). */
export const DEADLINE_RISK_HOURS = 24;

/* ------------------------------------------------------------------ desks (ADR 0210 §4.1) */

export const DESK_KEYS = ["documentation", "logistics", "collections", "sales"] as const;
export type DeskKey = (typeof DESK_KEYS)[number];
/** The feature switch of each desk (`off | shadow | on`). Not in the AIFeature enum yet (AG1). */
export type DeskFeatureKey = `${DeskKey}_desk`;
export const deskFeatureKey = (desk: DeskKey): DeskFeatureKey => `${desk}_desk`;

/** Mode of an AI feature or desk (ADR 0210 §6): shadow runs the AI without showing or sending anything. */
export type FeatureMode = "off" | "shadow" | "on";

/**
 * Which desk an automation's proposals belong to, for "grouped by desk" when the approval doesn't carry its
 * desk yet (approvals gain `desk_case_id` in AG1). Smart inbox and Purser follow the record they are about.
 */
const DESK_OF_AUTOMATION: Record<AutomationKey, DeskKey | null> = {
  smart_inbox: null,
  document_reading: "documentation",
  document_check: "documentation",
  document_drafting: "documentation",
  follow_ups: "logistics",
  freight_quotes: "logistics",
  live_tracking: "logistics",
  collections: "collections",
  purser: null,
  documentation_desk: "documentation",
  logistics_desk: "logistics",
  collections_desk: "collections",
  sales_desk: "sales",
  external_agents: null,
};

const DESK_OF_SUBJECT: Record<string, DeskKey> = {
  shipment: "logistics",
  document: "documentation",
  letter_of_credit: "documentation",
  customs_declaration: "documentation",
  invoice: "collections",
  payment: "collections",
  inward_remittance: "collections",
  requirement: "sales",
  quotation: "sales",
  sales_order: "sales",
};

export function deskOf(a: { desk?: DeskKey | null; automation?: AutomationKey | null; subject_type?: string | null; action_type?: ActionType }): DeskKey | null {
  if (a.desk) return a.desk;
  if (a.action_type === "send_payment_reminder") return "collections";
  const byAutomation = a.automation ? DESK_OF_AUTOMATION[a.automation] : null;
  if (byAutomation) return byAutomation;
  return (a.subject_type && DESK_OF_SUBJECT[a.subject_type]) || null;
}

/** The jobs each desk plans over (ADR 0210 §4.1 "starts jobs"), for the desk page and the runs filter. */
export const DESK_JOBS: Record<DeskKey, readonly AutomationKey[]> = {
  documentation: ["document_reading", "document_check", "document_drafting"],
  logistics: ["follow_ups", "freight_quotes", "live_tracking"],
  collections: ["collections"],
  sales: ["smart_inbox"],
};

/** Outward action types each desk may propose (ADR 0210 §4.1), for its autonomy panel. */
export const DESK_ACTIONS: Record<DeskKey, readonly ActionType[]> = {
  documentation: ["request_amendment", "send_document", "send_message", "send_reminder", "finalize_document", "government_filing"],
  logistics: ["send_reminder", "send_message", "submit_shipping_instructions", "send_buyer_update", "select_freight_quote"],
  collections: ["send_payment_reminder", "request_amendment", "send_message"],
  sales: ["send_message", "send_reminder", "send_document"],
};

/* ------------------------------------------------------------------ autonomy gates (ADR 0210 §5.1) */

export interface Gate {
  /** Order in which jobs earn autonomy (1 first). */
  order: number;
  /** The highest level this gate can grant. */
  maxLevel: AutonomyLevel;
  minSamples: number;
  /** Wilson 95% lower bound of the approve-as-is / shadow-match rate, as a decimal string. */
  minLowerBound: string;
  /** pass^5 on the golden set. */
  minGolden: string;
  capPerDay: number;
}

export type GateKey = `${ActionType}:${RecipientClass}`;
export const gateKey = (action: ActionType, recipientClass: RecipientClass): GateKey => `${action}:${recipientClass}`;

/** Gates live in backend code (`app/core/autonomy_gates.py`). An action × class with no gate can never be raised. */
export const GATES: Partial<Record<GateKey, Gate>> = {
  "send_reminder:regular_forwarder": { order: 1, maxLevel: "act_then_tell", minSamples: 30, minLowerBound: "0.95", minGolden: "0.99", capPerDay: 20 },
  "send_reminder:supplier": { order: 2, maxLevel: "act_then_tell", minSamples: 50, minLowerBound: "0.95", minGolden: "0.99", capPerDay: 20 },
  "send_reminder:other": { order: 3, maxLevel: "act_then_tell", minSamples: 50, minLowerBound: "0.95", minGolden: "0.99", capPerDay: 20 },
  "send_buyer_update:customer": { order: 4, maxLevel: "act_then_tell", minSamples: 100, minLowerBound: "0.98", minGolden: "0.995", capPerDay: 10 },
  "send_payment_reminder:customer": { order: 5, maxLevel: "ask_if_unsure", minSamples: 100, minLowerBound: "0.98", minGolden: "0.995", capPerDay: 10 },
  "submit_shipping_instructions:regular_forwarder": { order: 6, maxLevel: "ask_if_unsure", minSamples: 100, minLowerBound: "0.98", minGolden: "0.995", capPerDay: 10 },
};

export function gateFor(action: ActionType, recipientClass: RecipientClass): Gate | null {
  return GATES[gateKey(action, recipientClass)] ?? null;
}

/** Reject reason codes (ADR 0210 §5.3); the first four are critical and demote the exact policy at once. */
export const REJECT_REASON_CODES = ["wrong_recipient", "wrong_record", "wrong_fact", "wrong_language", "duplicate", "not_needed", "tone", "other"] as const satisfies readonly Schema<"RejectReasonCode">[];
export type RejectReasonCode = (typeof REJECT_REASON_CODES)[number];
export const CRITICAL_REASON_CODES: ReadonlySet<RejectReasonCode> = new Set(["wrong_recipient", "wrong_record", "wrong_fact", "wrong_language"]);

/** Where a fact that triggered a proposal came from (ADR 0210 §4.2), least trusted last. */
export const PROVENANCES = ["person", "master_data", "deterministic", "external_system", "ai_trusted_input", "ai_untrusted_input"] as const;
export type Provenance = (typeof PROVENANCES)[number];
export type ContentProvenance = "template" | "ai_text" | "ai_text_untrusted_context";

/* ------------------------------------------------------------------ exhaustiveness */

type Missing<All, Listed> = Exclude<All, Listed>;
type AssertNever<T extends never> = T;
export type _ActionTypesComplete = AssertNever<Missing<ActionType, (typeof ACTION_TYPES)[number]>>;
export type _AutomationsComplete = AssertNever<Missing<AutomationKey, (typeof AUTOMATION_KEYS)[number] | (typeof DESK_AUTOMATION_KEYS)[number] | (typeof OTHER_AUTOMATION_KEYS)[number]>>;
export type _RecipientClassesComplete = AssertNever<Missing<RecipientClass, (typeof RECIPIENT_CLASSES)[number]>>;
export type _StatusesComplete = AssertNever<Missing<ApprovalStatus, (typeof APPROVAL_STATUSES)[number]>>;
export type _RouteReasonsComplete = AssertNever<Missing<RouteReason, (typeof ROUTE_REASONS)[number]>>;
