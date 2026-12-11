/**
 * Incentive rules (backend `incentive_service.py`, `app/packs/incentives.py`, India pack rules) plus the P1
 * calculators for scrips, licences and the compliance calendar. Programmes are pack data keyed by pack code.
 */
import * as D from "@/lib/api/payments/decimal";
import { addDays, compareDates, daysBetween } from "@/lib/api/payments/dates";
import { INCENTIVE_STATUS_LABELS } from "@/lib/api/payments/copy";
import { fmtMoney, problem, type RuleProblem } from "@/lib/api/payments/logic";
import type {
  Blocker,
  ComplianceItem,
  Incentive,
  IncentiveStatus,
  IncentiveUpdate,
  Licence,
  LicenceLinkCreate,
  LicenceStatus,
  Scrip,
  ScripStatus,
  ScripTransfer,
  ScripUtilise,
} from "./api";

// ---------------------------------------------------------------- programmes and blocker rules (pack data)

export interface IncentiveFacts {
  declaration_ref: string | null;
  declaration: Record<string, unknown>;
  invoice_ref: string | null;
  invoice_amount: string | null;
  invoice_currency: string | null;
  /** The linked declaration was cancelled in customs. */
  declaration_cancelled?: boolean;
}

export type BlockerRule = (f: IncentiveFacts) => Blocker | null;

/** The claim needs the export declaration on file. */
export function declarationRequired(document: string): BlockerRule {
  return (f) => (f.declaration_ref ? null : { code: "declaration_missing", message: `Add the ${document} number and date to this claim.`, action: "none" });
}

/** A declared fact must be true; "not stated" counts as missing; the broker is asked to amend. */
export function flagRequired(key: string, code: string, message: string): BlockerRule {
  return (f) => (f.declaration_ref && f.declaration[key] !== true ? { code, message, action: "amend_declaration" } : null);
}

/** A step someone else takes must be done; nothing to draft, the exporter waits or chases. */
export function flagPending(key: string, code: string, message: string): BlockerRule {
  return (f) => (f.declaration_ref && f.declaration[key] !== true ? { code, message, action: "none" } : null);
}

/** The invoice value declared to customs must equal our invoice (same currency, within `tolerance`). */
export function declaredValueMatches(document: string, tolerance = "1"): BlockerRule {
  return (f) => {
    if (!f.declaration_ref || f.invoice_amount === null || f.invoice_currency === null) return null;
    const raw = f.declaration.invoice_value;
    const declared = typeof raw === "string" && D.isDecimal(raw) ? raw : typeof raw === "number" && Number.isSafeInteger(raw) ? String(raw) : null;
    if (declared === null) return null;
    const currency = typeof f.declaration.invoice_currency === "string" && f.declaration.invoice_currency ? f.declaration.invoice_currency.toUpperCase() : f.invoice_currency;
    if (currency === f.invoice_currency && D.lte(D.abs(D.sub(declared, f.invoice_amount)), tolerance)) return null;
    const theirs = fmtMoney(D.round(declared, 2), currency);
    const ours = fmtMoney(D.round(f.invoice_amount, 2), f.invoice_currency);
    const ref = f.invoice_ref ? ` ${f.invoice_ref}` : "";
    return { code: "value_mismatch", message: `Invoice value on the ${document} (${theirs}) doesn't match invoice${ref} (${ours}).`, action: "amend_declaration" };
  };
}

export interface ProgrammeDef {
  code: string;
  name: string;
  /** What it gives the trader (backend `ProgrammeKind`, ADR 0126): incentive, refund, drawback or relief. */
  kind: "incentive" | "refund" | "drawback" | "relief";
  declaration_fields: string[];
  rules: BlockerRule[];
  /** Pays out as a transferable duty-credit scrip (INC-03). */
  scrip: boolean;
}

const SB = "shipping bill";
const IN_SB_REQUIRED = declarationRequired(SB);
const IN_SB_VALUE = declaredValueMatches(SB);

/** Incentive programmes by pack. A pack without any shows the "no programmes" state. */
export const PROGRAMMES: Readonly<Record<string, readonly ProgrammeDef[]>> = {
  IN: [
    {
      code: "RODTEP",
      name: "RoDTEP",
      kind: "incentive",
      declaration_fields: ["rodtep_claimed", "invoice_value", "invoice_currency"],
      rules: [
        IN_SB_REQUIRED,
        flagRequired("rodtep_claimed", "rodtep_declaration_missing", "The shipping bill doesn't carry the RoDTEP declaration, so the credit won't be generated."),
        IN_SB_VALUE,
      ],
      scrip: true,
    },
    {
      code: "DBK",
      name: "Duty drawback",
      kind: "drawback",
      declaration_fields: ["drawback_claimed", "invoice_value", "invoice_currency"],
      rules: [IN_SB_REQUIRED, flagRequired("drawback_claimed", "drawback_declaration_missing", "The shipping bill wasn't filed under the drawback scheme."), IN_SB_VALUE],
      scrip: false,
    },
    {
      code: "IGST_REFUND",
      name: "IGST refund",
      kind: "refund",
      declaration_fields: ["egm_filed", "invoice_value", "invoice_currency"],
      rules: [IN_SB_REQUIRED, IN_SB_VALUE, flagPending("egm_filed", "egm_pending", "The export general manifest (EGM) isn't filed yet; IGST refunds wait for it.")],
      scrip: false,
    },
  ],
  US: [
    {
      code: "DRAWBACK",
      name: "Duty drawback (CBP)",
      kind: "drawback",
      declaration_fields: ["drawback_claimed", "invoice_value", "invoice_currency"],
      rules: [declarationRequired("EEI"), flagRequired("drawback_claimed", "drawback_declaration_missing", "The EEI doesn't flag the shipment for drawback."), declaredValueMatches("EEI")],
      scrip: false,
    },
  ],
};

export function programmesFor(packCode: string | null | undefined): readonly ProgrammeDef[] {
  return (packCode && PROGRAMMES[packCode.toUpperCase()]) || [];
}

export function programmeFor(packCode: string, code: string): ProgrammeDef | null {
  return programmesFor(packCode).find((p) => p.code === code) ?? null;
}

/** Re-run the programme's rules. A cancelled declaration adds its own blocker. */
export function evaluateBlockers(programme: ProgrammeDef, facts: IncentiveFacts): Blocker[] {
  const out = programme.rules.map((rule) => rule(facts)).filter((b): b is Blocker => b !== null);
  if (facts.declaration_cancelled)
    out.push({ code: "declaration_cancelled", message: "The shipping bill this claim names was cancelled in customs. Link the replacement or correct the number.", action: "none" });
  return out;
}

/** Statuses a person sets as the claim moves through the authority's process. */
export const MANUAL_STATUSES: ReadonlySet<IncentiveStatus> = new Set(["claimed", "sanctioned", "received", "rejected", "expired"]);
/** Statuses computed from the blockers. */
export const AUTO_STATUSES: ReadonlySet<IncentiveStatus> = new Set(["eligible", "blocked"]);
/** Still expected to bring money in ("incentives due"). */
export const OPEN_INCENTIVE_STATUSES: ReadonlySet<IncentiveStatus> = new Set(["eligible", "blocked", "claimed", "sanctioned"]);

/** The claim's status follows its blockers until a person moves it on. */
export function computedStatus(current: IncentiveStatus, blockers: readonly Blocker[]): IncentiveStatus {
  return AUTO_STATUSES.has(current) ? (blockers.length ? "blocked" : "eligible") : current;
}

export function statusLabel(s: IncentiveStatus): string {
  return INCENTIVE_STATUS_LABELS[s];
}

/** The claim form as the person left it (amounts are decimal strings, "" when empty). */
export interface ClaimForm {
  status: IncentiveStatus;
  claimed: string;
  received: string;
  scrip: string;
  deadline: string | null;
  declRef: string;
  declDate: string | null;
  notes: string;
  facts: Record<string, unknown>;
}

const sameAmount = (a: string | null, b: string | null) => (a === null || b === null ? a === b : D.isDecimal(a) && D.isDecimal(b) ? D.eq(a, b) : a === b);

/**
 * The PATCH body for Update claim. `claimed_amount` is sent only when the person changed it (a value marks the
 * source `person`, null clears it); an untouched amount is omitted so a shipping-bill amount keeps its source.
 */
export function claimUpdateBody(claim: Pick<Incentive, "status" | "claimed_amount" | "declaration_data">, form: ClaimForm): IncentiveUpdate {
  const claimed = form.claimed || null;
  const factsChanged = JSON.stringify(form.facts) !== JSON.stringify(claim.declaration_data ?? {});
  return {
    ...(form.status !== claim.status ? { status: form.status } : {}),
    ...(sameAmount(claimed, claim.claimed_amount ?? null) ? {} : { claimed_amount: claimed }),
    received_amount: form.received || null,
    scrip_ref: form.scrip.trim() || null,
    claim_deadline: form.deadline,
    declaration_ref: form.declRef.trim() || null,
    declaration_date: form.declDate,
    notes: form.notes.trim() || null,
    ...(factsChanged ? { declaration_data: form.facts } : {}),
  };
}

/** INC-02 checks, in the server's order, given the blockers after the update's facts. */
export function incentiveUpdateProblem(claim: Pick<Incentive, "status" | "currency" | "received_amount" | "expected_amount" | "claimed_amount">, body: IncentiveUpdate, blockersAfter: readonly Blocker[]): RuleProblem | null {
  const currency = body.currency !== undefined ? body.currency : claim.currency;
  const amounts = (["expected_amount", "claimed_amount", "received_amount"] as const).map((k) => {
    const v = body[k] !== undefined ? body[k] : claim[k];
    return { k, v: v === null || v === undefined ? null : String(v) };
  });
  for (const { k, v } of amounts) {
    if (v === null) continue;
    if (!D.isDecimal(v) || D.isNegative(v)) return problem("amount_not_positive", undefined, k);
    if (currency && !D.fitsMinorUnit(v, currency)) return problem("amount_precision", { currency }, k);
  }
  if (!currency && amounts.some((a) => a.v !== null)) return problem("incentive_amounts_currency", undefined, "currency");
  if (body.status && body.status !== claim.status) {
    if (!MANUAL_STATUSES.has(body.status)) return problem("status_computed", undefined, "status", 409);
    if (body.status === "claimed" && blockersAfter.length) return problem("claim_blocked", undefined, "status", 409);
    const received = amounts.find((a) => a.k === "received_amount")!.v;
    if (body.status === "received" && (!received || D.isZero(received))) return problem("credit_amount_required", undefined, "received_amount");
  }
  return null;
}

/** The usual next statuses a person picks from (INC-02 select), most likely first. */
export function nextStatuses(s: IncentiveStatus): IncentiveStatus[] {
  switch (s) {
    case "eligible":
      return ["claimed", "expired"];
    case "blocked":
      return ["expired"];
    case "claimed":
      return ["sanctioned", "rejected", "received"];
    case "sanctioned":
      return ["received", "rejected"];
    default:
      return [];
  }
}

export interface ProgrammeTotals {
  programme_code: string;
  programme_name: string;
  currency: string;
  count: number;
  blocked: number;
  expected: string;
  claimed: string;
  received: string;
  /** Expected on claims still open (what "incentives due" means). */
  due: string;
}

/** INC-01 header: totals per programme and currency (never across currencies). Hidden amounts sum as "0". */
export function incentiveTotals(items: readonly Incentive[]): ProgrammeTotals[] {
  const map = new Map<string, ProgrammeTotals>();
  for (const c of items) {
    const currency = c.currency ?? "";
    const key = `${c.programme_code}|${currency}`;
    const t = map.get(key) ?? { programme_code: c.programme_code, programme_name: c.programme_name, currency, count: 0, blocked: 0, expected: "0", claimed: "0", received: "0", due: "0" };
    t.count += 1;
    if (c.status === "blocked") t.blocked += 1;
    t.expected = D.add(t.expected, c.expected_amount ?? "0");
    t.claimed = D.add(t.claimed, c.claimed_amount ?? "0");
    t.received = D.add(t.received, c.received_amount ?? "0");
    if (OPEN_INCENTIVE_STATUSES.has(c.status)) t.due = D.add(t.due, c.expected_amount ?? "0");
    map.set(key, t);
  }
  return [...map.values()]
    .map((t) => (t.currency ? { ...t, expected: D.roundMoney(t.expected, t.currency), claimed: D.roundMoney(t.claimed, t.currency), received: D.roundMoney(t.received, t.currency), due: D.roundMoney(t.due, t.currency) } : t))
    .sort((a, b) => a.programme_code.localeCompare(b.programme_code) || a.currency.localeCompare(b.currency));
}

/** Claim-deadline tone: block when passed (and still open), warn within 30 days. */
export function claimDeadlineTone(c: Pick<Incentive, "claim_deadline" | "status">, today: string): "neutral" | "warn" | "block" {
  if (!c.claim_deadline || !OPEN_INCENTIVE_STATUSES.has(c.status) || c.status === "claimed" || c.status === "sanctioned") return "neutral";
  const left = daysBetween(today, c.claim_deadline);
  return left < 0 ? "block" : left <= 30 ? "warn" : "neutral";
}

// ---------------------------------------------------------------- INC-03 scrips (P1)

export const SCRIP_STATUS_LABELS: Record<ScripStatus, string> = {
  active: "Active",
  partly_used: "Partly used",
  used: "Fully used",
  transferred: "Transferred",
  expired: "Expired",
};

export function scripBalance(s: Pick<Scrip, "face_value" | "utilised_amount" | "transferred_amount">): string {
  return D.sub(D.sub(s.face_value, s.utilised_amount), s.transferred_amount);
}

export function scripStatus(s: Pick<Scrip, "face_value" | "utilised_amount" | "transferred_amount" | "expires_on">, today: string): ScripStatus {
  const balance = scripBalance(s);
  if (!D.isPositive(balance)) return D.isPositive(s.transferred_amount) && D.isZero(s.utilised_amount) ? "transferred" : "used";
  if (compareDates(s.expires_on, today) < 0) return "expired";
  return D.isPositive(s.utilised_amount) || D.isPositive(s.transferred_amount) ? "partly_used" : "active";
}

export function scripProblem(s: Scrip, body: ScripUtilise | ScripTransfer, today: string): RuleProblem | null {
  if (compareDates(s.expires_on, today) < 0) return problem("scrip_expired", { date: s.expires_on }, undefined, 409);
  if (!D.isPositiveAmount(body.amount)) return problem("amount_not_positive", undefined, "amount");
  if (!D.fitsMinorUnit(body.amount, s.currency)) return problem("amount_precision", { currency: s.currency }, "amount");
  const balance = scripBalance(s);
  if (D.gt(body.amount, balance)) return problem("scrip_exceeds_balance", { balance: fmtMoney(balance, s.currency) }, "amount", 409);
  if ("price" in body && (!D.isDecimal(body.price) || D.isNegative(body.price))) return problem("amount_not_positive", undefined, "price");
  return null;
}

/** Price received as a percentage of face value on a transfer (scrips usually sell at a discount). */
export function realisedPct(amount: string, price: string): string {
  return D.share(price, amount, 1);
}

// ---------------------------------------------------------------- LIC-01…03 licences (P1)

export const LICENCE_STATUS_LABELS: Record<LicenceStatus, string> = {
  active: "Active",
  obligation_fulfilled: "Obligation met",
  closure_applied: "Closure applied",
  closed: "Closed",
  expired: "Obligation period over",
};

export interface LicenceProgress {
  importUsedPct: string;
  eoFulfilledPct: string;
  eoRemaining: string;
  daysToEo: number;
  tone: "neutral" | "warn" | "block" | "ok";
}

/** The part as a percentage of the whole; 0 when the whole is missing (amounts hidden) or not above zero. */
function pctOf(part: string | null | undefined, whole: string | null | undefined): string {
  return whole != null && D.isPositive(whole) ? D.share(part ?? "0", whole, 1) : "0";
}

/** Amounts arrive as decimal strings, or null when the role may not see them: compare with D, never as numbers. */
export function licenceProgress(l: Licence, today: string): LicenceProgress {
  const allowed = D.sum(l.items.map((i) => i.allowed_value));
  const used = D.sum(l.items.map((i) => i.used_value));
  const required = l.eo_required_value ?? "0";
  const fulfilled = l.eo_fulfilled_value ?? "0";
  const remaining = D.max(D.sub(required, fulfilled), "0");
  const daysToEo = daysBetween(today, l.eo_due_on);
  const met = l.eo_required_value != null && D.gte(fulfilled, required);
  const tone = met ? "ok" : daysToEo < 0 ? "block" : daysToEo <= 90 ? "warn" : "neutral";
  return { importUsedPct: pctOf(used, allowed), eoFulfilledPct: pctOf(fulfilled, l.eo_required_value), eoRemaining: D.roundMoney(remaining, l.currency), daysToEo, tone };
}

/** The status the backend would give an open licence (the mock derives it; the real API returns it). */
export function licenceStatus(l: Pick<Licence, "status" | "eo_required_value" | "eo_fulfilled_value" | "eo_due_on">, today: string): LicenceStatus {
  if (l.status === "closed" || l.status === "closure_applied") return l.status;
  if (l.eo_required_value != null && D.gte(l.eo_fulfilled_value ?? "0", l.eo_required_value)) return "obligation_fulfilled";
  if (compareDates(l.eo_due_on, today) < 0) return "expired";
  return "active";
}

/** Links can be added or removed on any licence that is not closed (backend `_writable`): expired and closure-applied ones still take them. */
export const licenceIsOpen = (l: Pick<Licence, "status">): boolean => l.status !== "closed";

/** The obligation is discharged: met, or the licence is already being closed or closed. An expired period is not discharge. */
export const licenceObligationDone = (l: Pick<Licence, "status">): boolean => l.status === "obligation_fulfilled" || l.status === "closure_applied" || l.status === "closed";

/** An item or licence flagged by the backend as imported past its entitlement. */
export const isOverEntitlement = (x: { warnings: readonly string[] }): boolean => x.warnings.includes("over_entitlement");

/**
 * LIC-03: no duplicate line, imports within validity. Going past an entitlement is not refused here (the backend accepts it,
 * from customs data, and flags `over_entitlement`): the problem comes back with key `licence_link_exceeds` so the form can warn.
 */
export function licenceLinkProblem(l: Licence, body: LicenceLinkCreate): RuleProblem | null {
  if (l.links.some((x) => x.kind === body.kind && x.document_ref === body.document_ref && x.line_no === body.line_no)) return problem("licence_link_duplicate", undefined, "line_no", 409);
  if (!D.isPositiveAmount(body.value)) return problem("amount_not_positive", undefined, "value");
  if (!D.fitsMinorUnit(body.value, l.currency)) return problem("amount_precision", { currency: l.currency }, "value");
  if (body.kind === "import") {
    if (compareDates(body.document_date, l.import_valid_until) > 0) return problem("licence_expired", { date: l.import_valid_until }, "document_date", 409);
    const item = l.items.find((i) => i.id === body.item_id);
    if (!item) return { key: "licence_not_found", field: "item_id", status: 422 };
    if (item.allowed_value != null) {
      const left = D.sub(item.allowed_value, item.used_value ?? "0");
      if (D.gt(body.value, left)) return problem("licence_link_exceeds", { remaining: fmtMoney(D.max(left, "0"), l.currency) }, "value", 409);
    }
    if (item.allowed_quantity && body.quantity && D.gt(D.add(item.used_quantity, body.quantity), item.allowed_quantity))
      return problem("licence_link_exceeds", { remaining: `${D.max(D.sub(item.allowed_quantity, item.used_quantity), "0")} ${item.unit}` }, "quantity", 409);
  }
  return null;
}

/** True for the problem that only warns (accepted by the backend, flagged `over_entitlement`). */
export const isOverEntitlementProblem = (p: RuleProblem | null | undefined): boolean => p?.key === "licence_link_exceeds";

// ---------------------------------------------------------------- CMP-01 compliance calendar (P1)

export const COMPLIANCE_KIND_LABELS: Record<ComplianceItem["kind"], string> = {
  registration_renewal: "Registration renewal",
  licence_expiry: "Licence import validity ends",
  eo_due: "Export obligation due",
  realisation_deadline: "Realisation deadline",
  scrip_expiry: "Scrip expires",
  claim_deadline: "Claim deadline",
  certificate_expiry: "Certificate expires",
};

export type CalendarBucket = "overdue" | "this_week" | "this_month" | "later";

/** Group open items for the agenda: overdue, within 7 days, within 30 days, later. Done items are left out. */
export function calendarBuckets(items: readonly ComplianceItem[], today: string): Record<CalendarBucket, ComplianceItem[]> {
  const out: Record<CalendarBucket, ComplianceItem[]> = { overdue: [], this_week: [], this_month: [], later: [] };
  const week = addDays(today, 7);
  const month = addDays(today, 30);
  for (const i of [...items].filter((x) => !x.done).sort((a, b) => compareDates(a.due_on, b.due_on))) {
    if (compareDates(i.due_on, today) < 0) out.overdue.push(i);
    else if (compareDates(i.due_on, week) <= 0) out.this_week.push(i);
    else if (compareDates(i.due_on, month) <= 0) out.this_month.push(i);
    else out.later.push(i);
  }
  return out;
}
