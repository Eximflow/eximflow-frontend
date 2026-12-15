/**
 * Pure rules for letters of credit, ported from the backend (ADR 0099: `app/rules/lc/lifecycle.py`,
 * `utilisation.py`, `scrutiny.py`, `letter_of_credit_service.amendment_changes`) plus the view logic LC-01…LC-06
 * need: countdowns, term groups, required-documents checklist, the presentation pre-check and register rows.
 * No I/O; `today` (YYYY-MM-DD) is always passed in. Amounts are exact decimal strings.
 */
import type { Money, Tone } from "@/lib/api/core/types";
import { add, cmp, dec, gt, isZero, lt, max, money, percentOf, plusPercent, sub, sum, toFixed, toPlain, tryDec } from "./decimal";
import { UCP_DEFAULT_PRESENTATION_DAYS, type ParsedAmendment } from "./mt700";
import {
  LC_APPLICANT_STATUSES,
  LC_ENDED_STATUSES,
  LC_STATUSES,
  type Drawing,
  type LCCondition,
  type LCRequiredDocument,
  type LCRole,
  type LCStatus,
  type LCUpdate,
  type LetterOfCredit,
  type PresentationReceived,
  type PresentationUnderReview,
  type ScrutinyDecision,
  type ScrutinyItem,
  type ScrutinyItemIn,
  type ScrutinySummary,
  type ShipmentTerm,
} from "./types";

/* ------------------------------------------------------------------ */
/* dates                                                               */
/* ------------------------------------------------------------------ */

const DAY_MS = 86_400_000;
const parseDay = (day: string) => Date.parse(`${day.slice(0, 10)}T00:00:00Z`);

/** Whole days from `today` to `on` (negative when past); null without a date. */
export function daysUntil(on: string | null | undefined, today: string): number | null {
  if (!on) return null;
  return Math.round((parseDay(on) - parseDay(today)) / DAY_MS);
}

export function addDays(day: string, n: number): string {
  return new Date(parseDay(day) + n * DAY_MS).toISOString().slice(0, 10);
}

const minDay = (a: string, b: string) => (a <= b ? a : b);

/* ------------------------------------------------------------------ */
/* lifecycle (rules/lc/lifecycle.py)                                   */
/* ------------------------------------------------------------------ */

export type LCTransitionCode = "illegal_transition" | "reason_required" | "has_drawings" | "open_drawings" | "not_expired";

export interface DrawingCounts {
  /** Any drawing not cancelled or refused (drafts too). */
  live: number;
  /** Submitted, forwarded or accepted. */
  open: number;
}

export const isEnded = (status: LCStatus) => LC_ENDED_STATUSES.includes(status);

/**
 * Why the LC can't move from `current` to `to`, or null when it can. Review states move freely among
 * themselves (back to `draft_received` excepted); cancelling needs a reason and no live drawing; closing needs
 * no open drawing; `expired` only after the expiry date; an expired LC can still be closed.
 */
export function transitionRefusal(
  current: LCStatus,
  to: LCStatus,
  o: { reason?: string | null; expiryDate: string; today: string; drawings: DrawingCounts; role?: LCRole },
): LCTransitionCode | null {
  if (to === current) return "illegal_transition";
  if (current === "closed" || current === "cancelled") return "illegal_transition";
  if (current === "expired" && to !== "closed") return "illegal_transition";
  if (to === "draft_received") return "illegal_transition";
  if (o.role === "applicant") {
    if (!APPLICANT_MOVES[current]?.includes(to)) return "illegal_transition";
  } else if (LC_APPLICANT_STATUSES.includes(to) || LC_APPLICANT_STATUSES.includes(current)) {
    return "illegal_transition";
  }
  switch (to) {
    case "cancelled":
      if (!(o.reason ?? "").trim()) return "reason_required";
      if (o.drawings.live > 0) return "has_drawings";
      return null;
    case "closed":
      return o.drawings.open > 0 ? "open_drawings" : null;
    case "expired":
      return o.today <= o.expiryDate ? "not_expired" : null;
    default:
      return null;
  }
}

/**
 * An import LC (we are the applicant), as the backend allows it: application_draft → applied (submitting sends the
 * application to Approvals; the LC moves when it is approved) → issued, which can go to amendment_requested or
 * utilized and back to issued; the bank can return an applied LC to application_draft. It ends like any other LC.
 */
const APPLICANT_MOVES: Partial<Record<LCStatus, readonly LCStatus[]>> = {
  application_draft: ["applied", "cancelled"],
  applied: ["issued", "application_draft", "cancelled"],
  issued: ["amendment_requested", "utilized", "closed", "expired", "cancelled"],
  amendment_requested: ["issued", "cancelled"],
  utilized: ["issued", "closed", "expired", "cancelled"],
  expired: ["closed"],
};

/** Moves the LC page can offer now (a reason is assumed where one is needed). */
export function allowedTargets(current: LCStatus, o: { expiryDate: string; today: string; drawings: DrawingCounts; role?: LCRole }): LCStatus[] {
  return (o.role === "applicant" ? [...LC_APPLICANT_STATUSES, ...LC_STATUSES] : LC_STATUSES).filter((to) => transitionRefusal(current, to, { ...o, reason: "x" }) === null);
}

/** Moves that need a reason in the dialog. */
export const needsReason = (to: LCStatus) => to === "cancelled";

/** Live/open drawing counts from the LC's bank submissions. */
export function drawingCounts(drawings: readonly Pick<Drawing, "status">[]): DrawingCounts {
  let live = 0;
  let open = 0;
  for (const d of drawings) {
    if (d.status !== "cancelled" && d.status !== "refused") live += 1;
    if (d.status === "submitted" || d.status === "forwarded" || d.status === "accepted") open += 1;
  }
  return { live, open };
}

/* ------------------------------------------------------------------ */
/* utilisation (rules/lc/utilisation.py, UCP 600 art. 30)              */
/* ------------------------------------------------------------------ */

export const ART_30C_PCT = "5";

export interface UtilisationFigures {
  /** Amount plus the + tolerance. */
  maximum: string;
  /** The least a single full drawing may be. */
  minimumFull: string;
  drawn: string;
  settled: string;
  /** maximum − drawn, never below zero. */
  balance: string;
  utilisedPct: string;
}

/**
 * Amounts in the LC's currency, rounded to its minor units like the backend's `round_money`. Without a 39A
 * tolerance and with partial shipments not allowed, a drawing up to 5 % short is still a full drawing (30(c)).
 */
export function utilisation(o: {
  amount: string;
  currency: string;
  tolerancePlusPct: string;
  toleranceMinusPct: string;
  partialShipments: ShipmentTerm | null;
  drawn: string;
  settled: string;
}): UtilisationFigures {
  const maximum = money(plusPercent(o.amount, o.tolerancePlusPct), o.currency);
  let minus = o.toleranceMinusPct;
  if (isZero(o.tolerancePlusPct) && isZero(minus) && o.partialShipments === "not_allowed") minus = ART_30C_PCT;
  const minimumFull = money(plusPercent(o.amount, `-${toPlain(minus)}`), o.currency);
  const balance = max(sub(maximum, o.drawn), 0);
  return {
    maximum,
    minimumFull,
    drawn: money(o.drawn, o.currency),
    settled: money(o.settled, o.currency),
    balance: money(balance, o.currency),
    utilisedPct: percentOf(o.drawn, o.amount, 2),
  };
}

const DRAWN = new Set(["submitted", "forwarded", "accepted", "settled"]);

/** Drawn (submitted, forwarded, accepted, settled) and settled totals of an LC's bills. */
export function drawnTotals(drawings: readonly Pick<Drawing, "status" | "amount" | "settled_amount">[]): { drawn: string; settled: string } {
  const drawn = sum(drawings.filter((d) => DRAWN.has(d.status)).map((d) => d.amount));
  const settled = sum(drawings.filter((d) => d.status === "settled").map((d) => d.settled_amount ?? d.amount));
  return { drawn: toPlain(drawn), settled: toPlain(settled) };
}

/** Whether a new bill of `amount` fits the LC: same currency, LC running, within the balance. */
export function drawingRefusal(lc: Pick<LetterOfCredit, "status" | "currency">, balance: string, bill: Money): "lc_closed" | "lc_currency" | "lc_amount_exceeded" | null {
  if (isEnded(lc.status)) return "lc_closed";
  if (bill.currency !== lc.currency) return "lc_currency";
  if (gt(bill.amount, balance)) return "lc_amount_exceeded";
  return null;
}

/* ------------------------------------------------------------------ */
/* countdowns                                                          */
/* ------------------------------------------------------------------ */

/** Tone for a day countdown: past or ≤ 3 days block, ≤ 10 days warn, otherwise neutral. */
export function dayTone(days: number | null): Extract<Tone, "neutral" | "warn" | "block"> {
  if (days === null) return "neutral";
  if (days <= 3) return "block";
  if (days <= 10) return "warn";
  return "neutral";
}

/**
 * UCP 600 art. 14(c): originals presented not later than `presentationDays` (21 by default) after shipment, and
 * never after expiry. Null until the goods are shipped.
 */
export function presentationDeadline(shippedOn: string | null | undefined, presentationDays: number | null | undefined, expiryDate: string): string | null {
  if (!shippedOn) return null;
  return minDay(addDays(shippedOn, presentationDays ?? UCP_DEFAULT_PRESENTATION_DAYS), expiryDate);
}

export interface Countdown {
  key: "latest_shipment" | "expiry" | "presentation";
  on: string;
  days: number;
  tone: Extract<Tone, "neutral" | "warn" | "block">;
  missed: boolean;
}

/** LC-03 header: latest shipment, presentation (once shipped) and expiry, soonest first. Ended LCs have none. */
export function lcCountdowns(lc: Pick<LetterOfCredit, "status" | "expiry_date" | "latest_shipment_date" | "presentation_days">, today: string, shippedOn?: string | null): Countdown[] {
  if (isEnded(lc.status)) return [];
  const out: Countdown[] = [];
  const push = (key: Countdown["key"], on: string | null | undefined) => {
    const days = daysUntil(on, today);
    if (on && days !== null) out.push({ key, on, days, tone: dayTone(days), missed: days < 0 });
  };
  if (!shippedOn) push("latest_shipment", lc.latest_shipment_date);
  push("presentation", presentationDeadline(shippedOn, lc.presentation_days, lc.expiry_date));
  push("expiry", lc.expiry_date);
  return out.sort((a, b) => a.days - b.days);
}

/* ------------------------------------------------------------------ */
/* scrutiny (rules/lc/scrutiny.py)                                     */
/* ------------------------------------------------------------------ */

export type ScrutinyFlag = "soft_clause" | "presentation_period_short" | "presentation_window_short" | "expiry_passed" | "latest_shipment_passed" | "transhipment_prohibited";

export interface Clause {
  key: string;
  tag: string;
  label: string;
  text: string;
  flags: ScrutinyFlag[];
}

type TermsForClauses = Pick<
  LetterOfCredit,
  | "currency"
  | "amount"
  | "expiry_date"
  | "tolerance_plus_pct"
  | "tolerance_minus_pct"
  | "additional_amounts"
  | "expiry_place"
  | "applicable_rules"
  | "available_with_by"
  | "draft_terms"
  | "partial_shipments"
  | "partial_shipments_text"
  | "transhipment"
  | "transhipment_text"
  | "place_of_receipt"
  | "port_of_loading"
  | "port_of_discharge"
  | "final_destination"
  | "latest_shipment_date"
  | "shipment_period"
  | "goods_description"
  | "presentation_days"
  | "presentation_text"
  | "confirmation"
  | "charges"
>;

const term = (value: ShipmentTerm | null, text: string | null) => (value === null && !text ? null : [value, text].filter(Boolean).join(" — "));

/** (tag, label, text). Only tags the LC carries become clauses (32B and 31D always do). */
const HEADER: readonly (readonly [string, string, (t: TermsForClauses) => string | null])[] = [
  ["32B", "Currency and amount", (t) => `${t.currency} ${t.amount}`],
  ["39A", "Amount tolerance", (t) => (!isZero(t.tolerance_plus_pct) || !isZero(t.tolerance_minus_pct) ? `+${t.tolerance_plus_pct}% / -${t.tolerance_minus_pct}%` : null)],
  ["39C", "Additional amounts", (t) => t.additional_amounts],
  ["31D", "Expiry date and place", (t) => [t.expiry_date, t.expiry_place].filter(Boolean).join(" ")],
  ["40E", "Applicable rules", (t) => t.applicable_rules],
  ["41A", "Available with / by", (t) => t.available_with_by],
  ["42C", "Drafts at", (t) => t.draft_terms],
  ["43P", "Partial shipments", (t) => term(t.partial_shipments, t.partial_shipments_text)],
  ["43T", "Transhipment", (t) => term(t.transhipment, t.transhipment_text)],
  ["44A", "Place of receipt", (t) => t.place_of_receipt],
  ["44E", "Port of loading", (t) => t.port_of_loading],
  ["44F", "Port of discharge", (t) => t.port_of_discharge],
  ["44B", "Final destination", (t) => t.final_destination],
  ["44C", "Latest shipment date", (t) => t.latest_shipment_date],
  ["44D", "Shipment period", (t) => t.shipment_period],
  ["45A", "Description of goods", (t) => t.goods_description],
  ["48", "Presentation period", (t) => t.presentation_text || `${t.presentation_days} days after shipment`],
  ["49", "Confirmation", (t) => t.confirmation],
  ["71D", "Charges", (t) => t.charges],
];

function headerFlags(tag: string, t: TermsForClauses, today: string): ScrutinyFlag[] {
  const flags: ScrutinyFlag[] = [];
  switch (tag) {
    case "31D":
      if (t.expiry_date < today) flags.push("expiry_passed");
      break;
    case "44C":
      if (t.latest_shipment_date) {
        if (t.latest_shipment_date < today) flags.push("latest_shipment_passed");
        const window = daysUntil(t.expiry_date, t.latest_shipment_date) ?? 0;
        if (window < t.presentation_days) flags.push("presentation_window_short");
      }
      break;
    case "48":
      if (t.presentation_days < UCP_DEFAULT_PRESENTATION_DAYS) flags.push("presentation_period_short");
      break;
    case "43T":
      if (t.transhipment === "not_allowed") flags.push("transhipment_prohibited");
      break;
  }
  return flags;
}

/** Every clause a person reviews: header tags the LC carries, one per 46A document and 47A condition. */
export function scrutinyClauses(
  terms: TermsForClauses,
  documents: readonly Pick<LCRequiredDocument, "position" | "raw_clause" | "is_risky">[],
  conditions: readonly Pick<LCCondition, "position" | "raw_clause" | "is_risky">[],
  today: string,
): Clause[] {
  const out: Clause[] = [];
  for (const [tag, label, textOf] of HEADER) {
    const text = textOf(terms);
    if (text) out.push({ key: tag, tag, label, text, flags: headerFlags(tag, terms, today) });
  }
  for (const d of documents) out.push({ key: `46A.${d.position}`, tag: "46A", label: `Document ${d.position}`, text: d.raw_clause, flags: d.is_risky ? ["soft_clause"] : [] });
  for (const c of conditions) out.push({ key: `47A.${c.position}`, tag: "47A", label: `Condition ${c.position}`, text: c.raw_clause, flags: c.is_risky ? ["soft_clause"] : [] });
  return out;
}

/** The decision on a clause no longer applies when the clause text changed since (an edit, an amendment). */
export const isStale = (clauseText: string, decidedOnText: string | null | undefined) => decidedOnText !== null && decidedOnText !== undefined && decidedOnText !== clauseText;

/** Decision counts as the backend makes them: stale decisions count as pending. (`deviations` comes from the terms-sheet check.) */
export function scrutinySummary(items: readonly Pick<ScrutinyItem, "decision" | "stale">[]): Omit<ScrutinySummary, "deviations"> {
  const counted = items.filter((i) => i.decision !== null && !i.stale);
  return {
    total: items.length,
    ok: counted.filter((i) => i.decision === "ok").length,
    amend: counted.filter((i) => i.decision === "amend").length,
    accept_risk: counted.filter((i) => i.decision === "accept_risk").length,
    pending: items.length - counted.length,
    stale: items.filter((i) => i.stale).length,
  };
}

export type ScrutinyIssueCode = "clause_unknown" | "clause_twice" | "amend_needs_wording" | "risk_needs_comment";

/** What `PUT …/scrutiny` refuses, checked before sending (the first issue per clause). */
export function scrutinyIssues(items: readonly ScrutinyItemIn[], clauseKeys: readonly string[]): { code: ScrutinyIssueCode; clause_key: string }[] {
  const known = new Set(clauseKeys.map((k) => k.toUpperCase()));
  const seen = new Set<string>();
  const out: { code: ScrutinyIssueCode; clause_key: string }[] = [];
  for (const item of items) {
    const key = item.clause_key.toUpperCase();
    if (!known.has(key)) out.push({ code: "clause_unknown", clause_key: item.clause_key });
    else if (seen.has(key)) out.push({ code: "clause_twice", clause_key: item.clause_key });
    else if (item.decision === "amend" && !(item.proposed_text || item.comment)) out.push({ code: "amend_needs_wording", clause_key: item.clause_key });
    else if (item.decision === "accept_risk" && !item.comment) out.push({ code: "risk_needs_comment", clause_key: item.clause_key });
    seen.add(key);
  }
  return out;
}

/**
 * The PUT body from the clauses on screen: decided, non-stale items keep their decision; `edits` override.
 * PUT replaces every decision, so the current ones must be sent back or they return to pending.
 */
export function scrutinyPutBody(
  items: readonly ScrutinyItem[],
  edits: Readonly<Record<string, { decision: ScrutinyDecision | null; comment?: string | null; proposed_text?: string | null }>> = {},
): { items: ScrutinyItemIn[] } {
  const out: ScrutinyItemIn[] = [];
  for (const item of items) {
    const edit = edits[item.clause_key];
    if (edit) {
      if (edit.decision) out.push({ clause_key: item.clause_key, decision: edit.decision, comment: edit.comment ?? null, proposed_text: edit.proposed_text ?? null });
      continue;
    }
    if (item.decision && !item.stale) out.push({ clause_key: item.clause_key, decision: item.decision, comment: item.comment, proposed_text: item.proposed_text });
  }
  return { items: out };
}

/** LC-04: the clauses marked "amend", with the wording asked for, for the composer to the buyer. */
export function amendmentRequest(lcNumber: string, items: readonly ScrutinyItem[]): { lcNumber: string; clauses: { key: string; label: string; current: string; proposed: string | null; comment: string | null }[] } {
  return {
    lcNumber,
    clauses: items
      .filter((i) => i.decision === "amend" && !i.stale)
      .map((i) => ({ key: i.clause_key, label: i.label, current: i.text, proposed: i.proposed_text, comment: i.comment })),
  };
}

/* ------------------------------------------------------------------ */
/* amendments (letter_of_credit_service.amendment_changes)             */
/* ------------------------------------------------------------------ */

/** `{field: {from, to}}` (the API types it as a loose map). */
export type AmendmentChanges = Record<string, { [k: string]: string | number | null }>;

const DECIMAL_FIELDS = new Set(["amount", "tolerance_plus_pct", "tolerance_minus_pct"]);

/** {field: {from, to}} for every field an MT707 really changes on this LC. */
export function amendmentChanges(lc: Readonly<Record<string, unknown>> & Pick<LetterOfCredit, "amount" | "currency">, parsed: ParsedAmendment): AmendmentChanges {
  const updates: Record<string, string | number> = { ...parsed.updates };
  let amount = dec(lc.amount);
  if (parsed.amount_increase !== null) amount = add(amount, parsed.amount_increase);
  if (parsed.amount_decrease !== null) amount = sub(amount, parsed.amount_decrease);
  // Keep the amount at the LC's own scale ("180000.00" + "9675" → "189675.00").
  if (cmp(amount, lc.amount) !== 0) updates.amount = toFixed(amount, Math.max(dec(lc.amount).s, amount.s === 0 ? 0 : dec(toPlain(amount)).s));
  if ("currency" in updates && updates.currency === lc.currency) delete updates.currency;
  const changes: AmendmentChanges = {};
  for (const field of Object.keys(updates).sort()) {
    const next = updates[field];
    const old = lc[field] as string | number | null | undefined;
    const same = DECIMAL_FIELDS.has(field) && old !== null && old !== undefined ? cmp(String(old), String(next)) === 0 : String(old ?? "") === String(next ?? "") && (old ?? null) !== null;
    if (!same) changes[field] = { from: (old ?? null) as string | number | null, to: next };
  }
  return changes;
}

/** The LC fields an accepted amendment sets (typed like the record). */
export function applyAmendment<T extends Record<string, unknown>>(lc: T, changes: AmendmentChanges): T {
  const next: Record<string, unknown> = { ...lc };
  for (const [field, change] of Object.entries(changes)) {
    const to = change.to ?? null;
    next[field] = field === "presentation_days" ? Number(to) : DECIMAL_FIELDS.has(field) && to !== null ? String(to) : to;
  }
  return next as T;
}

/** Whether an amendment touches the clauses (46A/47A): scrutiny on them goes stale. */
export const amendmentTouchesClauses = (changes: AmendmentChanges) => "documents_required_text" in changes || "additional_conditions_text" in changes;

/* ------------------------------------------------------------------ */
/* terms (LC-03a)                                                      */
/* ------------------------------------------------------------------ */

export type TermField = Exclude<keyof LCUpdate, never>;

export interface TermGroup {
  key: "parties" | "amount" | "dates" | "shipment" | "goods" | "documents" | "conditions" | "charges";
  fields: readonly { field: TermField; tag: string }[];
}

/** MT700 fields grouped the way LC-03a shows them. */
export const TERM_GROUPS: readonly TermGroup[] = [
  { key: "parties", fields: [{ field: "applicant", tag: "50" }, { field: "beneficiary", tag: "59" }, { field: "issuing_bank", tag: "51a" }, { field: "advise_through", tag: "57a" }, { field: "reimbursing_bank", tag: "53a" }, { field: "available_with_by", tag: "41a" }, { field: "drawee", tag: "42a" }] },
  { key: "amount", fields: [{ field: "currency", tag: "32B" }, { field: "amount", tag: "32B" }, { field: "tolerance_plus_pct", tag: "39A" }, { field: "tolerance_minus_pct", tag: "39A" }, { field: "additional_amounts", tag: "39C" }, { field: "draft_terms", tag: "42C" }, { field: "mixed_payment", tag: "42M" }, { field: "deferred_payment", tag: "42P" }] },
  { key: "dates", fields: [{ field: "lc_number", tag: "20" }, { field: "issue_date", tag: "31C" }, { field: "expiry_date", tag: "31D" }, { field: "expiry_place", tag: "31D" }, { field: "latest_shipment_date", tag: "44C" }, { field: "shipment_period", tag: "44D" }, { field: "presentation_days", tag: "48" }, { field: "presentation_text", tag: "48" }] },
  { key: "shipment", fields: [{ field: "partial_shipments", tag: "43P" }, { field: "partial_shipments_text", tag: "43P" }, { field: "transhipment", tag: "43T" }, { field: "transhipment_text", tag: "43T" }, { field: "place_of_receipt", tag: "44A" }, { field: "port_of_loading", tag: "44E" }, { field: "port_of_discharge", tag: "44F" }, { field: "final_destination", tag: "44B" }] },
  { key: "goods", fields: [{ field: "goods_description", tag: "45A" }] },
  { key: "documents", fields: [{ field: "documents_required_text", tag: "46A" }] },
  { key: "conditions", fields: [{ field: "additional_conditions_text", tag: "47A" }] },
  { key: "charges", fields: [{ field: "charges", tag: "71D" }, { field: "confirmation", tag: "49" }, { field: "instructions", tag: "78" }, { field: "sender_to_receiver", tag: "72Z" }, { field: "form", tag: "40A" }, { field: "applicable_rules", tag: "40E" }, { field: "sequence", tag: "27" }] },
];

export const TERM_FIELDS: readonly TermField[] = TERM_GROUPS.flatMap((g) => g.fields.map((f) => f.field));

/** Fields that can be changed but not removed (backend LCUpdate). */
export const REQUIRED_TERMS: readonly TermField[] = ["lc_number", "expiry_date", "currency", "amount"];

function same(field: TermField, a: unknown, b: unknown): boolean {
  if ((a === null || a === undefined || a === "") && (b === null || b === undefined || b === "")) return true;
  if (DECIMAL_FIELDS.has(field)) {
    const x = tryDec(a as string | null);
    const y = tryDec(b as string | null);
    return x !== null && y !== null && cmp(x, y) === 0;
  }
  return String(a) === String(b);
}

/** The PATCH body: only fields that changed ("" becomes null). */
export function termsPatch(original: Partial<Record<TermField, unknown>>, edited: Partial<Record<TermField, unknown>>): LCUpdate {
  const out: Record<string, unknown> = {};
  for (const field of TERM_FIELDS) {
    if (!(field in edited)) continue;
    const next = edited[field] === "" ? null : edited[field];
    if (!same(field, original[field], next)) out[field] = next;
  }
  return out as LCUpdate;
}

export type TermIssueCode = "required" | "lc_dates" | "not_a_number" | "tolerance_range" | "presentation_range";

/** Checks the terms form runs before saving (the server repeats them). */
export function termIssues(t: Partial<Record<TermField, unknown>>): { field: TermField; code: TermIssueCode }[] {
  const out: { field: TermField; code: TermIssueCode }[] = [];
  for (const f of REQUIRED_TERMS) if (f in t && (t[f] === null || t[f] === undefined || t[f] === "")) out.push({ field: f, code: "required" });
  const expiry = t.expiry_date as string | null | undefined;
  for (const f of ["latest_shipment_date", "issue_date"] as const) {
    const v = t[f] as string | null | undefined;
    if (expiry && v && v > expiry) out.push({ field: f, code: "lc_dates" });
  }
  if (t.amount !== undefined && t.amount !== null && t.amount !== "" && (tryDec(t.amount as string) === null || lt(t.amount as string, "0.01"))) out.push({ field: "amount", code: "not_a_number" });
  for (const f of ["tolerance_plus_pct", "tolerance_minus_pct"] as const) {
    const v = t[f];
    if (v === undefined || v === null || v === "") continue;
    const d = tryDec(v as string);
    if (d === null || lt(d, 0) || gt(d, 99)) out.push({ field: f, code: "tolerance_range" });
  }
  const pd = t.presentation_days;
  if (pd !== undefined && pd !== null && pd !== "" && !(Number.isInteger(Number(pd)) && Number(pd) >= 1 && Number(pd) <= 999)) out.push({ field: "presentation_days", code: "presentation_range" });
  return out;
}

/* ------------------------------------------------------------------ */
/* required documents (LC-03b)                                         */
/* ------------------------------------------------------------------ */

export interface RequiredDocumentRow {
  position: number;
  documentTypeCode: string;
  originals: number | null;
  copies: number | null;
  fullSet: boolean;
  issuer: string | null;
  requiredFields: Record<string, string | boolean | number>;
  wording: string;
  risky: boolean;
  /** 47A conditions that apply to this document (or to all documents). */
  conditions: { position: number; kind: LCCondition["kind"]; wording: string; risky: boolean }[];
}

/** LC-03b rows, each with the 47A conditions that bind it; this is what shipment checklists receive. */
export function requiredDocuments(lc: Pick<LetterOfCredit, "documents" | "conditions">): RequiredDocumentRow[] {
  const conditions = lc.conditions ?? [];
  return [...(lc.documents ?? [])]
    .sort((a, b) => a.position - b.position)
    .map((d) => ({
      position: d.position,
      documentTypeCode: d.document_type_code,
      originals: d.originals,
      copies: d.copies,
      fullSet: d.full_set,
      issuer: d.issuer,
      requiredFields: d.required_fields,
      wording: d.raw_clause,
      risky: d.is_risky,
      conditions: conditions
        .filter((c) => c.applies_to.includes("ALL") || c.applies_to.includes(d.document_type_code))
        .map((c) => ({ position: c.position, kind: c.kind, wording: c.raw_clause, risky: c.is_risky })),
    }));
}

/* ------------------------------------------------------------------ */
/* presentation pre-check (before a bill goes to the bank under an LC) */
/* ------------------------------------------------------------------ */

export type PresentationIssueCode =
  | "lc_closed"
  | "lc_currency"
  | "lc_amount_exceeded"
  | "below_minimum_full_drawing"
  | "late_shipment"
  | "presented_after_expiry"
  | "late_presentation"
  | "document_missing"
  | "shipment_required"
  | "before_shipment"
  | "amount_positive"
  | "copies_short"
  | "originals_short"
  | "soft_clause_open"
  | "scrutiny_incomplete";

export interface PresentationIssue {
  code: PresentationIssueCode;
  severity: "block" | "warn";
  params: Record<string, string | number>;
}

/**
 * A discrepancy check a person runs before presenting: the UCP 600 checks a bank would make on the dates and
 * amount, plus every 46A document present with enough originals and copies. Blocks are discrepancies a bank refuses; warns
 * deserve a look.
 */
export function presentationCheck(o: {
  lc: Pick<LetterOfCredit, "status" | "currency" | "expiry_date" | "latest_shipment_date" | "presentation_days" | "partial_shipments" | "documents" | "lc_number">;
  utilisation: Pick<UtilisationFigures, "balance" | "minimumFull">;
  bill: Money;
  shippedOn: string | null;
  presentOn: string;
  /** Documents in the set: position, type code, originals and copies. */
  documents: readonly { position?: number; document_type_code: string; originals: number | null; copies?: number | null }[];
  scrutiny?: Pick<ScrutinySummary, "pending"> & { openSoftClauses?: number };
  /** Whether earlier drawings exist (a partial drawing below the full-drawing minimum is fine then). */
  priorDrawings?: number;
}): PresentationIssue[] {
  const out: PresentationIssue[] = [];
  const { lc } = o;
  const validBill = tryDec(o.bill.amount) !== null && gt(o.bill.amount, "0");
  if (!validBill) out.push({ code: "amount_positive", severity: "block", params: {} });
  const refusal = validBill ? drawingRefusal(lc, o.utilisation.balance, o.bill) : null;
  if (refusal === "lc_closed") out.push({ code: "lc_closed", severity: "block", params: { status: lc.status } });
  if (refusal === "lc_currency") out.push({ code: "lc_currency", severity: "block", params: { currency: lc.currency } });
  if (refusal === "lc_amount_exceeded") out.push({ code: "lc_amount_exceeded", severity: "block", params: { available: o.utilisation.balance, currency: lc.currency } });
  if (validBill && lc.partial_shipments === "not_allowed" && !o.priorDrawings && o.bill.currency === lc.currency && lt(o.bill.amount, o.utilisation.minimumFull)) {
    out.push({ code: "below_minimum_full_drawing", severity: "warn", params: { minimum: o.utilisation.minimumFull, currency: lc.currency } });
  }
  if (!o.shippedOn) out.push({ code: "shipment_required", severity: "block", params: {} });
  else if (o.presentOn < o.shippedOn) out.push({ code: "before_shipment", severity: "block", params: {} });
  if (o.shippedOn && lc.latest_shipment_date && o.shippedOn > lc.latest_shipment_date) out.push({ code: "late_shipment", severity: "block", params: { latest: lc.latest_shipment_date } });
  if (o.presentOn > lc.expiry_date) out.push({ code: "presented_after_expiry", severity: "block", params: { expiry: lc.expiry_date } });
  if (o.shippedOn) {
    const deadline = addDays(o.shippedOn, lc.presentation_days ?? UCP_DEFAULT_PRESENTATION_DAYS);
    if (o.presentOn > deadline) out.push({ code: "late_presentation", severity: "block", params: { days: lc.presentation_days ?? UCP_DEFAULT_PRESENTATION_DAYS, deadline } });
  }
  for (const d of lc.documents ?? []) {
    const have = o.documents.filter((x) => x.document_type_code === d.document_type_code && (x.position === undefined || x.position === d.position));
    if (have.length === 0) {
      out.push({ code: "document_missing", severity: "block", params: { document_type_code: d.document_type_code, position: d.position } });
      continue;
    }
    const originals = have.reduce((n, x) => n + (x.originals ?? 0), 0);
    const copies = have.reduce((n, x) => n + (x.copies ?? 0), 0);
    if (d.copies && copies < d.copies) out.push({ code: "copies_short", severity: "block", params: { document_type_code: d.document_type_code, required: d.copies, given: copies } });
    if (d.originals && originals < d.originals) out.push({ code: "originals_short", severity: "warn", params: { document_type_code: d.document_type_code, required: d.originals, given: originals } });
  }
  if (o.scrutiny?.openSoftClauses) out.push({ code: "soft_clause_open", severity: "warn", params: { count: o.scrutiny.openSoftClauses } });
  if (o.scrutiny && o.scrutiny.pending > 0) out.push({ code: "scrutiny_incomplete", severity: "warn", params: { count: o.scrutiny.pending } });
  return out;
}

/* ------------------------------------------------------------------ */
/* presentations received (import LCs)                                  */
/* ------------------------------------------------------------------ */

/** 202 to `accept` carries the approval and no `id`; a presentation always has one. */
export const isPresentationUnderReview = (r: PresentationReceived | PresentationUnderReview): r is PresentationUnderReview => !("id" in r);

/** What a person can still do with a presentation received. */
export function presentationMoves(p: Pick<PresentationReceived, "status">): { decide: boolean; payable: boolean } {
  return { decide: p.status === "received", payable: p.status === "accepted" };
}

/* ------------------------------------------------------------------ */
/* register rows (LC-01)                                               */
/* ------------------------------------------------------------------ */

/** The first line of a multi-line SWIFT party field ("RHEIN CHEMIE…\nKAISERSTR 12…" → "RHEIN CHEMIE…"). */
export function firstLine(text: string | null | undefined): string | null {
  const line = (text ?? "").split("\n").map((l) => l.trim()).find(Boolean);
  return line ?? null;
}

export interface LCRow {
  id: string;
  number: string | null;
  status: LCStatus;
  applicant: string | null;
  issuingBank: string | null;
  amount: Money;
  utilised: Money | null;
  balance: Money | null;
  utilisedPct: string | null;
  latestShipment: { on: string; days: number; tone: Tone } | null;
  expiry: { on: string; days: number; tone: Tone };
  amendments: number;
  links: { type: string; ref: string | null }[];
  ended: boolean;
  /** `applicant` for an import LC we open, `beneficiary` for an export LC we receive. */
  role: LCRole;
  /** The supplier (beneficiary) of an import LC. */
  beneficiary: string | null;
  purchaseOrderRef: string | null;
  /** Something wants a person: expiring within 10 days, latest shipment passed but not expired, parse warnings. */
  attention: ("expiring" | "shipment_date_passed" | "parse_warnings")[];
}

/** Balance includes tolerance. Utilisation is the drawn amount divided by the face amount. */
export function lcUtilisedPct(lc: LetterOfCredit, places = 2): string | null {
  return lc.utilised_amount == null ? null : percentOf(lc.utilised_amount, lc.amount, places);
}

export function lcRow(lc: LetterOfCredit, today: string): LCRow {
  const ended = isEnded(lc.status);
  const expiryDays = daysUntil(lc.expiry_date, today) ?? 0;
  const shipDays = daysUntil(lc.latest_shipment_date, today);
  const attention: LCRow["attention"] = [];
  if (!ended && expiryDays >= 0 && expiryDays <= 10) attention.push("expiring");
  if (!ended && shipDays !== null && shipDays < 0 && expiryDays >= 0) attention.push("shipment_date_passed");
  if (lc.parse_warnings.length) attention.push("parse_warnings");
  const utilised = lc.utilised_amount ?? null;
  return {
    id: lc.id,
    number: lc.lc_number,
    status: lc.status,
    applicant: firstLine(lc.applicant),
    issuingBank: firstLine(lc.issuing_bank),
    amount: { amount: lc.amount, currency: lc.currency },
    utilised: utilised !== null ? { amount: utilised, currency: lc.currency } : null,
    balance: lc.balance != null ? { amount: lc.balance, currency: lc.currency } : null,
    utilisedPct: lcUtilisedPct(lc, 0),
    latestShipment: lc.latest_shipment_date && shipDays !== null ? { on: lc.latest_shipment_date, days: shipDays, tone: ended ? "neutral" : dayTone(shipDays) } : null,
    expiry: { on: lc.expiry_date, days: expiryDays, tone: ended ? "neutral" : dayTone(expiryDays) },
    amendments: lc.amendment_count,
    links: (lc.links ?? []).map((l) => ({ type: l.subject_type, ref: l.ref })),
    ended,
    role: lc.role ?? "beneficiary",
    beneficiary: lc.beneficiary_party_name ?? firstLine(lc.beneficiary),
    purchaseOrderRef: lc.purchase_order_ref ?? null,
    attention,
  };
}

/** Totals per currency for the register footer (exact). */
export function totalsByCurrency(rows: readonly Pick<LCRow, "amount" | "balance">[]): { currency: string; amount: string; balance: string }[] {
  const by = new Map<string, { amount: string; balance: string }>();
  for (const r of rows) {
    const cur = by.get(r.amount.currency) ?? { amount: "0", balance: "0" };
    by.set(r.amount.currency, { amount: toPlain(add(cur.amount, r.amount.amount)), balance: toPlain(add(cur.balance, r.balance?.amount ?? "0")) });
  }
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, v]) => ({ currency, amount: money(v.amount, currency), balance: money(v.balance, currency) }));
}

/** LC-01 quick filters. */
export type LCFilter = "active" | "expiring" | "under_review" | "ended" | "all";

export function matchesFilter(row: LCRow, filter: LCFilter): boolean {
  switch (filter) {
    case "active":
      return !row.ended;
    case "expiring":
      return row.attention.includes("expiring");
    case "under_review":
      return row.status === "received" || row.status === "draft_received" || row.status === "under_review" || row.status === "amendment_requested";
    case "ended":
      return row.ended;
    default:
      return true;
  }
}
