/**
 * The document check, by hand (DOC-09, SHP-03f): compare the same value across a shipment's documents and its
 * records, field by field. `evaluate` is what a check run does (deterministic, works with AI off); `matrix` builds
 * the consistency view in the backend's shape (columns = sources, rows = fields, cells with a status and flags); `reconcile` carries
 * people's decisions across runs the way the backend does (a fingerprint that is no longer found becomes `fixed`,
 * one found again after being fixed reopens, accepted/dismissed stay decided).
 */
import type { CheckOperator, ConsistencyCell, ConsistencyColumn, ConsistencyFlag, ConsistencyRead, ConsistencyRow, Discrepancy, Severity } from "../types";
import { decimalEquals, parseDecimal, withinTolerance } from "./decimal";
import { normalizeText } from "./fields";
import { SEVERITY_ORDER } from "./status";

export type CheckValue = string | string[] | null;

/** One source of values: the order/shipment record, or one current document. */
export interface CheckSource {
  /** "MASTER" (the records), or a document type code: "CI", "PL", "BL_DRAFT", "LC", "EXPORT_DECL"… */
  source: string;
  document_id: string | null;
  document_type_code: string | null;
  doc_number: string | null;
  values: Record<string, CheckValue>;
}

export interface CheckRuleDef {
  rule_key: string;
  rule_name: string;
  field_key: string;
  label: string;
  operator: CheckOperator;
  severity: Severity;
  /** The source the others are compared with. */
  reference: string;
  /** Sources compared with the reference; default every other source that has the field. */
  subjects?: string[];
  /** numeric_tolerance: allowed difference in percent of the reference (decimal string). */
  tolerance_pct?: string;
  /** presence: the subject must state the value. */
  required?: boolean;
  suggested_fix?: string;
  /** Skip the rule when this source exists (an order rule the LC's own rule replaces). */
  skip_when?: string;
}

/** Rules that apply to these sources: the reference exists and nothing replaces them. */
export function applicableRules(rules: readonly CheckRuleDef[], sources: readonly CheckSource[]): CheckRuleDef[] {
  const has = new Set(sources.map((s) => s.source));
  return rules.filter((r) => has.has(r.reference) && !(r.skip_when && has.has(r.skip_when)));
}

export interface CheckFinding {
  fingerprint: string;
  rule_key: string;
  rule_name: string;
  field_key: string;
  operator: CheckOperator;
  severity: Severity;
  reference_source: string;
  reference_value: CheckValue;
  subject_source: string;
  subject_value: CheckValue;
  subject_document_id: string | null;
  explanation: string;
  suggested_fix: string | null;
}

const asText = (v: CheckValue): string => (Array.isArray(v) ? v.join(", ") : (v ?? ""));
const isBlank = (v: CheckValue) => v === null || (Array.isArray(v) ? v.length === 0 : !v.trim());

function tokens(s: string): Set<string> {
  return new Set(normalizeText(s).split(" ").filter(Boolean));
}

/** Token overlap (Jaccard) for names and addresses that differ only in order or abbreviations. */
export function similarity(a: string, b: string): number {
  const x = tokens(a);
  const y = tokens(b);
  if (!x.size && !y.size) return 1;
  let inter = 0;
  for (const t of x) if (y.has(t)) inter++;
  return inter / (x.size + y.size - inter);
}

const FUZZY_MIN = 0.8;

/** Whether `subject` agrees with `reference` under the rule's operator. */
export function agrees(rule: Pick<CheckRuleDef, "operator" | "tolerance_pct">, reference: CheckValue, subject: CheckValue): boolean {
  if (isBlank(reference) && isBlank(subject)) return true;
  if (isBlank(reference) || isBlank(subject)) return false;
  const r = asText(reference);
  const s = asText(subject);
  switch (rule.operator) {
    case "exact":
      return r === s;
    case "normalized_text":
    case "lc_term":
    case "consistency":
      return normalizeText(r) === normalizeText(s);
    case "fuzzy_text":
      return similarity(r, s) >= FUZZY_MIN;
    case "numeric_tolerance":
      return rule.tolerance_pct ? withinTolerance(r, s, rule.tolerance_pct) : decimalEquals(r, s);
    case "as_set": {
      const a = new Set((Array.isArray(reference) ? reference : r.split(/[,;]/)).map((v) => normalizeText(v)).filter(Boolean));
      const b = new Set((Array.isArray(subject) ? subject : s.split(/[,;]/)).map((v) => normalizeText(v)).filter(Boolean));
      return a.size === b.size && [...a].every((v) => b.has(v));
    }
    case "date_order":
      // The subject's date must not be after the reference's (e.g. BL date ≤ LC latest shipment date).
      return s.slice(0, 10) <= r.slice(0, 10);
    case "presence":
      return true;
  }
}

export function fingerprint(rule_key: string, field_key: string, subject_source: string): string {
  return `${rule_key}|${field_key}|${subject_source}`;
}

function explain(rule: CheckRuleDef, ref: CheckValue, refSource: string, subj: CheckValue, subjSource: string): string {
  if (isBlank(subj)) return `${rule.label} is missing on the ${humanSource(subjSource)}; the ${humanSource(refSource)} says "${asText(ref)}".`;
  if (rule.operator === "date_order") return `${rule.label} on the ${humanSource(subjSource)} (${asText(subj)}) is after the ${humanSource(refSource)} (${asText(ref)}).`;
  if (rule.operator === "numeric_tolerance" && parseDecimal(asText(ref)) && parseDecimal(asText(subj))) {
    const tol = rule.tolerance_pct ? ` (tolerance ${rule.tolerance_pct}%)` : "";
    return `${rule.label} is ${asText(subj)} on the ${humanSource(subjSource)} but ${asText(ref)} on the ${humanSource(refSource)}${tol}.`;
  }
  return `${rule.label} on the ${humanSource(subjSource)} reads "${asText(subj)}"; the ${humanSource(refSource)} says "${asText(ref)}".`;
}

/** Source codes as the backend names them (copy.SOURCE_LABELS): "MASTER", "LC", "CI", "BL_DRAFT"… */
export const SOURCE_NAMES: Record<string, string> = {
  MASTER: "master data",
  BOOKING: "booking",
  LC: "letter of credit",
  PRESENTATION: "presentation",
  CI: "invoice",
  PI: "proforma invoice",
  PL: "packing list",
  SI: "shipping instructions",
  VGM: "VGM declaration",
  BL_DRAFT: "BL draft",
  BL: "bill of lading",
  AWB: "air waybill",
  COO: "certificate of origin",
  COO_PREF: "preferential origin certificate",
  INS: "insurance certificate",
  DGD: "DG declaration",
  SDS: "safety data sheet",
  EXPORT_DECL: "export declaration",
  IMPORT_DECL: "import declaration",
};

export function humanSource(source: string): string {
  return SOURCE_NAMES[source] ?? source.replace(/_/g, " ");
}

/** Run the rules over the sources. A source without the field is skipped unless the rule requires presence. */
export function evaluate(rules: readonly CheckRuleDef[], sources: readonly CheckSource[]): CheckFinding[] {
  const out: CheckFinding[] = [];
  for (const rule of applicableRules(rules, sources)) {
    const ref = sources.find((s) => s.source === rule.reference);
    if (!ref || !(rule.field_key in ref.values)) continue;
    const refValue = ref.values[rule.field_key];
    const subjects = sources.filter((s) => s.source !== rule.reference && (!rule.subjects || rule.subjects.includes(s.source)));
    for (const subj of subjects) {
      const has = rule.field_key in subj.values;
      if (!has && !(rule.operator === "presence" || rule.required)) continue;
      const value = has ? subj.values[rule.field_key] : null;
      const ok = rule.operator === "presence" ? !isBlank(value) : !(rule.required && isBlank(value)) && agrees(rule, refValue, value);
      if (ok) continue;
      out.push({
        fingerprint: fingerprint(rule.rule_key, rule.field_key, subj.source),
        rule_key: rule.rule_key,
        rule_name: rule.rule_name,
        field_key: rule.field_key,
        operator: rule.operator,
        severity: rule.severity,
        reference_source: rule.reference,
        reference_value: refValue,
        subject_source: subj.source,
        subject_value: value,
        subject_document_id: subj.document_id,
        explanation: explain(rule, refValue, rule.reference, value, subj.source),
        suggested_fix: rule.suggested_fix ?? (isBlank(value) ? null : `Change it to "${asText(refValue)}".`),
      });
    }
  }
  return out.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.rule_key.localeCompare(b.rule_key) || a.subject_source.localeCompare(b.subject_source));
}

export interface Reconciled<D> {
  /** Findings to insert (new fingerprints). */
  added: CheckFinding[];
  /** Existing rows whose status changes, with the new status. */
  changed: { row: D; status: Discrepancy["status"]; finding?: CheckFinding }[];
}

/**
 * Carry decisions across runs: new fingerprint → open; still found and open → unchanged; fixed but found again →
 * open; open and no longer found → fixed; accepted/dismissed → kept.
 */
export function reconcile<D extends Pick<Discrepancy, "fingerprint" | "status">>(existing: readonly D[], findings: readonly CheckFinding[]): Reconciled<D> {
  const byFp = new Map(existing.map((d) => [d.fingerprint, d]));
  const found = new Set(findings.map((f) => f.fingerprint));
  const added: CheckFinding[] = [];
  const changed: Reconciled<D>["changed"] = [];
  for (const f of findings) {
    const row = byFp.get(f.fingerprint);
    if (!row) added.push(f);
    else if (row.status === "fixed") changed.push({ row, status: "open", finding: f });
  }
  for (const row of existing) if (row.status === "open" && !found.has(row.fingerprint)) changed.push({ row, status: "fixed" });
  return { added, changed };
}

/** Blocking / warning / info counts of open discrepancies (the check-run header). */
export function countOpen(discrepancies: readonly Pick<Discrepancy, "status" | "severity">[]): Record<Severity, number> {
  const c: Record<Severity, number> = { blocking: 0, warning: 0, info: 0 };
  for (const d of discrepancies) if (d.status === "open") c[d.severity] += 1;
  return c;
}

const CORE_SOURCES = ["CI", "PL", "BL", "LC", "EXPORT_DECL"] as const;
const CORE_SET = new Set<string>([...CORE_SOURCES, "BL_DRAFT"]);

const TRANSPORT_TYPES = ["BL_DRAFT", "BL", "SWB", "AWB", "CMR", "CIM"];
/** The backend's column order: the records, the booking, invoice, packing list, transport document, LC, export declaration. */
const COLUMN_ORDER = ["MASTER", "BOOKING", "CI", "PL", ...TRANSPORT_TYPES, "LC", "EXPORT_DECL"];
const columnRank = (source: string) => {
  const i = COLUMN_ORDER.indexOf(source.split("#")[0]);
  return i === -1 ? COLUMN_ORDER.length : i;
};

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function kindOf(source: string): ConsistencyColumn["kind"] {
  if (source === "MASTER") return "master";
  if (source === "BOOKING") return "booking";
  if (source === "LC") return "letter_of_credit";
  if (source === "EXPORT_DECL") return "customs_declaration";
  return "document";
}

const worst = (a: Severity | null, b: Severity | null): Severity | null => (a === null ? b : b === null ? a : SEVERITY_ORDER[b] < SEVERITY_ORDER[a] ? b : a);

/** A small synchronous digest (FNV-1a, repeated with a salt to 64 hex characters). Opaque: only "unchanged" matters. */
function digest(text: string): string {
  let out = "";
  for (let round = 0; out.length < 64; round++) {
    let h = (0x811c9dc5 ^ (round * 0x9e3779b1)) >>> 0;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    out += h.toString(16).padStart(8, "0");
  }
  return out.slice(0, 64);
}

/**
 * The consistency view (`get_shipment_consistency`), computed the way the backend does: columns are the sources in
 * order plus the core ones nothing was received for (`present: false`); one row per field some rule compares and
 * some source states; one cell per column, in column order. Every finding of the rules becomes a `subject` flag on the
 * cell that is off (with the open discrepancy that records it, if any) and a `reference` flag on the cell it was
 * compared with. Cell status: `mismatch` (blocking or warning flag), `info` (only an info flag), `missing` (a flag and
 * no value), `ok` (a value), `empty` (no value, nothing asks for one).
 */
export function matrix(shipment: { id: string; ref: string }, rules: readonly CheckRuleDef[], sources: readonly CheckSource[], discrepancies: readonly Discrepancy[] = [], lastRun: { id: string; at: string } | null = null, now = new Date()): ConsistencyRead {
  const columns: ConsistencyColumn[] = sources.map((s) => ({
    source: s.source,
    kind: kindOf(s.source),
    label: capitalise(humanSource(s.source)),
    core: CORE_SET.has(s.source),
    present: true,
    document_id: s.document_id,
    document_number: s.document_id ? s.doc_number : null,
    record_ref: s.document_id ? null : s.doc_number,
    document_version: null,
    document_status: null,
    generated: false,
    locked: false,
  }));
  const have = new Set(sources.map((s) => s.source));
  // The booking column is always there (nothing in the mock states booking values, so its cells are empty).
  if (!have.has("BOOKING")) columns.push({ source: "BOOKING", kind: "booking", label: "Booking", core: false, present: true, generated: false, locked: false });
  for (const core of CORE_SOURCES) {
    if (have.has(core) || (core === "BL" && have.has("BL_DRAFT"))) continue;
    columns.push({ source: core, kind: kindOf(core), label: capitalise(humanSource(core)), core: true, present: false, generated: false, locked: false });
  }
  columns.sort((a, b) => columnRank(a.source) - columnRank(b.source) || a.source.localeCompare(b.source));
  const open = discrepancies.filter((d) => d.status === "open");
  // Decisions people made: by fingerprint first, then rule + field + document; an open one wins over a decided one.
  const decided = discrepancies.filter((d) => d.status === "open" || d.status === "accepted" || d.status === "dismissed");
  const byFingerprint = new Map(decided.map((d) => [d.fingerprint, d]));
  const byRule = new Map<string, Discrepancy>();
  for (const d of decided) {
    const k = `${d.rule_key}|${d.field_key}|${d.subject_source}`;
    if (!byRule.has(k) || d.status === "open") byRule.set(k, d);
  }
  const decisionFor = (f: CheckFinding) => byFingerprint.get(f.fingerprint) ?? byRule.get(`${f.rule_key}|${f.field_key}|${f.subject_source}`);
  const findings = evaluate(rules, sources);
  const fields = new Map<string, CheckRuleDef[]>();
  for (const r of applicableRules(rules, sources)) fields.set(r.field_key, [...(fields.get(r.field_key) ?? []), r]);

  const rows: ConsistencyRow[] = [];
  const summary = { fields: 0, mismatched_fields: 0, blocking: 0, warnings: 0, info: 0, unrecorded: 0, open_discrepancies: open.length };
  for (const [field, fieldRules] of fields) {
    if (!sources.some((s) => field in s.values)) continue;
    const mine = findings.filter((f) => f.field_key === field);
    const cells: ConsistencyCell[] = columns.map((c) => {
      const s = sources.find((x) => x.source === c.source);
      if (!s) return { source: c.source, value: null, status: "empty", flags: [] };
      const has = field in s.values;
      const raw = has ? s.values[field] : null;
      const value = has ? asText(raw) || null : null;
      const flags: ConsistencyFlag[] = mine
        .filter((f) => f.subject_source === c.source)
        .map((f) => {
          const d = decisionFor(f);
          return { rule_key: f.rule_key, rule_name: f.rule_name, severity: f.severity, role: "subject", explanation: f.explanation, suggested_fix: f.suggested_fix, reference: null, discrepancy_id: d?.id ?? null, decision: d?.status ?? null };
        });
      for (const rule of fieldRules) {
        const f = mine.find((x) => x.rule_key === rule.rule_key);
        if (f && rule.reference === c.source) flags.push({ rule_key: rule.rule_key, rule_name: rule.rule_name, severity: rule.severity, role: "reference", explanation: f.explanation, suggested_fix: null, reference: null, discrepancy_id: decisionFor(f)?.id ?? null, decision: decisionFor(f)?.status ?? null });
      }
      flags.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.rule_key.localeCompare(b.rule_key));
      const subject = flags.filter((f) => f.role === "subject");
      const severity = subject.reduce<Severity | null>((acc, f) => worst(acc, f.severity), null);
      const status: ConsistencyCell["status"] = subject.length && value === null ? "missing" : severity === "blocking" || severity === "warning" ? "mismatch" : severity === "info" ? "info" : value !== null ? "ok" : "empty";
      return { source: c.source, value, raw: Array.isArray(raw) ? raw : value, document_id: s.document_id, evidence_ref: s.document_id ? `${s.document_id}:${field}` : null, field_status: null, status, severity, flags };
    });
    const severity = cells.reduce<Severity | null>((acc, c) => worst(acc, c.severity ?? null), null);
    const status: ConsistencyRow["status"] = severity === null ? "ok" : severity === "info" ? "info" : "mismatch";
    for (const c of cells)
      for (const f of c.flags ?? [])
        if (f.role === "subject") {
          if (f.severity === "blocking") summary.blocking += 1;
          else if (f.severity === "warning") summary.warnings += 1;
          else summary.info += 1;
          if (!f.discrepancy_id) summary.unrecorded += 1;
        }
    summary.fields += 1;
    if (status === "mismatch") summary.mismatched_fields += 1;
    rows.push({ field_key: field, label: fieldRules[0].label, status, severity, cells });
  }
  return {
    shipment_id: shipment.id,
    shipment_ref: shipment.ref,
    computed_at: now.toISOString(),
    as_of: now.toISOString().slice(0, 10),
    rules_source: "starter",
    letter_of_credit_id: null,
    last_check_run_id: lastRun?.id ?? null,
    last_check_run_at: lastRun?.at ?? null,
    matrix_sha256: digest(JSON.stringify(rows)),
    columns,
    rows,
    summary,
  };
}
