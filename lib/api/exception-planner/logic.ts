/**
 * Pure exception-planner logic: option view models, the recommendation (least buyer impact, then least delay,
 * then least cost), the guard for choosing, and the deterministic option builder the mock uses (a mirror of the
 * backend's `tracking.recovery.plan_options`: numbers from facts, never from a model).
 */
import * as D from "@/lib/api/ai-admin/decimal";
import type { BuyerImpact, ExceptionFacts, ExceptionKind, ExceptionOutcome, OptionView, RecoveryOption, RecoveryOptionKey, ShipmentException } from "./types";

const DAY = 86_400_000;
const IMPACT_RANK: Record<BuyerImpact, number> = { none: 0, minor: 1, major: 2 };

/** Planner text (server-written in http mode): "1 day", "7 days". */
const days = (n: number | string) => `${n} ${Number(n) === 1 ? "day" : "days"}`;

export function factsOf(e: Pick<ShipmentException, "facts">): ExceptionFacts {
  return (e.facts ?? {}) as ExceptionFacts;
}

export function outcomeOf(e: Pick<ShipmentException, "outcome">): ExceptionOutcome {
  const o = (e.outcome ?? {}) as Partial<ExceptionOutcome>;
  return { approval_ids: o.approval_ids ?? [], task_ids: o.task_ids ?? [], timer_ids: o.timer_ids ?? [], skipped_messages: o.skipped_messages ?? [] };
}

/** Whole days between two instants (b − a), rounded to the nearest day. */
export function daysBetween(a: string | null | undefined, b: string | null | undefined): number | null {
  if (!a || !b) return null;
  return Math.round((Date.parse(b) - Date.parse(a)) / DAY);
}

function costKind(o: RecoveryOption): OptionView["costKind"] {
  if (o.cost) return "known";
  return o.cost_note === "none" ? "none" : "unknown";
}

/** Sort key: buyer impact, delay (unknown last), cost (none < known by amount < unknown). Monitoring is last. */
export function compareOptions(a: RecoveryOption, b: RecoveryOption): number {
  const monitor = Number(a.key === "monitor") - Number(b.key === "monitor");
  if (monitor) return monitor;
  const impact = IMPACT_RANK[a.buyer_impact] - IMPACT_RANK[b.buyer_impact];
  if (impact) return impact;
  const da = a.delay_days ?? Number.POSITIVE_INFINITY;
  const db = b.delay_days ?? Number.POSITIVE_INFINITY;
  if (da !== db) return da < db ? -1 : 1;
  const ca = costKind(a);
  const cb = costKind(b);
  const rank = { none: 0, known: 1, unknown: 2 } as const;
  if (rank[ca] !== rank[cb]) return rank[ca] - rank[cb];
  if (a.cost && b.cost && a.cost.currency === b.cost.currency) return D.compare(a.cost.amount, b.cost.amount);
  return 0;
}

/** The option to suggest first, or null when there are none. */
export function recommendedOption(options: readonly RecoveryOption[]): RecoveryOptionKey | null {
  return [...options].sort(compareOptions)[0]?.key ?? null;
}

export function toOptionViews(e: Pick<ShipmentException, "options" | "facts">): OptionView[] {
  const facts = factsOf(e);
  const rec = recommendedOption(e.options);
  return e.options.map((o) => ({
    key: o.key,
    title: o.title,
    detail: o.detail,
    delayDays: o.delay_days,
    costKind: costKind(o),
    cost: o.cost,
    buyerImpact: o.buyer_impact,
    buyerImpactLabel: o.buyer_impact_label,
    newEta: o.new_eta,
    etaShiftDays: daysBetween(facts.planned_eta ?? facts.eta, o.new_eta),
    messages: o.messages,
    tasks: o.tasks,
    followUpHours: o.follow_up_hours,
    approvalsNeeded: o.messages.length,
    recommended: o.key === rec,
  }));
}

/** Why choosing isn't possible (catalogue keys `purser.exceptions.blocked.<key>`), or null. */
export function chooseBlocker(e: Pick<ShipmentException, "status" | "options">, key: RecoveryOptionKey | null, canWrite: boolean): "no_permission" | "closed" | "pick_one" | "unknown_option" | null {
  if (!canWrite) return "no_permission";
  if (e.status !== "open") return "closed";
  if (!key) return "pick_one";
  if (!e.options.some((o) => o.key === key)) return "unknown_option";
  return null;
}

/** "Slip of 4 days" style summary numbers for the header: planned vs current ETD/ETA. */
export function slip(e: Pick<ShipmentException, "facts">): { etdDays: number | null; etaDays: number | null } {
  const f = factsOf(e);
  return { etdDays: daysBetween(f.planned_etd, f.etd), etaDays: daysBetween(f.planned_eta, f.eta) };
}

export function exceptionTone(e: Pick<ShipmentException, "status" | "kind" | "facts">): "block" | "warn" | "ok" | "neutral" {
  if (e.status === "resolved") return "ok";
  if (e.status === "dismissed") return "neutral";
  if (e.kind === "rolled_container" || e.kind === "missed_cutoff") return "block";
  return "warn";
}

/* ---------------------------------------------------------------- the deterministic planner (mock) */

export interface PlanInput {
  kind: ExceptionKind;
  ref: string;
  buyerName: string;
  carrier: string;
  /** Planned and current dates (ISO). */
  plannedEtd: string;
  plannedEta: string;
  etd: string;
  eta: string;
  /** The carrier's next sailing, for rolled containers and missed cut-offs. */
  nextSailingEtd: string | null;
  /** The cheapest valid alternative quote, if any. */
  alternative: { quoteId: string; provider: string; extraCost: string; currency: string; delayDays: number } | null;
}

const IMPACT_LABEL: Record<BuyerImpact, string> = { none: "No change for the buyer", minor: "Buyer sees a short delay", major: "Buyer's arrival date moves" };

function impactFor(delayDays: number | null): BuyerImpact {
  if (delayDays === null) return "minor";
  if (delayDays <= 0) return "none";
  return delayDays <= 5 ? "minor" : "major";
}

function shift(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * DAY).toISOString();
}

type Builder = (p: PlanInput) => RecoveryOption | null;

const msg = (recipient: RecoveryOption["messages"][number]["recipient"], action: RecoveryOption["messages"][number]["action_type"], topic: string, subject: string, body: string, partyId: string | null = null) => ({
  recipient,
  action_type: action,
  topic,
  party_id: partyId,
  subject,
  body,
});

const BUILDERS: Record<RecoveryOptionKey, Builder> = {
  next_sailing: (p) => {
    if (!p.nextSailingEtd) return null;
    const delay = Math.max(0, daysBetween(p.etd, p.nextSailingEtd) ?? 0);
    return {
      key: "next_sailing",
      title: "Accept the next sailing",
      detail: `Stay with the carrier on its next vessel. No extra freight; arrival moves by about ${days(delay)}.`,
      delay_days: delay,
      cost: null,
      cost_note: "none",
      buyer_impact: impactFor(delay),
      buyer_impact_label: IMPACT_LABEL[impactFor(delay)],
      new_eta: shift(p.eta, delay),
      messages: [msg("customer", "send_buyer_update", "new_date", `${p.ref}: new sailing date`, `Dear team at ${p.buyerName}, ${p.ref} moves to the next sailing; the new arrival is about ${days(delay)} later.`)],
      tasks: [{ title: `Confirm the new vessel and cut-offs for ${p.ref}`, due_in_hours: 12 }],
      follow_up_hours: [24],
      quote_id: null,
    };
  },
  rebook_other_carrier: (p) => {
    const a = p.alternative;
    if (!a) return null;
    return {
      key: "rebook_other_carrier",
      title: `Rebook with ${a.provider}`,
      detail: `Book the cheapest valid alternative quote (${a.currency} ${a.extraCost}). Arrival moves by about ${days(a.delayDays)}.`,
      delay_days: a.delayDays,
      cost: { amount: a.extraCost, currency: a.currency },
      cost_note: "difference",
      buyer_impact: impactFor(a.delayDays),
      buyer_impact_label: IMPACT_LABEL[impactFor(a.delayDays)],
      new_eta: shift(p.eta, a.delayDays),
      messages: [
        msg("quote_provider", "select_freight_quote", "accept_quote", `${p.ref}: booking request`, `Please book ${p.ref} on your quote.`),
        msg("booked_carrier", "send_message", "cancel_booking", `${p.ref}: cancel booking`, `Please cancel the booking for ${p.ref}.`),
      ],
      tasks: [{ title: `Rebook ${p.ref} with ${a.provider} and cancel the old booking`, due_in_hours: 6 }],
      follow_up_hours: [12, 24],
      quote_id: a.quoteId,
    };
  },
  priority_loading: (p) => ({
    key: "priority_loading",
    title: "Ask the carrier for priority loading",
    detail: "Ask the carrier to load on the earliest vessel with priority. Usually a fee; the delay may be avoided.",
    delay_days: 0,
    cost: null,
    cost_note: "unknown",
    buyer_impact: "none",
    buyer_impact_label: IMPACT_LABEL.none,
    new_eta: p.plannedEta,
    messages: [msg("booked_carrier", "send_message", "priority_loading", `${p.ref}: priority loading`, `Could ${p.carrier} load ${p.ref} with priority on the earliest vessel?`)],
    tasks: [{ title: `Follow up on priority loading for ${p.ref}`, due_in_hours: 8 }],
    follow_up_hours: [8],
    quote_id: null,
  }),
  late_acceptance: (p) => ({
    key: "late_acceptance",
    title: "Ask the carrier to accept the cargo late",
    detail: "Ask the carrier to accept late gate-in or documents. A late fee is common; if refused, the cargo rolls.",
    delay_days: 0,
    cost: null,
    cost_note: "unknown",
    buyer_impact: "none",
    buyer_impact_label: IMPACT_LABEL.none,
    new_eta: p.plannedEta,
    messages: [msg("booked_carrier", "send_message", "late_acceptance", `${p.ref}: late acceptance`, `Please accept ${p.ref} after the cut-off.`)],
    tasks: [{ title: `Follow up on late acceptance for ${p.ref}`, due_in_hours: 4 }],
    follow_up_hours: [4],
    quote_id: null,
  }),
  inform_buyer: (p) => {
    // A rolled or missed sailing moves arrival by the wait for the next vessel; a slip by the slip itself.
    const delay = Math.max(0, (p.nextSailingEtd ? daysBetween(p.etd, p.nextSailingEtd) : daysBetween(p.plannedEta, p.eta)) ?? 0);
    const newEta = p.nextSailingEtd ? shift(p.eta, delay) : p.eta;
    return {
      key: "inform_buyer",
      title: "Tell the buyer the new date",
      detail: "Share the new arrival date with the buyer now.",
      delay_days: delay,
      cost: null,
      cost_note: "none",
      buyer_impact: impactFor(delay),
      buyer_impact_label: IMPACT_LABEL[impactFor(delay)],
      new_eta: newEta,
      messages: [msg("customer", "send_buyer_update", "new_date", `${p.ref}: updated arrival`, `Dear team at ${p.buyerName}, the new arrival for ${p.ref} is ${newEta.slice(0, 10)}.`)],
      tasks: [{ title: `Check the buyer acknowledged the new date for ${p.ref}`, due_in_hours: 48 }],
      follow_up_hours: [48],
      quote_id: null,
    };
  },
  expedite_on_arrival: (p) => {
    const delay = Math.max(0, (daysBetween(p.plannedEta, p.eta) ?? 0) - 2);
    return {
      key: "expedite_on_arrival",
      title: "Speed up clearance and delivery on arrival",
      detail: "Pre-arrange customs clearance and the delivery appointment to win back time at destination.",
      delay_days: delay,
      cost: null,
      cost_note: "unknown",
      buyer_impact: impactFor(delay),
      buyer_impact_label: IMPACT_LABEL[impactFor(delay)],
      new_eta: shift(p.eta, -2),
      messages: [msg("customer", "send_buyer_update", "expedite", `${p.ref}: arrival plan`, `We are arranging clearance in advance for ${p.ref}.`)],
      tasks: [{ title: `Arrange clearance and delivery for ${p.ref} before arrival`, due_in_hours: 72 }],
      follow_up_hours: [72],
      quote_id: null,
    };
  },
  monitor: (p) => ({
    key: "monitor",
    title: "Watch and check again in 12 h",
    detail: "No action yet; check again later.",
    delay_days: null,
    cost: null,
    cost_note: "none",
    buyer_impact: "none",
    buyer_impact_label: IMPACT_LABEL.none,
    new_eta: null,
    messages: [],
    tasks: [{ title: `Check tracking again for ${p.ref}`, due_in_hours: 12 }],
    follow_up_hours: [12],
    quote_id: null,
  }),
};

const OPTIONS_BY_KIND: Record<ExceptionKind, RecoveryOptionKey[]> = {
  rolled_container: ["next_sailing", "rebook_other_carrier", "priority_loading", "inform_buyer"],
  missed_cutoff: ["late_acceptance", "next_sailing", "rebook_other_carrier", "inform_buyer"],
  transshipment_delay: ["inform_buyer", "expedite_on_arrival", "monitor"],
  eta_slip: ["inform_buyer", "expedite_on_arrival", "monitor"],
};

/** Two to four options for an exception, in the backend's order; an option without its facts is left out. */
export function planOptions(p: PlanInput): RecoveryOption[] {
  return OPTIONS_BY_KIND[p.kind].map((k) => BUILDERS[k](p)).filter((o): o is RecoveryOption => !!o);
}

export const EXCEPTION_SUMMARY: Record<ExceptionKind, (p: { ref: string; vessel?: string; hours?: number }) => string> = {
  rolled_container: ({ ref, vessel }) => `${ref}: container rolled from ${vessel ?? "the booked vessel"}`,
  missed_cutoff: ({ ref }) => `${ref}: cut-off missed`,
  transshipment_delay: ({ ref }) => `${ref}: held at transshipment`,
  eta_slip: ({ ref, hours }) => `${ref}: arrival ${hours ?? "?"} h later than planned`,
};

/** `wording` says how the option text was written: "ai" (AI-worded, shows the AI mark) or "template" (no mark). */
export const isAiWorded = (e: Pick<ShipmentException, "wording">): boolean => e.wording === "ai";
