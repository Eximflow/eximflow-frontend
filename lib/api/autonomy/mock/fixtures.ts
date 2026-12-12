/**
 * Synthetic autonomy data for the demo workspace (Demo Exports, trading worldwide): policies with their
 * earned-autonomy stats, gate evidence, shadow-mode accuracy and disagreement samples. Times are relative to now.
 */
import { DAY, HOUR, MIN, dayFromNow, fromNow } from "@/lib/api/core/mock";
import { DEMO_IDENTITIES } from "@/lib/auth/demo";
import type { ActionType, AutomationKey, AutonomyLevel, RecipientClass } from "../catalogue";
import { wilson } from "../logic/stats";
import type { AccuracyJobRead, AccuracyRead, AiWorkspaceSettings, GateEvidence, JobKey, RateRead, ShadowSample, ShadowVerdict } from "../types";
import type { PolicyStats } from "../types";
import { fixtureId } from "./actor";

export const ASHA = DEMO_IDENTITIES.demo_owner;
export const VIKRAM = DEMO_IDENTITIES.demo_admin;
export const PRIYA = DEMO_IDENTITIES.demo_ops;

/** Policy ids, so other mocks (approvals, desks) can point at the policy that routed an item. */
export const POLICY_IDS = {
  remindersForwarders: fixtureId(0xb0, 1),
  remindersSuppliers: fixtureId(0xb0, 2),
  remindersOther: fixtureId(0xb0, 3),
  messagesForwarders: fixtureId(0xb0, 4),
  buyerUpdates: fixtureId(0xb0, 5),
  trackingMessages: fixtureId(0xb0, 6),
  paymentReminders: fixtureId(0xb0, 7),
  amendmentsForwarders: fixtureId(0xb0, 8),
  amendmentsSuppliers: fixtureId(0xb0, 9),
  shippingInstructions: fixtureId(0xb0, 10),
  documentsToCustomers: fixtureId(0xb0, 11),
  inboxReplies: fixtureId(0xb0, 12),
  freightChoice: fixtureId(0xb0, 13),
  finalizeRead: fixtureId(0xb0, 14),
  brokerCorrections: fixtureId(0xb0, 15),
} as const;

export interface PolicyRow {
  id: string;
  automation: AutomationKey;
  action_type: ActionType;
  recipient_class: RecipientClass;
  level: AutonomyLevel;
  conditions: Record<string, unknown>;
  confidence_threshold: string | null;
  stats: PolicyStats;
  version: number;
  updated_at: string;
  updated_by: string | null;
  demoted_at: string | null;
  demoted_reason: PolicyRowDemotion;
  max_auto_per_day: number | null;
}
type PolicyRowDemotion = "critical_error" | "scan_blocked" | "gate_reset" | null;

function stats(consecutive: number, asIs: number, edited: number, rejected: number, lastRejectionDaysAgo: number | null, lastDecisionHoursAgo: number | null, lastWasRejection = false): PolicyStats {
  const lastDecision = lastDecisionHoursAgo === null ? null : fromNow(-lastDecisionHoursAgo * HOUR);
  return {
    consecutive_approved_as_is: consecutive,
    approved_as_is_total: asIs,
    edited_total: edited,
    rejected_total: rejected,
    last_rejection_at: lastWasRejection ? lastDecision : lastRejectionDaysAgo === null ? null : fromNow(-lastRejectionDaysAgo * DAY),
    last_decision_at: lastDecision,
  };
}

function row(id: string, automation: AutomationKey, action: ActionType, rc: RecipientClass, level: AutonomyLevel, s: PolicyStats, o: Partial<PolicyRow> = {}): PolicyRow {
  return {
    id,
    automation,
    action_type: action,
    recipient_class: rc,
    level,
    conditions: {},
    confidence_threshold: null,
    stats: s,
    version: 1,
    updated_at: fromNow(-20 * DAY),
    updated_by: ASHA.userId,
    demoted_at: null,
    demoted_reason: null,
    max_auto_per_day: null,
    ...o,
  };
}

export function policyFixtures(): PolicyRow[] {
  const P = POLICY_IDS;
  return [
    row(P.remindersForwarders, "follow_ups", "send_reminder", "regular_forwarder", "act_then_tell", stats(46, 212, 9, 2, 41, 3), {
      conditions: { channels: ["email"] },
      version: 4,
      updated_at: fromNow(-12 * DAY),
      max_auto_per_day: 20,
    }),
    row(P.remindersSuppliers, "follow_ups", "send_reminder", "supplier", "ask_if_unsure", stats(23, 64, 6, 1, 30, 5), {
      confidence_threshold: "0.92",
      version: 3,
      updated_at: fromNow(-9 * DAY),
      updated_by: VIKRAM.userId,
    }),
    row(P.remindersOther, "follow_ups", "send_reminder", "other", "always_ask", stats(31, 58, 4, 0, null, 8), { updated_by: null, updated_at: fromNow(-60 * DAY) }),
    row(P.messagesForwarders, "follow_ups", "send_message", "regular_forwarder", "always_ask", stats(7, 33, 11, 3, 6, 26), { updated_by: null, updated_at: fromNow(-45 * DAY) }),
    row(P.buyerUpdates, "live_tracking", "send_buyer_update", "customer", "ask_if_unsure", stats(12, 88, 7, 1, 19, 2), {
      conditions: { party_ids: [fixtureId(0xc0, 1), fixtureId(0xc0, 4)] },
      confidence_threshold: "0.95",
      version: 2,
      updated_at: fromNow(-19 * DAY),
    }),
    row(P.trackingMessages, "live_tracking", "send_message", "regular_forwarder", "always_ask", stats(0, 14, 5, 2, null, 30, true), { updated_by: null, updated_at: fromNow(-50 * DAY) }),
    row(P.paymentReminders, "collections", "send_payment_reminder", "customer", "ask_if_unsure", stats(0, 41, 8, 2, null, 20, true), {
      conditions: { max_amount: "25000", currency: "USD" },
      version: 3,
      updated_at: fromNow(-16 * DAY),
    }),
    row(P.amendmentsForwarders, "document_check", "request_amendment", "regular_forwarder", "always_ask", stats(18, 47, 12, 3, 11, 4), { updated_by: null, updated_at: fromNow(-70 * DAY) }),
    row(P.amendmentsSuppliers, "document_check", "request_amendment", "supplier", "always_ask", stats(4, 19, 6, 1, 8, 40), { updated_by: null, updated_at: fromNow(-70 * DAY) }),
    row(P.shippingInstructions, "document_drafting", "submit_shipping_instructions", "regular_forwarder", "always_ask", stats(2, 37, 3, 1, 3, 30), {
      version: 5,
      updated_at: fromNow(-3 * DAY),
      updated_by: null,
      demoted_at: fromNow(-3 * DAY),
      demoted_reason: "critical_error",
    }),
    row(P.documentsToCustomers, "document_drafting", "send_document", "customer", "always_ask", stats(9, 26, 9, 2, 14, 12), { updated_by: null, updated_at: fromNow(-70 * DAY) }),
    row(P.inboxReplies, "smart_inbox", "send_message", "customer", "always_ask", stats(24, 71, 18, 4, 22, 1), { updated_by: null, updated_at: fromNow(-70 * DAY) }),
    row(P.freightChoice, "freight_quotes", "select_freight_quote", "regular_forwarder", "always_ask", stats(6, 22, 2, 3, 10, 50), { updated_by: null, updated_at: fromNow(-70 * DAY) }),
    row(P.finalizeRead, "document_reading", "finalize_document", "other", "ask_if_unsure", stats(14, 302, 21, 2, 25, 6), {
      confidence_threshold: "0.97",
      version: 2,
      updated_at: fromNow(-33 * DAY),
      updated_by: VIKRAM.userId,
    }),
    row(P.brokerCorrections, "collections", "request_amendment", "other", "always_ask", stats(3, 8, 2, 0, null, 90), { updated_by: null, updated_at: fromNow(-70 * DAY) }),
  ];
}

/* ------------------------------------------------------------------ gate evidence per action × class */

export function evidenceFixtures(): Record<string, GateEvidence> {
  return {
    "send_reminder:regular_forwarder": { samples: 221, lower_bound: "0.9612", critical_errors: 0, last_critical_at: null, golden_pass5: "0.9940" },
    "send_reminder:supplier": { samples: 41, lower_bound: "0.9180", critical_errors: 0, last_critical_at: null, golden_pass5: "0.9920" },
    "send_reminder:other": { samples: 62, lower_bound: "0.9530", critical_errors: 0, last_critical_at: null, golden_pass5: "0.9910" },
    "send_buyer_update:customer": { samples: 96, lower_bound: "0.9560", critical_errors: 0, last_critical_at: null, golden_pass5: "0.9960" },
    "send_payment_reminder:customer": { samples: 51, lower_bound: "0.8710", critical_errors: 1, last_critical_at: fromNow(-20 * HOUR), golden_pass5: "0.9950" },
    "submit_shipping_instructions:regular_forwarder": { samples: 41, lower_bound: "0.8530", critical_errors: 1, last_critical_at: fromNow(-3 * DAY), golden_pass5: "0.9970" },
    "send_message:regular_forwarder": { samples: 47, lower_bound: "0.5810", critical_errors: 0, last_critical_at: null, golden_pass5: null },
    "send_message:customer": { samples: 93, lower_bound: "0.6620", critical_errors: 2, last_critical_at: fromNow(-22 * DAY), golden_pass5: null },
    "request_amendment:regular_forwarder": { samples: 62, lower_bound: "0.6490", critical_errors: 0, last_critical_at: null, golden_pass5: null },
    "finalize_document:other": { samples: 325, lower_bound: "0.9050", critical_errors: 0, last_critical_at: null, golden_pass5: null },
  };
}

/* ------------------------------------------------------------------ accuracy (shadow mode, AI-12) */

/** The 7 jobs the backend measures, with the names and descriptions it sends (`app/core/copy.py`). */
export const SHADOW_JOBS: readonly JobKey[] = ["document_reading", "intake_linking", "intake_intent", "follow_ups", "payment_matching", "freight_quote_reading", "buyer_updates"];

const MODE_LABELS: Record<AccuracyJobRead["mode"], string> = { off: "Off", shadow: "Measuring in the background", on: "On" };

function rate(successes: number, n: number): RateRead {
  const w = wilson(successes, n);
  return { value: w.rate === null ? null : Number(w.rate), n: w.n, successes, lower: Number(w.lower ?? 0), upper: Number(w.upper ?? 0) };
}

interface JobSeed {
  name: string;
  description: string;
  feature: string;
  mode: AccuracyJobRead["mode"];
  /** match, partial, miss, false_positive, no_human_action */
  verdicts: [number, number, number, number, number];
  pending: number;
  /** Runs recorded in the window (compared + pending + the ones still inside their observation window). */
  runs: number;
  critical: number;
  fields?: [successes: number, n: number];
  lastRunHours: number | null;
}

const JOB_SEEDS: Record<JobKey, JobSeed> = {
  document_reading: { name: "Document reading", description: "Each field AI read from a document, compared with what your team typed.", feature: "document_reading", mode: "on", verdicts: [302, 14, 6, 3, 0], pending: 5, runs: 335, critical: 0, fields: [4_812, 4_931], lastRunHours: 2 },
  intake_linking: { name: "Smart inbox: linking conversations", description: "The shipment or order AI would have linked a conversation to, compared with the one your team chose.", feature: "smart_inbox", mode: "on", verdicts: [91, 2, 2, 1, 0], pending: 3, runs: 99, critical: 0, lastRunHours: 5 },
  intake_intent: { name: "Smart inbox: what a message is about", description: "What AI thought a message was about, compared with what your team did next.", feature: "smart_inbox", mode: "shadow", verdicts: [71, 9, 8, 3, 2], pending: 6, runs: 99, critical: 2, lastRunHours: 1 },
  follow_ups: { name: "Follow-ups", description: "Reminders AI would have sent, compared with the chasers your team sent themselves.", feature: "follow_ups", mode: "on", verdicts: [188, 4, 3, 1, 9], pending: 4, runs: 209, critical: 0, lastRunHours: 3 },
  payment_matching: { name: "Payment suggestions from bank advices", description: "The payment AI would have suggested from a bank advice, compared with the payment your team recorded.", feature: "collections", mode: "shadow", verdicts: [49, 5, 3, 1, 1], pending: 4, runs: 63, critical: 1, lastRunHours: 20 },
  freight_quote_reading: { name: "Freight quote reading", description: "The charges AI would have read from a forwarder's reply, compared with the quote your team entered.", feature: "freight_quotes", mode: "shadow", verdicts: [22, 3, 1, 1, 0], pending: 2, runs: 29, critical: 0, fields: [402, 415], lastRunHours: 30 },
  buyer_updates: { name: "Buyer updates from tracking", description: "Updates AI would have sent a buyer, compared with the updates your team sent.", feature: "live_tracking", mode: "off", verdicts: [0, 0, 0, 0, 0], pending: 0, runs: 0, critical: 0, lastRunHours: null },
  // BE #127: copy from app/core/copy/voice_notes.py; no runs seeded.
  voice_note_reading: { name: "Voice notes", description: "The tasks, notes and replies AI would have suggested from a voice note, compared with what your team did.", feature: "voice_notes", mode: "off", verdicts: [0, 0, 0, 0, 0], pending: 0, runs: 0, critical: 0, lastRunHours: null },
};

export function accuracyFixtures(): AccuracyRead {
  const jobs = SHADOW_JOBS.map((job): AccuracyJobRead => {
    const seed = JOB_SEEDS[job];
    const [match, partial, miss, false_positive, no_human_action] = seed.verdicts;
    const compared = match + partial + miss + false_positive + no_human_action;
    const scored = match + partial + miss + false_positive;
    return {
      job,
      name: seed.name,
      description: seed.description,
      feature: seed.feature,
      mode: seed.mode,
      mode_label: MODE_LABELS[seed.mode],
      runs: seed.runs,
      compared,
      pending: seed.pending,
      verdicts: { match, partial, miss, false_positive, no_human_action },
      match_rate: rate(match, scored),
      field_accuracy: seed.fields ? rate(...seed.fields) : null,
      critical_errors: seed.critical,
      critical_error_rate: rate(seed.critical, compared),
      slices: [],
      last_run_at: seed.lastRunHours === null ? null : fromNow(-seed.lastRunHours * HOUR),
    };
  });
  return { date_from: dayFromNow(-29), date_to: dayFromNow(0), confidence: 0.95, jobs, method: "Match rate is the share of compared runs where AI and your team agreed, with a 95% Wilson interval." };
}

/* ------------------------------------------------------------------ shadow samples */

type Out = ShadowSample["output"];
type SampleSeed = {
  job: JobKey;
  hoursAgo: number;
  subject: "shipment" | "invoice" | "document" | "conversation";
  output: Out;
  /** Absent: not compared yet (pending). */
  verdict?: ShadowVerdict;
  critical?: boolean;
  scores?: Record<string, number>;
  action_type?: string;
  recipient_class?: string;
};

const SAMPLE_SEEDS: SampleSeed[] = [
  { job: "follow_ups", hoursAgo: 3, subject: "shipment", action_type: "send_reminder", recipient_class: "regular_forwarder", output: { automation: "follow_ups", summary: "Chase Demo BlueWave Logistics for the VGM (cut-off in 30 h)", channel: "email", route: "ask" }, verdict: "match", scores: { recipient: 1, timing: 1 } },
  { job: "follow_ups", hoursAgo: 9, subject: "shipment", action_type: "send_reminder", recipient_class: "supplier", output: { automation: "follow_ups", summary: "Chase Mombasa Agro Inspect for the phytosanitary certificate", channel: "email", route: "ask" }, verdict: "partial", scores: { recipient: 1, timing: 0.5 } },
  { job: "follow_ups", hoursAgo: 15, subject: "shipment", action_type: "send_reminder", recipient_class: "other", output: { automation: "follow_ups", summary: "Remind Ho Chi Minh Spice Co. about the cargo-ready date", channel: "email", route: "ask" }, verdict: "no_human_action" },
  { job: "follow_ups", hoursAgo: 22, subject: "shipment", action_type: "send_reminder", recipient_class: "regular_forwarder", output: { automation: "follow_ups", summary: "Remind Saigon Cargo Partners about the delivery order", channel: "email", route: "ask" }, verdict: "false_positive" },
  { job: "follow_ups", hoursAgo: 1, subject: "shipment", action_type: "send_reminder", recipient_class: "regular_forwarder", output: { automation: "follow_ups", summary: "Ask Hamburg Süd Agency to confirm the reefer plug-in", channel: "email", route: "ask" } },
  { job: "document_reading", hoursAgo: 2, subject: "document", output: { document_type: "commercial_invoice", fields: [{ key: "invoice_number", value: "CI-0418", status: "auto_accepted" }, { key: "hs_code", value: "0904.21", status: "needs_review" }] }, verdict: "miss", critical: true, scores: { invoice_number: 1, total_amount: 1, hs_code: 0 } },
  { job: "document_reading", hoursAgo: 8, subject: "document", output: { document_type: "bill_of_lading", fields: [{ key: "consignee", value: "Demo Chemie Handel GmbH", status: "auto_accepted" }] }, verdict: "match", scores: { consignee: 1, vessel: 1, port_of_loading: 1 } },
  { job: "document_reading", hoursAgo: 12, subject: "document", output: { document_type: "packing_list", fields: [{ key: "gross_weight", value: "18400 kg", status: "needs_review" }] }, verdict: "partial", scores: { gross_weight: 0.5, packages: 1 } },
  { job: "intake_linking", hoursAgo: 4, subject: "conversation", output: { decision: "link", target_type: "shipment", score: 0.93 }, verdict: "match", scores: { target: 1 } },
  { job: "intake_linking", hoursAgo: 19, subject: "conversation", output: { decision: "link", target_type: "shipment", score: 0.61 }, verdict: "miss", scores: { target: 0 } },
  { job: "intake_intent", hoursAgo: 6, subject: "conversation", output: { intent: "payment_advice", status: "classified", would_hold: false, record_payment: true }, verdict: "miss", critical: true, scores: { intent: 0, record_payment: 0 } },
  { job: "intake_intent", hoursAgo: 26, subject: "conversation", output: { intent: "quote_request", status: "classified", would_hold: false }, verdict: "match", scores: { intent: 1 } },
  { job: "payment_matching", hoursAgo: 11, subject: "invoice", output: { is_payment_advice: true, amount: "12480.00", invoices: [{ matched_by: "reference" }] }, verdict: "partial", scores: { amount: 1, invoice: 0.5 } },
  { job: "payment_matching", hoursAgo: 30, subject: "invoice", output: { is_payment_advice: true, amount: "3100.00", invoices: [{ matched_by: "amount" }] }, verdict: "match", scores: { amount: 1, invoice: 1 } },
  { job: "freight_quote_reading", hoursAgo: 14, subject: "conversation", output: { carrier_name: "Gulf Line Agencies", transit_days: 18, container_count: 2, charges: [{ code: "ocean_freight", unit_amount: "1250.00", currency: "USD" }] }, verdict: "match", scores: { carrier: 1, transit_days: 1, ocean_freight: 1 } },
];

const VERDICT_LABELS: Record<ShadowVerdict, string> = { match: "Same", partial: "Partly the same", miss: "Missed", false_positive: "Not needed", no_human_action: "Nobody acted" };

export function sampleFixtures(): ShadowSample[] {
  return SAMPLE_SEEDS.map((x, i): ShadowSample => {
    const created = fromNow(-x.hoursAgo * HOUR - i * 7 * MIN);
    const scores = x.scores ?? {};
    const match: ShadowSample["match"] = x.verdict
      ? {
          verdict: x.verdict,
          verdict_label: VERDICT_LABELS[x.verdict],
          critical_error: !!x.critical,
          field_scores: scores,
          fields_scored: Object.keys(scores).length,
          fields_matched: Object.values(scores).filter((v) => v >= 1).length,
          details: {},
          human_action_at: x.verdict === "no_human_action" ? null : created,
          compared_at: fromNow(-x.hoursAgo * HOUR + 30 * MIN),
        }
      : null;
    return {
      id: fixtureId(0xb5, i + 1),
      job: x.job,
      created_at: created,
      subject_type: x.subject,
      subject_id: fixtureId(0xd0, i + 1),
      action_type: x.action_type ?? null,
      recipient_class: x.recipient_class ?? null,
      output: x.output,
      confidence: x.verdict ? "0.9100" : null,
      model: "decide-1",
      prompt_version: "2026-11",
      status: match ? "compared" : "pending",
      reviewed: false,
      review_note: null,
      reviewed_at: null,
      reviewed_by: null,
      observe_until: fromNow(-x.hoursAgo * HOUR + 3 * DAY),
      match,
    };
  });
}

export function settingsFixture(): AiWorkspaceSettings {
  return { daily_auto_cap: 100, anomaly_hold: true, digest: "daily", desk_case_budget_usd: "0.50", purser_roles: null, purser_custom_role_ids: [], version: 2, updated_at: fromNow(-14 * DAY), updated_by: null };
}
