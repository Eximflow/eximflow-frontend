/**
 * The demo's starting state: documents received and generated for eight shipments, their fields with evidence,
 * readings, templates, buyer variants, thresholds, document sets and courier dispatches. Built fresh on every reset,
 * with times relative to now.
 */
import { etagFor } from "@/lib/api/core/etag";
import { dhlValid } from "../logic/courier";
import { addBlock, defaultLayout, toWire, updateBlock, type Layout } from "../logic/layout";
import { normaliseLayout } from "./layout";
import { generateSource } from "../logic/layout-source";
import { apply as applyOverrides } from "../logic/overrides";
import type {
  ComposeDocType,
  CourierDispatch,
  DocumentField,
  DocumentRead,
  DocumentSet,
  DocumentStatus,
  DocumentTemplate,
  ExtractionRun,
  ExtractionStatus,
  FieldStatus,
  GeneratedDocument,
  GeneratedStatus,
  Json,
  OverrideLog,
  TemplateVariant,
  Threshold,
} from "../types";
import { builtinSource, composeContext, LETTERHEAD } from "./compose";
import { documentId, generatedId, partyId, templateId, uid, USERS } from "./ids";
import { fieldMeta, PARTIES, PURCHASE_ORDERS, QUOTATIONS, receivedBaseValues, SHIPMENTS, shipmentSpec, type ShipmentSpec, typeName } from "./world";
import { fedexCheckDigit, upsCheckDigit } from "../logic/courier";
import { slotBox } from "./pages";

export const DAY_MS = 86_400_000;
export const iso = (now: number, days: number, hours = 0) => new Date(now + days * DAY_MS + hours * 3_600_000).toISOString();
export const sha = (seed: string) => (uid(`sha:${seed}`) + uid(`sha2:${seed}`)).replace(/-/g, "").slice(0, 64);

/* ---------------- rows the state keeps ---------------- */

export interface GenRow {
  gen: GeneratedDocument;
  base: Record<string, Json>;
  overrides: Record<string, Json>;
  data: Record<string, Json>;
  history: OverrideLog[];
  source: string;
}

export interface ExtractionRow {
  run: ExtractionRun;
  /** When a queued/running reading finishes (ms since epoch); null when done. */
  finish_at: number | null;
}

export interface FieldRow extends DocumentField {
  document_id: string;
}

export interface RequirementEdits {
  manual: { document_type_code: string; name: string; level: "mandatory" | "conditional"; needed_by_stage: "planning" | "booking" | "docs" | "customs" | "at_sea" | "arrived" | "payment"; provider: string; added_at: string }[];
  edits: Record<string, { owner_user_id?: string | null; due_at?: string | null; note?: string | null; name?: string | null; level?: "mandatory" | "conditional" | null; needed_by_stage?: string | null; provider?: string | null }>;
  waived: Record<string, { at: string; by: string; reason: string }>;
  computed_at: string;
}

/* ---------------- received documents ---------------- */

interface RecvSpec {
  key: string;
  ship: string;
  type: string;
  filename: string;
  issuer: string;
  status: DocumentStatus;
  days: number;
  pages?: number;
  twists?: Record<string, string | null>;
  low?: Record<string, number>;
  confirmed?: string[];
  corrected?: Record<string, string>;
  locked?: boolean;
  extraction?: ExtractionStatus;
  version?: number;
  supersedes?: string;
  current?: boolean;
  via?: "email" | "whatsapp" | "upload";
  reason?: string;
}

const RECEIVED: RecvSpec[] = [
  { key: "0409-bkg", ship: "EXP-0409", type: "BKG", filename: "MAEU_Booking_Confirmation_244870193.pdf", issuer: "Maersk", status: "approved", days: -9, confirmed: ["transport.vessel", "transport.voyage"], via: "email" },
  {
    key: "0409-bl-draft-v1",
    ship: "EXP-0409",
    type: "BL_DRAFT",
    filename: "BL_draft_MAEU244870193_v1.pdf",
    issuer: "Maersk",
    status: "rejected",
    days: -3,
    pages: 2,
    twists: { "transport.vessel": "MAERSK EMDEN", "consignee.text": "Rhein Chemie Handel GmbH\nAm Sandtorkai 41, 20457 Hamburg" },
    current: false,
    reason: undefined,
    via: "email",
  },
  {
    key: "0409-bl-draft",
    ship: "EXP-0409",
    type: "BL_DRAFT",
    filename: "BL_draft_MAEU244870193_v2.pdf",
    issuer: "Maersk",
    status: "in_review",
    days: -1,
    pages: 2,
    version: 2,
    supersedes: "0409-bl-draft-v1",
    twists: { "consignee.text": "Rhein Chemie Handel GmbH\nAm Sandtorkai 41, 20457 Hamburg, Germany", "goods.hs_code": "3206.19", "notify.text": "Rhein Chemie Handel GmbH, Hamburg" },
    low: { "consignee.text": 0.74, "goods.hs_code": 0.81, "container.seals": 0.62, "notify.text": 0.88 },
    extraction: "needs_review",
    reason: "Carrier corrected the vessel name",
    via: "email",
  },
  { key: "0409-coa", ship: "EXP-0409", type: "COA", filename: "COA_R902_batch_2611.pdf", issuer: "Meridian QC laboratory", status: "approved", days: -4, confirmed: ["goods.description"], via: "upload" },
  { key: "0415-bl", ship: "EXP-0415", type: "BL", filename: "CMDUMUN2611804_OBL.pdf", issuer: "CMA CGM", status: "approved", days: -10, locked: true, pages: 2, confirmed: ["consignee.text", "container.numbers"], via: "email" },
  { key: "0415-coo", ship: "EXP-0415", type: "COO", filename: "COO_ICC_Mumbai_EXP0415.pdf", issuer: "Indian Chamber of Commerce, Mumbai", status: "in_review", days: -2, low: { "goods.hs_code": 0.79 }, extraction: "needs_review", via: "whatsapp" },
  { key: "0418-bkg", ship: "EXP-0418", type: "BKG", filename: "HLCU_booking_2614S.pdf", issuer: "Hapag-Lloyd", status: "draft", days: 0, extraction: "running", via: "email" },
  { key: "0421-bl", ship: "EXP-0421", type: "BL", filename: "MEDUCH118842.pdf", issuer: "MSC", status: "approved", days: -5, locked: true, pages: 2, via: "email" },
  { key: "0421-phyto", ship: "EXP-0421", type: "PHYTO", filename: "Phyto_PPQS_Chennai_2611.pdf", issuer: "Plant Protection, Quarantine & Storage, Chennai", status: "in_review", days: -4, low: { "goods.description": 0.83 }, extraction: "needs_review", via: "upload" },
  { key: "0421-insp", ship: "EXP-0421", type: "INSP", filename: "PVoC_CoC_Intertek_KE.pdf", issuer: "Intertek (PVoC Kenya)", status: "discrepancy", days: -7, twists: { "goods.packages_count": "478" }, corrected: { "invoice.number": "INV/0421/26" }, via: "email" },
  { key: "0402-bl", ship: "EXP-0402", type: "BL", filename: "ONEYBOMF81273400_OBL.pdf", issuer: "ONE", status: "approved", days: -29, locked: true, pages: 2, via: "email" },
  { key: "0402-coo", ship: "EXP-0402", type: "COO", filename: "COO_EXP0402.pdf", issuer: "Indian Chamber of Commerce, Mumbai", status: "approved", days: -27, locked: true, via: "upload" },
  { key: "0425-awb", ship: "EXP-0425", type: "AWB", filename: "AWB_020-48213375.pdf", issuer: "Lufthansa Cargo", status: "in_review", days: 0, twists: { "shipper.name": "Meridian Exports Pvt. Ltd." }, extraction: "succeeded", via: "email" },
  { key: "0415-sb", ship: "EXP-0415", type: "EXPORT_DECL", filename: "SB_4471920_INMUN1.pdf", issuer: "Indian Customs (ICEGATE)", status: "accepted", days: -13, locked: true, via: "upload" },
  { key: "0402-sb", ship: "EXP-0402", type: "EXPORT_DECL", filename: "SB_4318277_INNSA1.pdf", issuer: "Indian Customs (ICEGATE)", status: "accepted", days: -31, locked: true, via: "upload" },
  { key: "0421-sb", ship: "EXP-0421", type: "EXPORT_DECL", filename: "SB_4502233_INMAA1.pdf", issuer: "Indian Customs (ICEGATE)", status: "accepted", days: -7, locked: true, via: "upload" },
  { key: "0107-ci", ship: "IMP-0107", type: "CI", filename: "KRC-INV-26-0388.pdf", issuer: "Kansai Resin Co., Ltd.", status: "in_review", days: -8, low: { "goods.hs_code": 0.77, "invoice.amount": 0.86 }, extraction: "needs_review", via: "email" },
  { key: "0107-pl", ship: "IMP-0107", type: "PL", filename: "KRC-PL-26-0388.pdf", issuer: "Kansai Resin Co., Ltd.", status: "approved", days: -8, via: "email" },
  { key: "0107-bl", ship: "IMP-0107", type: "BL", filename: "ONEYOSAF20581900.pdf", issuer: "ONE", status: "approved", days: -7, pages: 2, twists: { "notify.text": "Meridian Exports Pvt Ltd, Goregaon (E), Mumbai" }, via: "email" },
];

/* ---------------- generated documents ---------------- */

interface GenSpec {
  key: string;
  ship: string;
  type: ComposeDocType;
  status: GeneratedStatus;
  days: number;
  number: string;
  overrides?: Record<string, Json>;
  template?: string;
  locale?: string;
  version?: number;
  supersedes?: string;
  current?: boolean;
  reason?: string;
  subject?: "quotation" | "purchase_order";
  // #229 out-of-date: the source data changed after issue (paths as the API sends them)
  stale?: string[];
}

const GENERATED: GenSpec[] = [
  { key: "0409-pi", ship: "EXP-0409", type: "PI", status: "issued", days: -40, number: "PI/2026/0141" },
  { key: "0409-ci", ship: "EXP-0409", type: "CI", status: "blocked", days: -1, number: "INV/0409/26", template: "ci-en", overrides: { "master.consignee_lines": ["Rhein Chemie Handel GmbH", "Am Sandtorkai 41, 20457 Hamburg, Germany"] } },
  { key: "0409-pl", ship: "EXP-0409", type: "PL", status: "issued", days: -2, number: "PL/0409/26", template: "pl-en", stale: ["master.lines.1.quantity", "master.lines"] },
  { key: "0409-si", ship: "EXP-0409", type: "SI", status: "issued", days: -4, number: "SI/0409/26" },
  { key: "0409-vgm", ship: "EXP-0409", type: "VGM", status: "issued", days: -4, number: "VGM/0409/26" },
  { key: "0409-ins", ship: "EXP-0409", type: "INS", status: "proposed", days: -1, number: "INS/0409/26" },
  { key: "0415-ci", ship: "EXP-0415", type: "CI", status: "issued", days: -13, number: "INV/0415/26", template: "ci-en", stale: ["master.consignee_lines.0", "master.lines.0.quantity", "master.payment_terms"] },
  { key: "0415-pl", ship: "EXP-0415", type: "PL", status: "issued", days: -13, number: "PL/0415/26", template: "pl-en", stale: ["master.notify_lines.0", "master.lines.1.quantity"] },
  { key: "0415-si", ship: "EXP-0415", type: "SI", status: "issued", days: -15, number: "SI/0415/26" },
  { key: "0415-vgm", ship: "EXP-0415", type: "VGM", status: "issued", days: -14, number: "VGM/0415/26" },
  { key: "0421-si", ship: "EXP-0421", type: "SI", status: "issued", days: -9, number: "SI/0421/26" },
  { key: "0421-vgm", ship: "EXP-0421", type: "VGM", status: "issued", days: -8, number: "VGM/0421/26" },
  { key: "0402-si", ship: "EXP-0402", type: "SI", status: "issued", days: -33, number: "SI/0402/26" },
  { key: "0402-vgm", ship: "EXP-0402", type: "VGM", status: "issued", days: -32, number: "VGM/0402/26" },
  { key: "0415-quo", ship: "EXP-0415", type: "QUOTATION", status: "issued", days: -55, number: "QUO-2026-0188-R2", subject: "quotation" },
  { key: "0418-ci", ship: "EXP-0418", type: "CI", status: "proposed", days: -1, number: "INV/0418/26", template: "ci-pt", locale: "pt" },
  { key: "0418-pl", ship: "EXP-0418", type: "PL", status: "proposed", days: -1, number: "PL/0418/26", template: "pl-en" },
  { key: "0421-ci-v1", ship: "EXP-0421", type: "CI", status: "superseded", days: -8, number: "INV/0421/26", template: "ci-en", current: false },
  {
    key: "0421-ci",
    ship: "EXP-0421",
    type: "CI",
    status: "issued",
    days: -6,
    number: "INV/0421/26",
    template: "ci-en",
    version: 2,
    supersedes: "0421-ci-v1",
    reason: "Buyer asked for their PO number with the amendment suffix on the invoice",
    overrides: { "master.customer_po_number": "SAS/PO/2026/118-A" },
  },
  { key: "0421-pl", ship: "EXP-0421", type: "PL", status: "issued", days: -8, number: "PL/0421/26", template: "pl-en", stale: ["master.notify_lines.0"] },
  { key: "0421-ins", ship: "EXP-0421", type: "INS", status: "issued", days: -7, number: "INS/0421/26" },
  { key: "0402-ci", ship: "EXP-0402", type: "CI", status: "issued", days: -31, number: "INV/0402/26", template: "ci-en", stale: ["master.pol_name"] },
  { key: "0402-pl", ship: "EXP-0402", type: "PL", status: "issued", days: -31, number: "PL/0402/26", template: "pl-en" },
  { key: "0402-draft", ship: "EXP-0402", type: "DRAFT", status: "issued", days: -28, number: "BOE/0402/26" },
  { key: "0402-cover", ship: "EXP-0402", type: "LC_COVER", status: "issued", days: -28, number: "CVR/0402/26" },
  { key: "0425-ci", ship: "EXP-0425", type: "CI", status: "issued", days: -1, number: "INV/0425/26", template: "ci-en", stale: ["master.customer_po_number"] },
  { key: "0425-pl", ship: "EXP-0425", type: "PL", status: "proposed", days: 0, number: "PL/0425/26", template: "pl-en" },
  { key: "0430-ci", ship: "EXP-0430", type: "CI", status: "proposed", days: 0, number: "INV/0430/26", template: "ci-es", locale: "es" },
  { key: "0430-pl", ship: "EXP-0430", type: "PL", status: "proposed", days: 0, number: "PL/0430/26", template: "pl-en" },
  { key: "po-0081", ship: "EXP-0409", type: "SUPPLIER_PO", status: "issued", days: -50, number: "PO-2026-0081", subject: "purchase_order" },
];

/* ---------------- templates ---------------- */

interface TplSpec {
  key: string;
  type: ComposeDocType;
  name: string;
  locale: string;
  variant?: string;
  is_default?: boolean;
  is_active?: boolean;
  archived_days?: number;
  version?: number;
  description?: string;
  /** Laid out in the designer (TPL-04): the source is what this layout writes. */
  layout?: () => Layout;
}

/** Meridian's English invoice, made in the designer: the standard blocks plus the route and a registered-office footer. */
function meridianInvoiceLayout(): Layout {
  let l = defaultLayout("CI", "en");
  // The default invoice layout already carries the route (the ports are agreed values).
  if (!l.blocks.some((b) => b.kind === "route")) l = addBlock(l, "route", l.blocks.findIndex((b) => b.kind === "references") + 1, "CI").layout;
  const r = addBlock(l, "footer", l.blocks.length, "CI");
  l = updateBlock(r.layout, r.id, { text: "Meridian Exports Private Limited · Registered office: Lotus Corporate Park, Goregaon (E), Mumbai 400063\nThis invoice is issued electronically and is valid without a signature when sent through EximFlow." });
  return l;
}

function designed(layout: Layout, locale: string) {
  const l = { ...layout, lang: locale };
  return { source: generateSource(l), layout: normaliseLayout(toWire(l)), layout_version: 1, source_generated: true };
}

const TEMPLATES: TplSpec[] = [
  { key: "ci-en", type: "CI", name: "Meridian invoice", locale: "en", is_default: true, version: 3, description: "Laid out in the designer: letterhead, route, LC wording when the shipment has one, declaration.", layout: meridianInvoiceLayout },
  { key: "ci-bank", type: "CI", name: "Invoice with bank details", locale: "en", variant: "bank", version: 1, description: "Adds our bank block for open-account buyers." },
  { key: "ci-pt", type: "CI", name: "Fatura comercial (Português)", locale: "pt", is_default: true, version: 2 },
  { key: "ci-es", type: "CI", name: "Factura comercial (Español)", locale: "es", is_default: true, version: 1 },
  { key: "ci-legacy", type: "CI", name: "Invoice 2025 (old layout)", locale: "en", variant: "legacy", archived_days: -60, version: 4 },
  { key: "pl-en", type: "PL", name: "Meridian packing list", locale: "en", is_default: true, version: 2 },
  { key: "pi-en", type: "PI", name: "Meridian proforma", locale: "en", is_default: true, version: 2 },
  { key: "coo-en", type: "COO", name: "Chamber data sheet", locale: "en", is_default: true, version: 1 },
  { key: "coo-ar", type: "COO", name: "بيانات شهادة المنشأ", locale: "ar", is_default: true, is_active: false, version: 1, description: "Arabic data sheet for Gulf buyers (switched off until the chamber accepts it)." },
];

/* ---------------- builders ---------------- */

function receivedFields(spec: RecvSpec, s: ShipmentSpec, docId: string, now: number): FieldRow[] {
  const values = { ...receivedBaseValues(s, spec.type, new Date(now)), ...(spec.twists ?? {}) };
  const out: FieldRow[] = [];
  let slot = 0;
  for (const [key, value] of Object.entries(values)) {
    const meta = fieldMeta(key);
    if (!meta) continue;
    const confidence = spec.low?.[key] ?? 0.9 + ((key.length * 7) % 9) / 100;
    const corrected = spec.corrected?.[key];
    let status: FieldStatus = confidence >= 0.9 ? "auto_accepted" : "needs_review";
    if (spec.confirmed?.includes(key)) status = "confirmed";
    if (corrected !== undefined) status = "corrected";
    if (spec.status === "approved" && status === "needs_review") status = "confirmed";
    const lines = (value ?? "").split("\n").length;
    const box = slotBox(slot++, lines);
    const page = spec.pages && spec.pages > 1 && slot > 12 ? 2 : 1;
    if (value === null && corrected === undefined) continue;
    out.push({
      document_id: docId,
      id: uid(`field:${spec.key}:${key}`),
      key,
      label: meta.label,
      field_group: meta.field_group,
      data_type: meta.data_type,
      is_high_stakes: meta.is_high_stakes,
      value: corrected ?? value,
      normalized: corrected ?? value,
      confidence,
      status,
      row_index: null,
      ai_run_id: uid(`run:${spec.key}`),
      model: "reader-large-2026-10",
      prompt_version: "extract.v14",
      reviewed_at: status === "confirmed" || status === "corrected" ? iso(now, spec.days, 2) : null,
      reviewed_by: status === "confirmed" || status === "corrected" ? USERS.ops : null,
      version: status === "auto_accepted" || status === "needs_review" ? 1 : 2,
      evidence: [{ page_number: page, quote: value ?? "", bbox: box, boxes: [box], source: "text", reader_model: "reader-large-2026-10" }],
    });
  }
  return out;
}

export function extractionFor(docId: string, docType: string, fields: readonly FieldRow[], status: ExtractionStatus, createdAt: string, opts: { trigger?: ExtractionRun["trigger"]; finished?: boolean } = {}): ExtractionRun {
  const done = opts.finished ?? !(status === "queued" || status === "running");
  return {
    id: uid(`extraction:${docId}:${createdAt}`),
    document_id: docId,
    document_type_code: docType,
    detected_type: docType,
    type_confidence: 0.97,
    type_method: "features",
    type_conflict: false,
    status,
    trigger: opts.trigger ?? "rendered",
    attempts: 1,
    auto_accepted: fields.filter((f) => f.status === "auto_accepted").length,
    needs_review: fields.filter((f) => f.status === "needs_review").length,
    fields_written: fields.length,
    cost_usd: (0.0031 * Math.max(1, fields.length)).toFixed(4),
    ai_run_ids: [uid(`run:${docId}`)],
    created_at: createdAt,
    started_at: createdAt,
    finished_at: done ? createdAt : null,
    current_step: done ? null : status === "queued" ? "waiting" : "reading fields",
    error: null,
    reason: null,
    text_mode: "text",
    instructions_detected: false,
    dropped_keys: [],
    fields: fields.map((f) => ({
      key: f.key,
      row: f.row_index,
      value: f.value,
      normalized: f.normalized,
      page: f.evidence[0]?.page_number ?? 1,
      quote: f.evidence[0]?.quote ?? null,
      evidence_page: f.evidence[0]?.page_number ?? null,
      evidence_found: f.evidence.length > 0,
      evidence_aligned: true,
      evidence_quality: 0.95,
      evidence_source: "text",
      model: f.model ?? "reader-large-2026-10",
      model_confidence: f.confidence ?? 0,
      score: f.confidence,
      threshold: 0.9,
      second_opinion: (f.confidence ?? 1) < 0.8 ? "disagree" : null,
      validator_passed: true,
      validator_issues: [],
      review_reasons: f.status === "needs_review" ? ((f.confidence ?? 1) < 0.8 ? ["below_threshold", "second_opinion_disagrees"] : ["below_threshold"]) : [],
      status: f.status,
      prompt_version: f.prompt_version ?? "extract.v14",
      provider: "anthropic",
      ai_run_id: f.ai_run_id,
    })),
  };
}

function docRow(o: Partial<DocumentRead> & Pick<DocumentRead, "id" | "document_type_code" | "source" | "status" | "original_filename" | "created_at">): DocumentRead {
  return {
    signed: false,
    archived_at: null,
    created_by: USERS.ops,
    doc_number: null,
    has_text_layer: true,
    is_current: true,
    issued_on: null,
    issuer_name: null,
    issuer_party_id: null,
    lineage_id: o.id,
    locked_at: null,
    locked_by: null,
    mime_type: "application/pdf",
    page_count: 1,
    purchase_order_id: null,
    quotation_id: null,
    received_at: null,
    received_via_message_id: null,
    render_error: null,
    render_status: "ready",
    rendered_at: o.created_at,
    revision_reason: null,
    row_version: 1,
    sales_order_id: null,
    sha256: sha(o.id),
    shipment_id: null,
    size_bytes: 184_000,
    supersedes_id: null,
    updated_at: o.created_at,
    version: 1,
    ...o,
  };
}

const GEN_DOC_STATUS: Record<GeneratedStatus, DocumentStatus> = { proposed: "in_review", blocked: "discrepancy", issued: "issued", rejected: "rejected", superseded: "issued" };

function genSubject(spec: GenSpec, s: ShipmentSpec) {
  if (spec.subject === "quotation") {
    const q = QUOTATIONS[0];
    return { shipment_id: null, sales_order_id: null, quotation_id: q.id, purchase_order_id: null, spec: { ...s, buyer: q.buyer } };
  }
  if (spec.subject === "purchase_order") {
    const po = PURCHASE_ORDERS[0];
    return { shipment_id: null, sales_order_id: null, quotation_id: null, purchase_order_id: po.id, spec: { ...s, buyer: po.supplier, consignee: [s.seller.name, ...s.seller.address], notify: [] } };
  }
  if (spec.type === "PI") return { shipment_id: null, sales_order_id: s.sales_order_id, quotation_id: null, purchase_order_id: null, spec: s };
  return { shipment_id: s.id, sales_order_id: s.sales_order_id, quotation_id: null, purchase_order_id: null, spec: s };
}

export interface Seed {
  docs: DocumentRead[];
  gens: GenRow[];
  fields: FieldRow[];
  extractions: Map<string, ExtractionRow>;
  templates: DocumentTemplate[];
  variants: TemplateVariant[];
  thresholds: Threshold[];
  sets: DocumentSet[];
  dispatches: CourierDispatch[];
  requirements: Map<string, RequirementEdits>;
  waitingMessages: Map<string, string>;
}

/** The backend returns all four wording slots, null for the ones that aren't set. */
export const fullWording = (w: Partial<Record<"declaration" | "payment_note" | "marks_note" | "footer", string | null>> = {}): TemplateVariant["wording"] => ({ declaration: w.declaration ?? null, payment_note: w.payment_note ?? null, marks_note: w.marks_note ?? null, footer: w.footer ?? null });

export function buildSeed(now = Date.now()): Seed {
  const docs: DocumentRead[] = [];
  const gens: GenRow[] = [];
  const fields: FieldRow[] = [];
  const extractions = new Map<string, ExtractionRow>();

  /* templates first: generated documents name theirs */
  const templates: DocumentTemplate[] = TEMPLATES.map((t) => ({
    id: templateId(t.key),
    document_type_code: t.type,
    name: t.name,
    description: t.description ?? null,
    locale: t.locale,
    variant: t.variant ?? "standard",
    is_default: !!t.is_default && !t.archived_days,
    is_active: t.is_active ?? true,
    letterhead_lines: LETTERHEAD,
    logo_document_id: null,
    // A designed template stores its layout and has the source written from it (#333).
    ...(t.layout ? designed(t.layout(), t.locale) : { source: builtinSource(t.type, t.locale.slice(0, 2)), layout: null, layout_version: null, source_generated: false }),
    version: t.version ?? 1,
    created_at: iso(now, -200),
    updated_at: iso(now, -20 - (t.version ?? 1)),
    archived_at: t.archived_days ? iso(now, t.archived_days) : null,
  }));

  /* received */
  for (const r of RECEIVED) {
    const s = shipmentSpec(r.ship)!;
    const id = documentId(r.key);
    const lineage = r.supersedes ? documentId(r.supersedes) : id;
    const created = iso(now, r.days, -1);
    const f = receivedFields(r, s, id, now);
    const locked = r.locked ? iso(now, r.days, 4) : null;
    docs.push(
      docRow({
        id,
        lineage_id: lineage,
        document_type_code: r.type,
        source: "received",
        status: r.status,
        original_filename: r.filename,
        created_at: created,
        received_at: created,
        received_via_message_id: r.via === "email" || r.via === "whatsapp" ? uid(`message:${r.key}`) : null,
        shipment_id: s.id,
        sales_order_id: s.direction === "export" ? s.sales_order_id : null,
        issuer_name: r.issuer,
        doc_number: f.find((x) => x.key === "transport.bl_number" || x.key === "invoice.number")?.value ?? null,
        issued_on: iso(now, r.days - 1).slice(0, 10),
        page_count: r.pages ?? 1,
        version: r.version ?? 1,
        supersedes_id: r.supersedes ? documentId(r.supersedes) : null,
        is_current: r.current ?? true,
        revision_reason: r.reason ?? null,
        locked_at: locked,
        locked_by: locked ? USERS.ops : null,
        row_version: r.locked ? 3 : 2,
        size_bytes: 120_000 + (r.key.length * 9_731) % 900_000,
        mime_type: r.filename.endsWith(".png") ? "image/png" : "application/pdf",
      }),
    );
    if (r.extraction === "running") {
      extractions.set(id, { run: extractionFor(id, r.type, [], "running", created), finish_at: now + 4_000 });
      continue;
    }
    fields.push(...f);
    const status: ExtractionStatus = r.extraction ?? (f.some((x) => x.status === "needs_review") ? "needs_review" : "succeeded");
    extractions.set(id, { run: extractionFor(id, r.type, f, status, created), finish_at: null });
  }

  /* generated */
  for (const g of GENERATED) {
    const s = shipmentSpec(g.ship)!;
    const subj = genSubject(g, s);
    const id = documentId(g.key);
    const lineage = g.supersedes ? documentId(g.supersedes) : id;
    const created = iso(now, g.days, -2);
    const base = composeContext(subj.spec, g.type, g.number, created.slice(0, 10), new Date(now));
    const overrides = g.overrides ?? {};
    const data = applyOverrides(base, overrides);
    const tpl = g.template ? templates.find((t) => t.id === templateId(g.template!)) : undefined;
    const locked = g.status === "issued" || g.status === "superseded" ? iso(now, g.days, 3) : null;
    const history: OverrideLog[] = Object.entries(overrides).map(([path, value]) => ({
      document_id: id,
      path,
      old_value: (base.master as Record<string, Json>)[path.replace("master.", "")] ?? null,
      new_value: value,
      changed_at: iso(now, g.days, -1),
      changed_by: USERS.ops,
      reason: g.reason ?? "Changed in the document editor",
    }));
    docs.push(
      docRow({
        id,
        lineage_id: lineage,
        document_type_code: g.type,
        source: "generated",
        status: GEN_DOC_STATUS[g.status],
        original_filename: `${g.type}_${g.number.replace(/\//g, "-")}.pdf`,
        created_at: created,
        shipment_id: subj.shipment_id,
        sales_order_id: subj.sales_order_id,
        quotation_id: subj.quotation_id,
        purchase_order_id: subj.purchase_order_id,
        doc_number: g.number,
        issued_on: locked ? created.slice(0, 10) : null,
        issuer_name: subj.spec.seller.name,
        issuer_party_id: partyId(subj.spec.seller.key),
        version: g.version ?? 1,
        supersedes_id: g.supersedes ? documentId(g.supersedes) : null,
        is_current: g.current ?? true,
        revision_reason: g.reason ?? null,
        locked_at: locked,
        locked_by: locked ? USERS.ops : null,
        row_version: locked ? 3 : 2,
        size_bytes: 96_000 + (g.key.length * 4_211) % 120_000,
      }),
    );
    const gen: GeneratedDocument = {
      id: generatedId(g.key),
      document_id: id,
      lineage_id: lineage,
      document_type_code: g.type,
      document_type_name: typeName(g.type),
      document_version: g.version ?? 1,
      doc_number: g.number,
      doc_date: created.slice(0, 10),
      filename: `${g.type}_${g.number.replace(/\//g, "-")}.pdf`,
      mime_type: "application/pdf",
      status: g.status,
      shipment_id: subj.shipment_id,
      sales_order_id: subj.sales_order_id,
      quotation_id: subj.quotation_id,
      purchase_order_id: subj.purchase_order_id,
      template_id: tpl?.id ?? null,
      template_ref: tpl ? `tenant:${tpl.id}:v${tpl.version}` : `builtin:${g.type.toLowerCase()}:standard:${g.locale ?? "en"}`,
      variant: tpl?.variant ?? "standard",
      locale: g.locale ?? tpl?.locale ?? "en",
      context_sha256: sha(`${g.key}:ctx`),
      findings: [],
      blocking_count: 0,
      check_run_id: null,
      approval_id: uid(`approval:finalize:${g.key}`),
      approval_status: g.status === "issued" || g.status === "superseded" ? "approved" : g.status === "rejected" ? "rejected" : "pending",
      ai_run_id: null,
      ai_explanation: null,
      issued_at: locked,
      changed_fields: g.stale ?? [],
      out_of_date: !!g.stale,
      staleness_checked_at: g.stale ? new Date(now - 120_000).toISOString() : null,
      version: 1,
      created_at: created,
    };
    gens.push({ gen, base, overrides, data, history, source: tpl?.source ?? builtinSource(g.type, (g.locale ?? "en").slice(0, 2)) });
  }

  /* buyer variants (TPL-03) */
  const variant = (key: string, type: ComposeDocType, party: keyof typeof PARTIES, locale: string, options: Partial<TemplateVariant["options"]>, wording: Partial<Record<"declaration" | "payment_note" | "marks_note" | "footer", string>>, notes: string | null, tpl: string | null): TemplateVariant => ({
    id: uid(`variant:${key}`),
    document_type_code: type,
    party_id: partyId(PARTIES[party].key),
    party_name: PARTIES[party].name,
    party_country: PARTIES[party].country,
    locale,
    template_id: tpl ? templateId(tpl) : null,
    options: { show_hs_codes: true, show_net_weight: true, show_origin_per_line: false, show_unit_prices: type !== "PL", show_buyer_po: true, amount_in_words: type === "CI", ...options },
    wording: fullWording(wording),
    notes,
    version: 1,
    created_at: iso(now, -90),
    updated_at: iso(now, -30),
    archived_at: null,
  });
  const variants: TemplateVariant[] = [
    variant("paulista-ci", "CI", "paulista", "pt-BR", { show_origin_per_line: true }, { declaration: "Declaramos que as informações desta fatura são verdadeiras e corretas.", payment_note: "Pagamento contra documentos (D/P à vista) via Banco do Comércio Paulista." }, "Customs broker in Santos asks for the CNPJ under the consignee.", "ci-pt"),
    variant("rhein-ci", "CI", "rhein", "en", { amount_in_words: false }, { declaration: "We certify that the goods are of Indian origin and that this invoice is true and correct." }, "Buyer's language is German but the LC is in English: documents print in English.", "ci-en"),
    variant("alnoor-coo", "COO", "alnoor", "ar", {}, { marks_note: "Marks as per the buyer's labels (Arabic and English)." }, null, "coo-ar"),
    variant("andes-ci", "CI", "andes", "es", { amount_in_words: true }, { footer: "Documento emitido conforme a la carta de crédito BAP-LC-0026-5531." }, null, "ci-es"),
  ];

  /* thresholds */
  const th = (key: string, threshold: string, method: "manual" | "calibrated", support: number | null): Threshold => ({
    id: uid(`threshold:${key}`),
    field_key: key,
    threshold,
    method,
    calibrated_at: method === "calibrated" ? iso(now, -12) : null,
    calibrated_precision: method === "calibrated" ? "0.9850" : null,
    coverage: method === "calibrated" ? "0.8120" : null,
    support,
    note: method === "manual" ? "Set by hand: consignees under an LC must be exact." : null,
    version: 1,
    updated_at: iso(now, -12),
  });
  const thresholds: Threshold[] = [th("consignee.text", "0.95", "manual", null), th("goods.hs_code", "0.92", "calibrated", 412), th("goods.gross_weight_kg", "0.88", "calibrated", 640), th("invoice.amount", "0.93", "calibrated", 388)];

  /* a merged presentation for EXP-0402 */
  const s0402 = shipmentSpec("EXP-0402")!;
  const mergedId = documentId("0402-presentation");
  docs.push(
    docRow({
      id: mergedId,
      document_type_code: "OTHER",
      source: "generated",
      status: "submitted",
      original_filename: "EXP-0402_LC_presentation.pdf",
      created_at: iso(now, -27),
      shipment_id: s0402.id,
      sales_order_id: s0402.sales_order_id,
      doc_number: "EXP-0402/SET-1",
      page_count: 9,
      locked_at: iso(now, -27),
      locked_by: USERS.ops,
      size_bytes: 1_240_000,
    }),
  );
  const item = (key: string, position: number, originals: number, copies: number) => {
    const d = docs.find((x) => x.id === documentId(key))!;
    return { document_id: d.id, document_type_code: d.document_type_code, doc_number: d.doc_number, position, originals, copies, page_count: d.page_count, final: !!d.locked_at };
  };
  // set reissue: an item of a draft set whose issued document changed since (the flags follow the document)
  const flagged = (key: string, position: number, originals: number, copies: number) => {
    const g = GENERATED.find((x) => x.key === key);
    return { ...item(key, position, originals, copies), out_of_date: !!g?.stale, changed_fields: g?.stale ?? [] };
  };
  const set = (key: string, o: Omit<DocumentSet, "id" | "version" | "created_at" | "updated_at" | "archived_at">, days: number): DocumentSet => ({ ...o, id: uid(`set:${key}`), version: 2, created_at: iso(now, days), updated_at: iso(now, days + 1), archived_at: null });
  const s0409 = shipmentSpec("EXP-0409")!;
  const s0430 = shipmentSpec("EXP-0430")!;
  const s0415set = shipmentSpec("EXP-0415")!;
  const sets: DocumentSet[] = [
    set(
      "0402-lc",
      {
        name: "LC presentation — Mekong Commercial Bank",
        shipment_id: s0402.id,
        shipment_ref: s0402.ref,
        purpose: "bank_presentation",
        lc_id: uid(`lc:${s0402.lc!.number}`),
        recipient_party_id: partyId("mekong-bank"),
        recipient_name: "Mekong Commercial Bank, Ho Chi Minh City",
        items: [item("0402-cover", 1, 1, 0), item("0402-draft", 2, 2, 0), item("0402-ci", 3, 3, 3), item("0402-bl", 4, 3, 3), item("0402-pl", 5, 1, 3), item("0402-coo", 6, 1, 2)],
        status: "sent",
        merged_document_id: mergedId,
        merged_at: iso(now, -27),
        approval_id: uid("approval:set:0402"),
        note: "Presented within 21 days of shipment.",
      },
      -28,
    ),
    set(
      "0409-lc",
      {
        name: "LC presentation — Nordbank",
        shipment_id: s0409.id,
        shipment_ref: s0409.ref,
        purpose: "bank_presentation",
        lc_id: uid(`lc:${s0409.lc!.number}`),
        recipient_party_id: partyId("nordbank"),
        recipient_name: "Nordbank AG, Hamburg",
        items: [item("0409-ci", 1, 3, 3), item("0409-pl", 2, 1, 3), item("0409-ins", 3, 2, 0), item("0409-coa", 4, 1, 1)],
        status: "draft",
        merged_document_id: null,
        merged_at: null,
        approval_id: null,
        note: null,
      },
      -1,
    ),
    set(
      "0430-buyer",
      {
        name: "Advance copies to Andes Industrial",
        shipment_id: s0430.id,
        shipment_ref: s0430.ref,
        purpose: "buyer",
        lc_id: null,
        recipient_party_id: partyId("andes"),
        recipient_name: PARTIES.andes.name,
        items: [item("0430-ci", 1, 0, 1), item("0430-pl", 2, 0, 1)],
        status: "draft",
        merged_document_id: null,
        merged_at: null,
        approval_id: null,
        note: "Copies only; originals go to the bank.",
      },
      0,
    ),
    // set reissue: a draft set with two issued documents whose data changed since (DOC-10 "Reissue out-of-date documents")
    set(
      "0415-buyer",
      {
        name: "Documents for Al Noor Trading",
        shipment_id: s0415set.id,
        shipment_ref: s0415set.ref,
        purpose: "buyer",
        lc_id: null,
        recipient_party_id: partyId("alnoor"),
        recipient_name: PARTIES.alnoor.name,
        items: [flagged("0415-ci", 1, 3, 1), flagged("0415-pl", 2, 1, 1), item("0415-si", 3, 0, 1)],
        status: "draft",
        merged_document_id: null,
        merged_at: null,
        approval_id: null,
        note: null,
      },
      -2,
    ),
  ];

  /* courier dispatches */
  const dhl = (() => {
    for (let n = 481203770; ; n++) {
      const c = `${n}${n % 7}`;
      if (dhlValid(c)) return c;
    }
  })();
  const fedex = (() => {
    const b = "77381204552";
    return `${b}${fedexCheckDigit(b)}`;
  })();
  const ups = (() => {
    const b = "1Y2E37041234567".slice(0, 15);
    return `1Z${b}${upsCheckDigit(b)}`;
  })();
  const disp = (key: string, o: Omit<CourierDispatch, "id" | "version" | "created_at" | "updated_at" | "archived_at">, days: number): CourierDispatch => ({ ...o, id: uid(`dispatch:${key}`), version: 2, created_at: iso(now, days), updated_at: iso(now, days + 1), archived_at: null });
  const s0415 = shipmentSpec("EXP-0415")!;
  const dispatches: CourierDispatch[] = [
    disp(
      "0402-dhl",
      {
        shipment_id: s0402.id,
        shipment_ref: s0402.ref,
        document_set_id: sets[0].id,
        courier: "dhl",
        courier_name: null,
        awb: dhl,
        recipient_party_id: partyId("mekong-bank"),
        recipient_name: "Mekong Commercial Bank — Trade Finance Dept.",
        recipient_country: "VN",
        contents: sets[0].items.map((i) => ({ document_id: i.document_id, label: `${typeName(i.document_type_code)} ${i.doc_number ?? ""}`.trim(), originals: i.originals, copies: i.copies })),
        status: "delivered",
        sent_at: iso(now, -27, 5),
        delivered_at: iso(now, -24, 2),
        tracking_url: `https://www.dhl.com/global-en/home/tracking/tracking-express.html?tracking-id=${dhl}`,
        note: null,
      },
      -27,
    ),
    disp(
      "0415-fedex",
      {
        shipment_id: s0415.id,
        shipment_ref: s0415.ref,
        document_set_id: null,
        courier: "fedex",
        courier_name: null,
        awb: fedex,
        recipient_party_id: partyId(PARTIES.alnoor.key),
        recipient_name: PARTIES.alnoor.name,
        recipient_country: "AE",
        contents: [
          { document_id: documentId("0415-bl"), label: "Bill of lading CMDUMUN2611804 (full set)", originals: 3, copies: 0 },
          { document_id: documentId("0415-ci"), label: "Commercial invoice INV/0415/26", originals: 1, copies: 2 },
        ],
        status: "sent",
        sent_at: iso(now, -2, 3),
        delivered_at: null,
        tracking_url: `https://www.fedex.com/fedextrack/?trknbr=${fedex}`,
        note: "Advance paid: originals released to the buyer.",
      },
      -2,
    ),
    disp(
      "0430-ups",
      {
        shipment_id: s0430.id,
        shipment_ref: s0430.ref,
        document_set_id: null,
        courier: "ups",
        courier_name: null,
        awb: ups,
        recipient_party_id: partyId("banco-andino"),
        recipient_name: "Banco Andino del Perú — Comercio Exterior",
        recipient_country: "PE",
        contents: [{ document_id: null, label: "LC presentation (to follow)", originals: 0, copies: 0 }],
        status: "prepared",
        sent_at: null,
        delivered_at: null,
        tracking_url: null,
        note: "Prepared label; send once the set is merged.",
      },
      0,
    ),
  ];

  /* required documents: people's edits over what the rules ask */
  const requirements = new Map<string, RequirementEdits>();
  const reqs = (ref: string, r: Partial<RequirementEdits>) => requirements.set(shipmentSpec(ref)!.id, { manual: [], edits: {}, waived: {}, computed_at: iso(now, -1), ...r });
  reqs("EXP-0409", { edits: { COA: { owner_user_id: USERS.ops, due_at: iso(now, 2), note: "LC asks for COA per batch." }, INS: { owner_user_id: USERS.finance, due_at: iso(now, 1) } } });
  reqs("EXP-0415", { manual: [{ document_type_code: "HALAL", name: "Halal certificate", level: "mandatory", needed_by_stage: "docs", provider: "authority", added_at: iso(now, -12) }], edits: { HALAL: { owner_user_id: USERS.ops2, due_at: iso(now, -1), note: "Buyer resells into food packaging; asks for a halal certificate." } } });
  reqs("EXP-0418", { waived: { COO: { at: iso(now, -3), by: USERS.ops, reason: "Buyer confirmed by email that a non-preferential certificate of origin isn't needed for this order." } } });
  reqs("EXP-0421", { edits: { INSP: { owner_user_id: USERS.ops, due_at: iso(now, -2), note: "PVoC certificate of conformity needed before arrival in Mombasa." } } });

  /* a message waiting to be sent attaches the EXP-0415 certificate of origin */
  const waitingMessages = new Map<string, string>([[documentId("0415-coo"), uid("message:outbox:0415-coo")]]);

  return { docs, gens, fields, extractions, templates, variants, thresholds, sets, dispatches, requirements, waitingMessages };
}

export { etagFor };
export { SHIPMENTS };
