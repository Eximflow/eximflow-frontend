/** Pure rules for signing: who may sign as whom, whether a certificate is usable, how a signature reads. */
import { isApiError } from "@/lib/api/core/errors";
import type { DocumentSignature, Signatory, SignatureVerdict, SigningCertificate } from "./types";

/** Problem codes the signing endpoints answer with (each has its own message). */
export const SIGNING_ERROR_CODES = ["certificate_invalid", "certificate_expired", "not_signatory", "sign_requires_final", "no_certificate"] as const;
export type SigningErrorCode = (typeof SIGNING_ERROR_CODES)[number];

export function signingErrorCode(err: unknown): SigningErrorCode | null {
  if (!isApiError(err)) return null;
  const code = err.code;
  return (SIGNING_ERROR_CODES as readonly string[]).includes(code ?? "") ? (code as SigningErrorCode) : null;
}

/** A certificate that can sign now: on file, not flagged expired and still within its validity. */
export function isUsableCertificate(cert: SigningCertificate | null | undefined, now: number = Date.now()): cert is SigningCertificate {
  if (!cert || cert.expired) return false;
  const from = Date.parse(cert.not_before);
  const to = Date.parse(cert.not_after);
  return (Number.isNaN(from) || from <= now) && (Number.isNaN(to) || to > now);
}

export interface Signer {
  user_id: string;
  role: string;
}

/**
 * Whether `me` may sign as this signatory: an owner may sign as anyone; otherwise only the member the signatory is
 * linked to. The server enforces the same rule (403 `not_signatory`); hiding the option is courtesy.
 */
export function maySignAs(signatory: Pick<Signatory, "membership_id">, me: Signer | null | undefined, members: readonly { membership_id: string; user_id: string }[] | null | undefined): boolean {
  if (!me) return false;
  if (me.role === "owner") return true;
  if (!signatory.membership_id || !members) return false;
  return members.some((m) => m.membership_id === signatory.membership_id && m.user_id === me.user_id);
}

/** The signatory to preselect: the default one when it can sign, else the first that can. */
export function preferredSignatory<S extends Pick<Signatory, "id" | "is_default">>(list: readonly S[]): S | null {
  return list.find((s) => s.is_default) ?? list[0] ?? null;
}

/** A check mark only when valid, intact and covering the whole document; broken or unsound is `block`; else `warn`. */
export function signatureVerdict(sig: Pick<DocumentSignature, "valid" | "intact" | "covers_whole_document">): SignatureVerdict {
  if (sig.valid && sig.intact && sig.covers_whole_document) return "ok";
  if (!sig.valid || !sig.intact) return "block";
  return "warn";
}

/** Problems to list under a signature (revocation has its own note, so it isn't repeated). */
export function listedProblems(sig: Pick<DocumentSignature, "problems">): string[] {
  return sig.problems.filter((p) => p !== "revocation_not_checked");
}

/** "1F:3A:…" style grouping of a hex SHA-256 fingerprint, for reading aloud or comparing. */
export function formatFingerprint(hex: string): string {
  const clean = hex.replace(/[^0-9a-f]/gi, "").toUpperCase();
  return clean.match(/.{1,2}/g)?.join(":") ?? hex;
}

/** PKCS#12 by name or type: `.p12` / `.pfx` (browsers often give no type for these). */
export const CERTIFICATE_ACCEPT = ".p12,.pfx,application/x-pkcs12";
export const CERTIFICATE_MAX_BYTES = 1024 * 1024;
