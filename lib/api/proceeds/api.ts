/**
 * Proceeds (RLS-01…05): realisation of export proceeds, inward remittances and their mapping, realisation
 * certificates, and extension / write-off requests. Contract types, P1 types (`// MOCK:`) and the interface.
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

// ---------------------------------------------------------------- RLS-05 (P1) `// MOCK: /realisation-requests`

export type RealisationRequestKind = "extension" | "write_off" | "reduction";
export type RealisationRequestStatus = "draft" | "sent" | "approved" | "rejected" | "withdrawn";

export interface RealisationRequest {
  id: string;
  ref: string;
  kind: RealisationRequestKind;
  kind_label: string;
  status: RealisationRequestStatus;
  status_label: string;
  realisation_ids: string[];
  declaration_refs: string[];
  reason: string;
  /** Extension: the new date asked for. */
  requested_date: string | null;
  /** Write-off / reduction: the amount asked for, in `currency`. */
  amount: string | null;
  currency: string | null;
  /** The drafted letter to the bank (documents module). */
  letter_document_id: string | null;
  /** The approval that sends the letter; nothing goes out without it. */
  approval_id: string | null;
  bank_reference: string | null;
  decided_on: string | null;
  version: number;
  created_at: string;
}

export interface RealisationRequestCreate {
  kind: RealisationRequestKind;
  realisation_ids: string[];
  reason: string;
  requested_date?: string | null;
  amount?: string | null;
}

export interface RealisationRequestUpdate {
  status?: RealisationRequestStatus;
  reason?: string;
  requested_date?: string | null;
  amount?: string | null;
  bank_reference?: string | null;
  decided_on?: string | null;
}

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
  requests(): Promise<{ items: RealisationRequest[]; next_cursor: string | null }>;
  createRequest(body: RealisationRequestCreate, opts?: WriteOptions): Promise<RealisationRequest>;
  updateRequest(id: string, body: RealisationRequestUpdate, version: number): Promise<RealisationRequest>;
}
