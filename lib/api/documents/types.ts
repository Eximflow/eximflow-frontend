/**
 * Types for Group I (documents and templates). Everything the backend publishes comes from the generated contract
 * (`lib/api/schema.d.ts`); the few shapes for endpoints that aren't in openapi.json yet (document sets, courier
 * dispatches, per-buyer template variants) are written here and marked `MOCK`.
 */
import type { Schema } from "@/lib/api/core/typed";

/**
 * openapi-typescript marks request fields that have a server default as required; the server fills them when
 * they're left out, so the inputs this module takes make them optional again.
 */
export type WithDefaults<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;

/* ---------------- documents (DOC-01, DOC-02, DOC-05) ---------------- */

export type DocumentRead = Schema<"DocumentRead">;
export type DocumentDetail = Schema<"DocumentDetail">;
export type DocumentPage = Schema<"Page_DocumentRead_">;
export type DocumentPageImage = Schema<"DocumentPageRead">;
export type DocumentVersionRef = Schema<"DocumentVersionRef">;
export type DocumentSource = Schema<"DocumentSource">;
export type DocumentStatus = Schema<"DocumentStatus">;
export type RenderStatus = Schema<"RenderStatus">;
/** `PATCH /documents/{id}`: only the fields sent change. */
export type DocumentUpdate = Partial<Schema<"DocumentUpdate">>;
export type DocumentReview = Schema<"DocumentReview">;
export type UploadDocumentBody = Schema<"Body_upload_document">;
export type SubjectType = Schema<"SubjectType">;
export type SignedUrl = Schema<"SignedUrlRead">;
export type DocumentType = Schema<"DocumentTypeRead">;
export type DocumentCategory = Schema<"DocumentCategory">;
export type CanonicalField = Schema<"CanonicalFieldRead">;

/** `GET /documents` filters (`list_documents`). */
export interface DocumentFilters {
  shipment_id?: string | null;
  sales_order_id?: string | null;
  purchase_order_id?: string | null;
  document_type_code?: string | null;
  status?: DocumentStatus | null;
  include_superseded?: boolean;
  include_archived?: boolean;
}

/** What the upload dialog (DOC-02) sends: the file plus its metadata (multipart). */
export interface UploadDocumentInput extends Omit<UploadDocumentBody, "file" | "source"> {
  file: Blob;
  /** Defaults to "received". */
  source?: DocumentSource;
  /** The file's name when `file` is a Blob without one. */
  filename?: string;
}

/* ---------------- generated documents (DOC-03, DOC-04, DOC-06, DOC-07, DOC-08) ---------------- */

export type ComposeDocType = Schema<"ComposeDocType">;
export type GenerateRequest = WithDefaults<Schema<"GenerateRequest">, "ai_assist">;
export type GeneratedDocument = Schema<"GeneratedDocumentRead">;
export type GeneratedDocumentPage = Schema<"GeneratedDocumentPage">;
export type GeneratedStatus = Schema<"GeneratedStatus">;
export type FindingSummary = Schema<"FindingSummary">;
export type Severity = Schema<"Severity">;
export type ExportFormat = Schema<"app__core__compose_constants__ExportFormat">;
export type ApprovalStatus = Schema<"ApprovalStatus">;

export interface GeneratedFilters {
  shipment_id?: string | null;
  sales_order_id?: string | null;
  quotation_id?: string | null;
  purchase_order_id?: string | null;
  type?: ComposeDocType | null;
}

export type DocumentData = Schema<"DocumentDataRead">;
export type DocumentDataUpdate = Schema<"DocumentDataUpdate">;
export type OverrideLog = Schema<"OverrideLogRead">;
export type Override = Schema<"OverrideRead">;
export type DocumentVersion = Schema<"DocumentVersionRead">;
export type DocumentDiff = Schema<"DocumentDiffRead">;
export type DiffChange = Schema<"DiffChange">;
export type FinalizeResult = Schema<"FinalizeResult">;
export type ReviseRequest = Schema<"ReviseRequest">;
export type Revision = Schema<"RevisionRead">;

/** JSON as the data editor sees it (`DocumentDataRead.data` / `.base`). */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/* ---------------- received documents: fields, evidence, AI reading (DOC-05, DOC-13) ---------------- */

export type DocumentFields = Schema<"DocumentFieldsRead">;
export type FieldGroupRead = Schema<"FieldGroupRead">;
export type DocumentField = Schema<"FieldRead">;
export type FieldEvidence = Schema<"app__schemas__document__EvidenceRead">;
export type EvidenceBoxRead = Schema<"BoxRead">;
export type FieldDataType = Schema<"FieldDataType">;
export type FieldGroup = Schema<"FieldGroup">;
export type FieldSummary = Schema<"FieldSummary">;
export type FieldRef = Schema<"FieldRef">;
export type FieldCorrection = Schema<"FieldCorrectionIn">;
export type FieldStatus = Schema<"app__core__document_constants__FieldStatus">;
export type EvidenceSourceKind = Schema<"app__core__document_constants__EvidenceSource">;
export type ExtractionRun = Schema<"ExtractionRunRead">;
export type ExtractionStatus = Schema<"ExtractionStatus">;
export type FieldSignals = Schema<"FieldSignalsRead">;
export type ReviewReason = Schema<"ReviewReason">;
export type Threshold = Schema<"ThresholdRead">;
export type ThresholdSet = Schema<"ThresholdSet">;
export type CalibrationRequest = WithDefaults<Schema<"CalibrationRequest">, "min_support" | "target_precision">;
export type CalibrationResult = Schema<"CalibrationResult">;
export type LabelledScore = Schema<"LabelledScore">;

/* ---------------- document check (DOC-09, DOC-13, SHP-03f) ---------------- */

export type CheckRunRequest = Schema<"CheckRunRequest">;
export type CheckRun = Schema<"CheckRunRead">;
export type CheckRunTrigger = Schema<"CheckRunTrigger">;
export type CheckOperator = Schema<"CheckOperator">;
export type Discrepancy = Schema<"app__schemas__check__DiscrepancyRead">;
export type DiscrepancyPage = Schema<"Page_DiscrepancyRead_">;
export type DiscrepancyStatus = Schema<"DiscrepancyStatus">;
export type DiscrepancyDecision = Schema<"DiscrepancyDecision">;
export type DiscrepancySource = Schema<"app__rules__checks__model__EvidenceSource">;
export type CorrectionRequestCreate = WithDefaults<Schema<"CorrectionRequestCreate">, "channel">;
export type ProposalOutcome = Schema<"ProposalOutcome">;
export type ApprovalRead = Schema<"ApprovalRead">;
export type CheckWorkflow = Schema<"CheckWorkflowRead">;
export type DiscrepancyAiReview = Schema<"DiscrepancyAIReviewRead">;
export type CorrectionDraft = Schema<"CorrectionDraftRead">;

export interface DiscrepancyFilters {
  shipment_id?: string | null;
  status?: DiscrepancyStatus[] | null;
  severity?: Severity | null;
}

/* ---------------- required documents (DOC-12) ---------------- */

export type ShipmentRequirements = Schema<"ShipmentRequirements">;
export type RequiredDocument = Schema<"app__schemas__shipment_requirement__RequiredDocumentRead">;
export type RequirementCreate = WithDefaults<Schema<"app__schemas__shipment_execution__RequirementCreate">, "level" | "provider">;
export type RequirementUpdate = Schema<"app__schemas__shipment_execution__RequirementUpdate">;
export type WaiveRequest = Schema<"WaiveRequest">;
export type RequiredDocStatus = Schema<"RequiredDocStatus">;
export type RequirementLevel = Schema<"RequirementLevel">;
export type RequirementStage = Schema<"RequirementStage">;
export type Provider = Schema<"Provider">;

/* ---------------- templates and brand (TPL-01, TPL-02) ---------------- */

export type DocumentTemplate = Schema<"DocumentTemplateRead">;
export type DocumentTemplatePage = Schema<"DocumentTemplatePage">;
export type DocumentTemplateCreate = WithDefaults<Schema<"DocumentTemplateCreate">, "is_active" | "is_default" | "letterhead_lines" | "locale" | "variant">;
export type DocumentTemplateUpdate = Schema<"DocumentTemplateUpdate">;
export type BuiltinTemplate = Schema<"BuiltinTemplateRead">;
export type TemplatePreviewRequest = WithDefaults<Schema<"TemplatePreviewRequest">, "letterhead_lines" | "locale">;
export type Brand = Schema<"BrandRead">;
export type BrandImage = Schema<"BrandImageRead">;

/* ---------------- MOCK: per-buyer template variants (TPL-03) ---------------- */

/** Layout options a buyer variant can switch (TPL-03). */
export interface VariantOptions {
  show_hs_codes: boolean;
  show_net_weight: boolean;
  show_origin_per_line: boolean;
  /** Packing lists usually hide prices; some buyers want them. */
  show_unit_prices: boolean;
  show_buyer_po: boolean;
  /** Print the totals in words (common on invoices for South Asia, Middle East and LatAm banks). */
  amount_in_words: boolean;
}

/** MOCK: `/templates/{doc_type}/variants` is not in openapi.json (API_PLAN: P1, "new"). */
export interface TemplateVariant {
  id: string;
  document_type_code: ComposeDocType;
  party_id: string;
  party_name: string;
  party_country: string;
  /** The language this buyer's documents print in (BCP 47, e.g. "es", "pt-BR"). */
  locale: string;
  /** The workspace template the variant starts from; null = the type's default template. */
  template_id: string | null;
  options: VariantOptions;
  /** Wording that replaces the template's for this buyer, by slot. */
  wording: Partial<Record<VariantWordingSlot, string>>;
  notes: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

export type VariantWordingSlot = "declaration" | "payment_note" | "marks_note" | "footer";

export interface TemplateVariantCreate {
  party_id: string;
  locale?: string;
  template_id?: string | null;
  options?: Partial<VariantOptions>;
  wording?: TemplateVariant["wording"];
  notes?: string | null;
}

export type TemplateVariantUpdate = Partial<Omit<TemplateVariantCreate, "party_id">>;

/* ---------------- MOCK: document sets (DOC-10) ---------------- */

export type DocumentSetPurpose = "bank_presentation" | "buyer" | "customs_broker" | "insurer" | "other";
export type DocumentSetStatus = "draft" | "merged" | "awaiting_approval" | "sent";

export interface DocumentSetItem {
  document_id: string;
  document_type_code: string;
  doc_number: string | null;
  /** Position in the merged PDF, 1-based. */
  position: number;
  originals: number;
  copies: number;
  page_count: number | null;
  /** Locked (finalised) when the set was last saved. */
  final: boolean;
}

/** MOCK: `/document-sets` is not in openapi.json (API_PLAN: P1, "new"). */
export interface DocumentSet {
  id: string;
  name: string;
  shipment_id: string;
  shipment_ref: string;
  purpose: DocumentSetPurpose;
  lc_id: string | null;
  recipient_party_id: string | null;
  recipient_name: string | null;
  items: DocumentSetItem[];
  status: DocumentSetStatus;
  merged_document_id: string | null;
  merged_at: string | null;
  approval_id: string | null;
  note: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

export interface DocumentSetItemInput {
  document_id: string;
  originals?: number;
  copies?: number;
}

export interface DocumentSetCreate {
  name: string;
  shipment_id: string;
  purpose: DocumentSetPurpose;
  lc_id?: string | null;
  recipient_party_id?: string | null;
  items: DocumentSetItemInput[];
  note?: string | null;
}

export type DocumentSetUpdate = Partial<Omit<DocumentSetCreate, "shipment_id">>;

export interface DocumentSetSend {
  recipient_party_id: string;
  recipient_contact_ids: string[];
  channel?: "email" | "portal";
  note?: string | null;
}

/* ---------------- MOCK: courier dispatches (DOC-11) ---------------- */

export type Courier = "dhl" | "fedex" | "ups" | "aramex" | "tnt" | "bluedart" | "other";
export type DispatchStatus = "prepared" | "sent" | "delivered" | "returned";

export interface DispatchContent {
  document_id: string | null;
  label: string;
  originals: number;
  copies: number;
}

/** MOCK: `/courier-dispatches` is not in openapi.json (API_PLAN: P1, "new"). */
export interface CourierDispatch {
  id: string;
  shipment_id: string;
  shipment_ref: string;
  document_set_id: string | null;
  courier: Courier;
  courier_name: string | null;
  awb: string;
  recipient_party_id: string | null;
  recipient_name: string;
  recipient_country: string;
  contents: DispatchContent[];
  status: DispatchStatus;
  sent_at: string | null;
  delivered_at: string | null;
  tracking_url: string | null;
  note: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

export interface CourierDispatchCreate {
  shipment_id: string;
  document_set_id?: string | null;
  courier: Courier;
  courier_name?: string | null;
  awb: string;
  recipient_party_id?: string | null;
  recipient_name: string;
  recipient_country: string;
  contents: DispatchContent[];
  note?: string | null;
}

export interface CourierDispatchUpdate extends Partial<Omit<CourierDispatchCreate, "shipment_id">> {
  status?: DispatchStatus;
  sent_at?: string | null;
  delivered_at?: string | null;
}

/* ---------------- consistency view (DOC-09) ---------------- */

export type ConsistencyRead = Schema<"ConsistencyRead">;
export type ConsistencyColumn = Schema<"ConsistencyColumn">;
export type ConsistencyRow = Schema<"ConsistencyRow">;
export type ConsistencyCell = Schema<"ConsistencyCell">;
export type ConsistencyFlag = Schema<"ConsistencyFlag">;
export type ConsistencySummary = Schema<"ConsistencySummary">;
