/** Signing certificates (company → signatories) and document signatures (DOC-06). Types from the contract. */
import type { Schema } from "@/lib/api/core/typed";

/** A signatory's certificate: public facts only (the key never leaves the server's encrypted store). */
export type SigningCertificate = Schema<"SigningCertificateRead">;
/** One signature in a document's current file, checked offline by the server. */
export type DocumentSignature = Schema<"SignatureInfo">;
/** `sign` in the body of `POST /documents/{id}/finalize`. */
export type SignRequest = Schema<"SignRequest">;
export type FinalizeResult = Schema<"FinalizeResult">;
export type Signatory = Schema<"Signatory">;

/** How a signature reads at a glance: a check mark only when it is valid, intact and covers the whole file. */
export type SignatureVerdict = "ok" | "warn" | "block";
