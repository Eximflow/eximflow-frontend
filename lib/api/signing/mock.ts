/**
 * Mock signing: certificates per signatory and signatures per document, synthetic and relative to now. Behaves like
 * the API: a wrong password or unreadable file is 422 `certificate_invalid`, an expired one 422
 * `certificate_expired`, signing without a certificate 404 `no_certificate`, signing as someone else's signatory
 * (not an owner) 403 `not_signatory`. A signed finalise answers the NEXT version (a new document id, `signed: true`),
 * like the API. The password is checked and dropped, never kept. Registered behind the generic typed operations too, so `callOp` gets the same data.
 */
import { DAY, fromNow, mockError, mockResponse } from "@/lib/api/core/mock";
import { defineMockOp } from "@/lib/api/core/ops";
import { mockDocumentsApi } from "@/lib/api/documents/mock/adapter";
import { mockActor, mockUuid } from "@/lib/api/setup/mock-kit";
import { tenantFixture } from "@/lib/api/workspace/fixtures";
import { mockTenant } from "@/lib/api/workspace/mock";
import type { SigningApi } from "./api";
import { isUsableCertificate } from "./logic";
import type { DocumentSignature, SigningCertificate } from "./types";

/** A wrong password in the demo (any other password opens the file). */
export const MOCK_WRONG_PASSWORD = "wrong";

const certs = new Map<string, SigningCertificate>();
const signatures = new Map<string, DocumentSignature[]>();
let serial = 0x1f3a;

function hex(seed: number): string {
  let out = "";
  let x = seed >>> 0;
  while (out.length < 64) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    out += (x >>> 8).toString(16).padStart(6, "0");
  }
  return out.slice(0, 64);
}

function cert(signatoryId: string, cn: string, opts: { from: number; to: number; uploaded: number }): SigningCertificate {
  serial += 1;
  return {
    signatory_id: signatoryId,
    subject: `CN=${cn}, O=Meridian Exports Private Limited, C=IN`,
    issuer: "CN=Synthetic Demo Signing CA, O=EximFlow Demo",
    serial: serial.toString(16).toUpperCase(),
    not_before: fromNow(opts.from),
    not_after: fromNow(opts.to),
    fingerprint_sha256: hex(serial),
    uploaded_at: fromNow(opts.uploaded),
    expired: opts.to <= 0,
  };
}

/** The demo company's default signatory holds a valid certificate; the others have none. */
export function resetSigningMock(): void {
  certs.clear();
  signatures.clear();
  serial = 0x1f3a;
  const first = tenantFixture().signatories?.find((s) => s.is_default);
  if (first) certs.set(first.id, cert(first.id, first.name, { from: -200 * DAY, to: 355 * DAY, uploaded: -30 * DAY }));
}
resetSigningMock();

/** Test hook: put a certificate (or none) on a signatory. */
export function setMockSigningCertificate(signatoryId: string, value: SigningCertificate | null): void {
  if (value) certs.set(signatoryId, value);
  else certs.delete(signatoryId);
}

/** Test hook: the signatures a document's file carries. */
export function setMockDocumentSignatures(documentId: string, list: DocumentSignature[]): void {
  signatures.set(documentId, list);
}

function nameOf(file: Blob): string {
  return typeof (file as File).name === "string" ? (file as File).name : "";
}

function upload(signatoryId: string, file: Blob | null, password: string): SigningCertificate {
  const name = file ? nameOf(file) : "";
  if (!file || file.size === 0 || !/\.(p12|pfx)$/i.test(name) || password === MOCK_WRONG_PASSWORD) {
    throw mockError(422, "Couldn't open this certificate - check the file and password.", { code: "certificate_invalid" });
  }
  if (/expired/i.test(name)) throw mockError(422, "This certificate has expired.", { code: "certificate_expired" });
  const row = cert(signatoryId, "Synthetic Signer", { from: -DAY, to: 365 * DAY, uploaded: 0 });
  certs.set(signatoryId, row);
  return row;
}

function remove(signatoryId: string): void {
  if (!certs.has(signatoryId)) throw mockError(404, "This signatory has no signing certificate.", { code: "no_certificate" }, "Not found");
  certs.delete(signatoryId);
}

function cn(subject: string): string | null {
  return /CN=([^,]+)/.exec(subject)?.[1]?.trim() ?? null;
}

export const mockSigningApi: SigningApi = {
  certificate: (signatoryId) => mockResponse(certs.get(signatoryId) ?? null),
  uploadCertificate: async (signatoryId, file, password) => mockResponse(upload(signatoryId, file, password)),
  removeCertificate: async (signatoryId) => {
    remove(signatoryId);
    await mockResponse(null);
  },
  signatures: (documentId) => mockResponse(signatures.get(documentId) ?? []),
  finalizeSigned: async (documentId, sign) => {
    const actor = mockActor();
    const signatory = mockTenant().signatories?.find((s) => s.id === sign.signatory_id);
    if (actor.role !== "owner" && (!signatory || signatory.membership_id !== actor.membership_id)) {
      throw mockError(403, "Only this signatory's member or an owner can sign as them.", { code: "not_signatory" }, "Forbidden");
    }
    const c = certs.get(sign.signatory_id);
    if (!c) throw mockError(404, "This signatory has no signing certificate.", { code: "no_certificate" }, "Not found");
    if (!isUsableCertificate(c)) throw mockError(422, "This signatory's certificate has expired.", { code: "certificate_expired" });
    const locked = await mockDocumentsApi.finalize(documentId);
    // The signed file is the next version of the document: a new id that supersedes the finalised one.
    // (The documents mock keeps no record of it, so the demo can't open that version yet.)
    const res = {
      ...locked,
      document: { ...locked.document, id: mockUuid(), version: locked.document.version + 1, supersedes_id: locked.document.id, is_current: true, signed: true },
    };
    const sig: DocumentSignature = {
      field_name: "Signature1",
      signer_name: cn(c.subject),
      certificate_subject: c.subject,
      certificate_fingerprint_sha256: c.fingerprint_sha256,
      signed_at: new Date().toISOString(),
      valid: true,
      intact: true,
      covers_whole_document: true,
      revocation_checked: false,
      problems: ["chain_not_verified", "revocation_not_checked"],
    };
    signatures.set(res.document.id, [sig]);
    return res;
  },
};

let registered = false;

export function registerSigningMocks(): void {
  if (registered) return;
  registered = true;
  defineMockOp("get_signing_certificate", ({ path }) => {
    const c = certs.get(path!.signatory_id);
    if (!c) throw mockError(404, "This signatory has no signing certificate.", { code: "no_certificate" }, "Not found");
    return mockResponse(c);
  });
  defineMockOp("upload_signing_certificate", ({ path, form }) => {
    const file = form?.get("file");
    const password = form?.get("password");
    return mockResponse(upload(path!.signatory_id, file instanceof Blob ? file : null, typeof password === "string" ? password : ""));
  });
  defineMockOp("remove_signing_certificate", async ({ path }) => {
    remove(path!.signatory_id);
    return undefined as never;
  });
  defineMockOp("list_document_signatures", ({ path }) => mockResponse(signatures.get(path!.document_id) ?? []));
  // finalize_document stays with the documents mock (one source of truth); signing goes through finalizeSigned.
}
