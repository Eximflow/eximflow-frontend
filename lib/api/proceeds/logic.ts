/**
 * Proceeds rules (backend `realisation_service.py`, `remittance_service.py`, `certificate_service.py`, India pack
 * `app/packs/in_/{payments,remittance}.py`). Schemes are pack DATA: stages, labels, effective-dated realisation
 * periods and remittance formats are tables keyed by pack code, never `if (country === "IN")` in a component.
 */
import * as D from "@/lib/api/payments/decimal";
import { addMonths, compareDates, daysBetween, isIsoDate } from "@/lib/api/payments/dates";
import { CERTIFICATE_MATCH_LABELS, CERTIFICATE_MATCH_NOTES, REALISATION_STATUS_LABELS, fillCopy } from "@/lib/api/payments/copy";
import { fmtMoney, problem, type RuleProblem } from "@/lib/api/payments/logic";
import type {
  CertificateMatch,
  Realisation,
  RealisationRequest,
  RealisationRequestForm,
  RealisationRequestKind,
  RealisationRequestStatus,
  RealisationStage,
  RemittanceCreate,
  RemittanceLine,
  StageRecord,
} from "./api";

// ---------------------------------------------------------------- schemes (pack data)

export interface StageDef {
  code: string;
  name: string;
  /** "payment": recorded when the payment is matched, never by hand. */
  recorded_by: "payment" | "person";
  reference_label?: string;
  /** Recording this stage drafts the certificate filing data. */
  drafts_filing?: boolean;
}

export interface RealisationPeriod {
  months: number;
  basis: string;
  effective_from?: string;
  effective_to?: string;
  /** Applies only to exports invoiced in this currency (e.g. INR). */
  currency?: string;
}

export interface RealisationScheme {
  pack_code: string;
  name: string;
  stages: StageDef[];
  filing_name: string | null;
  /** Fallback when no effective-dated period applies. */
  deadline_months: number;
  periods: RealisationPeriod[];
  certificate_name: string | null;
}

/** Realisation schemes by pack. A pack without one doesn't track realisation (the screens show an empty state). */
export const REALISATION_SCHEMES: Readonly<Record<string, RealisationScheme>> = {
  IN: {
    pack_code: "IN",
    name: "Export realisation (FIRA, e-BRC)",
    stages: [
      { code: "payment_received", name: "Payment received", recorded_by: "payment" },
      { code: "bank_advice", name: "IRM / FIRA / bank advice received", recorded_by: "person", reference_label: "IRM, FIRA or advice number", drafts_filing: true },
      { code: "ebrc_filed", name: "e-BRC filed", recorded_by: "person", reference_label: "Filing reference" },
      { code: "ebrc_issued", name: "e-BRC issued", recorded_by: "person", reference_label: "e-BRC number" },
    ],
    filing_name: "e-BRC",
    deadline_months: 9,
    periods: [
      { months: 9, basis: "date of export (FEMA 23(R)/2015-RB, Reg 9)", effective_to: "2025-11-13" },
      { months: 15, basis: "date of export (FEMA 23(R)/(7)/2025-RB)", effective_from: "2025-11-14", effective_to: "2026-06-04" },
      { months: 9, basis: "date of export (FEMA 23(R)/(8)/2026-RB)", effective_from: "2026-06-05", effective_to: "2026-09-30" },
      { months: 9, basis: "date of shipment (FEMA 23(R)/2026-RB Reg 5)", effective_from: "2026-10-01" },
      { months: 12, basis: "date of shipment, exports invoiced or settled in INR (FEMA 23(R)/2026-RB Reg 5)", effective_from: "2026-10-01", currency: "INR" },
    ],
    certificate_name: "e-BRC",
  },
};

export function schemeFor(packCode: string | null | undefined): RealisationScheme | null {
  return (packCode && REALISATION_SCHEMES[packCode.toUpperCase()]) || null;
}

/** The period that applies to an export on `exportDate` in `currency`: a currency-specific one wins. */
export function periodFor(scheme: RealisationScheme, exportDate: string, currency: string): RealisationPeriod | null {
  const applies = (p: RealisationPeriod) =>
    (!p.effective_from || compareDates(exportDate, p.effective_from) >= 0) && (!p.effective_to || compareDates(exportDate, p.effective_to) <= 0);
  return scheme.periods.find((p) => p.currency === currency && applies(p)) ?? scheme.periods.find((p) => !p.currency && applies(p)) ?? null;
}

/** Last day to realise the proceeds of an export made on `exportDate`. */
export function realisationDeadline(scheme: RealisationScheme, exportDate: string, currency: string): string {
  return addMonths(exportDate, periodFor(scheme, exportDate, currency)?.months ?? scheme.deadline_months);
}

// ---------------------------------------------------------------- stages (RLS-01, RLS-04)

/** Why recording `stage` now is refused, in the server's order; null when it can be recorded. */
export function stageProblem(r: Pick<Realisation, "status" | "current_stage">, stage: string, scheme: RealisationScheme | null): RuleProblem | null {
  if (r.status === "cancelled") return problem("realisation_cancelled", undefined, undefined, 409);
  if (r.status === "complete" || !scheme) return problem("realisation_complete", undefined, undefined, 409);
  const def = scheme.stages.find((s) => s.code === stage);
  if (!def) return problem("stage_unknown", { stage }, "stage");
  if (def.recorded_by === "payment") return problem("stage_automatic", { stage: def.name }, "stage", 409);
  const at = scheme.stages.findIndex((s) => s.code === r.current_stage);
  const expected = scheme.stages[at + 1];
  if (!expected || expected.code !== def.code) return problem("stage_out_of_order", { expected: expected?.name ?? def.name }, "stage", 409);
  return null;
}

/** The next stage a person records, or null (complete, cancelled, or the next one is automatic). */
export function nextManualStage(r: Pick<Realisation, "status" | "current_stage">, scheme: RealisationScheme | null): StageDef | null {
  if (!scheme || r.status !== "open") return null;
  const next = scheme.stages[scheme.stages.findIndex((s) => s.code === r.current_stage) + 1];
  return next && next.recorded_by === "person" ? next : null;
}

export interface FilingFacts {
  declaration_ref: string | null;
  declaration_date: string | null;
  invoice_ref: string | null;
  invoice_date: string;
  invoice_currency: string;
  invoice_amount: string;
  realised_amount: string;
  realised_on: string;
  payment_reference: string | null;
  bank_advice_ref: string | null;
  buyer_name: string | null;
  buyer_country: string | null;
}

/** e-BRC data a person checks and submits (backend `ebrc_draft`). Never filed automatically. */
export function filingDraft(f: FilingFacts): Record<string, string | null> {
  return {
    shipping_bill_number: f.declaration_ref,
    shipping_bill_date: f.declaration_date,
    invoice_number: f.invoice_ref,
    invoice_date: f.invoice_date,
    invoice_currency: f.invoice_currency,
    invoice_value: f.invoice_amount,
    realised_currency: f.invoice_currency,
    realised_value: f.realised_amount,
    realisation_date: f.realised_on,
    bank_reference: f.payment_reference,
    fira_number: f.bank_advice_ref,
    buyer_name: f.buyer_name,
    buyer_country: f.buyer_country,
  };
}

/**
 * The realisation after recording a stage (assumes `stageProblem` passed): the timeline gains the stage, the
 * filing draft appears when the stage drafts it, the last stage completes the record.
 */
export function applyStage(r: Realisation, body: StageRecord, scheme: RealisationScheme, today: string, facts?: FilingFacts): Realisation {
  const def = scheme.stages.find((s) => s.code === body.stage)!;
  const occurred = body.occurred_on ?? today;
  const stages: RealisationStage[] = r.stages.map((s) =>
    s.code === def.code ? { ...s, done: true, occurred_on: occurred, reference: body.reference ?? null, recorded_by: "person" } : s,
  );
  const index = scheme.stages.findIndex((s) => s.code === def.code);
  const last = index === scheme.stages.length - 1;
  const next = scheme.stages[index + 1] ?? null;
  return {
    ...r,
    declaration_ref: body.declaration_ref ?? r.declaration_ref,
    declaration_date: body.declaration_date ?? r.declaration_date,
    stages,
    current_stage: def.code,
    current_stage_label: def.name,
    next_stage: next?.code ?? null,
    status: last ? "complete" : r.status,
    status_label: last ? REALISATION_STATUS_LABELS.complete : r.status_label,
    filing_draft: def.drafts_filing && facts ? filingDraft({ ...facts, bank_advice_ref: body.reference ?? null }) : r.filing_draft,
    version: r.version + 1,
  };
}

/** Stage rows for a new realisation started by a payment match. */
export function initialStages(scheme: RealisationScheme, realisedOn: string): RealisationStage[] {
  return scheme.stages.map((s, i) => ({
    code: s.code,
    name: s.name,
    done: i === 0,
    occurred_on: i === 0 ? realisedOn : null,
    recorded_by: i === 0 ? "payment" : "person",
    reference: null,
    reference_label: s.reference_label ?? null,
  }));
}

export type DeadlineTone = "neutral" | "warn" | "block" | "ok";

export interface RealisationProgress {
  done: number;
  total: number;
  next: RealisationStage | null;
  daysLeft: number | null;
  tone: DeadlineTone;
}

/** RLS-01 row: stage pips, the next step, and the deadline tone (block when passed, warn within 30 days). */
export function realisationProgress(r: Pick<Realisation, "stages" | "status" | "deadline" | "deadline_passed">, today: string): RealisationProgress {
  const done = r.stages.filter((s) => s.done).length;
  const next = r.status === "open" ? (r.stages.find((s) => !s.done) ?? null) : null;
  const daysLeft = r.deadline ? daysBetween(today, r.deadline) : null;
  let tone: DeadlineTone = "neutral";
  if (r.status === "complete") tone = "ok";
  else if (r.status === "open" && (r.deadline_passed || (daysLeft !== null && daysLeft < 0))) tone = "block";
  else if (r.status === "open" && daysLeft !== null && daysLeft <= 30) tone = "warn";
  return { done, total: r.stages.length, next, daysLeft, tone };
}

// ---------------------------------------------------------------- inward remittances (RLS-02/03)

export interface PurposeCode {
  code: string;
  name: string;
  certificate_eligible: boolean;
}

export interface RemittanceScheme {
  pack_code: string;
  name: string;
  short_name: string;
  reference_label: string;
  reference_pattern: RegExp;
  bank_code_label: string;
  bank_code_pattern: RegExp;
  branch_code_label: string;
  branch_code_pattern: RegExp;
  purpose_pattern: RegExp;
  purpose_codes: PurposeCode[];
}

export const REMITTANCE_SCHEMES: Readonly<Record<string, RemittanceScheme>> = {
  IN: {
    pack_code: "IN",
    name: "Inward remittance message (IRM)",
    short_name: "IRM",
    reference_label: "IRM number",
    reference_pattern: /^[A-Za-z0-9/-]{1,50}$/,
    bank_code_label: "IFSC",
    bank_code_pattern: /^[A-Z]{4}0[A-Z0-9]{6}$/,
    branch_code_label: "AD code",
    branch_code_pattern: /^(\d{7}|\d{14})$/,
    purpose_pattern: /^P\d{4}$/,
    purpose_codes: [
      { code: "P0101", name: "Value of export bills negotiated / purchased / discounted (other than Nepal and Bhutan)", certificate_eligible: false },
      { code: "P0102", name: "Realisation of export bills (goods) sent on collection, full invoice value", certificate_eligible: true },
      { code: "P0103", name: "Advance receipts against export contracts, covered later by shipping bills", certificate_eligible: true },
      { code: "P0104", name: "Receipts against export of goods not covered by a shipping bill (transit trade)", certificate_eligible: true },
      { code: "P0108", name: "Goods sold under merchanting / export leg of merchanting trade", certificate_eligible: false },
      { code: "P0109", name: "Export realisation on account of exports to Nepal and Bhutan", certificate_eligible: true },
    ],
  },
};

export function remittanceSchemeFor(packCode: string | null | undefined): RemittanceScheme | null {
  return (packCode && REMITTANCE_SCHEMES[packCode.toUpperCase()]) || null;
}

/** RLS-02 Record IRM: field formats per the pack's scheme, precision, the linked payment's currency. */
export function remittanceProblem(body: RemittanceCreate, scheme: RemittanceScheme | null, linkedPaymentCurrency?: string | null): RuleProblem | null {
  if (!scheme) return problem("remittances_not_in_pack");
  if (!scheme.reference_pattern.test(body.reference ?? "")) return problem("remittance_reference_format", { label: scheme.reference_label }, "reference");
  if (body.bank_code && !scheme.bank_code_pattern.test(body.bank_code)) return problem("remittance_bank_code_format", { label: scheme.bank_code_label }, "bank_code");
  if (body.branch_code && !scheme.branch_code_pattern.test(body.branch_code)) return problem("remittance_branch_code_format", { label: scheme.branch_code_label }, "branch_code");
  if (body.purpose_code && !scheme.purpose_pattern.test(body.purpose_code)) return problem("remittance_purpose_format", undefined, "purpose_code");
  const amount = String(body.amount);
  if (!D.isPositiveAmount(amount)) return problem("amount_not_positive", undefined, "amount");
  if (!D.fitsMinorUnit(amount, body.currency)) return problem("amount_precision", { currency: body.currency }, "amount");
  if (!isIsoDate(body.remittance_date)) return problem("remittance_reference_format", { label: "Remittance date" }, "remittance_date");
  if (linkedPaymentCurrency && linkedPaymentCurrency !== body.currency) return problem("remittance_payment_currency", undefined, "payment_id");
  return null;
}

/** Whether a purpose code lets the remittance back a certificate (India: goods codes except P0101/P0108). */
export function certificateEligible(scheme: RemittanceScheme | null, purpose: string | null | undefined): boolean {
  if (!scheme || !purpose) return false;
  return scheme.purpose_codes.find((p) => p.code === purpose)?.certificate_eligible ?? false;
}

export interface MappableInvoice {
  id: string;
  ref: string | null;
  status: string;
  currency: string;
  /** Adjusted total (what the buyer owes in all). */
  value: string;
  /** Already mapped from live remittance allocations. */
  mapped: string;
}

const ISSUED = new Set(["open", "partially_paid", "paid", "credited"]);

/** RLS-03: every line names a target, the total fits what's available, invoices are issued, same currency, not over. */
export function remittancePlanProblem(
  remittance: { currency: string; available_amount: string },
  lines: readonly RemittanceLine[],
  invoices: ReadonlyMap<string, MappableInvoice>,
): RuleProblem | null {
  if (!lines.length) return problem("remittance_needs_target", undefined, "lines");
  for (const [i, l] of lines.entries()) {
    const a = String(l.amount);
    if (!D.isPositiveAmount(a)) return problem("amount_not_positive", undefined, `lines.${i}.amount`);
    if (!D.fitsMinorUnit(a, remittance.currency)) return problem("amount_precision", { currency: remittance.currency }, `lines.${i}.amount`);
    if (!l.invoice_id && !l.customs_declaration_id && !l.declaration_ref) return problem("remittance_needs_target", undefined, `lines.${i}`);
  }
  const total = D.sum(lines.map((l) => String(l.amount)));
  if (D.gt(total, remittance.available_amount)) return problem("remittance_exceeds_available", { available: fmtMoney(remittance.available_amount, remittance.currency) }, "lines");
  const perInvoice = new Map<string, string>();
  for (const [i, l] of lines.entries()) {
    if (!l.invoice_id) continue;
    const inv = invoices.get(l.invoice_id);
    if (!inv) return { key: "invoice_not_found", status: 422, field: `lines.${i}.invoice_id` };
    const ref = inv.ref ?? "";
    if (!ISSUED.has(inv.status)) return problem("remittance_invoice_not_issued", { invoice: ref }, `lines.${i}.invoice_id`);
    if (inv.currency !== remittance.currency) return problem("remittance_currency", { invoice: ref, currency: inv.currency }, `lines.${i}.invoice_id`);
    const sum = D.add(perInvoice.get(inv.id) ?? "0", String(l.amount));
    perInvoice.set(inv.id, sum);
    if (D.gt(D.add(inv.mapped, sum), inv.value)) return problem("remittance_exceeds_invoice", { invoice: ref }, `lines.${i}.amount`);
  }
  return null;
}

// ---------------------------------------------------------------- certificates (RLS-04 import)

export interface CertificateRow {
  line_no: number;
  number: string;
  issued_on: string;
  declaration_ref: string | null;
  declaration_date: string | null;
  port_code: string | null;
  bill_ref: string | null;
  currency: string;
  realised_amount: string;
  realised_on: string;
  status: "active" | "cancelled";
}

const CERT_COLUMNS: Record<keyof Omit<CertificateRow, "line_no">, readonly string[]> = {
  number: ["ebrc number", "ebrc no", "brc number", "certificate number", "number"],
  issued_on: ["ebrc date", "brc date", "issued on", "issue date"],
  declaration_ref: ["shipping bill number", "sb number", "sb no", "declaration number"],
  declaration_date: ["shipping bill date", "sb date", "declaration date"],
  port_code: ["port code", "port"],
  bill_ref: ["invoice number", "bill number", "bill no", "invoice no"],
  currency: ["currency", "realised currency", "ccy"],
  realised_amount: ["realised value", "realised amount", "realized value", "amount"],
  realised_on: ["realisation date", "realization date", "realised on"],
  status: ["status", "ebrc status"],
};

const REQUIRED_CERT: (keyof typeof CERT_COLUMNS)[] = ["number", "currency", "realised_amount", "realised_on"];

/** DD-MM-YYYY, DD/MM/YYYY or YYYY-MM-DD. */
function certDate(s: string): string | null {
  if (isIsoDate(s)) return s;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(String(s).trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : null;
}

/** Read the issuer's certificate export (CSV). Unknown columns are ignored; missing required ones are named. */
export function parseCertificateCsv(text: string): { rows: CertificateRow[]; issues: { line_no: number; code: string; detail: string }[] } | RuleProblem {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return problem("certificate_empty");
  const header = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const col: Partial<Record<keyof typeof CERT_COLUMNS, number>> = {};
  for (const [key, aliases] of Object.entries(CERT_COLUMNS)) {
    const at = header.findIndex((h) => aliases.includes(h));
    if (at >= 0) col[key as keyof typeof CERT_COLUMNS] = at;
  }
  const missing = REQUIRED_CERT.filter((k) => col[k] === undefined);
  if (missing.length) return problem("certificate_columns", { detail: missing.join(", ") });
  const rows: CertificateRow[] = [];
  const issues: { line_no: number; code: string; detail: string }[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    const get = (k: keyof typeof CERT_COLUMNS) => (col[k] === undefined ? "" : (cells[col[k]!] ?? ""));
    const line_no = i + 1;
    const amount = D.parseAmountInput(get("realised_amount"));
    const realisedOn = certDate(get("realised_on"));
    const currency = get("currency").toUpperCase();
    if (!get("number") || !amount || !realisedOn || !/^[A-Z]{3}$/.test(currency)) {
      issues.push({ line_no, code: "row_unreadable", detail: `Line ${line_no}: number, currency, realised value and date are needed.` });
      continue;
    }
    rows.push({
      line_no,
      number: get("number"),
      issued_on: certDate(get("issued_on")) ?? realisedOn,
      declaration_ref: get("declaration_ref") || null,
      declaration_date: certDate(get("declaration_date")),
      port_code: get("port_code") || null,
      bill_ref: get("bill_ref") || null,
      currency,
      realised_amount: amount,
      realised_on: realisedOn,
      status: /cancel/i.test(get("status")) ? "cancelled" : "active",
    });
  }
  if (!rows.length && !issues.length) return problem("certificate_empty");
  return { rows, issues };
}

export interface MatchableRealisation {
  id: string;
  status: string;
  currency: string;
  amount: string;
  declaration_ref: string | null;
  invoice_ref: string | null;
}

export interface CertificateMatchResult {
  status: CertificateMatch;
  label: string;
  note: "no_record" | "amount_mismatch" | "ambiguous" | "cancelled" | null;
  note_label: string | null;
  realisation_ids: string[];
}

function subsetsSumming(items: readonly MatchableRealisation[], target: string, limit = 2): MatchableRealisation[][] {
  const found: MatchableRealisation[][] = [];
  const n = Math.min(items.length, 12);
  for (let mask = 1; mask < 1 << n && found.length < limit; mask++) {
    const pick = items.filter((_, i) => mask & (1 << i));
    if (D.eq(D.sum(pick.map((p) => p.amount)), target)) found.push(pick);
  }
  return found;
}

/**
 * Match an imported certificate to open realisations: same currency, naming the declaration (or invoice), and
 * the realised value adds up exactly one way. Cancelled certificates are stored and skipped.
 */
export function matchCertificate(row: Pick<CertificateRow, "status" | "currency" | "realised_amount" | "declaration_ref" | "bill_ref">, open: readonly MatchableRealisation[]): CertificateMatchResult {
  const result = (status: CertificateMatch, note: CertificateMatchResult["note"], ids: string[] = []): CertificateMatchResult => ({
    status,
    label: CERTIFICATE_MATCH_LABELS[status],
    note,
    note_label: note ? fillCopy(CERTIFICATE_MATCH_NOTES[note], { currency: row.currency }) : null,
    realisation_ids: ids,
  });
  if (row.status === "cancelled") return result("skipped", "cancelled");
  const named = open.filter(
    (r) =>
      r.status === "open" &&
      r.currency === row.currency &&
      ((row.declaration_ref && r.declaration_ref === row.declaration_ref) || (row.bill_ref && r.invoice_ref === row.bill_ref)),
  );
  if (!named.length) return result("unmatched", "no_record");
  const sets = subsetsSumming(named, row.realised_amount);
  if (!sets.length) return result("unmatched", "amount_mismatch");
  if (sets.length > 1) return result("ambiguous", "ambiguous");
  return result("matched", null, sets[0].map((r) => r.id));
}

// ---------------------------------------------------------------- RLS-05 extension / write-off (P1)

export const REQUEST_KIND_LABELS: Record<RealisationRequestKind, string> = {
  extension: "Extension of time",
  write_off: "Write-off",
  reduction: "Reduction in value",
};

export const REQUEST_STATUS_LABELS: Record<RealisationRequestStatus, string> = {
  draft: "Draft",
  sent: "Sent to the bank",
  approved: "Approved by the bank",
  rejected: "Rejected by the bank",
  withdrawn: "Withdrawn",
};

/** Allowed status moves; "sent" happens only through the approval that sends the letter. */
export const REQUEST_TRANSITIONS: Readonly<Record<RealisationRequestStatus, readonly RealisationRequestStatus[]>> = {
  draft: ["sent", "withdrawn"],
  sent: ["approved", "rejected", "withdrawn"],
  approved: [],
  rejected: [],
  withdrawn: [],
};

export function realisationRequestProblem(body: RealisationRequestForm, targets: readonly Pick<Realisation, "id" | "status" | "deadline" | "currency" | "amount">[]): RuleProblem | null {
  if (!body.realisation_ids.length || !targets.length) return problem("request_needs_declarations", undefined, "realisation_ids");
  if (!body.reason?.trim()) return problem("request_reason_required", undefined, "reason");
  if (body.kind === "extension") {
    const latest = targets.reduce<string | null>((acc, r) => (r.deadline && (!acc || r.deadline > acc) ? r.deadline : acc), null);
    if (!body.requested_date || !isIsoDate(body.requested_date) || (latest && compareDates(body.requested_date, latest) <= 0))
      return problem("request_extension_date", { deadline: latest ?? "Not stated" }, "requested_date");
  } else {
    const currency = targets[0].currency;
    const outstanding = D.sum(targets.filter((r) => r.status === "open").map((r) => r.amount ?? "0"));
    if (!body.amount || !D.isPositiveAmount(body.amount)) return problem("amount_not_positive", undefined, "amount");
    if (!D.fitsMinorUnit(body.amount, currency)) return problem("amount_precision", { currency }, "amount");
    if (D.gt(body.amount, outstanding)) return problem("request_amount_exceeds", { outstanding: fmtMoney(outstanding, currency) }, "amount");
  }
  return null;
}

export function requestTransitionProblem(r: Pick<RealisationRequest, "status">, to: RealisationRequestStatus): RuleProblem | null {
  if (r.status === to) return null;
  if (!REQUEST_TRANSITIONS[r.status].includes(to)) return problem("request_closed", { status: REQUEST_STATUS_LABELS[r.status].toLowerCase() }, "status", 409);
  return null;
}

// --- #353 countdown
import type { Tone } from "@/lib/api/core/types";
import type { ChainStep, DueDateBasis, NextAction, ProceedsBand } from "./api";

/** Band order on the chips (calmest last: the person starts with what is worst). */
export const PROCEEDS_BANDS: readonly ProceedsBand[] = ["caution", "overdue", "due_soon", "ok", "no_due_date"];

/** `ok` and `no_due_date` neutral, `due_soon` warning, `overdue` and `caution` danger. */
export function bandTone(band: ProceedsBand): Tone {
  return band === "due_soon" ? "warn" : band === "overdue" || band === "caution" ? "block" : "neutral";
}

/** Message key (under `countdown.`) for a band's label. */
export const bandKey = (band: ProceedsBand) => `band.${band}` as const;

/** Message key (under `countdown.`) for what to do next on a row (`none`: nothing to say). */
export function nextActionKey(action: NextAction): `next.${Exclude<NextAction, "none">}` | null {
  return action === "none" ? null : `next.${action}`;
}

export const dueBasisKey = (basis: DueDateBasis) => `basis.${basis}` as const;

/** Chain step status → key under `countdown.step.` and a tone for its mark. */
export function stepTone(status: ChainStep["status"]): Tone {
  return status === "done" ? "ok" : status === "partial" ? "warn" : status === "missing" ? "block" : "neutral";
}

/** True when a live request (draft or sent) of this kind already exists on the row. */
export function hasLiveRequest(row: { open_requests: readonly { kind: string }[] }, kind: string): boolean {
  return row.open_requests.some((r) => r.kind === kind);
}

/** Checks for a draft that names invoices only (no records to read deadlines or balances from; the backend checks those). */
export function invoiceRequestProblem(body: Pick<RealisationRequestForm, "kind" | "reason" | "requested_date" | "amount">, currency: string): RuleProblem | null {
  if (!body.reason?.trim()) return problem("request_reason_required", undefined, "reason");
  if (body.kind === "extension") {
    if (!body.requested_date || !isIsoDate(body.requested_date)) return problem("request_extension_date", { deadline: "Not stated" }, "requested_date");
  } else {
    if (!body.amount || !D.isPositiveAmount(body.amount)) return problem("amount_not_positive", undefined, "amount");
    if (currency && !D.fitsMinorUnit(body.amount, currency)) return problem("amount_precision", { currency }, "amount");
  }
  return null;
}
// --- end #353
