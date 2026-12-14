/**
 * The documents demo's in-memory state and the backend's rules over it: lineage and versions, read-only finalised and
 * archived documents, the data editor's overrides and logged changes, the document check after every change,
 * finalise/revise, field review with If-Match, AI reading that never overwrites a person, templates (one per type,
 * variant and language; one default per type and language), buyer variants, document sets, courier dispatches and
 * required documents. Anything that sends goes to Approvals. Every mutation tells the live stream.
 */
import { etagFor, versionOf } from "@/lib/api/core/etag";
import { mockError, mockNotFound } from "@/lib/api/core/mock";
import { shipmentsDb } from "@/lib/api/shipments/mock/state";
import { isShipmentId } from "@/lib/api/shipments/shipment-key";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import { currentDemo } from "@/lib/auth/demo";
import { mockAiFeatures } from "@/lib/api/me/mock";
import { ROLE_PERMISSIONS, type Permission } from "@/lib/permissions-map";
import { evaluate, matrix, reconcile, similarity, type CheckFinding, type CheckSource, type CheckValue } from "../logic/consistency";
import { dispatchMoveProblem, trackingUrl, validateAwb, canArchiveDispatch } from "../logic/courier";
import { canArchive, canReviewFields, canDecideDiscrepancy, canEditData, canEditMetadata, canExtract, canFinalize, canReview, canRevise, statusAfterConfirm, statusAfterCorrect, aiMayOverwrite, type Guard, GENERATED_FIXED_FIELDS, validateRevisionReason } from "../logic/guards";
import { REISSUE_NOT_SUPPORTED } from "../logic/staleness";
import { allFields, calibrate, summarize, validateThreshold } from "../logic/fields";
import { apply as applyOverrides, carried, changes as overrideChanges, diff as dataDiff, jsonEqual, OverrideError, pathLabel, valueAt } from "../logic/overrides";
import { applyUpdate, isOverdue, refusedFields, settled, statusFromDocument, validateCreate, validateWaive } from "../logic/requirements";
import { notFinal, renumber, validateItems } from "../logic/sets";
import { composeSubject, FIELD_GROUP_ORDER } from "../logic/status";
import { isPackDocType } from "../logic/offered"; // new document types
import { PACK_REFUSAL_TEXT, packRefusal } from "./pack"; // new document types
import { mockHome } from "@/lib/api/setup/mock-kit"; // new document types
import { TemplateError, applyDefault, availableLanguages, documentLocale, findKeyClash, pickTemplate, validateLetterhead, validateTemplate, variantFor } from "../logic/templates";
import { mimeOf, validateFile, validateUploadMeta, UPLOAD_MAX_BYTES, UPLOAD_MIME_TYPES } from "../logic/upload";
import type {
  ApprovalRead,
  Brand,
  BrandImage,
  CalibrationRequest,
  CalibrationResult,
  CheckRun,
  CheckRunRequest,
  CheckWorkflow,
  ComposeDocType,
  ConsistencyRead,
  CorrectionRequestCreate,
  CourierDispatch,
  CourierDispatchCreate,
  CourierDispatchUpdate,
  Discrepancy,
  DiscrepancyFilters,
  DocumentData,
  DocumentDataUpdate,
  DocumentDetail,
  DocumentDiff,
  DocumentField,
  DocumentFields,
  DocumentFilters,
  DocumentRead,
  DocumentReview,
  DocumentSet,
  DocumentSetCreate,
  DocumentSetItem,
  DocumentSetReissue,
  DocumentSetSend,
  DocumentSetSendResult,
  DocumentSetUpdate,
  DocumentTemplate,
  DocumentTemplateCreate,
  DocumentTemplateUpdate,
  DocumentUpdate,
  DocumentVersion,
  ExtractionRun,
  FieldCorrection,
  FieldGroupRead,
  FinalizeResult,
  FindingSummary,
  GenerateRequest,
  GeneratedDocument,
  GeneratedFilters,
  Json,
  ProposalOutcome,
  RequiredDocument,
  RequirementCreate,
  RequirementUpdate,
  Revision,
  ShipmentRequirements,
  SignedUrl,
  TemplatePreviewRequest,
  TemplateVariant,
  TemplateVariantCreate,
  TemplateVariantUpdate,
  Threshold,
  ThresholdSet,
  UploadDocumentInput,
} from "../types";
import { checkLayoutShape, layoutAndSource, layoutOrSource, mockLayoutSchema, renderLayout } from "./layout";
import { BUILTIN_TEMPLATES, builtinSource, composeContext, documentHtml, sampleContext, templateView as templateViewOf } from "./compose";
import { mockContacts } from "../records";
import { documentId, newId, partyId, uid, USERS } from "./ids";
import { findShipmentContext, listShipmentContexts } from "@/lib/api/shipment-ops/context";
import { opsOf } from "@/lib/api/shipment-ops/state";
import { outOfDateDocumentIds, type StaleSource } from "../mock-out-of-date";
import { seedShipments } from "@/lib/api/shipments/mock/fixtures";
import { generatedPages, receivedPages, slotBox } from "./pages";
import { buildSeed, DAY_MS, extractionFor, fullWording, iso, sha, type FieldRow, type GenRow, type RequirementEdits, type Seed } from "./seed";
import { CANONICAL_FIELDS, CHECK_RULES, DOCUMENT_TYPES, EXPECTED_FIELDS, fieldMeta, lcValues, masterValues, PARTIES, printedValues, PURCHASE_ORDERS, QUOTATIONS, receivedBaseValues, SALES_ORDERS, SHIPMENTS, shipmentSpec, type ShipmentSpec, typeName } from "./world";

/* ---------------- state ---------------- */

interface State extends Seed {
  discrepancies: Discrepancy[];
  checkRuns: CheckRun[];
  approvals: ApprovalRead[];
  brand: Brand;
  idem: Map<string, unknown>;
  /** Contacts a set was sent to since the demo started (the first send to a new contact needs confirming). */
  contacted: Set<string>;
  seq: number;
}

/** Built at the end of the module (every helper below must exist first). */
let state = {} as State;

function fresh(): State {
  const seed = buildSeed();
  const s: State = { ...seed, discrepancies: [], checkRuns: [], approvals: [], brand: { logo: null, letterhead: null }, idem: new Map(), contacted: new Set(), seq: 412 };
  state = s;
  for (const row of s.gens) refreshFindings(row);
  for (const ship of SHIPMENTS) runCheck(ship.id, "scheduled");
  // People's earlier decisions on the starting discrepancies.
  for (const d of s.discrepancies) {
    if (d.rule_key === "notify_matches_order" && d.subject_source === "BL" && d.reference === "MASTER") decide(d, "accepted", "Same party: the supplier wrote our name out instead of 'Same as consignee'.", USERS.ops);
    if (d.rule_key === "shipper_name" && d.subject_source === "AWB") decide(d, "dismissed", "Same company; the airline abbreviated our name.", USERS.ops);
  }
  return s;
}

/** Back to the starting demo (tests, "Reset demo"). */
export function resetDocumentsMock(): void {
  state = fresh();
}

/** Finish every queued or running AI reading now (tests). */
export function settleMockExtractions(): void {
  for (const [id, row] of state.extractions) if (row.finish_at !== null) finishExtraction(id, row);
}

/* ---------------- helpers ---------------- */

const now = () => new Date().toISOString();
const actor = () => currentDemo()?.identity.userId ?? USERS.owner;

function permissions(): readonly Permission[] {
  const d = currentDemo();
  return d ? ROLE_PERMISSIONS[d.identity.role] : ROLE_PERMISSIONS.owner;
}

function require(p: Permission, what = "do this"): void {
  if (!permissions().includes(p)) throw mockError(403, `Your role can't ${what}.`, { code: "forbidden", permission: p }, "Forbidden");
}

function aiOn(key: "document_reading" | "document_check" | "document_drafting"): boolean {
  return mockAiFeatures().features.find((f) => f.key === key)?.enabled ?? true;
}

const GUARD_COPY: Record<string, [number, string, string]> = {
  archived: [409, "This document is archived. Restore it to change it.", "subject_archived"],
  locked: [409, "This document is finalised. Revise it to make a new version.", "document_locked"],
  not_current: [409, "A newer version of this document exists. Open the latest one.", "not_current"],
  not_generated: [409, "Only documents generated here have data behind them.", "not_generated"],
  not_finalized: [409, "Only a finalised document is revised. Edit this draft's data instead.", "not_finalized"],
  superseded: [409, "A newer version of this document exists. Finalize that one.", "superseded"],
  reason_required: [400, "Say why you're sending it back.", "reason_required"],
  not_open: [409, "This discrepancy has already been decided.", "discrepancy_not_open"],
  rendering: [409, "The pages are still being prepared. Try again in a moment.", "not_rendered"],
  ai_off: [409, "Document reading is off for this workspace. Type the fields yourself.", "ai_feature_disabled"],
  permission: [403, "Your role can't do this.", "forbidden"],
};

function enforce(g: Guard): void {
  if (g.ok) return;
  if (g.reason === "blocking_open") {
    throw mockError(409, `Resolve or accept the blocking findings first: ${(g.detail ?? []).join("; ")}.`, { code: "blocking_discrepancy", blocking_rules: g.detail ?? [] });
  }
  if (g.reason === "generated_field") {
    throw mockError(409, `This is a generated document: change ${(g.detail ?? []).join(", ")} through its data or its record.`, { code: "generated_document", fields: g.detail ?? [] });
  }
  const [status, detail, code] = GUARD_COPY[g.reason] ?? [409, "Not allowed now.", g.reason];
  throw mockError(status, detail, { code });
}

function checkIfMatch(current: number, ifMatch: string | undefined, required = true): void {
  if (ifMatch === undefined || ifMatch === null || ifMatch === "") {
    if (required) throw mockError(428, "Send the If-Match header from your last read.", { code: "precondition_required" }, "Precondition required");
    return;
  }
  if (versionOf(ifMatch) !== current) {
    throw mockError(412, "Someone changed this record after you loaded it. Reload and try again.", { current_version: current }, "The record changed since you loaded it");
  }
}

function once<T>(key: string | undefined, fn: () => T): T {
  if (key && state.idem.has(key)) return structuredClone(state.idem.get(key)) as T;
  const out = fn();
  if (key) state.idem.set(key, structuredClone(out));
  return out;
}

function page<T>(items: readonly T[], cursor?: string | null, limit?: number | null) {
  const n = Math.max(1, Math.min(limit ?? 50, 200));
  const start = cursor ? Math.max(0, Number.parseInt(cursor, 10) || 0) : 0;
  const slice = items.slice(start, start + n);
  return { items: structuredClone(slice) as T[], next_cursor: start + n < items.length ? String(start + n) : null };
}

const emit = (type: string, subject_type: string, subject_id: string, payload: Record<string, unknown> = {}) => emitMockStreamEvent({ type, subject_type, subject_id, payload });

function docOf(id: string): DocumentRead {
  const existing = state.docs.find((x) => x.id === id);
  if (existing) return existing;
  // Materialise links from the shipment fixture only on demand. Keep the library seed unchanged.
  const d = seedShipments().related.documents.find((x) => x.id === id);
  if (!d) mockNotFound("Document");
  state.docs.push(d);
  return d;
}

function genOfDoc(id: string): GenRow | undefined {
  return state.gens.find((g) => g.gen.document_id === id);
}

function lineage(doc: DocumentRead): DocumentRead[] {
  return state.docs.filter((d) => d.lineage_id === doc.lineage_id).sort((a, b) => a.version - b.version);
}

function touch(doc: DocumentRead, patch: Partial<DocumentRead> = {}): DocumentRead {
  Object.assign(doc, patch, { row_version: (doc.row_version ?? 1) + 1, updated_at: now() });
  return doc;
}

function fieldsOf(docId: string): FieldRow[] {
  return state.fields.filter((f) => f.document_id === docId);
}

const stripDoc = (f: FieldRow): DocumentField => {
  const { document_id: _d, ...rest } = f;
  void _d;
  return rest;
};

/* ---------------- approvals (anything that sends, files or finalises goes through a person) ---------------- */

function approval(o: { action: ApprovalRead["action_type"]; label: string; summary: string; subject_type: string; subject_id: string; party_id?: string | null; party_name?: string | null; contacts?: string[]; payload: Record<string, unknown>; reasoning: string; first_contact?: boolean }): ApprovalRead {
  const a: ApprovalRead = {
    id: newId("approval"),
    action_type: o.action,
    action_label: o.label,
    automation: o.action === "finalize_document" ? "document_drafting" : "document_check",
    automation_name: o.action === "finalize_document" ? "Document drafting" : "Document check",
    ai_run_id: null,
    channel: o.action === "send_document" || o.action === "send_message" ? "email" : null,
    confidence: null,
    created_at: now(),
    decided_at: null,
    decided_by: null,
    decided_by_policy: false,
    edit_diff: null,
    expires_at: new Date(Date.now() + 3 * DAY_MS).toISOString(),
    final_payload: null,
    money: null,
    never_automatic: false,
    outbox_item_id: null,
    payload: o.payload,
    reasoning: { summary: o.reasoning },
    recipient: {
      class_label: o.party_id ? "Regular contact" : null,
      contacts: (o.contacts ?? []).map((id) => ({ id, name: null })),
      effective_class: o.party_id ? "customer" : null,
      first_contact: !!o.first_contact,
      party_id: o.party_id ?? null,
      party_name: o.party_name ?? null,
      recipient_class: o.party_id ? "customer" : null,
    },
    reject_reason: null,
    risk_flags: o.first_contact ? ["first_contact"] : [],
    risk_labels: o.first_contact ? ["First message to this contact"] : [],
    route: "require_approval",
    route_reason: o.first_contact ? "first_contact" : "always_ask",
    route_reason_label: o.first_contact ? "First contact with this recipient" : "Your policy asks you to approve these",
    scan_findings: [],
    sent_by_person: false,
    status: "pending",
    status_label: "Waiting for you",
    subject_id: o.subject_id,
    subject_type: o.subject_type,
    summary: o.summary,
    target_system: null,
    version: 1,
  };
  state.approvals.push(a);
  emit("approval.created", "approval", a.id, { action_type: a.action_type, subject_type: o.subject_type, subject_id: o.subject_id });
  return a;
}

const proposal = (a: ApprovalRead): ProposalOutcome => ({ approval: a, outbox_item_id: null, route: a.route, route_reason: a.route_reason, undo_until: null });

export function listMockApprovals(): ApprovalRead[] {
  return structuredClone(state.approvals);
}

/* ---------------- the document check ---------------- */

function sourceOfDoc(d: DocumentRead): CheckSource | null {
  if (d.archived_at || !d.is_current) return null;
  const g = genOfDoc(d.id);
  if (g) return { source: d.document_type_code, document_id: d.id, document_type_code: d.document_type_code, doc_number: d.doc_number, values: printedValues(g.gen.document_type_code, g.data) };
  const fs = fieldsOf(d.id);
  if (!fs.length) return null;
  const values: Record<string, CheckValue> = {};
  for (const f of fs) if (f.row_index === null) values[f.key] = f.key === "container.numbers" || f.key === "container.seals" ? (f.value ?? "").split(/,\s*/).filter(Boolean) : f.value;
  return { source: d.document_type_code, document_id: d.id, document_type_code: d.document_type_code, doc_number: d.doc_number, values };
}

function sourcesFor(spec: ShipmentSpec, only?: string): CheckSource[] {
  const out: CheckSource[] = [{ source: "MASTER", document_id: null, document_type_code: null, doc_number: spec.ref, values: masterValues(spec) }];
  const lc = lcValues(spec);
  if (lc) out.push({ source: "LC", document_id: null, document_type_code: null, doc_number: spec.lc!.number, values: lc });
  const docs = state.docs.filter((d) => d.shipment_id === spec.id && (!only || d.id === only)).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const seen = new Set<string>();
  for (const d of docs) {
    const src = sourceOfDoc(d);
    if (!src || seen.has(src.source)) continue;
    seen.add(src.source);
    out.push(src);
  }
  return out;
}

/** The generated document's own findings: its printed values against the records and the LC. */
function refreshFindings(row: GenRow): void {
  const doc = state.docs.find((d) => d.id === row.gen.document_id);
  const spec = row.gen.shipment_id ? shipmentSpec(row.gen.shipment_id) : row.gen.sales_order_id ? SALES_ORDERS.find((o) => o.id === row.gen.sales_order_id)?.shipment : undefined;
  if (!doc || !spec) return;
  const type = row.gen.document_type_code;
  const mine: CheckSource = { source: type, document_id: doc.id, document_type_code: type, doc_number: doc.doc_number, values: printedValues(type, row.data) };
  const sources = [...sourcesFor(spec).filter((s) => s.source === "MASTER" || s.source === "LC"), mine];
  const findings = evaluate(CHECK_RULES, sources).filter((f) => f.subject_source === type);
  row.gen.findings = findings.map(toSummary);
  row.gen.blocking_count = findings.filter((f) => f.severity === "blocking").length;
  if (row.gen.status === "proposed" || row.gen.status === "blocked") {
    row.gen.status = row.gen.blocking_count ? "blocked" : "proposed";
    if (!doc.locked_at) doc.status = row.gen.blocking_count ? "discrepancy" : "in_review";
  }
}

const toSummary = (f: CheckFinding): FindingSummary => ({ rule_key: f.rule_key, rule_name: f.rule_name, field_key: f.field_key, severity: f.severity, explanation: f.explanation, suggested_fix: f.suggested_fix, subject_source: f.subject_source });

function decide(d: Discrepancy, status: "accepted" | "dismissed", note: string | null, by = actor()): void {
  Object.assign(d, { status, resolution_note: note, resolved_at: now(), resolved_by: by, updated_at: now() });
}

function runCheck(shipmentId: string, trigger: CheckRun["trigger"], explicit?: CheckSource[]): CheckRun {
  const spec = shipmentSpec(shipmentId);
  if (!spec) mockNotFound("Shipment");
  const sources = explicit ?? sourcesFor(spec);
  const findings = evaluate(CHECK_RULES, sources);
  const runId = newId("check_run");
  const started = now();
  const existing = state.discrepancies.filter((d) => d.shipment_id === spec.id);
  const { added, changed } = reconcile(existing, findings);
  const fixed: string[] = [];
  for (const c of changed) {
    c.row.status = c.status;
    c.row.last_check_run_id = runId;
    c.row.updated_at = started;
    if (c.status === "fixed") fixed.push(c.row.id);
  }
  for (const f of findings) {
    const row = existing.find((d) => d.fingerprint === f.fingerprint);
    if (row) Object.assign(row, { last_check_run_id: runId, explanation: f.explanation, sources: sourcesOf(f) });
  }
  for (const f of added) {
    state.discrepancies.push({
      id: uid(`discrepancy:${spec.id}:${f.fingerprint}`),
      check_run_id: runId,
      last_check_run_id: runId,
      check_rule_id: null,
      created_at: started,
      updated_at: started,
      explanation: f.explanation,
      field_key: f.field_key,
      fingerprint: f.fingerprint,
      operator: f.operator,
      reference: f.reference_source,
      resolution_note: null,
      resolved_at: null,
      resolved_by: null,
      rule_key: f.rule_key,
      rule_name: f.rule_name,
      severity: f.severity,
      shipment_id: spec.id,
      sources: sourcesOf(f),
      status: "open",
      subject_document_id: f.subject_document_id,
      subject_source: f.subject_source,
      suggested_fix: f.suggested_fix,
    });
  }
  const mine = state.discrepancies.filter((d) => d.shipment_id === spec.id && d.last_check_run_id === runId);
  const run: CheckRun = {
    id: runId,
    shipment_id: spec.id,
    lc_id: spec.lc ? uid(`lc:${spec.lc.number}`) : null,
    as_of: started.slice(0, 10),
    trigger,
    started_at: started,
    finished_at: now(),
    rules_evaluated: CHECK_RULES.length,
    rules_source: "starter",
    blocking_count: mine.filter((d) => d.status === "open" && d.severity === "blocking").length,
    warning_count: mine.filter((d) => d.status === "open" && d.severity === "warning").length,
    info_count: mine.filter((d) => d.status === "open" && d.severity === "info").length,
    discrepancies: structuredClone(mine),
    fixed_discrepancy_ids: fixed,
  };
  state.checkRuns.push(run);
  return run;
}

function sourcesOf(f: CheckFinding): Discrepancy["sources"] {
  return [
    { source: f.reference_source, role: f.reference_source === "LC" ? "lc" : "reference", value: f.reference_value, document_id: null, evidence_ref: null },
    { source: f.subject_source, role: "subject", value: f.subject_value, document_id: f.subject_document_id, evidence_ref: f.subject_document_id ? `${f.subject_document_id}:${f.field_key}` : null },
  ];
}

function openBlockingOn(docId: string): Discrepancy[] {
  return state.discrepancies.filter((d) => d.subject_document_id === docId && d.status === "open" && d.severity === "blocking");
}

/* ---------------- catalogues ---------------- */

export const documentTypes = () => structuredClone(DOCUMENT_TYPES);
export const canonicalFields = () => structuredClone(CANONICAL_FIELDS);

/* ---------------- documents ---------------- */

export function listDocuments(f: DocumentFilters, cursor?: string | null, limit?: number) {
  const rows = state.docs
    .filter((d) => (f.include_archived ? true : !d.archived_at))
    .filter((d) => (f.include_superseded ? true : d.is_current || (f.include_archived && !!d.archived_at)))
    .filter((d) => !f.shipment_id || d.shipment_id === f.shipment_id)
    .filter((d) => !f.sales_order_id || d.sales_order_id === f.sales_order_id)
    .filter((d) => !f.purchase_order_id || d.purchase_order_id === f.purchase_order_id)
    .filter((d) => !f.document_type_code || d.document_type_code === f.document_type_code)
    .filter((d) => !f.status || d.status === f.status)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
  return page(rows, cursor, limit);
}

function pagesOf(d: DocumentRead) {
  const g = genOfDoc(d.id);
  const title = `${typeName(d.document_type_code)}${d.doc_number ? ` ${d.doc_number}` : ""}`;
  const subtitle = d.issuer_name ?? d.original_filename;
  if (g) {
    const v = printedValues(g.gen.document_type_code, g.data);
    const flat: Record<string, string | null> = {};
    for (const [k, val] of Object.entries(v)) flat[fieldMeta(k)?.label ?? k] = Array.isArray(val) ? val.join(", ") : val;
    return generatedPages(title, subtitle, flat, d.page_count ?? 1);
  }
  return receivedPages(title, subtitle, fieldsOf(d.id), d.page_count ?? 1);
}

export function getDocument(id: string): DocumentDetail {
  const d = docOf(id);
  const versions = lineage(d).map((v) => ({ id: v.id, version: v.version, is_current: v.is_current, created_at: v.created_at, created_by: v.created_by, locked_at: v.locked_at ?? null, original_filename: v.original_filename, revision_reason: v.revision_reason ?? null, sha256: v.sha256 }));
  const current = lineage(d).find((v) => v.is_current);
  return { ...structuredClone(d), pages: pagesOf(d), versions, current_version_id: current?.id ?? null };
}

export function uploadDocument(input: Omit<UploadDocumentInput, "file"> & { file: { size: number; type?: string; name?: string } }, idempotencyKey?: string): DocumentRead {
  require("documents:write", "upload documents");
  return once(idempotencyKey, () => {
    const fileProblem = validateFile(input.file);
    if (fileProblem === "type") throw mockError(415, "Upload a PDF, PNG, JPEG or TIFF.", { code: "unsupported_type", allowed: UPLOAD_MIME_TYPES });
    if (fileProblem === "size") throw mockError(413, `The file is larger than ${UPLOAD_MAX_BYTES / 1024 / 1024} MB.`, { code: "too_large" });
    if (fileProblem === "empty") throw mockError(422, "The file is empty.", { code: "empty_file" });
    const metaProblem = validateUploadMeta(input);
    if (metaProblem) throw mockError(422, "Choose either a record (subject) or a shipment, order or purchase order.", { code: metaProblem });
    let previous: DocumentRead | undefined;
    if (input.replaces_document_id) {
      previous = docOf(input.replaces_document_id);
      if (previous.archived_at) throw mockError(409, "This document is archived. Restore it to change it.", { code: "subject_archived" });
    }
    const type = input.document_type_code ?? previous?.document_type_code ?? "OTHER";
    if (!DOCUMENT_TYPES.some((t) => t.code === type)) throw mockError(422, "Choose a document type from the list.", { field: "document_type_code" });
    const id = newId("document");
    const created = now();
    const ship = input.shipment_id ? shipmentSpec(input.shipment_id) : undefined;
    if (input.shipment_id && !ship) throw mockError(422, "We couldn't find the shipment to link this document to.", { field: "shipment_id" });
    const doc: DocumentRead = {
      signed: false,
      id,
      lineage_id: previous?.lineage_id ?? id,
      document_type_code: type,
      source: input.source ?? "received",
      status: "draft",
      original_filename: input.file.name ?? input.filename ?? "document.pdf",
      mime_type: mimeOf(input.file),
      size_bytes: input.file.size,
      sha256: sha(`${id}:${input.file.size}`),
      created_at: created,
      created_by: actor(),
      updated_at: created,
      received_at: created,
      received_via_message_id: input.received_via_message_id ?? null,
      shipment_id: input.shipment_id ?? previous?.shipment_id ?? null,
      sales_order_id: input.sales_order_id ?? previous?.sales_order_id ?? ship?.sales_order_id ?? null,
      purchase_order_id: input.purchase_order_id ?? previous?.purchase_order_id ?? null,
      quotation_id: null,
      doc_number: input.doc_number ?? null,
      issued_on: input.issued_on ?? null,
      issuer_name: null,
      issuer_party_id: null,
      has_text_layer: mimeOf(input.file) === "application/pdf",
      page_count: 1 + (input.file.size % 3),
      render_status: "ready",
      rendered_at: created,
      render_error: null,
      is_current: true,
      version: previous ? Math.max(...lineage(previous).map((v) => v.version)) + 1 : 1,
      supersedes_id: previous?.id ?? null,
      revision_reason: null,
      locked_at: null,
      locked_by: null,
      archived_at: null,
      row_version: 1,
    };
    if (previous) for (const v of lineage(previous)) if (v.is_current) touch(v, { is_current: false });
    state.docs.push(doc);
    if (aiOn("document_reading") && doc.source !== "generated") {
      state.extractions.set(id, { run: extractionFor(id, type, [], "queued", created), finish_at: Date.now() + 2_500 });
    } else {
      const run = extractionFor(id, type, [], "skipped", created);
      run.reason = "Document reading is off. Type the fields yourself.";
      state.extractions.set(id, { run, finish_at: null });
    }
    emit("document.uploaded", "document", id, { shipment_id: doc.shipment_id, document_type_code: type });
    return structuredClone(doc);
  });
}

export function updateDocument(id: string, body: DocumentUpdate, ifMatch?: string): DocumentRead {
  require("documents:write", "change documents");
  const doc = docOf(id);
  enforce(canEditMetadata(doc, undefined));
  checkIfMatch(doc.row_version ?? 1, ifMatch);
  const changedKeys = (Object.keys(body) as (keyof DocumentUpdate)[]).filter((k) => !jsonEqual(body[k] as Json, (doc as unknown as Record<string, Json>)[k]));
  if (doc.source === "generated") {
    const fixed = GENERATED_FIXED_FIELDS.filter((f) => changedKeys.includes(f));
    if (fixed.length) enforce({ ok: false, reason: "generated_field", detail: [...fixed] });
  }
  if (body.document_type_code && !DOCUMENT_TYPES.some((t) => t.code === body.document_type_code)) throw mockError(422, "Choose a document type from the list.", { field: "document_type_code" });
  if (body.shipment_id && !shipmentSpec(body.shipment_id)) throw mockError(422, "We couldn't find the shipment to link this document to.", { field: "shipment_id" });
  const type = body.document_type_code ?? doc.document_type_code;
  const target = body.shipment_id !== undefined ? body.shipment_id : doc.shipment_id;
  if ((changedKeys.includes("document_type_code") || changedKeys.includes("shipment_id")) && target) {
    const other = state.docs.find((d) => d.lineage_id !== doc.lineage_id && d.is_current && !d.archived_at && d.shipment_id === target && d.document_type_code === type && type !== "OTHER");
    if (other) throw mockError(409, `This record already has a current ${typeName(type).toLowerCase()}. Archive or replace that one first.`, { code: "duplicate_document", document_id: other.id });
  }
  if (!changedKeys.length) return structuredClone(doc);
  const lineageWide = ["document_type_code", "shipment_id", "sales_order_id", "purchase_order_id"] as const;
  for (const v of lineage(doc)) {
    if (v.id === doc.id) continue;
    for (const k of lineageWide) if (k in body) (v as unknown as Record<string, unknown>)[k] = body[k];
  }
  touch(doc, body as Partial<DocumentRead>);
  emit("document.updated", "document", id, { fields: changedKeys, shipment_id: doc.shipment_id });
  return structuredClone(doc);
}

export function archiveDocument(id: string): void {
  require("documents:write", "archive documents");
  const doc = docOf(id);
  enforce(canArchive(doc));
  const versions = lineage(doc);
  if (versions.some((v) => v.is_current && v.locked_at)) enforce({ ok: false, reason: "locked" });
  const waiting = versions.filter((v) => state.waitingMessages.has(v.id));
  if (waiting.length) {
    throw mockError(409, "A message waiting to be sent attaches this document. Undo it or wait.", {
      code: "has_dependents",
      dependents: [{ subject_type: "message", label: "Message waiting to be sent", count: waiting.length, refs: waiting.map((v) => state.waitingMessages.get(v.id)!) }],
    });
  }
  const at = now();
  for (const v of versions) touch(v, { archived_at: at, is_current: false });
  for (const g of state.gens) if (versions.some((v) => v.id === g.gen.document_id) && g.gen.approval_status === "pending") g.gen.approval_status = "cancelled";
  emit("document.archived", "document", id, { shipment_id: doc.shipment_id });
}

export function reviewDocument(id: string, body: DocumentReview): DocumentRead {
  require("documents:write", "review documents");
  const doc = docOf(id);
  enforce(canReview(doc, body.decision, body.reason));
  const target = body.decision === "approve" ? "approved" : "rejected";
  if (doc.status === target) return structuredClone(doc);
  const before = doc.status;
  touch(doc, { status: target });
  emit("document.reviewed", "document", id, { from: before, to: target, shipment_id: doc.shipment_id, document_type_code: doc.document_type_code });
  return structuredClone(doc);
}

export function downloadDocument(id: string): SignedUrl {
  const d = docOf(id);
  const pages = pagesOf(d);
  return { url: pages[0]?.image_url ?? "about:blank", expires_at: new Date(Date.now() + 15 * 60_000).toISOString() };
}

export function renderDocument(id: string): DocumentRead {
  require("documents:write", "render documents");
  const d = docOf(id);
  if (d.archived_at) enforce({ ok: false, reason: "archived" });
  touch(d, { render_status: "ready", rendered_at: now(), render_error: null });
  emit("document.rendered", "document", id, { shipment_id: d.shipment_id });
  return structuredClone(d);
}

/* ---------------- fields and AI reading ---------------- */

function finishExtraction(docId: string, row: { run: ExtractionRun; finish_at: number | null }): void {
  const doc = state.docs.find((d) => d.id === docId);
  if (!doc) return;
  const spec = doc.shipment_id ? shipmentSpec(doc.shipment_id) : undefined;
  const values = spec ? receivedBaseValues(spec, doc.document_type_code) : Object.fromEntries((EXPECTED_FIELDS[doc.document_type_code] ?? []).map((k) => [k, null]));
  const kept = fieldsOf(docId).filter((f) => !aiMayOverwrite(f.status));
  state.fields = state.fields.filter((f) => f.document_id !== docId || !aiMayOverwrite(f.status));
  let slot = 0;
  for (const [key, value] of Object.entries(values)) {
    const meta = fieldMeta(key);
    if (!meta || value === null || kept.some((k) => k.key === key)) {
      slot++;
      continue;
    }
    const confidence = 0.78 + ((key.length * 13 + slot * 7) % 21) / 100;
    const box = slotBox(slot++, value.split("\n").length);
    state.fields.push({
      document_id: docId,
      id: newId("field"),
      key,
      label: meta.label,
      field_group: meta.field_group,
      data_type: meta.data_type,
      is_high_stakes: meta.is_high_stakes,
      value,
      normalized: value,
      confidence,
      status: confidence >= 0.9 ? "auto_accepted" : "needs_review",
      row_index: null,
      ai_run_id: row.run.ai_run_ids[0] ?? null,
      model: "reader-large-2026-10",
      prompt_version: "extract.v14",
      reviewed_at: null,
      reviewed_by: null,
      version: 1,
      evidence: [{ page_number: 1, quote: value, bbox: box, boxes: [box], source: doc.has_text_layer ? "text" : "ocr", reader_model: "reader-large-2026-10" }],
    });
  }
  const fs = fieldsOf(docId);
  const status = fs.some((f) => f.status === "needs_review") ? "needs_review" : "succeeded";
  const run = extractionFor(docId, doc.document_type_code, fs, status, row.run.created_at, { trigger: row.run.trigger, finished: true });
  run.finished_at = now();
  state.extractions.set(docId, { run, finish_at: null });
  if (doc.status === "draft") touch(doc, { status: "in_review" });
  emit("extraction.completed", "document", docId, { status, shipment_id: doc.shipment_id });
}

function tickExtraction(docId: string) {
  const row = state.extractions.get(docId);
  if (!row) return undefined;
  if (row.finish_at !== null) {
    if (Date.now() >= row.finish_at) finishExtraction(docId, row);
    else if (row.run.status === "queued" && Date.now() >= row.finish_at - 1_500) row.run = { ...row.run, status: "running", current_step: "reading fields" };
  }
  return state.extractions.get(docId)!;
}

export function getFields(id: string): DocumentFields {
  const doc = docOf(id);
  tickExtraction(id);
  const fs = fieldsOf(id).map(stripDoc);
  const groups: FieldGroupRead[] = FIELD_GROUP_ORDER.map((group) => {
    const gf = fs.filter((f) => f.field_group === group).sort((a, b) => (a.row_index ?? -1) - (b.row_index ?? -1));
    const confs = gf.map((f) => f.confidence).filter((c): c is number => typeof c === "number");
    return { group, label: group.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()), fields: gf, lowest_confidence: confs.length ? Math.min(...confs) : null };
  }).filter((g) => g.fields.length);
  const have = new Set(fs.map((f) => f.key));
  const missing = genOfDoc(id) ? [] : (EXPECTED_FIELDS[doc.document_type_code] ?? []).filter((k) => !have.has(k)).map((k) => ({ key: k, label: fieldMeta(k)?.label ?? k }));
  return { document_id: id, document_type_code: doc.document_type_code, groups, missing, summary: summarize(allFields({ groups })) };
}

export function correctField(id: string, key: string, rowIndex: number | null, body: FieldCorrection, ifMatch?: string): DocumentField {
  require("documents:write", "correct fields");
  const doc = docOf(id);
  enforce(canReviewFields(doc));
  const meta = fieldMeta(key);
  if (!meta) throw mockError(422, `“${key}” isn't a field documents have.`, { field: "field_key" });
  const value = body.value?.trim() ? body.value.trim() : null;
  const field = state.fields.find((f) => f.document_id === id && f.key === key && f.row_index === (rowIndex ?? null));
  if (!field) {
    if (ifMatch && versionOf(ifMatch) !== 0) throw mockError(412, "Someone changed this record after you loaded it. Reload and try again.", { current_version: 0 });
    const box = slotBox(fieldsOf(id).length);
    const row: FieldRow = {
      document_id: id,
      id: newId("field"),
      key,
      label: meta.label,
      field_group: meta.field_group,
      data_type: meta.data_type,
      is_high_stakes: meta.is_high_stakes,
      value,
      normalized: value,
      confidence: null,
      status: "corrected",
      row_index: rowIndex ?? null,
      ai_run_id: null,
      model: null,
      prompt_version: null,
      reviewed_at: now(),
      reviewed_by: actor(),
      version: 1,
      evidence: value ? [{ page_number: 1, quote: value, bbox: box, boxes: [], source: "text", reader_model: null }] : [],
    };
    state.fields.push(row);
    emit("document.field_corrected", "document", id, { key, shipment_id: doc.shipment_id });
    return stripDoc(structuredClone(row));
  }
  checkIfMatch(field.version, ifMatch);
  const changed = (value ?? null) !== (field.value ?? null);
  const status = statusAfterCorrect(field.status, changed);
  if (!changed && status === field.status) return stripDoc(structuredClone(field));
  if (changed) Object.assign(field, { value, normalized: value });
  Object.assign(field, { status, version: field.version + 1, reviewed_at: now(), reviewed_by: actor() });
  emit(changed ? "document.field_corrected" : "document.field_confirmed", "document", id, { key, shipment_id: doc.shipment_id });
  return stripDoc(structuredClone(field));
}

export function confirmField(id: string, key: string, rowIndex: number | null, ifMatch?: string): DocumentField {
  require("documents:write", "confirm fields");
  const doc = docOf(id);
  enforce(canReviewFields(doc));
  const field = state.fields.find((f) => f.document_id === id && f.key === key && f.row_index === (rowIndex ?? null));
  if (!field) throw mockError(404, "Field not found.", { key }, "Not found");
  checkIfMatch(field.version, ifMatch);
  const status = statusAfterConfirm(field.status);
  if (status === field.status) return stripDoc(structuredClone(field));
  Object.assign(field, { status, version: field.version + 1, reviewed_at: now(), reviewed_by: actor() });
  emit("document.field_confirmed", "document", id, { key, shipment_id: doc.shipment_id });
  return stripDoc(structuredClone(field));
}

export function getExtraction(id: string): ExtractionRun {
  docOf(id);
  const row = tickExtraction(id);
  if (!row) mockNotFound("Reading");
  return structuredClone(row.run);
}

export function extractDocument(id: string): ExtractionRun {
  require("documents:write", "read documents again");
  const doc = docOf(id);
  enforce(canExtract(doc, aiOn("document_reading")));
  const created = now();
  const run = extractionFor(id, doc.document_type_code, [], "queued", created, { trigger: "manual" });
  state.extractions.set(id, { run, finish_at: Date.now() + 2_500 });
  emit("extraction.queued", "document", id, { shipment_id: doc.shipment_id });
  return structuredClone(run);
}

export const listThresholds = () => structuredClone(state.thresholds);

export function setThreshold(key: string, body: ThresholdSet, ifMatch?: string): Threshold {
  require("settings:manage", "change reading thresholds");
  if (validateThreshold(body.threshold)) throw mockError(422, "Choose a threshold between 0.50 and 0.99.", { field: "threshold" });
  if (!fieldMeta(key)) throw mockError(404, "Field not found.", { key }, "Not found");
  const row = state.thresholds.find((t) => t.field_key === key);
  const value = Number(body.threshold).toFixed(2);
  if (row) {
    checkIfMatch(row.version, ifMatch, false);
    Object.assign(row, { threshold: value, method: "manual", note: body.note ?? null, version: row.version + 1, updated_at: now(), calibrated_at: null, calibrated_precision: null, coverage: null, support: null });
    return structuredClone(row);
  }
  const t: Threshold = { id: newId("threshold"), field_key: key, threshold: value, method: "manual", note: body.note ?? null, version: 1, updated_at: now(), calibrated_at: null, calibrated_precision: null, coverage: null, support: null };
  state.thresholds.push(t);
  return structuredClone(t);
}

export function deleteThreshold(key: string): void {
  require("settings:manage", "change reading thresholds");
  if (!state.thresholds.some((t) => t.field_key === key)) mockNotFound("Threshold");
  state.thresholds = state.thresholds.filter((t) => t.field_key !== key);
}

export function calibrateThresholds(body: CalibrationRequest): CalibrationResult {
  require("settings:manage", "calibrate reading thresholds");
  const applied: Threshold[] = [];
  const skipped: Record<string, string> = {};
  for (const [key, examples] of Object.entries(body.examples as Record<string, { score: number; correct: boolean }[]>)) {
    const out = calibrate(examples, body.target_precision ?? 0.98, body.min_support ?? 30);
    if (out.threshold === null) {
      skipped[key] = out.skipped === "too_few" ? `Only ${out.support} examples; ${body.min_support ?? 30} needed.` : "No threshold reaches the target precision.";
      continue;
    }
    const existing = state.thresholds.find((t) => t.field_key === key);
    const row: Threshold = {
      id: existing?.id ?? newId("threshold"),
      field_key: key,
      threshold: out.threshold.toFixed(4),
      method: "calibrated",
      calibrated_at: now(),
      calibrated_precision: String(out.precision),
      coverage: String(out.coverage),
      support: out.support,
      note: null,
      version: (existing?.version ?? 0) + 1,
      updated_at: now(),
    };
    state.thresholds = [...state.thresholds.filter((t) => t.field_key !== key), row];
    applied.push(row);
  }
  return { applied: structuredClone(applied), skipped };
}

/* ---------------- generated documents ---------------- */

interface Subject {
  spec: ShipmentSpec;
  shipment_id: string | null;
  sales_order_id: string | null;
  quotation_id: string | null;
  purchase_order_id: string | null;
  kind: "shipment" | "sales_order" | "quotation" | "purchase_order";
}

/** A shipment by its documents id, its ref, or the id shipment-ops uses for the same shipment. */
function specFor(idOrRef: string): ShipmentSpec | undefined {
  return shipmentSpec(idOrRef) ?? (findShipmentContext(idOrRef) ? shipmentSpec(findShipmentContext(idOrRef)!.ref) : undefined);
}

/** The package numbers on a packing list and its pallet count, for LABELS (`generate_document` options). */
function labelsPlan(req: GenerateRequest, subj: Subject): { count: number; perPage: number } {
  const o = req.options;
  const ctx = listShipmentContexts().find((c) => c.ref === subj.spec.ref);
  const rows = ctx ? (opsOf(ctx.id).packing?.rows ?? []) : [];
  if (!rows.length) throw mockError(409, "Save the packing list first.", { code: "no_packing_list" });
  const numbers = new Set<number>();
  for (const r of rows) for (let n = r.package_from; n <= r.package_to; n++) numbers.add(n);
  const spec = (o?.package_range ?? "").trim();
  let picked = numbers;
  if (spec) {
    const bad = () => mockError(422, "The package range isn't valid.", { code: "package_range_invalid" });
    if (spec.length > 200) throw bad();
    picked = new Set();
    for (const part of spec.split(",")) {
      const m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(part);
      if (!m) throw bad();
      const from = Number(m[1]);
      const to = m[2] ? Number(m[2]) : from;
      if (to < from) throw bad();
      for (let n = from; n <= to; n++) {
        if (!numbers.has(n)) throw bad();
        picked.add(n);
      }
    }
  }
  const pallets = new Set(rows.filter((r) => r.pallet_no).map((r) => r.pallet_no));
  const count = o?.per === "pallet" ? Math.max(pallets.size, 1) : picked.size;
  if (count > 2000) throw mockError(422, "More than 2,000 labels.", { code: "labels_too_many" });
  return { count, perPage: o?.page_size === "100x150mm" ? 1 : (o?.labels_per_page ?? 4) };
}

function resolveSubject(req: GenerateRequest): Subject {
  const given = (["shipment_id", "sales_order_id", "quotation_id", "purchase_order_id"] as const).filter((k) => req[k]);
  if (!given.length) throw mockError(422, "Choose the shipment or the sales order this document is for.", { code: "subject_required" });
  if (given.length > 1) throw mockError(422, "Choose either a shipment or a sales order, not both.", { code: "one_subject" });
  const want = composeSubject(req.type);
  const kind = given[0].replace("_id", "") as Subject["kind"];
  if (kind !== want) throw mockError(422, `A ${typeName(req.type).toLowerCase()} is drafted from its ${want.replace("_", " ")}.`, { code: "wrong_subject" });
  if (kind === "shipment") {
    const spec = specFor(req.shipment_id!);
    if (!spec) throw mockError(404, "Shipment not found.", undefined, "Not found");
    return { spec, kind, shipment_id: spec.id, sales_order_id: spec.direction === "export" ? spec.sales_order_id : null, quotation_id: null, purchase_order_id: null };
  }
  if (kind === "sales_order") {
    const so = SALES_ORDERS.find((o) => o.id === req.sales_order_id);
    if (!so) throw mockError(404, "Sales order not found.", undefined, "Not found");
    return { spec: so.shipment, kind, shipment_id: null, sales_order_id: so.id, quotation_id: null, purchase_order_id: null };
  }
  if (kind === "quotation") {
    const q = QUOTATIONS.find((o) => o.id === req.quotation_id);
    if (!q) throw mockError(404, "Quotation not found.", undefined, "Not found");
    return { spec: { ...q.shipment, buyer: q.buyer }, kind, shipment_id: null, sales_order_id: null, quotation_id: q.id, purchase_order_id: null };
  }
  const po = PURCHASE_ORDERS.find((o) => o.id === req.purchase_order_id);
  if (!po) throw mockError(404, "Purchase order not found.", undefined, "Not found");
  return { spec: { ...po.shipment, buyer: po.supplier, consignee: [po.shipment.seller.name, ...po.shipment.seller.address], notify: [] }, kind, shipment_id: null, sales_order_id: null, quotation_id: null, purchase_order_id: po.id };
}

// new document types
const PACK_PURPOSES = ["bill_submission", "irm_realisation", "edpms_closure"];

/** What the API refuses for the pack documents, in its order: country, purpose, then what the shipment lacks. */
function checkPack(req: GenerateRequest, subj: Subject): void {
  const type = req.type;
  const purposes = type === "AD_LETTER" ? PACK_PURPOSES : [];
  const home = mockHome().country;
  const rows = BUILTIN_TEMPLATES.filter((b) => b.document_type_code === type);
  if (rows.length && rows.every((b) => b.countries && !b.countries.includes(home))) throw mockError(422, "This document isn't offered for your country.", { code: "doc_type_not_offered", type, country: home });
  if (req.purpose && type !== "AD_LETTER") throw mockError(422, `A ${typeName(type).toLowerCase()} takes no purpose.`, { code: "purpose_not_supported", type, purpose: req.purpose, purposes });
  if (type === "AD_LETTER") {
    if (!req.purpose) throw mockError(422, "Say what the letter is for.", { code: "purpose_required", type, purposes });
    if (!PACK_PURPOSES.includes(req.purpose)) throw mockError(422, "This letter has no such purpose.", { code: "purpose_unknown", type, purpose: req.purpose, purposes });
  }
  if (!isPackDocType(type) || subj.kind !== "shipment") return;
  const code = packRefusal(subj.spec, type, req.purpose);
  if (code) throw mockError(409, PACK_REFUSAL_TEXT[code], { code });
}
// end new document types

function currentGenFor(type: ComposeDocType, subj: Subject): GenRow | undefined {
  return state.gens.find((g) => {
    const d = state.docs.find((x) => x.id === g.gen.document_id);
    if (!d || !d.is_current || d.archived_at || g.gen.document_type_code !== type) return false;
    if (subj.kind === "shipment") return g.gen.shipment_id === subj.shipment_id;
    if (subj.kind === "sales_order") return g.gen.sales_order_id === subj.sales_order_id && !g.gen.shipment_id;
    if (subj.kind === "quotation") return g.gen.quotation_id === subj.quotation_id;
    return g.gen.purchase_order_id === subj.purchase_order_id;
  });
}

function chooseTemplate(req: GenerateRequest, subj: Subject) {
  if (req.template_id) {
    const t = state.templates.find((x) => x.id === req.template_id && !x.archived_at);
    if (!t) throw mockError(404, "Template not found.", undefined, "Not found");
    if (t.document_type_code !== req.type) throw mockError(422, `This template is for a ${typeName(t.document_type_code).toLowerCase()}, not a ${typeName(req.type).toLowerCase()}.`, { field: "template_id" });
    if (!t.is_active) throw mockError(409, "This template is switched off.", { code: "template_inactive" });
    return { source: t.source, template: t as DocumentTemplate | null, locale: t.locale, variant: t.variant, ref: `tenant:${t.id}:v${t.version}` };
  }
  const v = variantFor(state.variants, req.type, partyId(subj.spec.buyer.key));
  const locale = documentLocale({ variant: v ?? null, buyerLanguage: subj.spec.buyer.language, workspaceLocale: "en" });
  const picked = pickTemplate(state.templates, BUILTIN_TEMPLATES, req.type, { locale, templateId: v?.template_id ?? null });
  if (picked.kind === "workspace") return { source: picked.template.source, template: picked.template, locale: picked.template.locale, variant: picked.template.variant, ref: `tenant:${picked.template.id}:v${picked.template.version}` };
  const b = picked.template;
  return { source: b?.source ?? builtinSource(req.type, "en"), template: null, locale: b?.locale ?? "en", variant: "standard", ref: b?.ref ?? `builtin:${req.type.toLowerCase()}:standard:en` };
}

function nextNumber(type: ComposeDocType, subj: Subject): string {
  if (type === "PI") return subj.spec.pi_number;
  if (type === "QUOTATION") {
    const q = QUOTATIONS.find((o) => o.id === subj.quotation_id)!;
    return `${q.ref}-R${q.revision}`;
  }
  if (type === "SUPPLIER_PO") return PURCHASE_ORDERS.find((o) => o.id === subj.purchase_order_id)!.ref;
  state.seq += 1;
  const series: Partial<Record<ComposeDocType, string>> = { LABELS: "LBL", CI: "INV", PL: "PL", SI: "SI", VGM: "VGM", COO: "COO", DGD: "DGD", INS: "INS", LC_COVER: "CVR", DRAFT: "BOE" };
  return `${series[type] ?? type}/${new Date().getFullYear()}/${String(state.seq).padStart(4, "0")}`;
}

function genFilename(type: string, number: string) {
  return `${type}_${number.replace(/\//g, "-")}.pdf`;
}

export function generate(req: GenerateRequest, idempotencyKey?: string): GeneratedDocument {
  require("documents:write", "draft documents");
  if (req.type === "SUPPLIER_PO" && !(permissions().includes("finance:read") || permissions().includes("trade:write"))) throw mockError(403, "Your role can't see what we pay suppliers.", { code: "costs_hidden" });
  return once(idempotencyKey, () => {
    const subj = resolveSubject(req);
    checkPack(req, subj); // new document types
    const labels = req.type === "LABELS" ? labelsPlan(req, subj) : null;
    const tpl = chooseTemplate(req, subj);
    const existing = currentGenFor(req.type, subj);
    const existingDoc = existing ? docOf(existing.gen.document_id) : undefined;
    if (existingDoc?.locked_at) enforce({ ok: false, reason: "locked" });
    const number = existing?.gen.doc_number ?? nextNumber(req.type, subj);
    const date = req.doc_date ?? now().slice(0, 10);
    const base = composeContext(subj.spec, req.type, number, date, undefined, req.purpose ?? undefined); // new document types: purpose
    let aiExplanation: string | null = null;
    let aiRun: string | null = null;
    if (req.ai_assist) {
      if (aiOn("document_drafting")) {
        aiRun = newId("ai_run");
        aiExplanation = subj.spec.lc ? "Goods description as per the letter of credit (45A), suggested by AI." : "Checked the order lines against the records; nothing to suggest.";
      } else {
        aiExplanation = "AI suggestion unavailable; drafted from your records only.";
      }
    }
    const id = newId("document");
    const created = now();
    const doc: DocumentRead = {
      signed: false,
      id,
      lineage_id: existingDoc?.lineage_id ?? id,
      document_type_code: req.type,
      source: "generated",
      status: "in_review",
      original_filename: genFilename(req.type, number),
      mime_type: "application/pdf",
      size_bytes: 92_000,
      sha256: sha(id),
      created_at: created,
      created_by: actor(),
      updated_at: created,
      received_at: null,
      received_via_message_id: null,
      shipment_id: subj.shipment_id,
      sales_order_id: subj.sales_order_id,
      purchase_order_id: subj.purchase_order_id,
      quotation_id: subj.quotation_id,
      doc_number: number,
      issued_on: null,
      issuer_name: subj.spec.seller.name,
      issuer_party_id: partyId(subj.spec.seller.key),
      has_text_layer: true,
      page_count: labels ? Math.max(1, Math.ceil(labels.count / labels.perPage)) : 1 + Math.floor(subj.spec.lines.length / 3),
      render_status: "ready",
      rendered_at: created,
      render_error: null,
      is_current: true,
      version: existingDoc ? Math.max(...lineage(existingDoc).map((v) => v.version)) + 1 : 1,
      supersedes_id: existingDoc?.id ?? null,
      revision_reason: null,
      locked_at: null,
      locked_by: null,
      archived_at: null,
      row_version: 1,
    };
    if (existingDoc) {
      for (const v of lineage(existingDoc)) if (v.is_current) touch(v, { is_current: false });
      existing!.gen.status = "superseded";
      if (existing!.gen.approval_status === "pending") existing!.gen.approval_status = "cancelled";
    }
    state.docs.push(doc);
    const gen: GeneratedDocument = {
      id: newId("generated"),
      document_id: id,
      lineage_id: doc.lineage_id,
      document_type_code: req.type,
      document_type_name: typeName(req.type),
      document_version: doc.version,
      doc_number: number,
      doc_date: date,
      filename: doc.original_filename,
      mime_type: doc.mime_type,
      status: "proposed",
      shipment_id: subj.shipment_id,
      sales_order_id: subj.sales_order_id,
      quotation_id: subj.quotation_id,
      purchase_order_id: subj.purchase_order_id,
      template_id: tpl.template?.id ?? null,
      template_ref: tpl.ref,
      variant: tpl.variant,
      locale: tpl.locale,
      context_sha256: sha(`${id}:ctx`),
      findings: [],
      blocking_count: 0,
      check_run_id: null,
      approval_id: null,
      approval_status: null,
      ai_run_id: aiRun,
      ai_explanation: aiExplanation,
      issued_at: null,
      changed_fields: [],
      out_of_date: false,
      version: 1,
      created_at: created,
    };
    const row: GenRow = { gen, base, overrides: {}, data: structuredClone(base), history: [], source: tpl.source };
    state.gens.push(row);
    refreshFindings(row);
    const a = approval({ action: "finalize_document", label: "Finalize", summary: `Finalize ${typeName(req.type)} ${number}`, subject_type: "document", subject_id: id, payload: { document_id: id }, reasoning: gen.blocking_count ? `The document check found ${gen.blocking_count} blocking discrepancy(ies). Fix or accept them first.` : "Every value comes from your master data; the document check ran on the shipment." });
    gen.approval_id = a.id;
    gen.approval_status = "pending";
    emit("document.drafted", "document", id, { generated_document_id: gen.id, document_type_code: req.type, doc_number: number, status: gen.status, blocking: gen.blocking_count, shipment_id: gen.shipment_id, sales_order_id: gen.sales_order_id, quotation_id: gen.quotation_id, purchase_order_id: gen.purchase_order_id });
    return structuredClone(gen);
  });
}

export function preview(req: GenerateRequest): string {
  const subj = resolveSubject(req);
  if (req.type === "LABELS") labelsPlan(req, subj);
  checkPack(req, subj); // new document types
  const tpl = chooseTemplate(req, subj);
  const existing = currentGenFor(req.type, subj);
  const ctx = composeContext(subj.spec, req.type, existing?.gen.doc_number ?? "—", req.doc_date ?? now().slice(0, 10), undefined, req.purpose ?? undefined); // new document types: purpose
  return documentHtml(tpl.source, ctx, { draft: true });
}

export function listGenerated(f: GeneratedFilters, cursor?: string | null, limit?: number) {
  const rows = state.gens
    .map((g) => g.gen)
    .filter((g) => !f.shipment_id || g.shipment_id === f.shipment_id)
    .filter((g) => !f.sales_order_id || g.sales_order_id === f.sales_order_id)
    .filter((g) => !f.quotation_id || g.quotation_id === f.quotation_id)
    .filter((g) => !f.purchase_order_id || g.purchase_order_id === f.purchase_order_id)
    .filter((g) => !f.type || g.document_type_code === f.type)
    // #229 out-of-date start
    .filter((g) => f.out_of_date === undefined || f.out_of_date === null || g.out_of_date === f.out_of_date)
    // #229 out-of-date end
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return page(rows, cursor, limit);
}

function genRow(id: string): GenRow {
  const g = state.gens.find((x) => x.gen.id === id);
  if (!g) throw mockError(404, "Generated document not found.", undefined, "Not found");
  return g;
}

export const getGenerated = (id: string) => structuredClone(genRow(id).gen);

export function generatedHtml(id: string): string {
  const g = genRow(id);
  const d = docOf(g.gen.document_id);
  return documentHtml(g.source, g.data, { draft: !d.locked_at });
}

export function exportGenerated(id: string, format: "docx" | "xlsx"): Blob {
  const g = genRow(id);
  if (!["CI", "PL", "PI"].includes(g.gen.document_type_code)) throw mockError(409, `This document can't be exported as ${format.toUpperCase()}.`, { code: "no_export" });
  const mime = format === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  return new Blob([generatedHtml(id)], { type: mime });
}

function dataRead(row: GenRow): DocumentData {
  const doc = docOf(row.gen.document_id);
  const locked = !!doc.locked_at || !doc.is_current || !!doc.archived_at;
  return structuredClone({
    document_id: doc.id,
    generated_document_id: row.gen.id,
    document_type_code: row.gen.document_type_code,
    document_version: doc.version,
    version: genVersion(row),
    status: row.gen.status,
    base: row.base as { [key: string]: unknown },
    data: row.data as { [key: string]: unknown },
    overrides: Object.entries(row.overrides).map(([path, value]) => {
      const last = row.history.find((h) => h.path === path);
      return { path, value, original: valueAt(row.base, path) ?? null, changed_at: last?.changed_at ?? null, changed_by: last?.changed_by ?? null };
    }),
    history: [...row.history].sort((a, b) => b.changed_at.localeCompare(a.changed_at)),
    findings: row.gen.findings,
    blocking_count: row.gen.blocking_count,
    locked,
    locked_paths: lockedPaths(row.base),
  });
}

/** Data version: 1 + the number of saves (kept on the row's history length). */
const versionCounter = new WeakMap<GenRow, number>();
function genVersion(row: GenRow): number {
  return versionCounter.get(row) ?? 1;
}

function lockedPaths(base: Record<string, Json>): string[] {
  const out = ["doc_type", "doc_number", "master.seller", "master.letterhead_lines", "master.bank", "master.signatory", "master.currency", "master.totals"];
  if ((base.master as Record<string, Json>)?.lc) out.push("master.lc");
  return out;
}

export function getData(id: string): DocumentData {
  const row = genOfDoc(docOf(id).id);
  if (!row) throw mockError(409, "Only documents generated here have data behind them.", { code: "not_generated" });
  return dataRead(row);
}

function typeMismatches(base: Record<string, Json>, overrides: Record<string, Json>): string[] {
  const kind = (v: Json | undefined) => (v === null || v === undefined ? "null" : Array.isArray(v) ? "array" : typeof v);
  return Object.entries(overrides)
    .filter(([p, v]) => {
      const b = kind(valueAt(base, p));
      const n = kind(v);
      return b !== "null" && n !== "null" && b !== n;
    })
    .map(([p]) => p)
    .sort();
}

export function updateData(id: string, body: DocumentDataUpdate, ifMatch?: string): DocumentData {
  require("documents:write", "change document data");
  const doc = docOf(id);
  const row = genOfDoc(id);
  enforce(canEditData(doc));
  if (!row) enforce({ ok: false, reason: "not_generated" });
  checkIfMatch(genVersion(row!), ifMatch);
  const wanted = (body.overrides ?? {}) as Record<string, Json>;
  let effective: Record<string, Json>;
  try {
    effective = applyOverrides(row!.base, wanted);
  } catch (e) {
    if (e instanceof OverrideError) {
      const msg = e.code === "override_path" ? `${e.paths.join(", ")} can't be changed here.` : e.code === "override_unknown" ? `${e.paths.join(", ")} isn't part of this document's data.` : `These values don't fit the document: ${e.paths.join(", ")}.`;
      throw mockError(422, msg, { code: e.code, paths: e.paths });
    }
    throw e;
  }
  const bad = typeMismatches(row!.base, wanted);
  if (bad.length) throw mockError(422, `These values don't fit the document: ${bad.join(", ")}.`, { code: "override_invalid", paths: bad });
  const changedList = overrideChanges(row!.data, effective, new Set([...Object.keys(row!.overrides), ...Object.keys(wanted)]));
  if (!changedList.length && jsonEqual(wanted, row!.overrides)) return dataRead(row!);
  const at = now();
  for (const c of changedList) row!.history.push({ document_id: id, path: c.path, old_value: c.old ?? null, new_value: c.new ?? null, changed_at: at, changed_by: actor(), reason: body.reason ?? null });
  row!.overrides = structuredClone(wanted);
  row!.data = effective;
  versionCounter.set(row!, genVersion(row!) + 1);
  refreshFindings(row!);
  touch(doc);
  emit("document.data_changed", "document", id, { generated_document_id: row!.gen.id, paths: changedList.map((c) => c.path), blocking: row!.gen.blocking_count, shipment_id: doc.shipment_id });
  return dataRead(row!);
}

export function finalize(id: string): FinalizeResult {
  require("documents:finalize", "finalise documents");
  const doc = docOf(id);
  const row = genOfDoc(id);
  if (doc.archived_at) enforce({ ok: false, reason: "archived" });
  if (doc.locked_at) return { document: structuredClone(doc), generated_document: row ? structuredClone(row.gen) : null, closed_approval_ids: [] };
  enforce(canFinalize(doc, { generated: row?.gen ?? null, openBlocking: row ? [] : openBlockingOn(id) }));
  const at = now();
  const previous = doc.status;
  const closed: string[] = [];
  if (row) {
    row.gen.status = "issued";
    row.gen.issued_at = at;
    if (row.gen.approval_id && row.gen.approval_status === "pending") {
      closed.push(row.gen.approval_id);
      row.gen.approval_status = "approved";
      const a = state.approvals.find((x) => x.id === row.gen.approval_id);
      if (a) Object.assign(a, { status: "approved", status_label: "Approved", decided_at: at, decided_by: actor(), sent_by_person: true });
    }
    touch(doc, { status: "issued", issued_on: row.gen.doc_date, locked_at: at, locked_by: actor() });
  } else {
    touch(doc, { status: previous === "draft" || previous === "in_review" ? "approved" : previous, locked_at: at, locked_by: actor() });
  }
  emit(row ? "document.issued" : "document.finalized", "document", id, { generated_document_id: row?.gen.id ?? null, document_type_code: doc.document_type_code, doc_number: doc.doc_number, shipment_id: doc.shipment_id });
  return { document: structuredClone(doc), generated_document: row ? structuredClone(row.gen) : null, closed_approval_ids: closed };
}

// --- #134 signing: signed version (begin) ---------------------------------------------------------------------
/**
 * The signed file of a finalised document is its next version (E08, `finalize_document` with `sign`): a new current
 * document, locked and `signed: true`, that supersedes the finalised one. Called by the signing mock after
 * `finalize`; a generated document's data goes with it so the new version opens like the old one.
 */
export function addSignedVersion(id: string): DocumentRead {
  const doc = docOf(id);
  const at = now();
  const newDocId = newId("document");
  const version = Math.max(...lineage(doc).map((v) => v.version)) + 1;
  const next: DocumentRead = { ...structuredClone(doc), id: newDocId, version, supersedes_id: doc.id, is_current: true, signed: true, created_at: at, updated_at: at, row_version: 1, sha256: sha(newDocId) };
  for (const v of lineage(doc)) if (v.is_current) touch(v, { is_current: false });
  state.docs.push(next);
  const row = genOfDoc(id);
  if (row) state.gens.push({ ...structuredClone(row), gen: { ...structuredClone(row.gen), id: newId("generated"), document_id: newDocId, document_version: version } });
  emit("document.signed", "document", newDocId, { supersedes_id: doc.id, document_type_code: doc.document_type_code, doc_number: doc.doc_number, shipment_id: doc.shipment_id });
  return structuredClone(next);
}
// --- #134 signing: signed version (end) -----------------------------------------------------------------------

export function revise(id: string, reason: string, idempotencyKey?: string): Revision {
  require("documents:write", "revise documents");
  return once(idempotencyKey, () => {
    const doc = docOf(id);
    if (validateRevisionReason(reason)) throw mockError(422, "Say why you're revising it.", { field: "reason" });
    enforce(canRevise(doc));
    const old = genOfDoc(id)!;
    const spec = old.gen.shipment_id ? shipmentSpec(old.gen.shipment_id)! : SALES_ORDERS.find((o) => o.id === old.gen.sales_order_id)!.shipment;
    const base = composeContext(spec, old.gen.document_type_code, old.gen.doc_number, now().slice(0, 10));
    const { kept, dropped } = carried(base, old.overrides);
    const data = applyOverrides(base, kept);
    const newDocId = newId("document");
    const at = now();
    const version = Math.max(...lineage(doc).map((v) => v.version)) + 1;
    const next: DocumentRead = { ...structuredClone(doc), id: newDocId, version, supersedes_id: doc.id, is_current: true, locked_at: null, locked_by: null, status: "in_review", issued_on: null, revision_reason: reason, created_at: at, created_by: actor(), updated_at: at, row_version: 1, sha256: sha(newDocId) };
    touch(doc, { is_current: false });
    state.docs.push(next);
    old.gen.status = "superseded";
    const gen: GeneratedDocument = { ...structuredClone(old.gen), id: newId("generated"), document_id: newDocId, document_version: version, doc_date: at.slice(0, 10), status: "proposed", issued_at: null, findings: [], blocking_count: 0, approval_id: null, approval_status: null, created_at: at, ai_run_id: null, ai_explanation: null };
    const history = Object.entries(kept).map(([path, value]) => ({ document_id: newDocId, path, old_value: valueAt(base, path) ?? null, new_value: value, changed_at: at, changed_by: actor(), reason: `Revised ${typeName(gen.document_type_code)} ${gen.doc_number} (version ${version}): ${reason}` }));
    const row: GenRow = { gen, base, overrides: kept, data, history, source: old.source };
    state.gens.push(row);
    refreshFindings(row);
    const a = approval({ action: "finalize_document", label: "Finalize", summary: `Finalize ${typeName(gen.document_type_code)} ${gen.doc_number}`, subject_type: "document", subject_id: newDocId, payload: { document_id: newDocId }, reasoning: "A revised version drafted from your records." });
    gen.approval_id = a.id;
    gen.approval_status = "pending";
    emit("document.revised", "document", newDocId, { previous_document_id: id, version, reason, shipment_id: next.shipment_id });
    return { document: structuredClone(next), generated_document: structuredClone(gen), previous_document_id: id, dropped_overrides: dropped };
  });
}

// --- #229 out-of-date: reissue (begin) --------------------------------------------------------------------------
/**
 * `reissue_generated_document`: drafts the next version of an issued document from today's data (master data
 * replaces the person's changes; their paths come back as `dropped_overrides`). Same lineage, proposed, with its own
 * finalise approval; the old version stops being current.
 */
export function reissueGenerated(id: string, body: { doc_date?: string | null }, ifMatch: string | undefined, idempotencyKey?: string): { generated_document: GeneratedDocument; dropped_overrides: string[] } {
  require("documents:write", "reissue documents");
  return once(idempotencyKey, () => {
    const old = genRow(id);
    const doc = docOf(old.gen.document_id);
    // as the backend: the document's state is checked before the precondition
    if (old.gen.status === "superseded" || !doc.is_current) throw mockError(409, "A newer version of this document exists. Open the latest one.", { code: "document_superseded" });
    if (old.gen.status !== "issued") throw mockError(409, "Only an issued document is reissued. Finalise this draft instead.", { code: "document_not_issued" });
    if (REISSUE_NOT_SUPPORTED.has(old.gen.document_type_code)) throw mockError(422, "This document type can't be reissued.", { code: "reissue_not_supported" });
    checkIfMatch(old.gen.version, ifMatch);
    // as the backend: nothing changed since issue and nothing was edited by hand = nothing to reissue
    if (!old.gen.out_of_date && Object.keys(old.overrides).length === 0) throw mockError(409, "Nothing has changed since this document was issued.", { code: "reissue_unchanged" });
    const at = now();
    const date = body.doc_date ?? at.slice(0, 10);
    const spec = old.gen.shipment_id ? shipmentSpec(old.gen.shipment_id) : SALES_ORDERS.find((o) => o.id === old.gen.sales_order_id)?.shipment;
    const base = spec ? composeContext(spec, old.gen.document_type_code, old.gen.doc_number, date) : structuredClone(old.base);
    const dropped = Object.keys(old.overrides).sort();
    const newDocId = newId("document");
    const version = Math.max(...lineage(doc).map((v) => v.version)) + 1;
    const next: DocumentRead = { ...structuredClone(doc), id: newDocId, version, supersedes_id: doc.id, is_current: true, locked_at: null, locked_by: null, status: "in_review", issued_on: null, revision_reason: null, created_at: at, created_by: actor(), updated_at: at, row_version: 1, sha256: sha(newDocId) };
    touch(doc, { is_current: false });
    state.docs.push(next);
    // as the backend: the old row stays issued (and flagged); only its Document stops being current
    const gen: GeneratedDocument = { ...structuredClone(old.gen), id: newId("generated"), document_id: newDocId, document_version: version, doc_date: date, status: "proposed", issued_at: null, findings: [], blocking_count: 0, approval_id: null, approval_status: null, created_at: at, ai_run_id: null, ai_explanation: null, out_of_date: false, changed_fields: [], staleness_checked_at: null, version: 1 };
    const row: GenRow = { gen, base, overrides: {}, data: structuredClone(base), history: [], source: old.source };
    state.gens.push(row);
    refreshFindings(row);
    const a = approval({ action: "finalize_document", label: "Finalize", summary: `Finalize ${typeName(gen.document_type_code)} ${gen.doc_number}`, subject_type: "document", subject_id: newDocId, payload: { document_id: newDocId }, reasoning: "A new version drafted from today's records." });
    gen.approval_id = a.id;
    gen.approval_status = "pending";
    emit("document.reissued", "document", newDocId, { previous_document_id: doc.id, version, shipment_id: next.shipment_id });
    return { generated_document: structuredClone(gen), dropped_overrides: dropped };
  });
}
// --- #229 out-of-date: reissue (end) ----------------------------------------------------------------------------

export function versions(id: string): DocumentVersion[] {
  const doc = docOf(id);
  return lineage(doc).map((v) => {
    const g = genOfDoc(v.id);
    return {
      id: v.id,
      version: v.version,
      is_current: v.is_current,
      source: v.source,
      status: v.status,
      doc_number: v.doc_number,
      original_filename: v.original_filename,
      sha256: v.sha256,
      locked_at: v.locked_at ?? null,
      locked_by: v.locked_by ?? null,
      revision_reason: v.revision_reason ?? null,
      archived_at: v.archived_at ?? null,
      created_at: v.created_at,
      created_by: v.created_by,
      generated_document_id: g?.gen.id ?? null,
      generated_status: g?.gen.status ?? null,
      override_count: g ? Object.keys(g.overrides).length : 0,
    };
  });
}

export function diffVersions(id: string, against?: string | null): DocumentDiff {
  const doc = docOf(id);
  let otherId = against ?? null;
  if (!otherId) {
    if (!doc.supersedes_id) throw mockError(409, "This document has no earlier version to compare with.", { code: "no_earlier_version" });
    otherId = doc.supersedes_id;
  }
  const other = docOf(otherId);
  if (other.lineage_id !== doc.lineage_id) throw mockError(422, "Compare versions of the same document.", { field: "against" });
  const mine = genOfDoc(doc.id);
  const theirs = genOfDoc(other.id);
  if (mine && theirs) {
    return { document_id: doc.id, version: doc.version, against_id: other.id, against_version: other.version, basis: "data", changes: dataDiff(theirs.data, mine.data).map((c) => ({ path: c.path, label: pathLabel(c.path), old: c.old ?? null, new: c.new ?? null })) };
  }
  const keyed = (rows: FieldRow[]) => Object.fromEntries(rows.map((f) => [f.row_index === null ? f.key : `${f.key}[${f.row_index}]`, f]));
  const a = keyed(fieldsOf(other.id));
  const b = keyed(fieldsOf(doc.id));
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  return {
    document_id: doc.id,
    version: doc.version,
    against_id: other.id,
    against_version: other.version,
    basis: "fields",
    changes: keys.filter((k) => (a[k]?.value ?? null) !== (b[k]?.value ?? null)).map((k) => ({ path: k, label: (b[k] ?? a[k]).label, old: a[k]?.value ?? null, new: b[k]?.value ?? null })),
  };
}

/* ---------------- document check (DOC-09, DOC-13) ---------------- */

export function runShipmentCheck(shipmentId: string): CheckRun {
  require("trade:write", "run the document check");
  const run = runCheck(shipmentId, "manual");
  emit("check_run.completed", "shipment", run.shipment_id, { check_run_id: run.id, blocking: run.blocking_count, warnings: run.warning_count });
  return structuredClone(run);
}

export function createCheckRun(body: CheckRunRequest): CheckRun {
  require("trade:write", "run the document check");
  const spec = shipmentSpec(body.shipment_id);
  if (!spec) throw mockError(404, "Shipment not found.", undefined, "Not found");
  const explicit: CheckSource[] = [];
  const bySource = new Map<string, Record<string, CheckValue>>();
  for (const [field, sources] of Object.entries(body.fields as Record<string, Record<string, { value?: unknown; document_id?: string | null }>>)) {
    for (const [source, v] of Object.entries(sources ?? {})) {
      const m = bySource.get(source) ?? {};
      m[field] = (v?.value ?? null) as CheckValue;
      bySource.set(source, m);
    }
  }
  for (const [source, values] of bySource) explicit.push({ source, document_id: null, document_type_code: source === "MASTER" || source === "LC" ? null : source, doc_number: null, values });
  if (!explicit.some((s) => s.source === "MASTER")) explicit.unshift({ source: "MASTER", document_id: null, document_type_code: null, doc_number: spec.ref, values: masterValues(spec) });
  const run = runCheck(spec.id, body.trigger ?? "manual", explicit);
  emit("check_run.completed", "shipment", spec.id, { check_run_id: run.id });
  return structuredClone(run);
}

export function getCheckRun(id: string): CheckRun {
  const r = state.checkRuns.find((x) => x.id === id);
  if (!r) throw mockError(404, "Check run not found.", undefined, "Not found");
  return structuredClone({ ...r, discrepancies: state.discrepancies.filter((d) => d.last_check_run_id === id || d.check_run_id === id) });
}

export function listDiscrepancies(f: DiscrepancyFilters, cursor?: string | null, limit?: number) {
  const sevRank = { blocking: 0, warning: 1, info: 2 } as const;
  const rows = state.discrepancies
    .filter((d) => !f.shipment_id || d.shipment_id === f.shipment_id)
    .filter((d) => !f.status?.length || f.status.includes(d.status))
    .filter((d) => !f.severity || d.severity === f.severity)
    .sort((a, b) => Number(a.status !== "open") - Number(b.status !== "open") || sevRank[a.severity] - sevRank[b.severity] || b.created_at.localeCompare(a.created_at));
  return page(rows, cursor, limit);
}

function discrepancyOf(id: string): Discrepancy {
  const d = state.discrepancies.find((x) => x.id === id);
  if (!d) throw mockError(404, "Discrepancy not found.", undefined, "Not found");
  return d;
}

export const getDiscrepancy = (id: string) => structuredClone(discrepancyOf(id));

export function decideDiscrepancy(id: string, status: "accepted" | "dismissed", note?: string | null): Discrepancy {
  require("trade:write", "decide discrepancies");
  const d = discrepancyOf(id);
  enforce(canDecideDiscrepancy(d));
  decide(d, status, note ?? null);
  emit(`discrepancy.${status}`, "shipment", d.shipment_id, { discrepancy_id: d.id, rule_key: d.rule_key });
  return structuredClone(d);
}

export function requestCorrection(id: string, body: CorrectionRequestCreate, idempotencyKey?: string): ProposalOutcome {
  require("trade:write", "request corrections");
  return once(idempotencyKey, () => {
    const d = discrepancyOf(id);
    if (!body.recipient_party_id) throw mockError(422, "Choose who receives the correction request.", { field: "recipient_party_id" });
    const name = Object.values(PARTIES).find((p) => partyId(p.key) === body.recipient_party_id)?.name ?? null;
    const a = approval({
      action: "send_message",
      label: "Send correction request",
      summary: `Ask for a corrected ${typeName(d.subject_source ?? "document").toLowerCase()}: ${d.rule_name}`,
      subject_type: "shipment",
      subject_id: d.shipment_id,
      party_id: body.recipient_party_id,
      party_name: name,
      contacts: body.recipient_contact_ids,
      payload: { discrepancy_ids: [d.id], channel: body.channel ?? "email", note: body.note ?? null, body: `${d.explanation}${d.suggested_fix ? ` ${d.suggested_fix}` : ""}` },
      reasoning: "Drafted from the document check. Nothing is sent until you approve.",
      first_contact: !name,
    });
    return proposal(a);
  });
}

export function aiCheckShipment(shipmentId: string): CheckWorkflow {
  require("trade:write", "run the document check");
  if (!aiOn("document_check")) throw mockError(409, "Document check is off for this workspace. Run the check by hand.", { code: "ai_feature_disabled", feature: "document_check" });
  const run = runCheck(shipmentId, "manual");
  const open = state.discrepancies.filter((d) => d.shipment_id === run.shipment_id && d.status === "open");
  const nameKeys = new Set(["consignee.text", "notify.text", "shipper.name"]);
  const aiRun = newId("ai_run");
  const reviews = open
    .filter((d) => nameKeys.has(d.field_key))
    .map((d) => {
      const [ref, subj] = [String(d.sources[0]?.value ?? ""), String(d.sources[1]?.value ?? "")];
      const sim = similarity(ref, subj);
      const equivalent = sim >= 0.6;
      return {
        id: newId("ai_review"),
        ai_run_id: aiRun,
        check_run_id: run.id,
        discrepancy_id: d.id,
        created_at: now(),
        confidence: (0.7 + sim * 0.29).toFixed(2),
        equivalent,
        explanation: equivalent ? "Same party written differently (abbreviation or line breaks); a bank would accept it." : "A different party: the LC asks for a bank's order, the document names the buyer.",
        kind: "name_address",
        model: "checker-2026-09",
        prompt_version: "check.names.v6",
      };
    });
  const corrections = open
    .filter((d) => d.severity === "blocking" && d.subject_document_id)
    .map((d) => {
      const doc = state.docs.find((x) => x.id === d.subject_document_id);
      const isOurs = doc?.source === "generated";
      if (isOurs) return { approval_id: null, discrepancy_ids: [d.id], document_id: d.subject_document_id ?? null, route: null, skipped: "own_document", skipped_reason: "We issue this document: fix its data instead.", source: d.subject_source ?? "" };
      const a = approval({ action: "send_message", label: "Send correction request", summary: `Ask ${doc?.issuer_name ?? "the issuer"} to correct the ${typeName(d.subject_source ?? "").toLowerCase()}`, subject_type: "shipment", subject_id: d.shipment_id, payload: { discrepancy_ids: [d.id] }, reasoning: d.explanation });
      return { approval_id: a.id, discrepancy_ids: [d.id], document_id: d.subject_document_id ?? null, route: a.route, skipped: null, skipped_reason: null, source: d.subject_source ?? "" };
    });
  emit("check_run.completed", "shipment", run.shipment_id, { check_run_id: run.id, ai: true });
  return structuredClone({ shipment_id: run.shipment_id, check_run: run, ai_reviews: reviews, corrections, ai_run_ids: [aiRun], cost_usd: (0.004 * Math.max(1, reviews.length)).toFixed(4) });
}

/** The shipment for a path id: an id, never a reference (the backend answers 422 for anything that isn't a UUID). The shipments demo's ids resolve through their reference. */
function shipmentByPathId(id: string): ShipmentSpec | undefined {
  const own = SHIPMENTS.find((s) => s.id === id);
  if (own) return own;
  const ref = shipmentsDb().shipments.get(id)?.row.ref;
  if (ref) return shipmentSpec(ref);
  if (!isShipmentId(id)) throw mockError(422, "The shipment id must be a UUID.", { field: "shipment_id" }, "Invalid request");
  return undefined;
}

export function consistency(shipmentId: string): ConsistencyRead {
  const spec = shipmentByPathId(shipmentId);
  if (!spec) throw mockError(404, "Shipment not found.", undefined, "Not found");
  const last = [...state.checkRuns].reverse().find((r) => r.shipment_id === spec.id);
  return matrix({ id: spec.id, ref: spec.ref }, CHECK_RULES, sourcesFor(spec), state.discrepancies.filter((d) => d.shipment_id === spec.id), last ? { id: last.id, at: last.finished_at ?? last.started_at } : null);
}

/* ---------------- required documents (DOC-12) ---------------- */

interface RuleDoc {
  code: string;
  level: RequiredDocument["level"];
  stage: RequiredDocument["needed_by_stage"];
  provider: RequiredDocument["provider"];
  lead: number | null;
  blocks_customs: boolean;
  rule: string;
  pack: string;
  side: "origin" | "destination" | "any";
}

function rulesFor(s: ShipmentSpec): RuleDoc[] {
  const origin = s.direction === "export" ? "IN" : s.seller.country;
  const out: RuleDoc[] = [
    { code: "CI", level: "mandatory", stage: "docs", provider: s.direction === "export" ? "us" : "supplier", lead: 1, blocks_customs: true, rule: "Commercial invoice for every shipment", pack: "CORE", side: "any" },
    { code: "PL", level: "mandatory", stage: "docs", provider: s.direction === "export" ? "us" : "supplier", lead: 1, blocks_customs: true, rule: "Packing list for every shipment", pack: "CORE", side: "any" },
  ];
  if (s.mode === "sea") {
    out.push({ code: "BL", level: "mandatory", stage: "at_sea", provider: "carrier", lead: null, blocks_customs: false, rule: "Transport document by sea", pack: "CORE", side: "any" });
    if (s.direction === "export") {
      out.push({ code: "SI", level: "mandatory", stage: "booking", provider: "us", lead: 2, blocks_customs: false, rule: "Shipping instructions before the SI cut-off", pack: "CORE", side: "origin" });
      out.push({ code: "VGM", level: "mandatory", stage: "booking", provider: "us", lead: 1, blocks_customs: false, rule: "SOLAS verified gross mass", pack: "CORE", side: "any" });
    }
  } else out.push({ code: "AWB", level: "mandatory", stage: "at_sea", provider: "carrier", lead: null, blocks_customs: false, rule: "Transport document by air", pack: "CORE", side: "any" });
  if (["AE", "KE", "VN", "PE", "DE", "BR"].includes(s.buyer.country) && s.direction === "export") out.push({ code: "COO", level: "mandatory", stage: "docs", provider: "authority", lead: 3, blocks_customs: false, rule: `Certificate of origin for ${s.buyer.country}`, pack: s.buyer.country === "DE" ? "EU" : s.buyer.country, side: "destination" });
  if (s.incoterm === "CIF" || s.incoterm === "CIP") out.push({ code: "INS", level: "mandatory", stage: "docs", provider: "insurer", lead: 2, blocks_customs: false, rule: `Insurance under ${s.incoterm}`, pack: "CORE", side: "any" });
  if (s.lc) {
    out.push({ code: "DRAFT", level: "mandatory", stage: "payment", provider: "us", lead: 1, blocks_customs: false, rule: "Bill of exchange under the LC", pack: "CORE", side: "any" });
    if (s.lc.required.includes("COA")) out.push({ code: "COA", level: "mandatory", stage: "docs", provider: "us", lead: 2, blocks_customs: false, rule: "LC 46A asks for a certificate of analysis", pack: "CORE", side: "any" });
  }
  if (s.buyer.country === "KE") out.push({ code: "INSP", level: "mandatory", stage: "customs", provider: "inspection_agency", lead: 5, blocks_customs: true, rule: "PVoC certificate of conformity for Kenya", pack: "KE", side: "destination" });
  if (s.buyer.country === "KE") out.push({ code: "PHYTO", level: "conditional", stage: "docs", provider: "authority", lead: 3, blocks_customs: false, rule: "Agricultural inputs of plant origin", pack: "KE", side: "destination" });
  out.push({ code: s.direction === "export" ? "EXPORT_DECL" : "IMPORT_DECL", level: "mandatory", stage: "customs", provider: "broker", lead: 1, blocks_customs: true, rule: s.direction === "export" ? "Export declaration" : "Import declaration", pack: s.direction === "export" ? origin : "IN", side: s.direction === "export" ? "origin" : "destination" });
  return out;
}

function currentDocOfType(shipmentId: string, code: string): DocumentRead | undefined {
  const pick = (c: string) => state.docs.filter((d) => d.shipment_id === shipmentId && d.document_type_code === c && d.is_current && !d.archived_at).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  return pick(code) ?? (code === "BL" ? pick("BL_DRAFT") : undefined);
}

function editsOf(shipmentId: string): RequirementEdits {
  let e = state.requirements.get(shipmentId);
  if (!e) {
    e = { manual: [], edits: {}, waived: {}, computed_at: now() };
    state.requirements.set(shipmentId, e);
  }
  return e;
}

export function requirements(shipmentId: string): ShipmentRequirements {
  const spec = shipmentSpec(shipmentId);
  if (!spec) throw mockError(404, "Shipment not found.", undefined, "Not found");
  const e = editsOf(spec.id);
  const at = new Date();
  const rows: RequiredDocument[] = [];
  const build = (code: string, name: string, level: RequiredDocument["level"], stage: RequiredDocument["needed_by_stage"], provider: RequiredDocument["provider"], o: { lead: number | null; blocks: boolean; reasons: Record<string, unknown>[]; sources: string[]; manual: boolean }) => {
    const doc = currentDocOfType(spec.id, code);
    const waived = e.waived[code];
    let status = waived ? "waived" : statusFromDocument(doc?.status);
    if (!waived && doc?.document_type_code === "BL_DRAFT" && status === "approved") status = "in_review";
    const edit = e.edits[code] ?? {};
    const base: RequiredDocument = {
      document_type_code: code,
      name,
      level,
      needed_by_stage: stage,
      provider,
      lead_time_days: o.lead,
      blocks_customs: o.blocks,
      current_document_id: doc?.id ?? null,
      depends_on: [],
      reasons: o.reasons,
      sources: o.sources,
      notes: [],
      status: status as RequiredDocument["status"],
      status_label: { missing: "Missing", received: "Received", in_review: "In review", approved: "Approved", waived: "Not needed" }[status as RequiredDocument["status"]],
      waived_at: waived?.at ?? null,
      waived_by: waived?.by ?? null,
      waived_reason: waived?.reason ?? null,
      added_manually: o.manual,
      owner_user_id: null,
      due_at: null,
      note: null,
      buyer_instructions: null,
      overdue: false,
      requirement_kind: "document",
      statement_documents: [],
      holds_shipment: false,
    };
    const next = applyUpdate(base, edit as RequirementUpdate);
    next.overdue = isOverdue(next, at);
    rows.push(next);
  };
  for (const r of rulesFor(spec)) {
    build(r.code, typeName(r.code), r.level, r.stage, r.provider, {
      lead: r.lead,
      blocks: r.blocks_customs,
      reasons: [{ rule_key: `${r.pack.toLowerCase()}.${r.code.toLowerCase()}`, rule_name: r.rule, pack_code: r.pack, pack_version: 3, level: r.level, matched: [], side: r.side }],
      sources: [r.pack],
      manual: false,
    });
  }
  for (const m of e.manual) build(m.document_type_code, m.name, m.level, m.needed_by_stage, m.provider as RequiredDocument["provider"], { lead: null, blocks: false, reasons: [], sources: ["manual"], manual: true });
  const counts: Record<string, number> = { required: rows.length, missing: 0, received: 0, in_review: 0, approved: 0, waived: 0, overdue: 0, mandatory: 0 };
  for (const r of rows) {
    counts[r.status] += 1;
    if (r.overdue) counts.overdue += 1;
    if (r.level === "mandatory") counts.mandatory += 1;
  }
  const beforeCustoms = new Set(["planning", "booking", "docs", "customs"]);
  return {
    shipment_id: spec.id,
    computed_at: e.computed_at,
    rules_source: "starter",
    documents: rows,
    counts,
    outstanding_for_customs: rows.filter((r) => r.level === "mandatory" && !settled(r) && (r.blocks_customs || beforeCustoms.has(r.needed_by_stage))).map((r) => r.document_type_code),
  };
}

export function addRequirement(shipmentId: string, body: RequirementCreate, idempotencyKey?: string): ShipmentRequirements {
  require("trade:write", "change required documents");
  return once(idempotencyKey, () => {
    const current = requirements(shipmentId);
    const problem = validateCreate(body, current.documents);
    if (problem === "already_required") throw mockError(409, `${typeName(body.document_type_code)} is already on the list.`, { code: "already_required" });
    if (problem) throw mockError(422, "Choose the document and the checkpoint it's needed by.", { code: problem });
    const e = editsOf(current.shipment_id);
    e.manual.push({ document_type_code: body.document_type_code, name: body.name ?? typeName(body.document_type_code), level: body.level ?? "mandatory", needed_by_stage: body.needed_by_stage, provider: body.provider ?? "us", added_at: now() });
    e.edits[body.document_type_code] = { owner_user_id: body.owner_user_id ?? null, due_at: body.due_at ?? null, note: body.note ?? null };
    emit("shipment.requirements_changed", "shipment", current.shipment_id, { added: body.document_type_code });
    return requirements(shipmentId);
  });
}

export function updateRequirement(shipmentId: string, code: string, body: RequirementUpdate): ShipmentRequirements {
  require("trade:write", "change required documents");
  const current = requirements(shipmentId);
  const doc = current.documents.find((d) => d.document_type_code === code);
  if (!doc) throw mockError(404, "That document isn't on this shipment's list.", undefined, "Not found");
  const refused = refusedFields(doc, body);
  if (refused.length) throw mockError(409, `The rules decide ${refused.join(", ")} for this document; set the owner, due date or note instead.`, { code: "rule_requirement", fields: refused });
  const e = editsOf(current.shipment_id);
  const edit = { ...(e.edits[code] ?? {}) };
  for (const [k, v] of Object.entries(body)) if (v !== undefined) (edit as Record<string, unknown>)[k] = v;
  e.edits[code] = edit;
  if (doc.added_manually) {
    const m = e.manual.find((x) => x.document_type_code === code)!;
    if (body.name) m.name = body.name;
    if (body.level) m.level = body.level;
    if (body.needed_by_stage) m.needed_by_stage = body.needed_by_stage;
    if (body.provider) m.provider = body.provider;
  }
  emit("shipment.requirements_changed", "shipment", current.shipment_id, { updated: code });
  return requirements(shipmentId);
}

export function waiveRequirement(shipmentId: string, code: string, reason: string): ShipmentRequirements {
  require("trade:write", "change required documents");
  const current = requirements(shipmentId);
  const doc = current.documents.find((d) => d.document_type_code === code);
  if (!doc) throw mockError(404, "That document isn't on this shipment's list.", undefined, "Not found");
  const problem = validateWaive(doc, reason);
  if (problem === "approved") throw mockError(409, "This document is already approved.", { code: "already_approved" });
  if (problem) throw mockError(422, "Say why this document isn't needed.", { field: "reason" });
  editsOf(current.shipment_id).waived[code] = { at: now(), by: actor(), reason: reason.trim() };
  emit("shipment.requirements_changed", "shipment", current.shipment_id, { waived: code });
  return requirements(shipmentId);
}

export function unwaiveRequirement(shipmentId: string, code: string): ShipmentRequirements {
  require("trade:write", "change required documents");
  const current = requirements(shipmentId);
  const e = editsOf(current.shipment_id);
  if (!e.waived[code]) throw mockError(409, "This document isn't marked as not needed.", { code: "not_waived" });
  delete e.waived[code];
  emit("shipment.requirements_changed", "shipment", current.shipment_id, { unwaived: code });
  return requirements(shipmentId);
}

export function refreshRequirements(shipmentId: string): ShipmentRequirements {
  require("trade:write", "refresh required documents");
  const current = requirements(shipmentId);
  editsOf(current.shipment_id).computed_at = now();
  return requirements(shipmentId);
}

/* ---------------- templates (TPL-01, TPL-02) ---------------- */

function templateOf(id: string): DocumentTemplate {
  const t = state.templates.find((x) => x.id === id && !x.archived_at);
  if (!t) throw mockError(404, "Template not found.", undefined, "Not found");
  return t;
}

function checkSource(type: ComposeDocType, source: string, letterhead: readonly string[]): void {
  const lh = validateLetterhead(letterhead);
  if (lh) throw mockError(422, lh === "too_many" ? "Use at most 6 letterhead lines." : "Letterhead lines must be at most 120 characters, with no blank lines in between.", { field: "letterhead_lines" });
  const sample = sampleContext(type, SHIPMENTS[0]);
  const view = templateViewOf(sample);
  const res = validateTemplate(type, source, { ...view, letterhead: { ...view.letterhead, lines: [...letterhead] } });
  if (!res.ok) {
    const e = res.error!;
    if (e.code === "template_disagrees") throw mockError(422, `The template doesn't print these values exactly as in your records: ${e.fields.join(", ")}.`, { kind: "agreement", fields: e.fields });
    throw mockError(422, `The template can't be used: ${e.message}`, { kind: e.kind, line: e.line });
  }
}


export function listTemplates(type: ComposeDocType | null, cursor?: string | null, limit?: number) {
  const rows = state.templates.filter((t) => !t.archived_at && (!type || t.document_type_code === type)).sort((a, b) => a.document_type_code.localeCompare(b.document_type_code) || Number(b.is_default) - Number(a.is_default) || a.name.localeCompare(b.name));
  return page(rows, cursor, limit);
}

export function listArchivedTemplates(): DocumentTemplate[] {
  return structuredClone(state.templates.filter((t) => t.archived_at));
}

export const getTemplate = (id: string) => structuredClone(templateOf(id));
export const builtinTemplates = () => structuredClone(BUILTIN_TEMPLATES);

export function createTemplate(body: DocumentTemplateCreate, idempotencyKey?: string): DocumentTemplate {
  require("settings:manage", "change templates");
  return once(idempotencyKey, () => {
    if (!body.name?.trim()) throw mockError(422, "Give the template a name.", { field: "name" });
    // #333: the request shape is checked before anything else (the backend validates the body first); a layout writes the source, both or neither is refused.
    checkLayoutShape(body.layout);
    if (body.layout != null && body.source != null) throw layoutAndSource();
    if (body.layout == null && body.source == null) throw layoutOrSource();
    const made = body.layout != null ? renderLayout(body.layout, body.locale ?? "en") : null;
    const source = made?.source ?? body.source ?? "";
    checkSource(body.document_type_code, source, body.letterhead_lines ?? []);
    const t: DocumentTemplate = {
      id: newId("template"),
      document_type_code: body.document_type_code,
      name: body.name.trim(),
      description: body.description ?? null,
      locale: body.locale ?? "en",
      variant: body.variant ?? "standard",
      is_default: !!body.is_default,
      is_active: body.is_active ?? true,
      letterhead_lines: body.letterhead_lines ?? [],
      logo_document_id: body.logo_document_id ?? null,
      source,
      layout: made?.layout ?? null,
      layout_version: made ? 1 : null,
      source_generated: !!made,
      version: 1,
      created_at: now(),
      updated_at: now(),
      archived_at: null,
    };
    if (findKeyClash(state.templates, t)) throw mockError(409, "A template with this type, variant and language already exists.", { code: "template_exists" });
    state.templates.push(t);
    if (t.is_default) state.templates = applyDefault(state.templates, t.id);
    emit("document_template.created", "document_template", t.id, { document_type_code: t.document_type_code });
    return structuredClone(state.templates.find((x) => x.id === t.id)!);
  });
}

export function updateTemplate(id: string, body: DocumentTemplateUpdate, ifMatch?: string): DocumentTemplate {
  require("settings:manage", "change templates");
  checkLayoutShape(body.layout);
  const t = templateOf(id);
  checkIfMatch(t.version, ifMatch);
  // #333: a layout writes the source; a hand-written source (or `layout: null`) drops the layout.
  const changes: Record<string, unknown> = { ...body };
  if (body.layout != null) {
    if (body.source != null) throw layoutAndSource();
    const made = renderLayout(body.layout, t.locale);
    Object.assign(changes, { source: made.source, layout: made.layout, layout_version: 1, source_generated: true });
  } else if (body.source != null || "layout" in body) {
    Object.assign(changes, { layout: null, layout_version: null, source_generated: false });
  }
  if (changes.source != null || body.letterhead_lines !== undefined) checkSource(t.document_type_code, (changes.source as string | undefined) ?? t.source, body.letterhead_lines ?? t.letterhead_lines);
  for (const [k, v] of Object.entries(changes)) {
    if (v === null && ["name", "source", "is_default", "is_active"].includes(k)) continue;
    if (v !== undefined) (t as unknown as Record<string, unknown>)[k] = v;
  }
  t.version += 1;
  t.updated_at = now();
  if (body.is_default) state.templates = applyDefault(state.templates, t.id);
  emit("document_template.updated", "document_template", t.id, {});
  return structuredClone(state.templates.find((x) => x.id === id)!);
}

export function archiveTemplate(id: string, ifMatch?: string): void {
  require("settings:manage", "change templates");
  const t = templateOf(id);
  checkIfMatch(t.version, ifMatch);
  Object.assign(t, { archived_at: now(), is_default: false, version: t.version + 1, updated_at: now() });
  emit("document_template.archived", "document_template", t.id, {});
}

export function restoreTemplate(id: string): DocumentTemplate {
  require("settings:manage", "change templates");
  const t = state.templates.find((x) => x.id === id);
  if (!t || !t.archived_at) throw mockError(404, "Template not found.", undefined, "Not found");
  if (findKeyClash(state.templates, t, t.id)) throw mockError(409, "Another template already has this type, variant and language.", { code: "template_taken" });
  Object.assign(t, { archived_at: null, version: t.version + 1, updated_at: now() });
  emit("document_template.restored", "document_template", t.id, {});
  return structuredClone(t);
}

export const templateLayoutSchema = () => mockLayoutSchema();

export function previewTemplate(body: TemplatePreviewRequest): string {
  checkLayoutShape(body.layout);
  if (body.layout != null && body.source != null) throw layoutAndSource();
  if (body.layout == null && body.source == null) throw layoutOrSource();
  const source = body.layout != null ? renderLayout(body.layout, body.locale ?? "en").source : (body.source ?? "");
  checkSource(body.document_type_code, source, body.letterhead_lines ?? []);
  const ctx = sampleContext(body.document_type_code, SHIPMENTS[0]);
  (ctx.master as Record<string, Json>).letterhead_lines = body.letterhead_lines ?? [];
  try {
    return documentHtml(source, ctx, { draft: true });
  } catch (e) {
    // Valid Jinja the mock's small renderer cannot run (extends, macros, filters…): the real preview renders it, so
    // the mock shows a placeholder instead of an error the backend would not give.
    if (!(e instanceof TemplateError)) throw e;
    return `<!doctype html><html><body><p style="font:13px system-ui;color:#55554f;padding:32px">Preview of this template needs the live service.</p></body></html>`;
  }
}

export const getBrand = () => structuredClone(state.brand);

export function uploadBrandImage(kind: "logo" | "letterhead", file: { size: number; type?: string; name?: string }): BrandImage {
  require("settings:manage", "change the letterhead and logo");
  const mime = mimeOf(file);
  if (mime !== "image/png" && mime !== "image/jpeg") throw mockError(415, "Upload a PNG or JPEG image.", { code: "unsupported_type" });
  const limit = kind === "logo" ? 512 * 1024 : 2 * 1024 * 1024;
  if (file.size > limit) throw mockError(413, `The image is larger than ${limit / 1024} KB.`, { code: "too_large" });
  const w = kind === "logo" ? 480 : 2480;
  const h = kind === "logo" ? 160 : 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#f4f4f0"/><text x="24" y="${h / 2 + 12}" font-size="36" font-family="Helvetica" fill="#1d1d1b">Meridian Exports</text></svg>`;
  const img: BrandImage = { kind, mime_type: mime, width: w, height: h, url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` };
  state.brand = { ...state.brand, [kind]: img };
  emit("workspace.brand_changed", "workspace", "brand", { kind });
  return structuredClone(img);
}

/* ---------------- MOCK: buyer variants (TPL-03) ---------------- */

function variantOf(type: ComposeDocType, id: string): TemplateVariant {
  const v = state.variants.find((x) => x.id === id && x.document_type_code === type && !x.archived_at);
  if (!v) throw mockError(404, "Buyer variant not found.", undefined, "Not found");
  return v;
}

export const listVariants = (type: ComposeDocType) => structuredClone(state.variants.filter((v) => v.document_type_code === type && !v.archived_at).sort((a, b) => a.party_name.localeCompare(b.party_name)));

/** Same checks as the backend: wording can't carry template syntax; the language must be one compose can print. */
function checkVariantInput(type: ComposeDocType, body: { locale?: string | null; wording?: TemplateVariantUpdate["wording"] }) {
  for (const text of Object.values(body.wording ?? {})) {
    if (typeof text === "string" && (text.includes("{{") || text.includes("{%"))) throw mockError(422, "Remove {{ or {% from the wording.", { code: "variant_wording_invalid" });
  }
  if (body.locale) {
    const available = availableLanguages(state.templates, BUILTIN_TEMPLATES, type);
    if (!available.includes(body.locale.split("-")[0])) throw mockError(422, `Documents can't print in ${body.locale} yet.`, { code: "language_unavailable", available });
  }
}

export function createVariant(type: ComposeDocType, body: TemplateVariantCreate, idempotencyKey?: string): TemplateVariant {
  require("settings:manage", "change templates");
  return once(idempotencyKey, () => {
    const party = Object.values(PARTIES).find((p) => partyId(p.key) === body.party_id);
    if (!party) throw mockError(422, "Choose a customer or consignee.", { code: "variant_party_invalid", field: "party_id" });
    checkVariantInput(type, body);
    if (variantFor(state.variants, type, body.party_id)) throw mockError(409, `${party.name} already has a variant for this document.`, { code: "variant_exists" });
    if (body.template_id) {
      const t = templateOf(body.template_id);
      if (t.document_type_code !== type) throw mockError(422, "Choose a template for the same document type.", { code: "variant_template_mismatch", field: "template_id" });
    }
    const v: TemplateVariant = {
      id: newId("variant"),
      document_type_code: type,
      party_id: body.party_id,
      party_name: party.name,
      party_country: party.country,
      locale: body.locale ?? party.language,
      template_id: body.template_id ?? null,
      options: { show_hs_codes: true, show_net_weight: true, show_origin_per_line: false, show_unit_prices: type !== "PL", show_buyer_po: true, amount_in_words: type === "CI" || type === "PI", ...(body.options ?? {}) },
      wording: fullWording(body.wording ?? {}),
      notes: body.notes ?? null,
      version: 1,
      created_at: now(),
      updated_at: now(),
      archived_at: null,
    };
    state.variants.push(v);
    emit("document_template.variant_created", "party", v.party_id, { variant_id: v.id, document_type_code: type });
    return structuredClone(v);
  });
}

export function updateVariant(type: ComposeDocType, id: string, body: TemplateVariantUpdate, ifMatch?: string): TemplateVariant {
  require("settings:manage", "change templates");
  const v = variantOf(type, id);
  checkIfMatch(v.version, ifMatch);
  checkVariantInput(type, body);
  if (body.template_id) {
    const t = templateOf(body.template_id);
    if (t.document_type_code !== type) throw mockError(422, "Choose a template for the same document type.", { code: "variant_template_mismatch", field: "template_id" });
  }
  // null puts the language back to the buyer's own.
  if (body.locale !== undefined) v.locale = body.locale ?? Object.values(PARTIES).find((p) => partyId(p.key) === v.party_id)?.language ?? "en";
  if (body.template_id !== undefined) v.template_id = body.template_id;
  if (body.options) v.options = { ...v.options, ...body.options };
  // Only slots that are sent change; null clears one.
  if (body.wording) v.wording = fullWording({ ...v.wording, ...Object.fromEntries(Object.entries(body.wording).filter(([, x]) => x !== undefined)) });
  if (body.notes !== undefined) v.notes = body.notes;
  v.version += 1;
  v.updated_at = now();
  emit("document_template.variant_updated", "party", v.party_id, { variant_id: v.id });
  return structuredClone(v);
}

export function archiveVariant(type: ComposeDocType, id: string, ifMatch?: string): void {
  require("settings:manage", "change templates");
  const v = variantOf(type, id);
  checkIfMatch(v.version, ifMatch);
  Object.assign(v, { archived_at: now(), version: v.version + 1, updated_at: now() });
  emit("document_template.variant_archived", "party", v.party_id, { variant_id: v.id });
}

/* ---------------- MOCK: document sets (DOC-10) ---------------- */

function setOf(id: string): DocumentSet {
  const s = state.sets.find((x) => x.id === id);
  if (!s) throw mockError(404, "Document set not found.", undefined, "Not found");
  return s;
}

function itemsFrom(inputs: DocumentSetCreate["items"], shipmentId: string): DocumentSetItem[] {
  const problems = validateItems(inputs, state.docs, shipmentId);
  if (problems.empty) throw mockError(422, "Add at least one document.", { field: "items" });
  if (problems.items.length) {
    throw mockError(422, "Some documents can't go in this set.", { code: "invalid_items", items: problems.items }, "Validation failed");
  }
  return renumber(
    inputs.map((it, i) => {
      const d = state.docs.find((x) => x.id === it.document_id)!;
      return { document_id: d.id, document_type_code: d.document_type_code, doc_number: d.doc_number, position: i + 1, originals: it.originals ?? 1, copies: it.copies ?? 0, page_count: d.page_count, final: !!d.locked_at, changed_fields: [], out_of_date: false };
    }),
  );
}

export function listSets(shipmentId: string | null, cursor?: string | null, limit?: number) {
  const rows = state.sets.filter((s) => !s.archived_at && (!shipmentId || s.shipment_id === shipmentId)).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  return page(rows.map(refreshSet), cursor, limit);
}

/** Item finality follows the documents (a document finalised after the set was saved counts as final). */
function refreshSet(s: DocumentSet): DocumentSet {
  // set reissue start: the flags come from itemFlags
  s.items = s.items.map((i) => ({ ...i, final: !!state.docs.find((d) => d.id === i.document_id)?.locked_at, ...itemFlags(i) }));
  // set reissue end
  return s;
}

// set reissue start
/**
 * Item flags, derived the backend way (repositories/document_set.py `staleness_flags`, BE #1045): on every read an item is
 * out of date only when its generated document is issued, current and itself out of date, and `changed_fields` is the
 * document's list then and [] otherwise. Uploaded documents (no generated row) are never out of date.
 */
function itemFlags(i: DocumentSetItem): { out_of_date: boolean; changed_fields: string[] } {
  const row = genOfDoc(i.document_id);
  const doc = state.docs.find((d) => d.id === i.document_id);
  const out = !!row && row.gen.status === "issued" && !!row.gen.out_of_date && !!doc?.is_current;
  return { out_of_date: out, changed_fields: out ? [...row!.gen.changed_fields] : [] };
}

/** What this mock knows for the send-time out-of-date rule (#551): its generated rows, current flags and merged set files. */
export const documentsStaleSource: StaleSource = {
  fact(id) {
    const row = genOfDoc(id);
    if (!row) return undefined;
    return { status: row.gen.status, out_of_date: !!row.gen.out_of_date, is_current: !!state.docs.find((d) => d.id === id)?.is_current };
  },
  setItems(id) {
    return state.sets.filter((s) => s.merged_document_id === id).flatMap((s) => s.items.map((i) => i.document_id));
  },
};

/**
 * `reissue_document_set`. Order here: set not found (404), If-Match missing (428) or stale (412), a set that can't change
 * (409), nothing out of date (409 `nothing_out_of_date`), then each out-of-date item (its error names `document_id`).
 * (The backend parses If-Match before the lookup, and has no awaiting_approval guard; the mock follows its own
 * `updateSet` here.) All or nothing: every item is checked before any is redrafted. `unchanged` is [] (the backend
 * lists out-of-date items whose redraft came out identical; the mock always produces a new version).
 */
export function reissueSet(id: string, ifMatch: string | undefined, idempotencyKey?: string): DocumentSetReissue {
  require("documents:write", "reissue document sets");
  return once(idempotencyKey, () => {
    const s = refreshSet(setOf(id));
    checkIfMatch(s.version, ifMatch);
    if (s.archived_at) throw mockError(409, "This set is archived.", { code: "set_archived" });
    if (s.status === "awaiting_approval") throw mockError(409, "This set has been sent for approval. Make a new set to change it.", { code: "set_sent" });
    const due = s.items.filter((i) => i.out_of_date);
    if (!due.length) throw mockError(409, "Nothing in this set is out of date.", { code: "nothing_out_of_date" });
    for (const it of due) {
      if (REISSUE_NOT_SUPPORTED.has(it.document_type_code)) throw mockError(422, "This document type can't be reissued.", { code: "reissue_not_supported", document_id: it.document_id }, "Validation failed");
    }
    const reissued: DocumentSetReissue["reissued"] = [];
    const next = new Map<string, DocumentSetItem>();
    for (const it of due) {
      const old = genOfDoc(it.document_id)!;
      const res = reissueGenerated(old.gen.id, {}, etagFor(old.gen.version));
      const doc = docOf(res.generated_document.document_id);
      reissued.push({ previous_document_id: it.document_id, document_id: doc.id, generated_document_id: res.generated_document.id });
      next.set(it.document_id, { ...it, document_id: doc.id, doc_number: doc.doc_number, page_count: doc.page_count, final: false, out_of_date: false, changed_fields: [] });
    }
    s.items = s.items.map((i) => next.get(i.document_id) ?? i);
    Object.assign(s, { status: "draft", merged_document_id: null, version: s.version + 1, updated_at: now() });
    emit("document_set.reissued", "shipment", s.shipment_id, { document_set_id: s.id });
    return { document_set: structuredClone(refreshSet(s)), reissued, unchanged: [] };
  });
}
// set reissue end

export const getSet = (id: string) => structuredClone(refreshSet(setOf(id)));

export function createSet(body: DocumentSetCreate, idempotencyKey?: string): DocumentSet {
  require("documents:write", "make document sets");
  return once(idempotencyKey, () => {
    const spec = shipmentSpec(body.shipment_id);
    if (!spec) throw mockError(422, "Choose the shipment.", { field: "shipment_id" });
    if (!body.name?.trim()) throw mockError(422, "Give the set a name.", { field: "name" });
    const s: DocumentSet = {
      id: newId("set"),
      name: body.name.trim(),
      shipment_id: spec.id,
      shipment_ref: spec.ref,
      purpose: body.purpose,
      lc_id: body.lc_id ?? (spec.lc ? uid(`lc:${spec.lc.number}`) : null),
      recipient_party_id: body.recipient_party_id ?? null,
      recipient_name: Object.values(PARTIES).find((p) => partyId(p.key) === body.recipient_party_id)?.name ?? null,
      items: itemsFrom(body.items, spec.id),
      status: "draft",
      merged_document_id: null,
      merged_at: null,
      approval_id: null,
      note: body.note ?? null,
      version: 1,
      created_at: now(),
      updated_at: now(),
      archived_at: null,
    };
    state.sets.push(s);
    emit("document_set.created", "shipment", s.shipment_id, { document_set_id: s.id });
    return structuredClone(refreshSet(s));
  });
}

export function updateSet(id: string, body: DocumentSetUpdate, ifMatch?: string): DocumentSet {
  require("documents:write", "change document sets");
  const s = setOf(id);
  if (s.archived_at) throw mockError(409, "This set is archived. Restore it to change it.", { code: "set_archived" });
  checkIfMatch(s.version, ifMatch);
  if (s.status === "awaiting_approval") throw mockError(409, "This set has been sent for approval. Make a new set to change it.", { code: "set_sent" });
  // What the merged file shows: the name, purpose, LC and items. Changing any of them means merging again.
  let coverChanged = false;
  if (body.items) {
    s.items = itemsFrom(body.items, s.shipment_id);
    coverChanged = true;
  }
  if (body.name !== undefined && body.name.trim() && body.name.trim() !== s.name) coverChanged = true;
  if (body.purpose !== undefined && body.purpose !== s.purpose) coverChanged = true;
  if (body.lc_id !== undefined && body.lc_id !== s.lc_id) coverChanged = true;
  // `merged_at` keeps the last merge.
  if (coverChanged && (s.status === "merged" || s.status === "sent")) Object.assign(s, { status: "draft", merged_document_id: null });
  if (body.name !== undefined) s.name = body.name.trim() || s.name;
  if (body.purpose !== undefined) s.purpose = body.purpose;
  if (body.lc_id !== undefined) s.lc_id = body.lc_id;
  if (body.recipient_party_id !== undefined) {
    s.recipient_party_id = body.recipient_party_id;
    s.recipient_name = Object.values(PARTIES).find((p) => partyId(p.key) === body.recipient_party_id)?.name ?? s.recipient_name;
  }
  if (body.note !== undefined) s.note = body.note;
  s.version += 1;
  s.updated_at = now();
  emit("document_set.updated", "shipment", s.shipment_id, { document_set_id: s.id });
  return structuredClone(refreshSet(s));
}

export function mergeSet(id: string, ifMatch?: string): DocumentSet {
  require("documents:write", "merge document sets");
  const s = refreshSet(setOf(id));
  if (ifMatch) checkIfMatch(s.version, ifMatch);
  if (s.archived_at) throw mockError(409, "This set is archived.", { code: "set_archived" });
  if (s.status === "awaiting_approval") throw mockError(409, "This set has been sent for approval.", { code: "set_sent" });
  const pending = s.purpose === "bank_presentation" ? notFinal(s.items) : [];
  if (pending.length) {
    const names = pending.map((pid) => {
      const d = state.docs.find((x) => x.id === pid)!;
      return `${typeName(d.document_type_code)} ${d.doc_number ?? ""}`.trim();
    });
    throw mockError(409, `Finalise these documents first: ${names.join("; ")}.`, { code: "documents_not_final", document_ids: pending });
  }
  const spec = shipmentSpec(s.shipment_id)!;
  const mergedId = newId("document");
  const at = now();
  state.docs.push({
    signed: false,
    id: mergedId,
    lineage_id: mergedId,
    document_type_code: "OTHER",
    source: "generated",
    status: "issued",
    original_filename: `${spec.ref}_${s.name.replace(/[^\w]+/g, "_")}.pdf`,
    mime_type: "application/pdf",
    size_bytes: 180_000 * s.items.length,
    sha256: sha(mergedId),
    created_at: at,
    created_by: actor(),
    updated_at: at,
    received_at: null,
    received_via_message_id: null,
    shipment_id: spec.id,
    sales_order_id: spec.sales_order_id,
    purchase_order_id: null,
    quotation_id: null,
    doc_number: `${spec.ref}/SET`,
    issued_on: at.slice(0, 10),
    issuer_name: spec.seller.name,
    issuer_party_id: null,
    has_text_layer: true,
    page_count: s.items.reduce((n, i) => n + (i.page_count ?? 1), 0),
    render_status: "ready",
    rendered_at: at,
    render_error: null,
    is_current: true,
    version: 1,
    supersedes_id: null,
    revision_reason: null,
    locked_at: at,
    locked_by: actor(),
    archived_at: null,
    row_version: 1,
  });
  Object.assign(s, { status: "merged", merged_document_id: mergedId, merged_at: at, version: s.version + 1, updated_at: at });
  emit("document_set.merged", "shipment", s.shipment_id, { document_set_id: s.id, document_id: mergedId });
  return structuredClone(s);
}

export function sendSet(id: string, body: DocumentSetSend, idempotencyKey?: string): DocumentSetSendResult {
  require("documents:write", "send document sets");
  return once(idempotencyKey, () => {
    const s = setOf(id);
    if (body.channel === "portal") throw mockError(422, "Document sets can't be sent through portal yet.", { code: "channel_unavailable", field: "channel" }, "Validation failed");
    if (s.status !== "merged" && s.status !== "sent") throw mockError(409, "Merge the set into one PDF before sending it.", { code: "not_merged" });
    if (!body.recipient_party_id) throw mockError(422, "Choose who receives the documents.", { field: "recipient_party_id" });
    const contacts = mockContacts(body.recipient_party_id);
    const newcomers = body.recipient_contact_ids.map((cid) => contacts.find((c) => c.id === cid)).filter((c): c is NonNullable<typeof c> => !!c && c.id === contacts[1]?.id && !state.contacted.has(c.id));
    if (newcomers.length && !body.confirm_first_contact) {
      throw mockError(409, `This is the first message to ${newcomers.map((c) => c.name).join(", ")}. Confirm that you want to write to them.`, { code: "first_contact_unconfirmed", contacts: newcomers.map((c) => ({ id: c.id, name: c.name })) });
    }
    for (const cid of body.recipient_contact_ids) state.contacted.add(cid);
    const staleIds = outOfDateDocumentIds(s.merged_document_id ? [s.merged_document_id] : [], documentsStaleSource);
    const a = approval({
      action: "send_document",
      label: "Send documents",
      summary: `Send ${s.name} (${s.items.length} documents)`,
      subject_type: "shipment",
      subject_id: s.shipment_id,
      party_id: body.recipient_party_id,
      party_name: s.recipient_name,
      contacts: body.recipient_contact_ids,
      payload: { document_set_id: s.id, document_id: s.merged_document_id, channel: body.channel ?? "email", note: body.note ?? null, out_of_date_document_ids: staleIds },
      reasoning: "You asked to send this set. Nothing leaves until you approve.",
      first_contact: !Object.values(PARTIES).some((p) => partyId(p.key) === body.recipient_party_id),
    });
    // Kept as the existing mock tests read it (the backend answers `sent`: a person's send is the approval).
    Object.assign(s, { status: "awaiting_approval", approval_id: a.id, recipient_party_id: body.recipient_party_id, version: s.version + 1, updated_at: now() });
    emit("document_set.sent_for_approval", "shipment", s.shipment_id, { document_set_id: s.id, approval_id: a.id });
    const at = now();
    const message: DocumentSetSendResult = {
      id: newId("message"),
      subject_type: "shipment",
      subject_id: s.shipment_id,
      channel: body.channel === "whatsapp" ? "whatsapp" : "email",
      party_id: body.recipient_party_id,
      party_name: s.recipient_name,
      contacts: body.recipient_contact_ids.map((cid) => ({ id: cid, name: contacts.find((c) => c.id === cid)?.name ?? null })),
      subject: s.name,
      body: body.note ?? "",
      attachments: s.merged_document_id ? [{ document_id: s.merged_document_id, document_type_code: "OTHER", filename: null, out_of_date: staleIds.includes(s.merged_document_id) }] : [],
      template_id: null,
      whatsapp_template_name: null,
      thread_id: null,
      // As the backend answers: queued, with a short window to undo.
      status: "queued",
      status_label: "Queued",
      send_at: null,
      undo_until: new Date(Date.parse(at) + 30_000).toISOString(),
      sent_at: null,
      error: null,
      approval_id: a.id,
      outbox_item_id: newId("outbox"),
      sent_by: actor(),
      created_at: at,
    };
    // The approval outcome rides along (`route`, `approval`) for the tests that read the mock's approval.
    return { ...proposal(a), ...message };
  });
}

export function archiveSet(id: string, ifMatch?: string): void {
  require("documents:write", "archive document sets");
  const s = setOf(id);
  checkIfMatch(s.version, ifMatch);
  const travelling = state.dispatches.filter((d) => d.document_set_id === id && d.status === "sent" && !d.archived_at);
  if (travelling.length) {
    throw mockError(409, "A courier is carrying this set's originals.", { code: "has_dependents", dependents: [{ subject_type: "courier_dispatch", label: "Courier in transit", count: travelling.length, refs: travelling.map((d) => d.awb) }] });
  }
  if (s.status === "awaiting_approval") throw mockError(409, "This set is waiting for approval. Reject it there first.", { code: "awaiting_approval" });
  Object.assign(s, { archived_at: now(), version: s.version + 1, updated_at: now() });
  emit("document_set.archived", "shipment", s.shipment_id, { document_set_id: s.id });
}

/* ---------------- MOCK: courier dispatches (DOC-11) ---------------- */

function dispatchOf(id: string): CourierDispatch {
  const d = state.dispatches.find((x) => x.id === id);
  if (!d) throw mockError(404, "Courier dispatch not found.", undefined, "Not found");
  return d;
}

function awbError(courier: CourierDispatch["courier"], awb: string): void {
  const p = validateAwb(courier, awb);
  if (p) throw mockError(422, p === "check_digit" ? "This tracking number's check digit is wrong. Check it against the waybill." : p === "required" ? "Enter the tracking number." : "This isn't a tracking number for that courier.", { code: `awb_${p}` }, "Validation failed");
}

export function listDispatches(shipmentId: string | null, cursor?: string | null, limit?: number) {
  const rows = state.dispatches.filter((d) => !d.archived_at && (!shipmentId || d.shipment_id === shipmentId)).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return page(rows, cursor, limit);
}

export const getDispatch = (id: string) => structuredClone(dispatchOf(id));

export function createDispatch(body: CourierDispatchCreate, idempotencyKey?: string): CourierDispatch {
  require("documents:write", "record courier dispatches");
  return once(idempotencyKey, () => {
    const spec = shipmentSpec(body.shipment_id);
    if (!spec) throw mockError(422, "Choose the shipment.", { field: "shipment_id" });
    awbError(body.courier, body.awb);
    if (body.courier === "other" && !body.courier_name?.trim()) throw mockError(422, "Give the courier's name.", { code: "courier_name_required", field: "courier_name" }, "Validation failed");
    if (!body.recipient_name?.trim()) throw mockError(422, "Who receives the documents?", { field: "recipient_name" });
    if (body.document_set_id) setOf(body.document_set_id);
    const awb = body.awb.replace(/[\s-]/g, "").toUpperCase();
    const d: CourierDispatch = {
      id: newId("dispatch"),
      shipment_id: spec.id,
      shipment_ref: spec.ref,
      document_set_id: body.document_set_id ?? null,
      courier: body.courier,
      courier_name: body.courier_name ?? null,
      awb,
      recipient_party_id: body.recipient_party_id ?? null,
      recipient_name: body.recipient_name.trim(),
      recipient_country: body.recipient_country,
      contents: body.contents.map((c) => ({ document_id: c.document_id ?? null, label: c.label, originals: c.originals ?? 1, copies: c.copies ?? 0 })),
      status: "prepared",
      sent_at: null,
      delivered_at: null,
      tracking_url: trackingUrl(body.courier, awb),
      note: body.note ?? null,
      version: 1,
      created_at: now(),
      updated_at: now(),
      archived_at: null,
    };
    state.dispatches.push(d);
    emit("courier_dispatch.created", "shipment", d.shipment_id, { dispatch_id: d.id });
    return structuredClone(d);
  });
}

export function updateDispatch(id: string, body: CourierDispatchUpdate, ifMatch?: string): CourierDispatch {
  require("documents:write", "change courier dispatches");
  const d = dispatchOf(id);
  if (d.archived_at) throw mockError(409, "This dispatch is archived.", { code: "dispatch_archived" });
  checkIfMatch(d.version, ifMatch);
  if (body.status && body.status !== d.status) {
    const sent_at = body.sent_at ?? (body.status === "sent" ? now() : undefined);
    const p = dispatchMoveProblem(d, body.status, { sent_at, delivered_at: body.delivered_at });
    if (p === "illegal_move") throw mockError(409, `A dispatch that is ${d.status} can't become ${body.status}.`, { code: p, current: d.status, target: body.status });
    if (p) throw mockError(422, "Those dates don't fit: sent before delivered, neither in the future.", { code: "dispatch_dates_invalid" }, "Validation failed");
    if (body.status === "sent") d.sent_at = sent_at!;
    if (body.status === "delivered") d.delivered_at = body.delivered_at ?? now();
    d.status = body.status;
  }
  const courier = body.courier ?? d.courier;
  if (body.awb !== undefined || body.courier !== undefined) {
    if (d.status !== "prepared") throw mockError(409, "The tracking number can't change once the documents are on their way.", { code: "dispatch_sent" });
    awbError(courier, body.awb ?? d.awb);
    d.courier = courier;
    d.awb = (body.awb ?? d.awb).replace(/[\s-]/g, "").toUpperCase();
    d.tracking_url = trackingUrl(courier, d.awb);
  }
  for (const k of ["courier_name", "recipient_party_id", "recipient_name", "recipient_country", "contents", "note", "document_set_id"] as const) if (body[k] !== undefined) (d as unknown as Record<string, unknown>)[k] = body[k];
  d.version += 1;
  d.updated_at = now();
  emit("courier_dispatch.updated", "shipment", d.shipment_id, { dispatch_id: d.id, status: d.status });
  return structuredClone(d);
}

export function archiveDispatch(id: string, ifMatch?: string): void {
  require("documents:write", "archive courier dispatches");
  const d = dispatchOf(id);
  checkIfMatch(d.version, ifMatch);
  if (!canArchiveDispatch(d)) throw mockError(409, "The documents are on their way. Mark the dispatch delivered or returned first.", { code: "in_transit" });
  Object.assign(d, { archived_at: now(), version: d.version + 1, updated_at: now() });
  emit("courier_dispatch.archived", "shipment", d.shipment_id, { dispatch_id: d.id });
}

/* ---------------- test helpers ---------------- */

/** Ids of the starting demo's records, so tests and the e2e spec can address them. */
export const MOCK_IDS = {
  shipment: (ref: string) => shipmentSpec(ref)!.id,
  document: (key: string) => documentId(key),
  generatedOf: (docId: string) => genOfDoc(docId)?.gen.id ?? null,
  template: (key: string) => uid(`template:${key}`),
  party: (key: string) => partyId(key),
  set: (key: string) => uid(`set:${key}`),
  dispatch: (key: string) => uid(`dispatch:${key}`),
  variant: (key: string) => uid(`variant:${key}`),
};

export function mockEtagOfData(docId: string): string {
  const row = genOfDoc(docId);
  return etagFor(row ? genVersion(row) : 1);
}

export { iso };

state = fresh();
