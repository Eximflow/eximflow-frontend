/**
 * Claims business rules (CLM-01/02), shared by the mock backend and the screens: the state machine and the guard on
 * each move, settlement rules (method per direction, amount = agreed, payouts need a second finance person),
 * recoveries, net cost, deadlines and time bars, register totals in exact decimals per currency, and grouping.
 */
import type { Tone } from "@/lib/api/core/types";
import { add, compare, isPositive, money, sub, sumByCurrency, toUnits } from "@/lib/api/risk/decimal";
import { addDays, daysBetween } from "@/lib/api/risk/logic/insurance";
import type {
  Claim,
  ClaimBoard,
  ClaimCreate,
  ClaimDetail,
  ClaimDirection,
  ClaimGroupBy,
  ClaimKind,
  ClaimStatus,
  ClaimTransition,
  Money,
  RecoveryInput,
  SettlementInput,
  SettlementMethod,
} from "./types";

/* ---------------- state machine ---------------- */

export const CLAIM_STATUSES: readonly ClaimStatus[] = ["draft", "lodged", "surveying", "negotiating", "agreed", "settled", "rejected", "withdrawn"];
export const TERMINAL: ReadonlySet<ClaimStatus> = new Set(["settled", "rejected", "withdrawn"]);
export const CLAIM_KINDS: readonly ClaimKind[] = ["quality", "quantity", "transit_damage", "credit_insurance", "other"];

/** Moves by `POST /claims/{id}/transitions`. `settled` is reached only through the settlement endpoint. */
export const CLAIM_TRANSITIONS: Record<ClaimStatus, readonly ClaimStatus[]> = {
  draft: ["lodged", "withdrawn"],
  lodged: ["surveying", "negotiating", "rejected", "withdrawn"],
  surveying: ["negotiating", "rejected", "withdrawn"],
  negotiating: ["surveying", "agreed", "rejected", "withdrawn"],
  agreed: ["negotiating"],
  settled: [],
  rejected: ["negotiating"],
  withdrawn: [],
};

export const REASON_MIN = 10;
/** Days we give ourselves to answer a buyer's claim. */
export const RESPONSE_DAYS = 14;
/** Hague-Visby: notice of loss or damage to the carrier within 3 days of delivery; suit within one year. */
export const CARRIER_NOTICE_DAYS = 3;
export const CARRIER_TIME_BAR_DAYS = 365;
export const DEFAULT_INSURER_NOTICE_DAYS = 30;
export const INSURER_TIME_BAR_DAYS = 365;

export type TransitionIssueCode =
  | "not_allowed"
  | "claimed_required"
  | "incident_date_required"
  | "counterparty_required"
  | "evidence_required"
  | "policy_required"
  | "time_barred"
  | "surveyor_required"
  | "survey_report_required"
  | "assessed_required"
  | "agreed_required"
  | "agreed_above_claimed"
  | "root_cause_required"
  | "reason_required"
  | "settlement_pending";

export interface TransitionIssue {
  field: string;
  code: TransitionIssueCode;
}

/** Whether the claim's counterparty is an insurer (marine or credit). */
export function isInsuranceClaim(c: Pick<Claim, "direction" | "kind" | "counterparty">): boolean {
  return c.direction === "filed" && (c.counterparty.role === "insurer" || c.kind === "credit_insurance");
}

/** Everything that stops `claim` moving to `t.to` today (empty = allowed). */
export function transitionIssues(claim: ClaimDetail, t: ClaimTransition, today: string = new Date().toISOString().slice(0, 10)): TransitionIssue[] {
  const to = t.to;
  if (!CLAIM_TRANSITIONS[claim.status].includes(to)) return [{ field: "to", code: "not_allowed" }];
  if (claim.status === "rejected" && to === "negotiating" && claim.direction !== "filed") return [{ field: "to", code: "not_allowed" }];
  if (claim.settlement?.approval.status === "pending") return [{ field: "to", code: "settlement_pending" }];
  const out: TransitionIssue[] = [];
  const reason = (t.reason ?? "").trim();
  switch (to) {
    case "lodged":
      if (!isPositive(claim.claimed.amount)) out.push({ field: "claimed.amount", code: "claimed_required" });
      if (!claim.incident_date) out.push({ field: "incident_date", code: "incident_date_required" });
      if (!claim.counterparty.name.trim()) out.push({ field: "counterparty.name", code: "counterparty_required" });
      if (!claim.evidence.length) out.push({ field: "evidence", code: "evidence_required" });
      if (isInsuranceClaim(claim) && !claim.policy_id) out.push({ field: "policy_id", code: "policy_required" });
      if (claim.time_bar && claim.time_bar < today) out.push({ field: "incident_date", code: "time_barred" });
      break;
    case "surveying":
      if (!claim.survey?.surveyor.trim()) out.push({ field: "survey.surveyor", code: "surveyor_required" });
      break;
    case "negotiating":
      if (claim.status === "surveying") {
        if (!claim.survey?.report_evidence_id) out.push({ field: "survey.report_evidence_id", code: "survey_report_required" });
        if (!claim.survey?.assessed_loss && !claim.assessed) out.push({ field: "assessed.amount", code: "assessed_required" });
      }
      if (claim.status === "rejected" && reason.length < REASON_MIN) out.push({ field: "reason", code: "reason_required" });
      break;
    case "agreed":
      if (!claim.agreed || !isPositive(claim.agreed.amount)) out.push({ field: "agreed.amount", code: "agreed_required" });
      else if (claim.agreed.currency !== claim.claimed.currency || compare(claim.agreed.amount, claim.claimed.amount) > 0) out.push({ field: "agreed.amount", code: "agreed_above_claimed" });
      if (claim.direction === "received" && !claim.root_cause) out.push({ field: "root_cause", code: "root_cause_required" });
      break;
    case "rejected":
    case "withdrawn":
      if (reason.length < REASON_MIN) out.push({ field: "reason", code: "reason_required" });
      break;
  }
  return out;
}

export const TRANSITION_ISSUE_TEXT: Record<TransitionIssueCode, string> = {
  not_allowed: "The claim can't move to that state from here.",
  claimed_required: "Enter the amount claimed.",
  incident_date_required: "Enter when the loss happened.",
  counterparty_required: "Say who the claim is with.",
  evidence_required: "Add at least one piece of evidence (photos, survey, delivery receipt).",
  policy_required: "Choose the insurance policy the claim is under.",
  time_barred: "The time bar has passed: the claim can't be lodged any more.",
  surveyor_required: "Name the surveyor.",
  survey_report_required: "Attach the survey report.",
  assessed_required: "Enter the loss the survey assessed.",
  agreed_required: "Enter the amount agreed.",
  agreed_above_claimed: "The agreed amount can't be more than the amount claimed, in the same currency.",
  root_cause_required: "Record the root cause before agreeing a buyer's claim.",
  reason_required: `Say why in at least ${REASON_MIN} characters.`,
  settlement_pending: "A settlement is waiting for approval.",
};

/** The moves a screen can offer now (it still shows why a guarded one is refused). */
export function nextStatuses(claim: Pick<Claim, "status" | "direction">): ClaimStatus[] {
  return CLAIM_TRANSITIONS[claim.status].filter((s) => !(claim.status === "rejected" && s === "negotiating" && claim.direction !== "filed"));
}

export function statusTone(s: ClaimStatus): Tone {
  switch (s) {
    case "settled":
      return "ok";
    case "rejected":
      return "block";
    case "agreed":
    case "negotiating":
    case "surveying":
      return "warn";
    case "lodged":
      return "info";
    default:
      return "neutral";
  }
}

export const isOpen = (c: Pick<Claim, "status">) => !TERMINAL.has(c.status);

/* ---------------- settlement ---------------- */

export const METHODS_BY_DIRECTION: Record<ClaimDirection, readonly SettlementMethod[]> = {
  received: ["credit_note", "refund", "replacement", "discount_next_order", "write_off"],
  filed: ["insurer_payment", "carrier_payment", "supplier_credit", "write_off"],
};

/** Money leaving the company (a refund) or a loss written off needs a second finance person (hard rule: nothing pays itself). */
export function settlementNeedsApproval(method: SettlementMethod): boolean {
  return method === "refund" || method === "write_off";
}

export type SettlementIssueCode = "not_agreed" | "method_not_allowed" | "amount_mismatch" | "date_in_future" | "date_required" | "already_settled";

export function settlementIssues(claim: Pick<ClaimDetail, "status" | "direction" | "agreed" | "settlement">, input: Partial<SettlementInput>, today: string = new Date().toISOString().slice(0, 10)): { field: string; code: SettlementIssueCode }[] {
  if (claim.status === "settled") return [{ field: "method", code: "already_settled" }];
  if (claim.status !== "agreed" || !claim.agreed) return [{ field: "method", code: "not_agreed" }];
  const out: { field: string; code: SettlementIssueCode }[] = [];
  if (!input.method || !METHODS_BY_DIRECTION[claim.direction].includes(input.method)) out.push({ field: "method", code: "method_not_allowed" });
  if (!input.amount || input.amount.currency !== claim.agreed.currency || compare(input.amount.amount, claim.agreed.amount) !== 0) out.push({ field: "amount.amount", code: "amount_mismatch" });
  if (!input.settled_on) out.push({ field: "settled_on", code: "date_required" });
  else if (input.settled_on > today) out.push({ field: "settled_on", code: "date_in_future" });
  return out;
}

export const SETTLEMENT_ISSUE_TEXT: Record<SettlementIssueCode, string> = {
  not_agreed: "Agree the amount before recording the settlement.",
  method_not_allowed: "Choose how this claim is settled.",
  amount_mismatch: "The settlement equals the agreed amount, in the same currency.",
  date_in_future: "The settlement date can't be in the future.",
  date_required: "Enter the settlement date.",
  already_settled: "This claim is already settled.",
};

export type ApprovalRefusal = "nothing_pending" | "same_person" | "reason_required";

/** A payout is approved by someone other than the person who proposed it. */
export function settlementApprovalRefusal(claim: Pick<ClaimDetail, "settlement">, approverName: string, decision: "approve" | "reject", reason?: string | null): ApprovalRefusal | null {
  if (claim.settlement?.approval.status !== "pending") return "nothing_pending";
  if (claim.settlement.proposed_by_name === approverName) return "same_person";
  if (decision === "reject" && (reason ?? "").trim().length < REASON_MIN) return "reason_required";
  return null;
}

export const APPROVAL_REFUSAL_TEXT: Record<ApprovalRefusal, string> = {
  nothing_pending: "No settlement is waiting for approval.",
  same_person: "Someone other than the person who proposed the payout approves it.",
  reason_required: `Say why in at least ${REASON_MIN} characters.`,
};

/* ---------------- recoveries and net ---------------- */

export type RecoveryIssueCode = "not_recoverable_yet" | "amount_required" | "currency_mismatch" | "over_recovery" | "date_in_future";

/** The most that can be recovered: what we paid (received) or what we lost (filed). */
export function recoverableCap(c: Pick<Claim, "direction" | "settled" | "assessed" | "claimed">): Money | null {
  if (c.direction === "received") return c.settled;
  return c.assessed ?? c.claimed;
}

export function recoveryIssues(c: Pick<Claim, "direction" | "status" | "settled" | "assessed" | "claimed" | "recovered">, input: Partial<RecoveryInput>, today: string = new Date().toISOString().slice(0, 10)): { field: string; code: RecoveryIssueCode }[] {
  const allowed = c.direction === "received" ? c.status === "settled" : c.status === "agreed" || c.status === "settled" || c.status === "negotiating";
  if (!allowed) return [{ field: "amount", code: "not_recoverable_yet" }];
  const out: { field: string; code: RecoveryIssueCode }[] = [];
  if (!input.amount || !safePositive(input.amount.amount)) return [{ field: "amount.amount", code: "amount_required" }];
  if (input.amount.currency !== c.claimed.currency) return [{ field: "amount.currency", code: "currency_mismatch" }];
  const cap = recoverableCap(c);
  const received = c.direction === "filed" && c.settled ? add([c.recovered.amount, c.settled.amount], 8) : c.recovered.amount;
  if (cap && compare(add([received, input.amount.amount], 8), cap.amount) > 0) out.push({ field: "amount.amount", code: "over_recovery" });
  if (input.received_on && input.received_on > today) out.push({ field: "received_on", code: "date_in_future" });
  return out;
}

function safePositive(v: string): boolean {
  try {
    return isPositive(v);
  } catch {
    return false;
  }
}

export const RECOVERY_ISSUE_TEXT: Record<RecoveryIssueCode, string> = {
  not_recoverable_yet: "Record recoveries once the claim is settled (or, for a claim we filed, agreed).",
  amount_required: "Enter the amount recovered.",
  currency_mismatch: "Record the recovery in the claim's currency.",
  over_recovery: "That would recover more than the loss.",
  date_in_future: "The date can't be in the future.",
};

/**
 * Net figure per claim.
 * - received: what we paid (settled) minus what we recovered from insurers, carriers or suppliers;
 * - filed: the loss (assessed, else claimed) minus what we were paid and recovered, never below 0.
 */
export function netOf(c: Pick<Claim, "direction" | "claimed" | "assessed" | "settled" | "recovered">): Money {
  const cur = c.claimed.currency;
  if (c.direction === "received") {
    const paid = c.settled?.amount ?? "0";
    return money(sub(paid, c.recovered.amount, 8), cur);
  }
  const loss = (c.assessed ?? c.claimed).amount;
  const got = add([c.settled?.amount ?? "0", c.recovered.amount], 8);
  const left = sub(loss, got, 8);
  return money(toUnits(left) < BigInt(0) ? "0" : left, cur);
}

/** What an open claim may still cost (received) or bring in (filed): agreed, else assessed, else claimed. */
export function exposureOf(c: Pick<Claim, "agreed" | "assessed" | "claimed">): Money {
  return c.agreed ?? c.assessed ?? c.claimed;
}

/* ---------------- deadlines ---------------- */

export type DeadlineCode = "respond_to_buyer" | "notify_carrier" | "carrier_time_bar" | "notify_insurer" | "insurer_time_bar" | "notify_threatened_loss" | "claim_from";

export interface Deadline {
  code: DeadlineCode;
  due: string;
  /** A hard limit: after it the claim can't be lodged. */
  hard: boolean;
  tone: Extract<Tone, "block" | "warn" | "neutral">;
  days_left: number;
}

export interface DeadlineContext {
  /** Marine policy notice period. */
  notice_days?: number | null;
  /** Credit policy periods. */
  notification_days?: number | null;
  waiting_days?: number | null;
}

function deadline(code: DeadlineCode, due: string, hard: boolean, today: string): Deadline {
  const left = daysBetween(today, due);
  return { code, due, hard, days_left: left, tone: left < 0 ? "block" : left <= 7 ? "warn" : "neutral" };
}

/** Every deadline that applies to a claim, earliest first. */
export function claimDeadlines(c: Pick<ClaimDetail, "kind" | "direction" | "status" | "counterparty" | "incident_date" | "discovered_on" | "notified_on" | "due_date">, ctx: DeadlineContext = {}, today: string = new Date().toISOString().slice(0, 10)): Deadline[] {
  // Settled and withdrawn claims are done; a rejected claim we filed can still be disputed until the time bar.
  if (c.status === "settled" || c.status === "withdrawn" || (c.status === "rejected" && c.direction === "received")) return [];
  const out: Deadline[] = [];
  if (c.direction === "received") {
    if (c.notified_on) out.push(deadline("respond_to_buyer", addDays(c.notified_on, RESPONSE_DAYS), false, today));
  } else if (c.kind === "credit_insurance") {
    if (c.due_date) out.push(deadline("notify_threatened_loss", addDays(c.due_date, ctx.notification_days ?? 60), true, today));
    if (c.notified_on) out.push(deadline("claim_from", addDays(c.notified_on, ctx.waiting_days ?? 150), false, today));
  } else if (c.counterparty.role === "carrier") {
    if (c.incident_date) {
      if (c.status === "draft") out.push(deadline("notify_carrier", addDays(c.incident_date, CARRIER_NOTICE_DAYS), false, today));
      out.push(deadline("carrier_time_bar", addDays(c.incident_date, CARRIER_TIME_BAR_DAYS), true, today));
    }
  } else if (c.counterparty.role === "insurer") {
    const from = c.discovered_on ?? c.incident_date;
    if (from) {
      if (c.status === "draft") out.push(deadline("notify_insurer", addDays(from, ctx.notice_days ?? DEFAULT_INSURER_NOTICE_DAYS), false, today));
      out.push(deadline("insurer_time_bar", addDays(from, INSURER_TIME_BAR_DAYS), true, today));
    }
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

/** The nearest hard deadline (what the list's "Time bar" column shows). */
export function timeBarOf(deadlines: readonly Deadline[]): string | null {
  return deadlines.filter((d) => d.hard).sort((a, b) => a.due.localeCompare(b.due))[0]?.due ?? null;
}

/* ---------------- create validation ---------------- */

export type ClaimIssueCode = "title_required" | "counterparty_required" | "claimed_required" | "dates_order" | "date_in_future" | "direction_mismatch" | "fx_rate_invalid";

/** Kinds that only make sense one way: credit insurance and transit damage are filed by us. */
export const DIRECTIONS_BY_KIND: Record<ClaimKind, readonly ClaimDirection[]> = {
  quality: ["received", "filed"],
  quantity: ["received", "filed"],
  transit_damage: ["filed"],
  credit_insurance: ["filed"],
  other: ["received", "filed"],
};

export function validateClaim(input: Partial<ClaimCreate>, today: string = new Date().toISOString().slice(0, 10)): { field: string; code: ClaimIssueCode }[] {
  const out: { field: string; code: ClaimIssueCode }[] = [];
  if (!input.title?.trim()) out.push({ field: "title", code: "title_required" });
  if (!input.counterparty?.name?.trim()) out.push({ field: "counterparty.name", code: "counterparty_required" });
  if (!input.claimed || !safePositive(input.claimed.amount)) out.push({ field: "claimed.amount", code: "claimed_required" });
  if (input.kind && input.direction && !DIRECTIONS_BY_KIND[input.kind].includes(input.direction)) out.push({ field: "direction", code: "direction_mismatch" });
  for (const f of ["incident_date", "discovered_on", "notified_on"] as const) {
    const v = input[f];
    if (v && v > today) out.push({ field: f, code: "date_in_future" });
  }
  if (input.incident_date && input.discovered_on && input.discovered_on < input.incident_date) out.push({ field: "discovered_on", code: "dates_order" });
  if (input.fx_rate != null && !safePositive(input.fx_rate)) out.push({ field: "fx_rate", code: "fx_rate_invalid" });
  return out;
}

export const CLAIM_ISSUE_TEXT: Record<ClaimIssueCode, string> = {
  title_required: "Give the claim a short title.",
  counterparty_required: "Say who the claim is with.",
  claimed_required: "Enter the amount claimed.",
  dates_order: "The loss was found after it happened.",
  date_in_future: "The date can't be in the future.",
  direction_mismatch: "This kind of claim is one we file, not one we receive.",
  fx_rate_invalid: "The exchange rate is a positive number.",
};

/** Edits are allowed until the claim is settled, rejected or withdrawn (and never on an archived claim). */
export function canEdit(c: Pick<Claim, "status" | "archived_at">): boolean {
  return !c.archived_at && !TERMINAL.has(c.status);
}

/** Archive is for drafts and closed claims; anything in progress is withdrawn first. */
export function archiveRefusal(c: Pick<Claim, "status">): "withdraw_first" | null {
  return c.status === "draft" || TERMINAL.has(c.status) ? null : "withdraw_first";
}

/* ---------------- register totals and groups ---------------- */

export function registerSummary(claims: readonly Claim[]) {
  const open = claims.filter(isOpen);
  return {
    open: open.length,
    received_open: open.filter((c) => c.direction === "received").length,
    filed_open: open.filter((c) => c.direction === "filed").length,
    /** What open buyer claims may cost us, per currency. */
    exposure: sumByCurrency(open.filter((c) => c.direction === "received").map(exposureOf)),
    /** What open claims we filed may bring in, per currency. */
    receivable: sumByCurrency(open.filter((c) => c.direction === "filed").map(exposureOf)),
    recovered: sumByCurrency(claims.map((c) => c.recovered).filter((m) => safePositive(m.amount))),
  };
}

export const GROUP_ORDER: Record<ClaimGroupBy, readonly string[]> = {
  status: CLAIM_STATUSES,
  kind: CLAIM_KINDS,
  direction: ["received", "filed"],
};

export function groupClaims(claims: readonly Claim[], by: ClaimGroupBy, label: (key: string) => string = (k) => k, showEmpty = false): ClaimBoard {
  const groups = GROUP_ORDER[by].map((key) => {
    const items = claims.filter((c) => c[by] === key);
    return { key, label: label(key), count: items.length, totals: sumByCurrency(items.map((c) => c.claimed)), items };
  });
  return { groups: showEmpty ? groups : groups.filter((g) => g.count > 0), total: claims.length };
}

/** "CLM-2026-0012" style references. */
export function claimRef(year: number, n: number): string {
  return `CLM-${year}-${String(n).padStart(4, "0")}`;
}
