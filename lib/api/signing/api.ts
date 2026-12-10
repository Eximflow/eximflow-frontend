import type { DocumentSignature, FinalizeResult, SignRequest, SigningCertificate } from "./types";

type ReadOpts = { signal?: AbortSignal };

export interface SigningApi {
  /** get_signing_certificate: GET /company/signatories/{id}/signing-certificate (404 → null: none on file). */
  certificate(signatoryId: string, opts?: ReadOpts): Promise<SigningCertificate | null>;
  /**
   * upload_signing_certificate: POST multipart `file` + `password`. The password is used for this one request and
   * never kept: not in state, storage, caches or logs.
   */
  uploadCertificate(signatoryId: string, file: Blob, password: string): Promise<SigningCertificate>;
  /** remove_signing_certificate: DELETE (the server archives it; documents are no longer signed with it). */
  removeCertificate(signatoryId: string): Promise<void>;
  /** list_document_signatures: GET /documents/{id}/signatures */
  signatures(documentId: string, opts?: ReadOpts): Promise<DocumentSignature[]>;
  /** finalize_document with `sign`: lock the document and sign the finalised PDF as the signatory. */
  finalizeSigned(documentId: string, sign: SignRequest, opts?: { idempotencyKey?: string }): Promise<FinalizeResult>;
}
