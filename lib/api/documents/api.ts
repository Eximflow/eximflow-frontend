/**
 * The documents data interface (Group I). One method per backend operation (operationId in the comment); the
 * `http` adapter calls the backend, the `mock` adapter serves the in-memory demo with the same rules.
 *
 * Concurrency: documents' metadata writes take `documentEtag(doc)` (their `row_version`); the data editor takes
 * `etagFor(data.version)`; fields `etagFor(field.version)`; templates, variants, sets and dispatches their `version`.
 * A stale one is a 412 ConflictError; a missing one where the API requires it a 428. Creates take an
 * `idempotencyKey` so a retry after a network error creates the record once.
 */
import type {
  Brand,
  BrandImage,
  BuiltinTemplate,
  CalibrationRequest,
  CalibrationResult,
  CanonicalField,
  CheckRun,
  CheckRunRequest,
  CheckWorkflow,
  ConsistencyRead,
  CorrectionRequestCreate,
  CourierDispatch,
  CourierDispatchCreate,
  CourierDispatchUpdate,
  Discrepancy,
  DiscrepancyFilters,
  DiscrepancyPage,
  DocumentData,
  DocumentDataUpdate,
  DocumentDetail,
  DocumentDiff,
  DocumentField,
  DocumentFields,
  DocumentFilters,
  DocumentPage,
  DocumentRead,
  DocumentReview,
  DocumentSet,
  DocumentSetCreate,
  DocumentSetReissue,
  DocumentSetSend,
  DocumentSetSendResult,
  DocumentSetUpdate,
  DocumentTemplate,
  DocumentTemplateCreate,
  DocumentTemplatePage,
  DocumentTemplateUpdate,
  DocumentType,
  DocumentUpdate,
  DocumentVersion,
  ExportFormat,
  ExtractionRun,
  FieldCorrection,
  FinalizeResult,
  ComposeDocType,
  GenerateRequest,
  GeneratedDocument,
  GeneratedDocumentPage,
  GeneratedFilters,
  ProposalOutcome,
  RequirementCreate,
  RequirementUpdate,
  Revision,
  ReissueRead,
  ReissueRequest,
  ShipmentRequirements,
  SignedUrl,
  TemplateLayoutSchema,
  TemplatePreviewRequest,
  TemplateVariant,
  TemplateVariantCreate,
  TemplateVariantUpdate,
  Threshold,
  ThresholdSet,
  UploadDocumentInput,
} from "./types";

export interface WriteOpts {
  ifMatch?: string;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export interface ListOpts {
  cursor?: string | null;
  limit?: number;
  signal?: AbortSignal;
}

export interface ReadOpts {
  signal?: AbortSignal;
}

export interface DocumentsApi {
  /* catalogues (DOC-02, DOC-03) */
  /** list_document_types: GET /document-types */
  documentTypes(opts?: ReadOpts): Promise<DocumentType[]>;
  /** list_canonical_fields: GET /canonical-fields */
  canonicalFields(opts?: ReadOpts): Promise<CanonicalField[]>;

  /* documents (DOC-01, DOC-02, DOC-05) */
  /** list_documents: GET /documents (current versions unless include_superseded; newest first). */
  list(filters: DocumentFilters, opts?: ListOpts): Promise<DocumentPage>;
  /** get_document: GET /documents/{id} (pages and every version of the lineage). */
  get(id: string, opts?: ReadOpts): Promise<DocumentDetail>;
  /** upload_document: POST /documents (multipart). */
  upload(input: UploadDocumentInput, opts?: WriteOpts): Promise<DocumentRead>;
  /** update_document: PATCH /documents/{id} (If-Match = documentEtag). */
  update(id: string, body: DocumentUpdate, opts: WriteOpts): Promise<DocumentRead>;
  /** archive_document: DELETE /documents/{id} — every version; 409 when finalised or a waiting message attaches it. */
  archive(id: string, opts?: WriteOpts): Promise<void>;
  /** review_document: POST /documents/{id}/review (approve, or send back with a reason). */
  review(id: string, body: DocumentReview): Promise<DocumentRead>;
  /** download_document: GET /documents/{id}/download → a short-lived URL. */
  download(id: string): Promise<SignedUrl>;
  /** render_document: POST /documents/{id}/render (page images and text layer again). */
  render(id: string): Promise<DocumentRead>;
  /** get_page_image: GET /documents/{id}/pages/{n}.png — the URL an <img> loads. */
  pageImageUrl(id: string, page: number): string;

  /* received documents: fields and AI reading (DOC-05, DOC-13) */
  /** get_document_fields: GET /documents/{id}/fields */
  fields(id: string, opts?: ReadOpts): Promise<DocumentFields>;
  /** correct_document_field: PATCH /documents/{id}/fields/{key}?row_index= (If-Match when the field has a value). */
  correctField(id: string, key: string, rowIndex: number | null, body: FieldCorrection, opts?: WriteOpts): Promise<DocumentField>;
  /** confirm_document_field: POST /documents/{id}/fields/{key}/confirm?row_index= (If-Match). */
  confirmField(id: string, key: string, rowIndex: number | null, opts: WriteOpts): Promise<DocumentField>;
  /** get_extraction: GET /documents/{id}/extraction */
  extraction(id: string, opts?: ReadOpts): Promise<ExtractionRun>;
  /** extract_document: POST /documents/{id}/extract (AI reading again; confirmed fields are kept). */
  extract(id: string): Promise<ExtractionRun>;
  /** list_thresholds: GET /extraction/thresholds */
  thresholds(opts?: ReadOpts): Promise<Threshold[]>;
  /** set_threshold: PUT /extraction/thresholds/{field_key} */
  setThreshold(fieldKey: string, body: ThresholdSet, opts?: WriteOpts): Promise<Threshold>;
  /** delete_threshold: DELETE /extraction/thresholds/{field_key} */
  deleteThreshold(fieldKey: string): Promise<void>;
  /** calibrate_thresholds: POST /extraction/thresholds/calibrate */
  calibrateThresholds(body: CalibrationRequest): Promise<CalibrationResult>;

  /* generated documents (DOC-03, DOC-04, DOC-06, DOC-07, DOC-08) */
  /** generate_document: POST /documents/generate */
  generate(body: GenerateRequest, opts?: WriteOpts): Promise<GeneratedDocument>;
  /** preview_document: POST /documents/generate/preview → HTML (nothing numbered or stored). */
  preview(body: GenerateRequest, opts?: ReadOpts): Promise<string>;
  /** list_generated_documents: GET /generated-documents */
  generatedList(filters: GeneratedFilters, opts?: ListOpts): Promise<GeneratedDocumentPage>;
  /** get_generated_document: GET /generated-documents/{id} */
  generated(id: string, opts?: ReadOpts): Promise<GeneratedDocument>;
  /** generated_document_html: GET /generated-documents/{id}/html */
  generatedHtml(id: string, opts?: ReadOpts): Promise<string>;
  // #229 out-of-date start
  /** reissue_generated_document: POST /generated-documents/{id}/reissue (If-Match = etagFor(generated.version)) → the new proposed version and the changes it dropped. */
  reissue(id: string, body: ReissueRequest, opts: WriteOpts): Promise<ReissueRead>;
  // #229 out-of-date end
  /** export_generated_document: GET /generated-documents/{id}/export?format= → a file. */
  exportGenerated(id: string, format: ExportFormat): Promise<Blob>;
  /** get_document_data: GET /documents/{id}/data */
  data(id: string, opts?: ReadOpts): Promise<DocumentData>;
  /** update_document_data: PUT /documents/{id}/data (If-Match = etagFor(data.version)). */
  updateData(id: string, body: DocumentDataUpdate, opts: WriteOpts): Promise<DocumentData>;
  /** finalize_document: POST /documents/{id}/finalize */
  finalize(id: string): Promise<FinalizeResult>;
  /** revise_document: POST /documents/{id}/revise */
  revise(id: string, reason: string, opts?: WriteOpts): Promise<Revision>;
  /** list_document_versions: GET /documents/{id}/versions */
  versions(id: string, opts?: ReadOpts): Promise<DocumentVersion[]>;
  /** diff_document_versions: GET /documents/{id}/diff?against= */
  diff(id: string, against?: string | null, opts?: ReadOpts): Promise<DocumentDiff>;

  /* document check (DOC-09, DOC-13) */
  /** create_shipment_check_run: POST /shipments/{id}/check-runs (deterministic; works with AI off). */
  runShipmentCheck(shipmentId: string): Promise<CheckRun>;
  /** create_check_run: POST /check-runs (explicit values, e.g. a presentation before it exists). */
  createCheckRun(body: CheckRunRequest): Promise<CheckRun>;
  /** get_check_run: GET /check-runs/{id} */
  checkRun(id: string, opts?: ReadOpts): Promise<CheckRun>;
  /** list_discrepancies: GET /discrepancies */
  discrepancies(filters: DiscrepancyFilters, opts?: ListOpts): Promise<DiscrepancyPage>;
  /** get_discrepancy: GET /discrepancies/{id} */
  discrepancy(id: string, opts?: ReadOpts): Promise<Discrepancy>;
  /** accept_discrepancy: POST /discrepancies/{id}/accept */
  acceptDiscrepancy(id: string, note?: string | null): Promise<Discrepancy>;
  /** dismiss_discrepancy: POST /discrepancies/{id}/dismiss */
  dismissDiscrepancy(id: string, note?: string | null): Promise<Discrepancy>;
  /** request_correction: POST /discrepancies/{id}/request-correction — waits in Approvals, never sent directly. */
  requestCorrection(id: string, body: CorrectionRequestCreate, opts?: WriteOpts): Promise<ProposalOutcome>;
  /** ai_check_shipment: POST /shipments/{id}/ai-check (needs Document check switched on). */
  aiCheckShipment(shipmentId: string): Promise<CheckWorkflow>;
  /** get_shipment_consistency: GET /shipments/{id}/consistency (computed when asked; works with AI off). */
  consistency(shipmentId: string, opts?: ReadOpts): Promise<ConsistencyRead>;

  /* required documents (DOC-12) */
  /** shipment_requirements: GET /shipments/{id}/requirements */
  requirements(shipmentId: string, opts?: ReadOpts): Promise<ShipmentRequirements>;
  /** add_shipment_requirement: POST /shipments/{id}/requirements */
  addRequirement(shipmentId: string, body: RequirementCreate, opts?: WriteOpts): Promise<ShipmentRequirements>;
  /** update_shipment_requirement: PATCH /shipments/{id}/requirements/{code} */
  updateRequirement(shipmentId: string, code: string, body: RequirementUpdate, opts?: WriteOpts): Promise<ShipmentRequirements>;
  /** waive_shipment_requirement: POST /shipments/{id}/requirements/{code}/waive */
  waiveRequirement(shipmentId: string, code: string, reason: string, opts?: WriteOpts): Promise<ShipmentRequirements>;
  /** unwaive_shipment_requirement: DELETE /shipments/{id}/requirements/{code}/waive */
  unwaiveRequirement(shipmentId: string, code: string, opts?: WriteOpts): Promise<ShipmentRequirements>;
  /** refresh_shipment_requirements: POST /shipments/{id}/requirements/refresh */
  refreshRequirements(shipmentId: string, opts?: WriteOpts): Promise<ShipmentRequirements>;

  /* templates and brand (TPL-01, TPL-02) */
  /** list_templates: GET /document-templates?type= */
  templates(type: ComposeDocType | null, opts?: ListOpts): Promise<DocumentTemplatePage>;
  /** get_template: GET /document-templates/{id} */
  template(id: string, opts?: ReadOpts): Promise<DocumentTemplate>;
  /** list_builtin_templates: GET /document-templates/builtin */
  builtinTemplates(opts?: ReadOpts): Promise<BuiltinTemplate[]>;
  /** get_template_layout_schema: GET /document-templates/layout-schema — what each designer block can print. */
  templateLayoutSchema(opts?: ReadOpts): Promise<TemplateLayoutSchema>;
  /** create_template: POST /document-templates */
  createTemplate(body: DocumentTemplateCreate, opts?: WriteOpts): Promise<DocumentTemplate>;
  /** update_template: PATCH /document-templates/{id} (If-Match). */
  updateTemplate(id: string, body: DocumentTemplateUpdate, opts: WriteOpts): Promise<DocumentTemplate>;
  /** delete_template: DELETE /document-templates/{id} (If-Match) — archives. */
  archiveTemplate(id: string, opts: WriteOpts): Promise<void>;
  /** restore_template: POST /document-templates/{id}/restore */
  restoreTemplate(id: string): Promise<DocumentTemplate>;
  /** preview_template: POST /document-templates/preview → HTML against sample data. */
  previewTemplate(body: TemplatePreviewRequest, opts?: ReadOpts): Promise<string>;
  /** get_brand: GET /workspace/brand */
  brand(opts?: ReadOpts): Promise<Brand>;
  /** put_logo: PUT /workspace/logo (multipart) */
  uploadLogo(file: Blob, filename?: string): Promise<BrandImage>;
  /** put_letterhead: PUT /workspace/letterhead (multipart) */
  uploadLetterhead(file: Blob, filename?: string): Promise<BrandImage>;

  /* buyer variants (TPL-03) */
  variants(type: ComposeDocType, opts?: ReadOpts): Promise<TemplateVariant[]>;
  createVariant(type: ComposeDocType, body: TemplateVariantCreate, opts?: WriteOpts): Promise<TemplateVariant>;
  updateVariant(type: ComposeDocType, id: string, body: TemplateVariantUpdate, opts: WriteOpts): Promise<TemplateVariant>;
  archiveVariant(type: ComposeDocType, id: string, opts: WriteOpts): Promise<void>;

  /* document sets (DOC-10) */
  documentSets(shipmentId: string | null, opts?: ListOpts): Promise<{ items: DocumentSet[]; next_cursor: string | null }>;
  documentSet(id: string, opts?: ReadOpts): Promise<DocumentSet>;
  createDocumentSet(body: DocumentSetCreate, opts?: WriteOpts): Promise<DocumentSet>;
  updateDocumentSet(id: string, body: DocumentSetUpdate, opts: WriteOpts): Promise<DocumentSet>;
  /** merge_document_set: POST /document-sets/{id}/merge (If-Match). Run again after items change. */
  mergeDocumentSet(id: string, opts?: WriteOpts): Promise<DocumentSet>;
  /** send_document_set: POST /document-sets/{id}/send (202, Idempotency-Key) → the outbound message. */
  sendDocumentSet(id: string, body: DocumentSetSend, opts?: WriteOpts): Promise<DocumentSetSendResult>;
  // set reissue start
  /** reissue_document_set: POST /document-sets/{id}/reissue (If-Match = etagFor(set.version), Idempotency-Key) → the set back in draft and what was redrafted. All or nothing. */
  reissueDocumentSet(id: string, opts: WriteOpts): Promise<DocumentSetReissue>;
  // set reissue end
  archiveDocumentSet(id: string, opts: WriteOpts): Promise<void>;

  /* courier dispatches (DOC-11) */
  dispatches(shipmentId: string | null, opts?: ListOpts): Promise<{ items: CourierDispatch[]; next_cursor: string | null }>;
  dispatch(id: string, opts?: ReadOpts): Promise<CourierDispatch>;
  createDispatch(body: CourierDispatchCreate, opts?: WriteOpts): Promise<CourierDispatch>;
  updateDispatch(id: string, body: CourierDispatchUpdate, opts: WriteOpts): Promise<CourierDispatch>;
  archiveDispatch(id: string, opts: WriteOpts): Promise<void>;
}
