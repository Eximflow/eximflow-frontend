/**
 * Pure rules for customs, ported from the backend (ADR 0098: `app/packs/customs.py`,
 * `customs_declaration_service.py`, `customs_job_service.py`) plus what CUS-01…CUS-07 need on screen.
 *
 * The declaration form is data, not code: a declaration type (`GET /customs-declaration-types`) lists its fields,
 * line fields, number/office shapes and event kinds; `validateDeclaration` checks a form against it the way the
 * server does (every issue at once, errors block, warnings show). With the API's type it runs the generic checks;
 * the mock passes the pack's full schema (patterns and cross-field rules) and gets the server's exact issues.
 * No I/O; `today` is passed in. Values are exact decimal strings.
 */
import type { FieldSpec as PatternFieldSpec } from "@/components/patterns/form/form";
import type { Money, Tone } from "@/lib/api/core/types";
import { abs, add, cmp, gt, money, mul, sub, sum, toFixed, toPlain, tryDec } from "@/lib/api/lc/decimal";
import { addDays, daysUntil } from "@/lib/api/lc/logic";
import type {
  Checklist,
  ChargeTotal,
  Correction,
  CustomsChargeIn,
  CustomsEffect,
  CustomsJob,
  CustomsJobUpdate,
  Declaration,
  DeclarationCreate,
  DeclarationLineIn,
  DeclarationStatus,
  DeclarationType,
  DeclarationUpdate,
  EventKind,
  FieldSpec,
  TradeDirection,
} from "./types";
import { CLEARED_DECLARATION_STATUSES } from "./types";

/* ------------------------------------------------------------------ */
/* the schema the validator runs                                       */
/* ------------------------------------------------------------------ */

export type FieldValue = string | boolean | number | null;

/** A field as the pack defines it; the API's `FieldSpecRead` is the same minus the optional extras. */
export interface PackFieldSpec extends FieldSpec {
  pattern?: string;
  max_length?: number;
  /** Normalises a value (tax ids, registration numbers): the value, or the problem in words. */
  normalise?: (raw: string) => { value: string } | { error: string };
}

export interface IssueOut {
  /** A path the form can point at: `number`, `data.igst_status`, `lines.2.data.rodtep`. */
  field: string;
  code: string;
  message: string;
  severity: "error" | "warning";
}

export interface DeclarationInput {
  direction: TradeDirection;
  number: string | null;
  declaration_date: string | null;
  customs_office: string | null;
  value_basis: string | null;
  currency: string | null;
  value: string | null;
  exchange_rate: string | null;
  base_value: string | null;
  base_currency: string;
  data: Record<string, FieldValue>;
  lines: { line_no: number; description: string; tariff_code: string | null; quantity: string | null; quantity_unit: string | null; value: string | null; data: Record<string, FieldValue> }[];
}

export type DeclarationRule = (d: DeclarationInput) => IssueOut[];

/** What the validator needs: a `DeclarationTypeRead`, optionally with the pack's patterns and rules. */
export interface ValidationSchema {
  number_label: string;
  number_hint: string;
  office_label: string;
  office_hint: string;
  fields: readonly PackFieldSpec[];
  line_fields: readonly PackFieldSpec[];
  number_pattern?: string | null;
  number_usual?: string | null;
  office_pattern?: string | null;
  office_required_to_file?: boolean;
  /** |value × rate − base value| allowed (default 1). */
  value_tolerance?: string;
  rules?: readonly DeclarationRule[];
  /** Tariff code check for the pack (e.g. 8-digit ITC-HS); a message when it fails. */
  tariff?: (code: string, direction: TradeDirection) => string | null;
}

const err = (field: string, code: string, message: string): IssueOut => ({ field, code, message, severity: "error" });
const warn = (field: string, code: string, message: string): IssueOut => ({ field, code, message, severity: "warning" });
const full = (re: string, v: string) => new RegExp(`^(?:${re})$`).test(v);

/* ------------------------------------------------------------------ */
/* validation (packs/customs.py validate_declaration)                  */
/* ------------------------------------------------------------------ */

function identity(s: ValidationSchema, d: DeclarationInput): IssueOut[] {
  const out: IssueOut[] = [];
  if ((d.number === null) !== (d.declaration_date === null)) {
    out.push(err(d.declaration_date === null ? "declaration_date" : "number", "number_and_date", "Give the declaration number and its date together."));
  }
  if (d.number !== null) {
    if (s.number_pattern && !full(s.number_pattern, d.number)) out.push(err("number", "number_format", `${s.number_label} doesn't look right: ${s.number_hint}.`));
    else if (s.number_usual && !full(s.number_usual, d.number)) out.push(warn("number", "number_unusual", `${s.number_label} is unusual (${s.number_hint}); check it against the filed copy.`));
    if (s.office_required_to_file && !d.customs_office) out.push(err("customs_office", "office_required", `${s.office_label} is needed once the declaration is filed.`));
  }
  if (d.customs_office && s.office_pattern && !full(s.office_pattern, d.customs_office)) out.push(err("customs_office", "office_format", `${s.office_label} doesn't look right: ${s.office_hint}.`));
  return out;
}

function values(s: ValidationSchema, d: DeclarationInput): IssueOut[] {
  const out: IssueOut[] = [];
  const foreign = d.currency !== null && d.currency !== d.base_currency;
  if (d.value !== null && foreign && d.exchange_rate === null) out.push(err("exchange_rate", "rate_required", "Give the exchange rate used on the declaration."));
  if (d.value !== null && d.exchange_rate !== null && d.base_value !== null) {
    const expected = mul(d.value, d.exchange_rate);
    if (gt(abs(sub(expected, d.base_value)), s.value_tolerance ?? "1")) {
      out.push(err("base_value", "base_value_mismatch", `Value times rate is ${toFixed(expected, 2)} ${d.base_currency}; the value in ${d.base_currency} doesn't match.`));
    }
  }
  const lineValues = d.lines.map((l) => l.value).filter((v): v is string => v !== null);
  if (d.value !== null && lineValues.length && lineValues.length === d.lines.length) {
    const total = sum(lineValues);
    if (gt(abs(sub(total, d.value)), mul("0.01", Math.max(lineValues.length, 1)))) {
      out.push(warn("lines", "lines_total_mismatch", `The lines add up to ${toPlain(total)}; the declaration says ${toPlain(d.value)}.`));
    }
  }
  return out;
}

/** Type-check one field's value: strings tidied, decimals as exact strings, dates ISO, choices known. */
export function coerceField(spec: PackFieldSpec, value: FieldValue): { value: FieldValue } | { error: string } {
  const invalid = (hint: string) => ({ error: `${spec.label} must be ${hint}.` });
  switch (spec.kind) {
    case "bool":
      return typeof value === "boolean" ? { value } : invalid("yes or no");
    case "decimal": {
      if (typeof value === "boolean" || value === null) return invalid("a number");
      const d = tryDec(typeof value === "number" ? value : value.trim());
      if (d === null) return invalid("a number");
      if (cmp(d, 0) < 0) return invalid("zero or more");
      return { value: toFixed(d, d.s) };
    }
    case "date": {
      const text = String(value);
      return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`)) && new Date(`${text}T00:00:00Z`).toISOString().startsWith(text) ? { value: text } : invalid("a date (YYYY-MM-DD)");
    }
    case "choice": {
      const text = String(value).trim();
      const allowed = spec.choices.map((c) => c.value);
      return allowed.includes(text) ? { value: text } : invalid(`one of ${allowed.join(", ")}`);
    }
    default: {
      if (typeof value !== "string") return invalid("text");
      let text = value.split(/\s+/).filter(Boolean).join(" ");
      const max = spec.max_length ?? 200;
      if (text.length > max) return invalid(`at most ${max} characters`);
      if (spec.normalise) {
        const r = spec.normalise(text);
        if ("error" in r) return { error: r.error };
        text = r.value;
      }
      if (spec.pattern && !full(spec.pattern, text)) return invalid(spec.hint || "the usual shape");
      return { value: text };
    }
  }
}

function fields(specs: readonly PackFieldSpec[], raw: Record<string, FieldValue>, prefix: string): { data: Record<string, FieldValue>; issues: IssueOut[] } {
  const issues: IssueOut[] = [];
  const known = new Map(specs.map((s) => [s.key, s]));
  for (const key of Object.keys(raw).filter((k) => !known.has(k)).sort()) issues.push(err(`${prefix}.${key}`, "field_unknown", `${key} isn't a field of this declaration.`));
  const data: Record<string, FieldValue> = {};
  for (const spec of specs) {
    const path = `${prefix}.${spec.key}`;
    const value = raw[spec.key];
    if (value === null || value === undefined || (typeof value === "string" && !value.trim())) {
      if (spec.required) issues.push(err(path, "field_required", `${spec.label} is required.`));
      continue;
    }
    const r = coerceField(spec, value);
    if ("error" in r) issues.push(err(path, "field_invalid", r.error));
    else data[spec.key] = r.value;
  }
  return { data, issues };
}

/**
 * Every issue at once plus the normalised `data` and line `data`. Errors block saving; warnings show on the
 * record. Cross-field pack rules run only when the shapes are right (as on the server).
 */
export function validateDeclaration(s: ValidationSchema, d: DeclarationInput): { issues: IssueOut[]; data: Record<string, FieldValue>; lines: Record<string, FieldValue>[] } {
  const issues: IssueOut[] = [...identity(s, d), ...values(s, d)];
  const head = fields(s.fields, d.data, "data");
  issues.push(...head.issues);
  const seen = new Set<number>();
  const lineData: Record<string, FieldValue>[] = [];
  for (const line of d.lines) {
    const prefix = `lines.${line.line_no}`;
    if (seen.has(line.line_no)) issues.push(err(`${prefix}.line_no`, "line_duplicate", "Two lines have the same line number."));
    seen.add(line.line_no);
    if (line.tariff_code && s.tariff) {
      const problem = s.tariff(line.tariff_code, d.direction);
      if (problem) issues.push(err(`${prefix}.tariff_code`, "tariff_code", problem));
    }
    const ld = fields(s.line_fields, line.data, `${prefix}.data`);
    issues.push(...ld.issues);
    lineData.push(ld.data);
  }
  if (issues.every((i) => i.severity === "warning")) {
    const normalised: DeclarationInput = { ...d, data: head.data, lines: d.lines.map((l, i) => ({ ...l, data: lineData[i] })) };
    for (const rule of s.rules ?? []) issues.push(...rule(normalised));
  }
  return { issues, data: head.data, lines: lineData };
}

export const errorsOf = (issues: readonly IssueOut[]) => issues.filter((i) => i.severity === "error");
export const warningsOf = (issues: readonly IssueOut[]) => issues.filter((i) => i.severity === "warning");

/** Issues keyed by field path for the form (first message per field). */
export function issuesByField(issues: readonly { field: string; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) out[i.field] ??= i.message;
  return out;
}

/** The issues a 422 `declaration_invalid` carries (`details.issues`), or []. */
export function issuesFromError(err: unknown): { field: string; code: string; message: string }[] {
  const details = (err as { problem?: { details?: { code?: string; issues?: unknown } } })?.problem?.details;
  return details?.code === "declaration_invalid" && Array.isArray(details.issues) ? (details.issues as { field: string; code: string; message: string }[]) : [];
}

/* ------------------------------------------------------------------ */
/* computed values (customs_declaration_service._computed)             */
/* ------------------------------------------------------------------ */

/**
 * The value in the customs currency follows from value × rate when not given (rounded to the customs currency),
 * and a declaration in the customs currency itself has rate 1 and base value = value.
 */
export function computeValues<T extends { value?: string | number | null; currency?: string | null; exchange_rate?: string | number | null; base_value?: string | number | null }>(v: T, baseCurrency: string): T {
  const out = { ...v };
  const value = v.value === null || v.value === undefined ? null : String(v.value);
  const rate = v.exchange_rate === null || v.exchange_rate === undefined ? null : String(v.exchange_rate);
  if (value !== null && v.currency === baseCurrency) {
    out.exchange_rate = rate ?? "1";
    out.base_value = v.base_value ?? value;
  } else if (value !== null && rate !== null && (v.base_value === null || v.base_value === undefined)) {
    out.base_value = money(mul(value, rate), baseCurrency);
  }
  return out;
}

/** Filed once both the number and its date are known. */
export const statusForValues = (v: { number?: string | null; declaration_date?: string | null }): DeclarationStatus => (v.number && v.declaration_date ? "filed" : "draft");

/* ------------------------------------------------------------------ */
/* guards                                                              */
/* ------------------------------------------------------------------ */

export const isCleared = (status: DeclarationStatus) => CLEARED_DECLARATION_STATUSES.includes(status);

export type DeclarationGuard =
  | "declaration_cancelled"
  | "declaration_cleared"
  | "declaration_not_filed"
  | "already_cleared"
  | "not_cleared"
  | "already_exited"
  | "event_kind_unknown"
  | "event_ref_required"
  | "event_before_declaration"
  | "event_before_clearance"
  | "event_in_future"
  | "shipment_closed";

/** Whether the declaration can be edited (cancelled ones can't; cleared ones keep their number, date and type). */
export function canEdit(d: Pick<Declaration, "status">): boolean {
  return d.status !== "cancelled";
}

/** Fields locked on a cleared declaration (change them by recording an amendment with customs). */
export function lockedFields(d: Pick<Declaration, "status">): readonly ("number" | "declaration_date")[] {
  return isCleared(d.status) ? ["number", "declaration_date"] : [];
}

/** Cancelling: before clearance only, with a reason. */
export function cancelRefusal(d: Pick<Declaration, "status">): DeclarationGuard | null {
  if (d.status === "cancelled") return "declaration_cancelled";
  if (isCleared(d.status)) return "declaration_cleared";
  return null;
}

/** Why an event of `kind` can't be recorded on this declaration now (CUS-05), or null. */
export function eventRefusal(
  d: Pick<Declaration, "status" | "declaration_date" | "cleared_on" | "exited_on">,
  kind: Pick<EventKind, "effect" | "ref_required"> | null,
  e: { date: string; ref?: string | null },
  today: string,
): DeclarationGuard | null {
  if (d.status === "cancelled") return "declaration_cancelled";
  if (d.status === "draft") return "declaration_not_filed";
  if (!kind) return "event_kind_unknown";
  if (kind.ref_required && !e.ref) return "event_ref_required";
  if (d.declaration_date && e.date < d.declaration_date) return "event_before_declaration";
  if (e.date > addDays(today, 1)) return "event_in_future";
  if (kind.effect === "exited" && d.cleared_on && e.date < d.cleared_on) return "event_before_clearance";
  const cleared = isCleared(d.status);
  if (kind.effect === "cleared" && cleared) return "already_cleared";
  if (kind.effect === "exited") {
    if (!cleared) return "not_cleared";
    if (d.exited_on) return "already_exited";
  }
  return null;
}

/** The event kinds the CUS-05 dialog offers now: the pack's kinds whose effect still applies. */
export function availableEvents(d: Pick<Declaration, "status" | "exited_on">, kinds: readonly EventKind[]): EventKind[] {
  if (d.status === "draft" || d.status === "cancelled") return [];
  const cleared = isCleared(d.status);
  return kinds.filter((k) => (k.effect === "cleared" ? !cleared : k.effect === "exited" ? cleared && !d.exited_on : true));
}

/** The status an event moves the declaration to. */
export function statusAfterEvent(current: DeclarationStatus, effect: CustomsEffect): DeclarationStatus {
  if (effect === "cleared") return "cleared";
  if (effect === "exited") return "completed";
  return current;
}

/** The declaration's progress for the register and the shipment's regulatory track. */
export function progress(d: Pick<Declaration, "status" | "cleared_on" | "exited_on" | "trade_direction">): { step: "draft" | "filed" | "cleared" | "exited" | "cancelled"; tone: Tone } {
  if (d.status === "cancelled") return { step: "cancelled", tone: "neutral" };
  if (d.status === "draft") return { step: "draft", tone: "warn" };
  if (d.status === "filed") return { step: "filed", tone: "info" };
  if (d.status === "completed" || d.exited_on) return { step: "exited", tone: "ok" };
  return { step: "cleared", tone: d.trade_direction === "import" ? "ok" : "info" };
}

/* ------------------------------------------------------------------ */
/* form ↔ API                                                          */
/* ------------------------------------------------------------------ */

export interface DeclarationForm {
  type_code: string;
  country: string | null;
  number: string;
  declaration_date: string;
  customs_office: string;
  value_basis: string;
  currency: string;
  value: string;
  exchange_rate: string;
  base_value: string;
  notes: string;
  data: Record<string, FieldValue>;
  lines: { line_no: number; description: string; tariff_code: string; quantity: string; quantity_unit: string; value: string; product_id: string | null; data: Record<string, FieldValue> }[];
}

const blank = (v: string | null | undefined) => (v === null || v === undefined ? "" : v);
const orNull = (v: string) => (v.trim() === "" ? null : v.trim());

/** CUS-04/06/07 form state for a new declaration (prefilled from the shipment) or an existing one. */
export function formFrom(d: Declaration | null, defaults: Partial<DeclarationForm> & { type_code: string }): DeclarationForm {
  if (!d) {
    return { country: null, number: "", declaration_date: "", customs_office: "", value_basis: "", currency: "", value: "", exchange_rate: "", base_value: "", notes: "", data: {}, lines: [], ...defaults };
  }
  return {
    type_code: d.type_code,
    country: d.country,
    number: blank(d.number),
    declaration_date: blank(d.declaration_date),
    customs_office: blank(d.customs_office),
    value_basis: blank(d.value_basis),
    currency: blank(d.currency),
    value: blank(d.value),
    exchange_rate: blank(d.exchange_rate),
    base_value: blank(d.base_value),
    notes: blank(d.notes),
    data: { ...d.data },
    lines: (d.lines ?? []).map((l) => ({ line_no: l.line_no, description: l.description, tariff_code: blank(l.tariff_code), quantity: blank(l.quantity), quantity_unit: blank(l.quantity_unit), value: blank(l.value), product_id: l.product_id, data: { ...l.data } })),
  };
}

function linesIn(form: DeclarationForm): DeclarationLineIn[] {
  return form.lines.map((l) => ({
    line_no: l.line_no,
    description: l.description.trim(),
    tariff_code: orNull(l.tariff_code),
    quantity: orNull(l.quantity),
    quantity_unit: orNull(l.quantity_unit),
    value: orNull(l.value),
    product_id: l.product_id,
    data: Object.fromEntries(Object.entries(l.data).filter(([, v]) => v !== null && v !== "")),
  }));
}

export function createBody(form: DeclarationForm, shipmentId: string): DeclarationCreate {
  return {
    shipment_id: shipmentId,
    type_code: form.type_code,
    country: form.country,
    number: orNull(form.number),
    declaration_date: orNull(form.declaration_date),
    customs_office: orNull(form.customs_office)?.toUpperCase() ?? null,
    value_basis: orNull(form.value_basis),
    currency: orNull(form.currency),
    value: orNull(form.value),
    exchange_rate: orNull(form.exchange_rate),
    base_value: orNull(form.base_value),
    notes: orNull(form.notes),
    data: Object.fromEntries(Object.entries(form.data).filter(([, v]) => v !== null && v !== "")) as DeclarationCreate["data"],
    lines: linesIn(form),
  };
}

const GENERIC = ["number", "declaration_date", "customs_office", "value_basis", "currency", "value", "exchange_rate", "base_value", "notes"] as const;

/**
 * The PATCH body: only changed generic fields, `data` keys that changed (a removed key is sent as null so the
 * server drops it), and `lines` only when they changed (they replace all lines).
 */
export function updateBody(original: Declaration, form: DeclarationForm): DeclarationUpdate {
  const out: Record<string, unknown> = {};
  const base = createBody(formFrom(original, { type_code: original.type_code }), original.shipment_id);
  const next = createBody(form, original.shipment_id);
  for (const f of GENERIC) {
    const a = base[f] ?? null;
    const b = next[f] ?? null;
    const decimal = f === "value" || f === "exchange_rate" || f === "base_value";
    const same = decimal && a !== null && b !== null ? cmp(String(a), String(b)) === 0 : a === b;
    if (!same) out[f] = b;
  }
  // The server keeps a stored base value; when the value or rate changes, ask it to work the base value out again.
  if (("value" in out || "exchange_rate" in out || "currency" in out) && !("base_value" in out)) out.base_value = null;
  const data: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(original.data), ...Object.keys(next.data ?? {})]);
  for (const k of keys) {
    const a = original.data[k] ?? null;
    const b = (next.data ?? {})[k] ?? null;
    if (a !== b) data[k] = b;
  }
  if (Object.keys(data).length) out.data = data;
  if (JSON.stringify(base.lines) !== JSON.stringify(next.lines)) out.lines = next.lines;
  return out as DeclarationUpdate;
}

/** The form as validator input (so the dialog shows the server's issues before saving). */
export function inputFromForm(form: DeclarationForm, direction: TradeDirection, baseCurrency: string): DeclarationInput {
  const v = computeValues({ value: orNull(form.value), currency: orNull(form.currency), exchange_rate: orNull(form.exchange_rate), base_value: orNull(form.base_value) }, baseCurrency);
  return {
    direction,
    number: orNull(form.number),
    declaration_date: orNull(form.declaration_date),
    customs_office: orNull(form.customs_office)?.toUpperCase() ?? null,
    value_basis: orNull(form.value_basis),
    currency: v.currency ?? null,
    value: v.value ?? null,
    exchange_rate: v.exchange_rate === null || v.exchange_rate === undefined ? null : String(v.exchange_rate),
    base_value: v.base_value === null || v.base_value === undefined ? null : String(v.base_value),
    base_currency: baseCurrency,
    data: Object.fromEntries(Object.entries(form.data).filter(([, x]) => x !== null && x !== "")),
    lines: form.lines.map((l, i) => ({
      line_no: l.line_no || i + 1,
      description: l.description,
      tariff_code: orNull(l.tariff_code),
      quantity: orNull(l.quantity),
      quantity_unit: orNull(l.quantity_unit),
      value: orNull(l.value),
      data: Object.fromEntries(Object.entries(l.data).filter(([, x]) => x !== null && x !== "")),
    })),
  };
}

/** Prefill CUS-04 from the shipment's invoice: currency, value (the FOB/CIF basis the pack asks for) and lines. */
export function prefillFromInvoice(
  type: Pick<DeclarationType, "code" | "country" | "value_basis">,
  invoice: { currency: string; value: string; lines: { description: string; tariff_code?: string | null; quantity?: string | null; unit?: string | null; value?: string | null; product_id?: string | null }[] },
): Partial<DeclarationForm> & { type_code: string } {
  return {
    type_code: type.code,
    country: type.country,
    value_basis: type.value_basis ?? "",
    currency: invoice.currency,
    // An invoice total may include freight and insurance. FOB requires an explicit amount.
    value: type.value_basis?.toUpperCase() === "FOB" ? "" : invoice.value,
    lines: invoice.lines.map((l, i) => ({ line_no: i + 1, description: l.description, tariff_code: l.tariff_code ?? "", quantity: l.quantity ?? "", quantity_unit: l.unit ?? "", value: l.value ?? "", product_id: l.product_id ?? null, data: {} })),
  };
}

/* ------------------------------------------------------------------ */
/* PackForm field model                                                */
/* ------------------------------------------------------------------ */

export interface PackFormField {
  key: string;
  path: string;
  label: string;
  hint: string;
  kind: FieldSpec["kind"];
  required: boolean;
  choices: { value: string; label: string }[];
}

/** The pack's fields as PackForm renders them (`data.<key>`, or `lines.<n>.data.<key>` for line fields). */
export function packFormFields(type: Pick<DeclarationType, "fields" | "line_fields">, line?: number): PackFormField[] {
  const specs = line === undefined ? type.fields : type.line_fields;
  const prefix = line === undefined ? "data" : `lines.${line}.data`;
  return specs.map((f) => ({ key: f.key, path: `${prefix}.${f.key}`, label: f.label, hint: f.hint, kind: f.kind, required: f.required, choices: f.choices }));
}

/**
 * The declaration form as `RecordForm` / PackForm fields (structurally `FieldSpec` from `@/components/patterns`).
 * Header fields take the pack's labels and hints (number, office, value basis); pack fields follow, then notes.
 * Names are form paths: `number`, `data.igst_status`; line fields come from `packFormFields(type, n)`.
 */
/** The declaration form's fields are the patterns' `FieldSpec` (RecordForm renders them). */
export type DeclarationFieldSpec = PatternFieldSpec;

const KIND_TO_TYPE: Record<FieldSpec["kind"], DeclarationFieldSpec["type"]> = { text: "text", bool: "checkbox", date: "date", decimal: "decimal", choice: "select" };

export function declarationFieldSpecs(
  type: Pick<DeclarationType, "number_label" | "number_hint" | "office_label" | "office_hint" | "value_basis" | "value_basis_label" | "base_currency" | "fields">,
  o: { labels: { date: string; currency: string; rate: string; baseValue: string; notes: string }; locked?: readonly string[] },
): DeclarationFieldSpec[] {
  const locked = new Set(o.locked ?? []);
  const head: DeclarationFieldSpec[] = [
    { name: "number", label: type.number_label, type: "text", help: type.number_hint || undefined, section: "identity", readOnly: locked.has("number") },
    { name: "declaration_date", label: o.labels.date, type: "date", section: "identity", readOnly: locked.has("declaration_date") },
    { name: "customs_office", label: type.office_label, type: "text", help: type.office_hint || undefined, section: "identity" },
    { name: "value", label: type.value_basis_label, required: type.value_basis?.toUpperCase() === "FOB", type: "money", currencyField: "currency", section: "values" },
    { name: "exchange_rate", label: o.labels.rate, type: "decimal", section: "values" },
    { name: "base_value", label: o.labels.baseValue, type: "decimal", help: type.base_currency, section: "values" },
  ];
  const pack: DeclarationFieldSpec[] = type.fields.map((f) => ({
    name: `data.${f.key}`,
    label: f.label,
    type: KIND_TO_TYPE[f.kind],
    required: f.required,
    help: f.hint || undefined,
    options: f.kind === "choice" ? f.choices : undefined,
    section: "pack",
  }));
  return [...head, ...pack, { name: "notes", label: o.labels.notes, type: "textarea", span: 2, section: "notes" }];
}

/** Flat form values (`data.<key>` paths) from the form state, and back. */
export function formValues(form: DeclarationForm): Record<string, string | boolean | null> {
  const out: Record<string, string | boolean | null> = {};
  for (const f of ["number", "declaration_date", "customs_office", "value_basis", "currency", "value", "exchange_rate", "base_value", "notes"] as const) out[f] = form[f];
  for (const [k, v] of Object.entries(form.data)) out[`data.${k}`] = typeof v === "number" ? String(v) : v;
  return out;
}

export function withFormValues(form: DeclarationForm, values: Record<string, string | boolean | null | undefined>): DeclarationForm {
  const next: DeclarationForm = { ...form, data: { ...form.data } };
  for (const [name, v] of Object.entries(values)) {
    if (name.startsWith("data.")) next.data[name.slice(5)] = v === undefined || v === "" ? null : v;
    else if (name in next && name !== "data" && name !== "lines") (next as unknown as Record<string, unknown>)[name] = v ?? "";
  }
  return next;
}

/* ------------------------------------------------------------------ */
/* register rows (CUS-01)                                              */
/* ------------------------------------------------------------------ */

export interface DeclarationRow {
  id: string;
  typeCode: string;
  typeName: string;
  country: string;
  direction: TradeDirection;
  number: string | null;
  date: string | null;
  office: string | null;
  shipmentId: string;
  shipmentRef: string | null;
  status: DeclarationStatus;
  step: ReturnType<typeof progress>["step"];
  tone: Tone;
  value: Money | null;
  baseValue: Money | null;
  rate: string | null;
  clearedOn: string | null;
  exitedOn: string | null;
  exitRef: string | null;
  /** Pack facts the register shows as flags (IN: RoDTEP, drawback, licence, IGST status). */
  flags: { key: string; value: string | boolean }[];
  warnings: number;
  /** Filed but not cleared for more than `stuckDays`: someone should chase the broker. */
  stuck: boolean;
}

const FLAG_FACTS = ["rodtep_claimed", "drawback_claimed", "licence_claimed", "igst_status"];

export function declarationRow(d: Declaration, today: string, stuckDays = 3): DeclarationRow {
  const p = progress(d);
  const filedDays = d.declaration_date ? -(daysUntil(d.declaration_date, today) ?? 0) : 0;
  return {
    id: d.id,
    typeCode: d.type_code,
    typeName: d.type_name || d.type_code,
    country: d.country,
    direction: d.trade_direction,
    number: d.number,
    date: d.declaration_date,
    office: d.customs_office,
    shipmentId: d.shipment_id,
    shipmentRef: d.shipment_ref ?? null,
    status: d.status,
    step: p.step,
    tone: p.tone,
    value: d.value !== null && d.currency ? { amount: d.value, currency: d.currency } : null,
    baseValue: d.base_value !== null ? { amount: d.base_value, currency: d.base_currency } : null,
    rate: d.exchange_rate,
    clearedOn: d.cleared_on,
    exitedOn: d.exited_on,
    exitRef: d.exit_ref,
    flags: FLAG_FACTS.filter((k) => d.facts?.[k] !== undefined && d.facts?.[k] !== null && d.facts?.[k] !== false).map((k) => ({ key: k, value: d.facts![k] as string | boolean })),
    warnings: d.warnings?.length ?? 0,
    stuck: d.status === "filed" && filedDays > stuckDays,
  };
}

/** CUS-01 quick filters. */
export type DeclarationFilter = "all" | "awaiting_clearance" | "awaiting_exit" | "drafts" | "done" | "cancelled";

export function matchesDeclarationFilter(row: DeclarationRow, f: DeclarationFilter): boolean {
  switch (f) {
    case "awaiting_clearance":
      return row.status === "filed";
    case "awaiting_exit":
      return row.status === "cleared" && row.direction === "export";
    case "drafts":
      return row.status === "draft";
    case "done":
      return row.status === "completed" || (row.status === "cleared" && row.direction === "import");
    case "cancelled":
      return row.status === "cancelled";
    default:
      return true;
  }
}

/** Base-currency total of live declarations per currency (exact), for the register footer. */
export function registerTotals(rows: readonly DeclarationRow[]): Money[] {
  const by = new Map<string, string>();
  for (const r of rows) {
    if (r.status === "cancelled" || r.status === "draft" || !r.baseValue) continue;
    by.set(r.baseValue.currency, toPlain(add(by.get(r.baseValue.currency) ?? "0", r.baseValue.amount)));
  }
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, amount]) => ({ currency, amount: money(amount, currency) }));
}

/* ------------------------------------------------------------------ */
/* customs broker job (CUS-02)                                         */
/* ------------------------------------------------------------------ */

/** Charges and their tax summed per currency, exactly (the job's `charge_totals`). */
export function chargeTotals(charges: readonly Pick<CustomsChargeIn, "amount" | "currency" | "tax_amount">[]): ChargeTotal[] {
  const by = new Map<string, { amount: string; tax: string }>();
  for (const c of charges) {
    const cur = by.get(c.currency) ?? { amount: "0", tax: "0" };
    by.set(c.currency, { amount: toPlain(add(cur.amount, String(c.amount))), tax: toPlain(add(cur.tax, String(c.tax_amount ?? "0"))) });
  }
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, v]) => ({ currency, amount: money(v.amount, currency), tax_amount: money(v.tax, currency) }));
}

/** The PUT body from what the panel shows (PUT replaces the whole job). */
export function jobPutBody(job: Pick<CustomsJob, "broker_id" | "broker_job_ref" | "charges" | "documents_sent" | "notes">): CustomsJobUpdate {
  return {
    broker_id: job.broker_id,
    broker_job_ref: job.broker_job_ref,
    notes: job.notes,
    charges: job.charges.map((c) => ({ description: c.description, currency: c.currency, amount: c.amount, tax_amount: c.tax_amount, invoice_ref: c.invoice_ref })),
    documents_sent: job.documents_sent.map((d) => ({ document_id: d.document_id, sent_on: d.sent_on, via: d.via, note: d.note })),
  };
}

export type ChargeIssue = { index: number; field: "description" | "amount" | "currency" | "tax_amount"; code: "required" | "not_a_number" | "negative" };

export function chargeIssues(charges: readonly Partial<CustomsChargeIn>[]): ChargeIssue[] {
  const out: ChargeIssue[] = [];
  charges.forEach((c, index) => {
    if (!c.description?.trim()) out.push({ index, field: "description", code: "required" });
    if (!c.currency) out.push({ index, field: "currency", code: "required" });
    const amount = tryDec(c.amount === undefined ? null : String(c.amount));
    if (amount === null) out.push({ index, field: "amount", code: c.amount === undefined || c.amount === "" ? "required" : "not_a_number" });
    else if (cmp(amount, 0) < 0) out.push({ index, field: "amount", code: "negative" });
    if (c.tax_amount !== undefined && c.tax_amount !== null && c.tax_amount !== "") {
      const tax = tryDec(String(c.tax_amount));
      if (tax === null) out.push({ index, field: "tax_amount", code: "not_a_number" });
      else if (cmp(tax, 0) < 0) out.push({ index, field: "tax_amount", code: "negative" });
    }
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* checklist review (CUS-03)                                           */
/* ------------------------------------------------------------------ */

/** The latest version, and whether it can still be decided (only the latest, once). */
export function latestChecklist(checklists: readonly Checklist[]): { latest: Checklist | null; decidable: boolean } {
  const latest = [...checklists].sort((a, b) => b.version_no - a.version_no)[0] ?? null;
  return { latest, decidable: !!latest && latest.status === "pending" };
}

export type ChecklistRefusal = "checklist_not_found" | "checklist_decided" | "checklist_not_latest";

export function decisionRefusal(checklists: readonly Checklist[], versionNo: number): ChecklistRefusal | null {
  const target = checklists.find((c) => c.version_no === versionNo);
  if (!target) return "checklist_not_found";
  if (target.status === "approved" || target.status === "returned") return "checklist_decided";
  const { latest } = latestChecklist(checklists);
  if (!latest || latest.version_no !== versionNo) return "checklist_not_latest";
  return null;
}

/** One field compared between the broker's checklist and our invoice/packing data. */
export interface CompareRow {
  field: string;
  label: string;
  expected: string | null;
  found: string | null;
  match: boolean;
}

const norm = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[\s,]+/g, " ").trim();

/**
 * CUS-03 "compare with invoice data": fields side by side. Decimals compare exactly (a tolerance for values,
 * e.g. "1" in the customs currency), text compares case- and spacing-insensitively.
 */
export function compareChecklist(
  expected: readonly { field: string; label: string; value: string | null; decimal?: boolean; tolerance?: string }[],
  found: Readonly<Record<string, string | null | undefined>>,
): CompareRow[] {
  return expected.map((e) => {
    const f = found[e.field] ?? null;
    let match: boolean;
    if (e.decimal) {
      const a = tryDec(e.value);
      const b = tryDec(f ? f.replace(/,/g, "") : null);
      match = a !== null && b !== null ? !gt(abs(sub(a, b)), e.tolerance ?? "0") : a === null && b === null;
    } else {
      match = norm(e.value) === norm(f);
    }
    return { field: e.field, label: e.label, expected: e.value, found: f, match };
  });
}

/** The corrections a "return to broker" sends: every mismatch, with what we expected and what they wrote. */
export function correctionsFrom(rows: readonly CompareRow[], notes: Readonly<Record<string, string>> = {}): Correction[] {
  return rows.filter((r) => !r.match).map((r) => ({ field: r.label, expected: r.expected, found: r.found, note: notes[r.field] ?? null }));
}

/** CUS-02 summary line: where the broker job stands. */
export function jobStage(job: Pick<CustomsJob, "exists" | "broker_id" | "documents_sent" | "checklist_status" | "declarations">): "no_job" | "no_broker" | "documents_pending" | "awaiting_checklist" | "checklist_review" | "checklist_returned" | "approved" | "filed" | "cleared" {
  if (!job.exists) return "no_job";
  const live = job.declarations.filter((d) => d.status !== "cancelled");
  if (live.some((d) => isCleared(d.status))) return "cleared";
  if (live.some((d) => d.status === "filed")) return "filed";
  if (!job.broker_id) return "no_broker";
  if (job.checklist_status === "approved") return "approved";
  if (job.checklist_status === "returned") return "checklist_returned";
  if (job.checklist_status === "pending") return "checklist_review";
  if (!job.documents_sent.length) return "documents_pending";
  return "awaiting_checklist";
}

/* ------------------------------------------------------------------ */
/* India pack facts (for incentives and the register)                  */
/* ------------------------------------------------------------------ */

export const DRAWBACK_SCHEMES = new Set(["19", "41", "60"]);

/** What a shipping bill tells the incentive rules (ADR 0045) and the register's scheme column. */
export function shippingBillFacts(d: Pick<DeclarationInput, "data" | "lines">, effects: ReadonlySet<CustomsEffect>): Record<string, string | boolean | null> {
  return {
    rodtep_claimed: d.lines.some((l) => l.data.rodtep === true),
    drawback_claimed: d.lines.some((l) => l.data.drawback === true || DRAWBACK_SCHEMES.has(String(l.data.scheme_code ?? ""))),
    licence_claimed: d.lines.some((l) => !!l.data.licence_number),
    leo_granted: effects.has("cleared"),
    egm_filed: effects.has("exited"),
    igst_status: "igst_status" in d.data ? String(d.data.igst_status) : null,
  };
}

/** Exact helper re-exported for screens that show value × rate live. */
export function baseValueOf(value: string, rate: string, baseCurrency: string): string {
  return money(mul(value, rate), baseCurrency);
}

