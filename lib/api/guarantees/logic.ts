/** Bank guarantees: the backend's status machine and event rules (money_constants.py, bank_guarantee_service.py), the countdown tones and error-to-field mapping. Pure. */
import type { Tone } from "@/lib/api/core/types";
import type { BankGuarantee, BankGuaranteeUpdate, GuaranteeDirection, GuaranteeEvent, GuaranteeEventKind, GuaranteeInstrument, GuaranteePurpose, GuaranteeRules, GuaranteeStatus, GuaranteeTransition, LinkKind } from "./types";

export const GUARANTEE_DIRECTIONS: readonly GuaranteeDirection[] = ["issued", "received"];
export const GUARANTEE_INSTRUMENTS: readonly GuaranteeInstrument[] = ["guarantee", "standby_lc"];
export const GUARANTEE_PURPOSES: readonly GuaranteePurpose[] = ["advance_payment", "performance", "bid", "customs", "payment", "warranty", "other"];
export const GUARANTEE_RULES: readonly GuaranteeRules[] = ["urdg_758", "isp98", "ucp600", "local_law", "none"];
export const GUARANTEE_STATUSES: readonly GuaranteeStatus[] = ["draft", "active", "reduced", "claimed", "released", "expired", "cancelled"];
export const GUARANTEE_EVENT_KINDS: readonly GuaranteeEventKind[] = ["reduction", "claim", "extension", "release"];
export const CLAIM_RESULTS = ["paid", "refused", "pending"] as const;
export const LINK_KINDS: readonly LinkKind[] = ["sales_order_id", "purchase_order_id", "lc_id", "customs_declaration_id"];

/** In force: it can be reduced, extended or claimed on, and it times out. */
export const LIVE_STATUSES: readonly GuaranteeStatus[] = ["active", "reduced"];
export const isLive = (s: GuaranteeStatus) => LIVE_STATUSES.includes(s);

const MOVES: Record<GuaranteeStatus, readonly GuaranteeTransition[]> = {
  draft: ["active", "cancelled"],
  active: ["released", "cancelled"],
  reduced: ["released", "cancelled"],
  claimed: ["released"],
  released: [],
  expired: [],
  cancelled: [],
};

export const allowedTransitions = (s: GuaranteeStatus): readonly GuaranteeTransition[] => MOVES[s];
/** Only cancelling needs a reason; releasing takes an optional note. */
export const transitionNeedsReason = (to: GuaranteeTransition) => to === "cancelled";

/** Claims on a guarantee that haven't been settled yet (a lapsed guarantee takes only their result). */
export const pendingClaims = (events: readonly GuaranteeEvent[] = []) => {
  const claims = events.filter((e) => e.kind === "claim");
  const pending = claims.filter((e) => e.result === "pending").length;
  const settled = claims.filter((e) => e.result === "paid" || e.result === "refused").length;
  return Math.max(pending - settled, 0);
};

/** What the person can record now. */
export function allowedEventKinds(g: { status: GuaranteeStatus; events?: readonly GuaranteeEvent[] }): GuaranteeEventKind[] {
  const out: GuaranteeEventKind[] = [];
  if (isLive(g.status)) out.push("reduction", "claim", "extension");
  else if (g.status === "claimed" || (g.status === "expired" && pendingClaims(g.events) > 0)) out.push("claim");
  if (MOVES[g.status].includes("released")) out.push("release");
  return out;
}

/** Draft and active guarantees can be edited; once active the amount, currency and issue date are fixed. */
export const isEditable = (s: GuaranteeStatus) => s === "draft" || s === "active";
export const lockedWhenActive = ["amount", "currency", "issue_date"] as const;

/** Warn at 30 days, block at 7 (and once past), only while in force. */
export function countdownTone(g: Pick<BankGuarantee, "status" | "days_to_expiry">): Tone {
  if (!isLive(g.status)) return "neutral";
  if (g.days_to_expiry <= 7) return "block";
  if (g.days_to_expiry <= 30) return "warn";
  return "neutral";
}

export const STATUS_TONE: Record<GuaranteeStatus, Tone> = { draft: "neutral", active: "ok", reduced: "info", claimed: "block", released: "neutral", expired: "warn", cancelled: "neutral" };

/** The other side: the beneficiary when we gave it, the applicant when we received it. */
export const counterpartyOf = (g: Pick<BankGuarantee, "direction" | "beneficiary_name" | "applicant_name">): string | null => (g.direction === "issued" ? g.beneficiary_name : g.applicant_name);

/** The id column the guarantee's link sits in, or null. */
export function linkKindOf(g: Pick<BankGuarantee, LinkKind>): LinkKind | null {
  return LINK_KINDS.find((k) => g[k]) ?? null;
}

/** Where a linked record opens. */
export function linkHref(type: string, id: string): string | null {
  switch (type) {
    case "sales_order":
      return `/sales/orders/${id}`;
    case "purchase_order":
      return `/purchasing/orders/${id}`;
    case "lc":
    case "letter_of_credit":
      return `/letters-of-credit/${id}`;
    case "customs_declaration":
      return `/customs/${id}`;
    default:
      return null;
  }
}

export type GuaranteeField = "link" | "claim_period_end" | "expiry_date" | "amount" | "currency" | "result" | "on_date" | "issuing_bank_id" | "parties" | "reason";

/** The field a backend problem code belongs to (the rest show as a message on the form). */
export const FIELD_OF_CODE: Record<string, GuaranteeField> = {
  linked_record_invalid: "link",
  claim_period_before_issue: "claim_period_end",
  expiry_before_issue: "expiry_date",
  currency_invalid: "currency",
  amount_precision: "amount",
  party_not_found: "parties",
  bank_not_found: "issuing_bank_id",
  party_role_mismatch: "issuing_bank_id",
  reduction_not_lower: "amount",
  claim_exceeds_amount: "amount",
  amount_required: "amount",
  result_required: "result",
  extension_not_later: "on_date",
  event_before_issue: "on_date",
  reason_required: "reason",
};

export interface CreateIssue {
  field: "amount" | "currency" | "issue_date" | "expiry_date" | "claim_period_end" | "applicant_id" | "beneficiary_id" | "issuing_bank_id" | "link";
  code: "required" | "positive" | "expiry_before_issue" | "claim_period_before_issue" | "linked_record_invalid";
}

export interface CreateDraft {
  amount: string;
  currency: string;
  issue_date: string | null;
  expiry_date: string | null;
  claim_period_end: string | null;
  applicant_id: string;
  beneficiary_id: string;
  issuing_bank_id: string;
  linkKind: LinkKind | null;
  linkId: string;
}

/** What can be told without asking the server: required fields, an amount above zero and the date order. */
export function createIssues(d: CreateDraft): CreateIssue[] {
  const out: CreateIssue[] = [];
  const amount = Number(d.amount);
  if (!d.amount.trim()) out.push({ field: "amount", code: "required" });
  else if (!(amount > 0)) out.push({ field: "amount", code: "positive" });
  if (!d.currency) out.push({ field: "currency", code: "required" });
  if (!d.issue_date) out.push({ field: "issue_date", code: "required" });
  if (!d.expiry_date) out.push({ field: "expiry_date", code: "required" });
  else if (d.issue_date && d.expiry_date < d.issue_date) out.push({ field: "expiry_date", code: "expiry_before_issue" });
  if (d.claim_period_end && d.issue_date && d.claim_period_end < d.issue_date) out.push({ field: "claim_period_end", code: "claim_period_before_issue" });
  if (!d.applicant_id) out.push({ field: "applicant_id", code: "required" });
  if (!d.beneficiary_id) out.push({ field: "beneficiary_id", code: "required" });
  if (!d.issuing_bank_id) out.push({ field: "issuing_bank_id", code: "required" });
  if (d.linkKind && !d.linkId) out.push({ field: "link", code: "linked_record_invalid" });
  return out;
}

/** The request body: at most one link id is set, whichever kind is chosen. */
export function linkFields(kind: LinkKind | null, id: string): Partial<Record<LinkKind, string | null>> {
  return Object.fromEntries(LINK_KINDS.map((k) => [k, k === kind && id ? id : null])) as Partial<Record<LinkKind, string | null>>;
}

/** A decimal string without trailing zeros, so "1000.00" and "1000" compare equal and long amounts keep every digit. */
export function decimalKey(v: string): string {
  const [int = "", frac = ""] = v.trim().replace(/,/g, "").split(".");
  const i = int.replace(/^(-?)0+(?=\d)/, "$1") || "0";
  const f = frac.replace(/0+$/, "");
  return f ? `${i}.${f}` : i;
}

/** Where the edit form starts: the guarantee as recorded. */
export function editDraftOf(g: BankGuarantee): CreateDraft {
  const kind = linkKindOf(g);
  return {
    amount: g.amount,
    currency: g.currency,
    issue_date: g.issue_date,
    expiry_date: g.expiry_date,
    claim_period_end: g.claim_period_end ?? null,
    applicant_id: g.applicant_id,
    beneficiary_id: g.beneficiary_id,
    issuing_bank_id: g.issuing_bank_id,
    linkKind: kind,
    linkId: kind ? (g[kind] as string) : "",
  };
}

/**
 * The PATCH body: only what changed ("only the fields sent change"). Once active the amount, currency and issue date are
 * fixed, so they are never sent. A changed link sends the kinds that differ (the old one cleared with null).
 */
export function updateBody(g: BankGuarantee, d: CreateDraft): BankGuaranteeUpdate {
  const body: BankGuaranteeUpdate = {};
  const open = g.status === "draft";
  if (open && decimalKey(d.amount) !== decimalKey(g.amount)) body.amount = d.amount;
  if (open && d.currency !== g.currency) body.currency = d.currency;
  if (open && d.issue_date && d.issue_date !== g.issue_date) body.issue_date = d.issue_date;
  if (d.expiry_date && d.expiry_date !== g.expiry_date) body.expiry_date = d.expiry_date;
  if (d.claim_period_end !== (g.claim_period_end ?? null)) body.claim_period_end = d.claim_period_end;
  if (d.applicant_id !== g.applicant_id) body.applicant_id = d.applicant_id;
  if (d.beneficiary_id !== g.beneficiary_id) body.beneficiary_id = d.beneficiary_id;
  if (d.issuing_bank_id !== g.issuing_bank_id) body.issuing_bank_id = d.issuing_bank_id;
  const links = linkFields(d.linkKind, d.linkId);
  for (const k of LINK_KINDS) {
    const next = links[k] ?? null;
    if (next !== (g[k] ?? null)) body[k] = next;
  }
  return body;
}
