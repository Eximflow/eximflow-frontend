/**
 * Signing (E08, DOC-06): signatories' signing certificates (company settings) and the signatures in a document's
 * file (document viewer); "Sign digitally" on finalise.
 *
 *   import { useSigningCertificate, useUploadSigningCertificate, useDocumentSignatures, useSignableSignatories } from "@/lib/api/signing";
 *   import { signatureVerdict, signingErrorCode } from "@/lib/api/signing/logic";
 */
export type * from "./types";
export type { SigningApi } from "./api";
export { signingApi } from "./adapter";
export { httpSigningApi } from "./http";
export { mockSigningApi, resetSigningMock, setMockSigningCertificate, setMockDocumentSignatures, MOCK_WRONG_PASSWORD } from "./mock";
export { signingKeys } from "./keys";
export * from "./hooks";
