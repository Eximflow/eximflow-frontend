/**
 * Proceeds (RLS-01…05): realisation of export proceeds, inward remittances and their mapping, realisation
 * certificates, and extension / write-off requests. Contract types and the interface.
 * Scheme, stage names and labels come from the country pack through each record; nothing here is India-only.
 */
import type { QueryOf, Schema } from "@/lib/api/core/typed";

export type Realisation = Schema<"RealisationRead">;
export type RealisationPage = Schema<"Page_RealisationRead_">;
export type RealisationStatus = Schema<"RealisationStatus">;
export type RealisationStage = Schema<"StageRead">;
export type StageRecord = Schema<"StageRecord">;
export type Remittance = Schema<"RemittanceRead">;
export type RemittanceDetail = Schema<"RemittanceDetail">;
export type RemittancePage = Schema<"Page_RemittanceRead_">;
export type RemittanceStatus = Schema<"RemittanceStatus">;
export type RemittanceCreate = Schema<"RemittanceCreate">;
export type RemittanceAllocate = Schema<"RemittanceAllocate">;
export type RemittanceLine = Schema<"RemittanceLine">;
export type RemittanceAllocation = Schema<"RemittanceAllocationRead">;
export type Certificate = Schema<"app__schemas__payments__CertificateRead">;
export type CertificatePage = Schema<"Page_CertificateRead_">;
export type CertificateMatch = Schema<"CertificateMatch">;
export type CertificateImportResult = Schema<"CertificateImportResult">;

export type RealisationQuery = QueryOf<"/realisations">;
export type RemittanceQuery = QueryOf<"/irms">;
export type CertificateQuery = QueryOf<"/ebrcs">;

// ---------------------------------------------------------------- RLS-05 realisation requests (generated)

export type RealisationRequestKind = Schema<"RealisationRequestKind">;
export type RealisationRequestStatus = Schema<"RealisationRequestStatus">;
/** A request as the API returns it: its refs, status, letter and approval, and the backend's `warnings[]`. */
export type RealisationRequest = Schema<"RealisationRequestRead">;
export type RealisationRequestPage = Schema<"Page_RealisationRequestRead_">;
export type RealisationRequestWarning = Schema<"RequestWarningRead">;
export type RealisationRequestRule = Schema<"RealisationRequestRuleInfo">;
export type RealisationRequestUpdate = Schema<"RealisationRequestUpdate">;
export type RealisationRequestSend = Schema<"RealisationRequestSend">;
export type RealisationRequestQuery = QueryOf<"/realisation-requests">;
/** What the form asks (the records chosen); the create body also names their invoices (`invoice_ids`, the API's key). */
export interface RealisationRequestForm {
  kind: RealisationRequestKind;
  realisation_ids: string[];
  reason: string;
  requested_date?: string | null;
  amount?: string | null;
}
export type RealisationRequestCreate = Schema<"RealisationRequestCreate-Input">;

// --- #353 countdown
export type ExportProceedsPage = Schema<"ExportProceedsPage">;
export type ExportProceedsRow = Schema<"ExportProceedsRow">;
export type ExportProceedsDetail = Schema<"ExportProceedsDetail">;
export type ProceedsBand = Schema<"ProceedsBand">;
export type BandTotal = Schema<"BandTotal">;
export type ChainStep = Schema<"ChainStep">;
export type DueDateBasis = Schema<"DueDateBasis">;
export type NextAction = Schema<"NextAction">;
export type OpenRequestRef = Schema<"OpenRequestRef">;
export type RequestDraft = Schema<"RequestDraft">;
export type CautionRule = Schema<"CautionRuleRead">;
export type ExportProceedsQuery = QueryOf<"/export-proceeds">;
// --- end #353

// --- bank view (#488)
export type ProceedsBankConfirmation = Schema<"ProceedsBankConfirmationRead">;
export type ProceedsBankConfirmationWrite = Schema<"ProceedsBankConfirmationWrite">;
export type BankProceedsStatus = Schema<"BankProceedsStatus">;
// --- end bank view

export interface WriteOptions {
  idempotencyKey?: string;
}

export interface ProceedsApi {
  realisations(query?: RealisationQuery): Promise<RealisationPage>;
  /** Record the next manual stage (bank advice, filing, certificate). `version` optional (If-Match). */
  recordStage(id: string, body: StageRecord, version?: number): Promise<Realisation>;
  remittances(query?: RemittanceQuery): Promise<RemittancePage>;
  remittance(id: string): Promise<RemittanceDetail>;
  createRemittance(body: RemittanceCreate, opts?: WriteOptions): Promise<RemittanceDetail>;
  /** `version` is the remittance's version from the last read; it goes out as If-Match (the backend refuses without it). */
  allocateRemittance(id: string, body: RemittanceAllocate, version: number, opts?: WriteOptions): Promise<RemittanceDetail>;
  undoRemittanceAllocation(id: string, allocationId: string, version: number, reason?: string | null): Promise<RemittanceDetail>;
  certificates(query?: CertificateQuery): Promise<CertificatePage>;
  /** Upload the issuer's certificate file (India: the DGFT e-BRC export). */
  importCertificates(file: File | Blob, opts?: WriteOptions): Promise<CertificateImportResult>;
  requests(query?: RealisationRequestQuery): Promise<RealisationRequestPage>;
  createRequest(body: RealisationRequestCreate, opts?: WriteOptions): Promise<RealisationRequest>;
  /** `version` goes out as If-Match. */
  updateRequest(id: string, body: RealisationRequestUpdate, version: number): Promise<RealisationRequest>;
  /** Draft (or redraft) the bank letter; the request gets its `letter_document_id`. */
  draftRequestLetter(id: string): Promise<RealisationRequest>;
  /** Propose sending the finalised letter: one pending approval (`approval_id`); the request becomes `sent` once it is delivered. */
  sendRequest(id: string, body: RealisationRequestSend, version: number): Promise<RealisationRequest>;
  // --- #353 countdown
  /** Every open shipping bill with its chain, days left and risk band (server-sorted, with band totals). */
  exportProceeds(query?: ExportProceedsQuery): Promise<ExportProceedsPage>;
  exportProceedsDetail(declarationId: string): Promise<ExportProceedsDetail>;
  // --- end #353
  // --- bank view (#488)
  /** The bank's view recorded for a shipping bill; 404 `bank_confirmation_not_found` when none is recorded. */
  bankConfirmation(declarationId: string): Promise<ProceedsBankConfirmation>;
  /** Record the bank's view: no `version` creates it (201); the recorded `version` replaces it (If-Match). */
  putBankConfirmation(declarationId: string, body: ProceedsBankConfirmationWrite, version?: number): Promise<ProceedsBankConfirmation>;
  // --- end bank view
}
