/**
 * Pure logic for the enquiry screens (ENQ-01…ENQ-06): view models for the AI analysis panel, the
 * "can we quote this yet?" check that mirrors the backend's draft-quotation guards, the action menu,
 * follow-up due dates and the new-enquiry form.
 */
import type { Money, Tone } from "@/lib/api/core/types";
import { dec, Dec } from "@/lib/api/sales/decimal";
import { minorUnits } from "@/lib/api/sales/currency";
import { isIncoterm, validateIncoterm } from "@/lib/api/sales/incoterms";
import {
  canTransition,
  REQUIREMENT_ARCHIVABLE,
  REQUIREMENT_EDITABLE,
  REQUIREMENT_TRANSITIONS,
  statusLabel,
  statusTone,
} from "@/lib/api/sales/states";
import type {
  Interaction,
  Requirement,
  RequirementAnalysis,
  RequirementCreate,
  RequirementField,
  RequirementRow,
  RequirementSource,
  RequirementTransition,
} from "@/lib/api/sales/types";

/** Fields of the AI analysis in reading order, with their labels. */
export const ANALYSIS_FIELDS: readonly { key: RequirementField; label: string }[] = [
  { key: "customer", label: "Buyer" },
  { key: "product", label: "Product" },
  { key: "grade", label: "Grade" },
  { key: "quantity", label: "Quantity" },
  { key: "packing", label: "Packing" },
  { key: "target_price", label: "Target price" },
  { key: "currency", label: "Currency" },
  { key: "incoterm", label: "Incoterm" },
  { key: "destination", label: "Destination" },
  { key: "delivery_window", label: "Delivery window" },
  { key: "payment_terms", label: "Payment terms" },
  { key: "documents_requested", label: "Documents requested" },
];

/** Below this the field reads "Check this" in warn tone (plan §6.1). */
export const LOW_CONFIDENCE = 0.85;

export interface AnalysisRow {
  key: RequirementField;
  label: string;
  /** null when the enquiry doesn't state it ("Not stated", never guessed). */
  value: string | null;
  /** 0..1, null for gaps. */
  confidence: number | null;
  status: string;
  gap: boolean;
  inferred: boolean;
  lowConfidence: boolean;
  tone: Tone;
  /** Quoted spans from the message or document (evidence, plan §6.2). */
  evidence: string[];
  issues: string[];
}

export function analysisRows(a: RequirementAnalysis, threshold = LOW_CONFIDENCE): AnalysisRow[] {
  const rows: AnalysisRow[] = [];
  for (const { key, label } of ANALYSIS_FIELDS) {
    const f = a.fields[key];
    if (!f) continue;
    const confidence = f.confidence === null || f.confidence === undefined ? null : Number(f.confidence);
    const gap = f.status === "not_stated" || f.value === null;
    const low = !gap && confidence !== null && confidence < threshold;
    rows.push({
      key,
      label,
      value: gap ? null : f.value,
      confidence: gap ? null : confidence,
      status: f.status,
      gap,
      inferred: f.status === "inferred",
      lowConfidence: low,
      tone: gap ? "warn" : low || (f.issues?.length ?? 0) > 0 ? "warn" : "ok",
      evidence: f.evidence.filter((e) => e.found).map((e) => e.quote),
      issues: f.issues ?? [],
    });
  }
  return rows;
}

export interface AnalysisSummary {
  status: RequirementAnalysis["status"];
  tone: Tone;
  gaps: string[];
  lowConfidence: number;
  matchedLines: number;
  unmatchedLines: number[];
  overCreditLimit: boolean;
  deviations: number;
  /** A drafted clarifying question is waiting (in Approvals once sent through it). */
  hasQuestion: boolean;
}

export function analysisSummary(a: RequirementAnalysis): AnalysisSummary {
  const rows = analysisRows(a);
  const unmatched = a.product_matches.filter((m) => !m.product_id).map((m) => m.line_no);
  return {
    status: a.status,
    tone: a.status === "completed" ? "ok" : a.status === "needs_review" ? "warn" : "neutral",
    gaps: a.gap_labels.length ? a.gap_labels : rows.filter((r) => r.gap).map((r) => r.label),
    lowConfidence: rows.filter((r) => r.lowConfidence).length,
    matchedLines: a.product_matches.length - unmatched.length,
    unmatchedLines: unmatched,
    overCreditLimit: !!a.credit?.over_limit,
    deviations: a.term_deviations.length,
    hasQuestion: !!a.clarifying_question,
  };
}

/** "97% confident" (CLAUDE.md voice rule). */
export function confidenceText(confidence: number | null): string | null {
  return confidence === null ? null : `${Math.round(confidence * 100)}% confident`;
}

export interface Problem {
  code: string;
  message: string;
  lines?: number[];
}

/**
 * Whether "Quote" (draft quotation) will succeed, and why not — the backend's draft-quotation
 * guards, so the button can explain itself instead of failing.
 */
export function quoteReadiness(r: Pick<Requirement, "status" | "customer_id" | "lines" | "archived_at">): { ready: boolean; problems: Problem[] } {
  const problems: Problem[] = [];
  if (r.archived_at) problems.push({ code: "archived", message: "This enquiry is archived. Restore it first." });
  if (!REQUIREMENT_EDITABLE.has(r.status)) problems.push({ code: "not_editable", message: `This enquiry is ${statusLabel(r.status).toLowerCase()}.` });
  if (!r.customer_id) problems.push({ code: "needs_customer", message: "Link the requirement to a customer before drafting a quotation." });
  if (!r.lines.length) problems.push({ code: "needs_lines", message: "Add at least one line first." });
  const noQty = r.lines.filter((l) => !l.quantity || !l.unit).map((l) => l.line_no);
  if (noQty.length) problems.push({ code: "quantity_missing", message: `Add the quantity and unit to line ${noQty.join(", ")} before drafting a quotation.`, lines: noQty });
  return { ready: problems.length === 0, problems };
}

export interface ActionState {
  allowed: boolean;
  reason?: string;
}

export interface EnquiryActions {
  quote: ActionState;
  markLost: ActionState;
  cancel: ActionState;
  reopen: ActionState;
  archive: ActionState;
  restore: ActionState;
  analyse: ActionState;
  edit: ActionState;
  logFollowUp: ActionState;
}

/** The record header's actions: hidden when the role can't, disabled with a reason when the state can't. */
export function enquiryActions(r: Pick<Requirement, "status" | "customer_id" | "lines" | "archived_at">, opts: { canWrite: boolean; canRestore?: boolean; aiEnabled: boolean }): EnquiryActions {
  const no = (reason: string): ActionState => ({ allowed: false, reason });
  const ok: ActionState = { allowed: true };
  if (!opts.canWrite) {
    const ro = no("Your role can view enquiries but not change them.");
    return { quote: ro, markLost: ro, cancel: ro, reopen: ro, archive: ro, restore: ro, analyse: ro, edit: ro, logFollowUp: ro };
  }
  if (r.archived_at) {
    const a = no("This enquiry is archived. Restore it first.");
    return { quote: a, markLost: a, cancel: a, reopen: a, archive: a, restore: opts.canRestore ? ok : no("Only owners and admins can restore."), analyse: a, edit: a, logFollowUp: a };
  }
  const readiness = quoteReadiness(r);
  const can = (to: Requirement["status"]) => canTransition(REQUIREMENT_TRANSITIONS, r.status, to);
  return {
    quote: readiness.ready ? ok : no(readiness.problems[0].message),
    markLost: can("lost") ? ok : no(`A ${statusLabel(r.status).toLowerCase()} enquiry can't be marked lost.`),
    cancel: can("cancelled") ? ok : no(`A ${statusLabel(r.status).toLowerCase()} enquiry can't be cancelled.`),
    reopen: r.status === "lost" ? ok : no("Only a lost enquiry can be reopened."),
    archive: REQUIREMENT_ARCHIVABLE.has(r.status) ? ok : no("Only an enquiry that hasn't been quoted can be archived. Mark it lost or cancel it instead."),
    restore: no("This enquiry isn't archived."),
    analyse: opts.aiEnabled ? (REQUIREMENT_EDITABLE.has(r.status) ? ok : no(`This enquiry is ${statusLabel(r.status).toLowerCase()}.`)) : no("AI analysis is switched off for your workspace."),
    edit: REQUIREMENT_EDITABLE.has(r.status) ? ok : no(`This requirement can't be changed once it is ${statusLabel(r.status).toLowerCase()}.`),
    logFollowUp: ok,
  };
}

/** Reasons offered in ENQ-04 (the person may type their own). */
export const LOST_REASONS = ["Price too high", "Lead time too long", "Buyer chose another supplier", "Specification not met", "Payment terms not agreed", "Buyer's project cancelled"] as const;

/** ENQ-04 body: the reason and an optional note travel as one reason (kept in the audit log). */
export function lostTransition(reason: string, note?: string | null): RequirementTransition {
  const r = reason.trim();
  const n = note?.trim();
  return { to: "lost", reason: n ? `${r}: ${n}` : r };
}

export const SOURCE_LABELS: Readonly<Record<RequirementSource, string>> = { email: "Email", whatsapp: "WhatsApp", phone: "Phone", portal: "Buyer portal", manual: "Typed in", website: "Website", marketplace: "Marketplace" };

export interface FollowUpDue {
  at: string;
  step: string | null;
  overdue: boolean;
  interactionId: string;
}

/** The next follow-up on an enquiry: the earliest open next step (overdue first). */
export function nextFollowUp(items: readonly Interaction[], now = Date.now()): FollowUpDue | null {
  const due = items
    .filter((i) => i.next_step_at)
    .map((i) => ({ at: i.next_step_at as string, step: i.next_step, overdue: Date.parse(i.next_step_at as string) < now, interactionId: i.id }))
    .sort((a, b) => a.at.localeCompare(b.at));
  // An overdue step is superseded by a later interaction that sets a newer next step.
  const latest = [...items].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))[0];
  if (latest?.next_step_at) return due.find((d) => d.interactionId === latest.id) ?? null;
  return due.find((d) => !d.overdue) ?? due[0] ?? null;
}

/** An indicative value from target prices (ENQ-01 "~ value"): per currency, null when none. */
export function indicativeValue(r: Pick<Requirement, "lines" | "currency">): Money | null {
  if (!r.currency) return null;
  const priced = r.lines.filter((l) => l.quantity && l.target_price);
  if (!priced.length) return null;
  const total = priced.reduce<Dec>((acc, l) => acc.add(dec(l.quantity as string).mul(l.target_price as string)), Dec.ZERO);
  return { amount: total.toFixed(minorUnits(r.currency) ?? 2), currency: r.currency };
}

export function enquiryStatus(r: Pick<RequirementRow, "status">): { label: string; tone: Tone } {
  return { label: statusLabel(r.status), tone: statusTone(r.status) };
}

/* ------------------------------------------------------------------ ENQ-02 new enquiry */

export interface NewEnquiryLine {
  product_id: string | null;
  description: string;
  quantity: string;
  unit: string;
  target_price: string;
}

export interface NewEnquiryForm {
  customer_id: string | null;
  /** A prospect not yet set up as a party (kept in the notes until a party is created). */
  prospect_name: string;
  source_channel: RequirementSource;
  /** Who introduced the enquiry (a commission intermediary or contact; free text until parties carry it). */
  introduced_by: string;
  lines: NewEnquiryLine[];
  currency: string;
  destination_country: string;
  destination_port: string;
  incoterm: string;
  incoterm_place: string;
  /** Required by (date the goods must arrive), YYYY-MM-DD. */
  required_by: string;
  notes: string;
  /** undefined = left at the default (the person creating it, decided by the API); null = Unassigned; else a member's user id. */
  owner_user_id?: string | null;
}

export function emptyEnquiryForm(): NewEnquiryForm {
  return {
    customer_id: null,
    prospect_name: "",
    source_channel: "manual",
    introduced_by: "",
    lines: [{ product_id: null, description: "", quantity: "", unit: "", target_price: "" }],
    currency: "",
    destination_country: "",
    destination_port: "",
    incoterm: "",
    incoterm_place: "",
    required_by: "",
    notes: "",
  };
}

/** Field errors keyed like the API's 422 (`lines.0.quantity`). Empty when valid. */
export function validateNewEnquiry(f: NewEnquiryForm): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.customer_id && !f.prospect_name.trim()) e.customer_id = "Choose a buyer or type the prospect's name.";
  if (!f.lines.length) e.lines = "Add at least one line.";
  f.lines.forEach((l, i) => {
    if (!l.product_id && !l.description.trim()) e[`lines.${i}.description`] = "Choose a product or describe it.";
    if (l.quantity.trim()) {
      if (!Dec.isDecimal(l.quantity) || !dec(l.quantity).isPositive()) e[`lines.${i}.quantity`] = "Quantities must be more than zero.";
      if (!l.unit.trim()) e[`lines.${i}.unit`] = "Give the quantity and its unit together.";
    } else if (l.unit.trim()) e[`lines.${i}.quantity`] = "Give the quantity and its unit together.";
    if (l.target_price.trim() && (!Dec.isDecimal(l.target_price) || dec(l.target_price).isNegative())) e[`lines.${i}.target_price`] = "Enter a price of zero or more.";
  });
  if (f.incoterm) {
    const issue = validateIncoterm(f.incoterm, f.incoterm_place, { requirePlace: false })[0];
    if (issue) e.incoterm = issue.message;
  }
  if (f.currency && !/^[A-Z]{3}$/.test(f.currency)) e.currency = "Use a three-letter currency code like USD.";
  if (f.required_by && !/^\d{4}-\d{2}-\d{2}$/.test(f.required_by)) e.required_by = "Choose a date.";
  return e;
}

/** ENQ-02 form → `POST /orders/requirements` body. */
export function toRequirementCreate(f: NewEnquiryForm): RequirementCreate {
  const notes = [f.prospect_name.trim() && !f.customer_id ? `Prospect: ${f.prospect_name.trim()}` : "", f.introduced_by.trim() ? `Introduced by: ${f.introduced_by.trim()}` : "", f.notes.trim()].filter(Boolean).join("\n");
  return {
    customer_id: f.customer_id,
    source_channel: f.source_channel,
    trade_direction: "export",
    currency: f.currency || null,
    destination_country: f.destination_country || null,
    destination_port: f.destination_port || null,
    incoterm: f.incoterm && isIncoterm(f.incoterm) ? f.incoterm : null,
    incoterm_place: f.incoterm_place || null,
    delivery_to: f.required_by || null,
    notes: notes || null,
    // Default untouched → omitted (the API assigns the creating person); a choice sends the uuid or null.
    ...(f.owner_user_id === undefined ? {} : { owner_user_id: f.owner_user_id }),
    lines: f.lines
      .filter((l) => l.product_id || l.description.trim())
      .map((l) => ({
        product_id: l.product_id,
        description: l.description.trim() || "Item",
        quantity: l.quantity.trim() || null,
        unit: l.unit.trim() || null,
        target_price: l.target_price.trim() || null,
      })),
  };
}

/* ------------------------------------------------------------------ owner (ENQ-01/02/03) */

/**
 * What a row shows for its owner: the member's name, "unassigned" when there is none, "former" when the
 * id is set but the person has left the workspace (the API then sends `owner_name: null`).
 */
export function ownerState(r: { owner_user_id?: string | null; owner_name?: string | null }): { kind: "member" | "unassigned" | "former"; name: string | null } {
  if (!r.owner_user_id) return { kind: "unassigned", name: null };
  return r.owner_name ? { kind: "member", name: r.owner_name } : { kind: "former", name: null };
}

/** Whether the owner can be changed: not archived, and the person may write. Any other status (won, lost) is fine. */
export function canChangeOwner(r: { archived_at?: string | null }, canWrite: boolean): boolean {
  return canWrite && !r.archived_at;
}
