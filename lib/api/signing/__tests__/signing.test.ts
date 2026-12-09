import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, setApiMode } from "@/lib/api/core";
import { ApiError } from "@/lib/api/core/errors";
import { setTenantId, setTokenSource } from "@/lib/auth/token";
import { DOCUMENTS_MOCK_IDS, mockDocumentsApi, resetDocumentsMock } from "@/lib/api/documents";
import { etagFor } from "@/lib/api/core/etag";
import { tenantFixture } from "@/lib/api/workspace/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { httpSigningApi, mockSigningApi, MOCK_WRONG_PASSWORD, resetSigningMock, setMockSigningCertificate } from "@/lib/api/signing";
import { formatFingerprint, isUsableCertificate, listedProblems, maySignAs, preferredSignatory, signatureVerdict, signingErrorCode } from "../logic";
import type { SigningCertificate } from "../types";

const SIG = "00000003-0000-4000-8000-000000000099";
const p12 = (name = "signer.p12") => new File([new Uint8Array([0x30, 0x82, 0x01])], name, { type: "application/x-pkcs12" });

const CERT: SigningCertificate = {
  signatory_id: SIG,
  subject: "CN=Synthetic Signer",
  issuer: "CN=Synthetic CA",
  serial: "1F3A",
  not_before: new Date(Date.now() - 86_400_000).toISOString(),
  not_after: new Date(Date.now() + 86_400_000 * 300).toISOString(),
  fingerprint_sha256: "1f3a".padEnd(64, "0"),
  uploaded_at: new Date().toISOString(),
  expired: false,
};

function stubFetch(status = 200, body: unknown = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const problem = status >= 400;
      return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": problem ? "application/problem+json" : "application/json" } });
    }),
  );
  return calls;
}

describe("http adapter", () => {
  let release: () => void;
  beforeEach(() => {
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
  });
  afterEach(() => {
    setApiMode(null);
    setTenantId(null);
    release();
    vi.unstubAllGlobals();
  });

  it("ac1_upload_multipart", async () => {
    const calls = stubFetch(201, CERT);
    const file = p12();
    const res = await httpSigningApi.uploadCertificate(SIG, file, "s3cret-pass");
    expect(res.subject).toBe("CN=Synthetic Signer");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(new RegExp(`/company/signatories/${SIG}/signing-certificate$`));
    expect(calls[0].init.method).toBe("POST");
    const form = calls[0].init.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect((form.get("file") as File).name).toBe("signer.p12");
    expect(form.get("password")).toBe("s3cret-pass");
    // multipart: the browser sets the boundary, so no JSON content type is forced.
    expect(new Headers(calls[0].init.headers).get("Content-Type") ?? "").not.toMatch(/json/);
  });

  it("reads a missing certificate as none, and removes with DELETE", async () => {
    stubFetch(404, { title: "Not found", status: 404, details: { code: "no_certificate" } });
    expect(await httpSigningApi.certificate(SIG)).toBeNull();
    const calls = stubFetch(204);
    await httpSigningApi.removeCertificate(SIG);
    expect(calls[0].init.method).toBe("DELETE");
  });

  it("sends sign in the finalise body and maps signing problems", async () => {
    const calls = stubFetch(200, { document: { id: "d1", shipment_id: null }, closed_approval_ids: [] });
    await httpSigningApi.finalizeSigned("d1", { signatory_id: SIG, reason: "Commercial invoice" });
    expect(calls[0].url).toMatch(/\/documents\/d1\/finalize$/);
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ sign: { signatory_id: SIG, reason: "Commercial invoice" } });
    stubFetch(403, { title: "Forbidden", status: 403, details: { code: "not_signatory" } });
    const err = await httpSigningApi.finalizeSigned("d1", { signatory_id: SIG }).catch((e) => e);
    expect(signingErrorCode(err)).toBe("not_signatory");
  });
});

describe("mock adapter", () => {
  beforeEach(() => {
    setApiMode("mock");
    resetSigningMock();
    resetDocumentsMock();
  });
  afterEach(() => {
    setApiMode(null);
    setCurrentDemo(null);
  });

  it("seeds the default signatory with a valid certificate and agrees with the typed operation", async () => {
    const def = tenantFixture().signatories!.find((s) => s.is_default)!;
    const cert = await mockSigningApi.certificate(def.id);
    expect(isUsableCertificate(cert)).toBe(true);
    expect(await callOp("get_signing_certificate", { path: { signatory_id: def.id } })).toEqual(cert);
    const other = tenantFixture().signatories!.find((s) => !s.is_default)!;
    expect(await mockSigningApi.certificate(other.id)).toBeNull();
  });

  it("refuses a wrong password or a non-PKCS#12 file as certificate_invalid, and an expired one", async () => {
    const e1 = await mockSigningApi.uploadCertificate(SIG, p12(), MOCK_WRONG_PASSWORD).catch((e) => e);
    expect(e1).toBeInstanceOf(ApiError);
    expect(signingErrorCode(e1)).toBe("certificate_invalid");
    expect(signingErrorCode(await mockSigningApi.uploadCertificate(SIG, new File(["x"], "a.pdf"), "x").catch((e) => e))).toBe("certificate_invalid");
    expect(signingErrorCode(await mockSigningApi.uploadCertificate(SIG, p12("expired.p12"), "x").catch((e) => e))).toBe("certificate_expired");
    const ok = await mockSigningApi.uploadCertificate(SIG, p12(), "right");
    expect(ok.signatory_id).toBe(SIG);
    expect(JSON.stringify(ok)).not.toContain("right");
    await mockSigningApi.removeCertificate(SIG);
    expect(await mockSigningApi.certificate(SIG)).toBeNull();
  });

  it("finalises and signs, then lists the signature; no certificate is no_certificate", async () => {
    const id = DOCUMENTS_MOCK_IDS.document("0409-ci");
    const none = await mockSigningApi.finalizeSigned(id, { signatory_id: SIG }).catch((e) => e);
    expect(signingErrorCode(none)).toBe("no_certificate");
    expect(none.status).toBe(404);
    setMockSigningCertificate(SIG, CERT);
    // Clear the demo's blocking finding so the document can be finalised.
    await mockDocumentsApi.updateData(id, { overrides: {}, reason: "Back to the LC's consignee" }, { ifMatch: etagFor(1) });
    const res = await mockSigningApi.finalizeSigned(id, { signatory_id: SIG, reason: "Commercial invoice" });
    // The signed file is the next version: a new document that supersedes the finalised one.
    expect(res.document.id).not.toBe(id);
    expect(res.document).toMatchObject({ supersedes_id: id, signed: true, is_current: true });
    expect(await mockSigningApi.signatures(id)).toEqual([]);
    // The new version resolves through the documents API, signed and current; the finalised one is superseded.
    const opened = await mockDocumentsApi.get(res.document.id);
    expect(opened).toMatchObject({ id: res.document.id, signed: true, is_current: true, supersedes_id: id, version: res.document.version });
    expect(opened.versions.map((v) => v.id)).toEqual(expect.arrayContaining([id, res.document.id]));
    expect((await mockDocumentsApi.get(id)).is_current).toBe(false);
    const sigs = await mockSigningApi.signatures(res.document.id);
    expect(sigs).toHaveLength(1);
    expect(signatureVerdict(sigs[0])).toBe("ok");
    expect(sigs[0].revocation_checked).toBe(false);
  });
});

describe("mock not_signatory", () => {
  beforeEach(() => {
    setApiMode("mock");
    resetSigningMock();
    resetDocumentsMock();
  });
  afterEach(() => {
    setApiMode(null);
    setCurrentDemo(null);
  });

  it("refuses signing as another member's signatory with 403 not_signatory; owners and the linked member pass", async () => {
    const [asha, priya] = tenantFixture().signatories!;
    const id = DOCUMENTS_MOCK_IDS.document("0409-ci");
    // An admin who isn't Asha's member.
    setCurrentDemo("demo_admin");
    const e = await mockSigningApi.finalizeSigned(id, { signatory_id: asha.id }).catch((x) => x);
    expect(signingErrorCode(e)).toBe("not_signatory");
    expect(e.status).toBe(403);
    // Priya's own member gets past the signatory check (and then needs a certificate).
    setCurrentDemo("demo_ops");
    expect(signingErrorCode(await mockSigningApi.finalizeSigned(id, { signatory_id: priya.id }).catch((x) => x))).toBe("no_certificate");
    // An owner may sign as Priya too.
    setCurrentDemo("demo_owner");
    expect(signingErrorCode(await mockSigningApi.finalizeSigned(id, { signatory_id: priya.id }).catch((x) => x))).toBe("no_certificate");
  });
});

describe("rules", () => {
  it("an owner may sign as anyone; others only as the signatory linked to them", () => {
    const members = [{ membership_id: "m1", user_id: "u1" }];
    expect(maySignAs({ membership_id: null }, { user_id: "u9", role: "owner" }, null)).toBe(true);
    expect(maySignAs({ membership_id: "m1" }, { user_id: "u1", role: "operations" }, members)).toBe(true);
    expect(maySignAs({ membership_id: "m1" }, { user_id: "u2", role: "admin" }, members)).toBe(false);
    expect(maySignAs({ membership_id: null }, { user_id: "u1", role: "operations" }, members)).toBe(false);
    expect(maySignAs({ membership_id: "m1" }, null, members)).toBe(false);
  });

  it("a certificate is usable only while unexpired", () => {
    expect(isUsableCertificate(CERT)).toBe(true);
    expect(isUsableCertificate({ ...CERT, expired: true })).toBe(false);
    expect(isUsableCertificate({ ...CERT, not_after: new Date(Date.now() - 1000).toISOString() })).toBe(false);
    expect(isUsableCertificate(null)).toBe(false);
  });

  it("verdicts, problems, fingerprint and preferred signatory", () => {
    expect(signatureVerdict({ valid: true, intact: true, covers_whole_document: false })).toBe("warn");
    expect(signatureVerdict({ valid: false, intact: true, covers_whole_document: true })).toBe("block");
    expect(signatureVerdict({ valid: true, intact: false, covers_whole_document: true })).toBe("block");
    expect(listedProblems({ problems: ["not_whole_document", "revocation_not_checked"] })).toEqual(["not_whole_document"]);
    expect(formatFingerprint("1f3a0b")).toBe("1F:3A:0B");
    expect(preferredSignatory([{ id: "a", is_default: false }, { id: "b", is_default: true }])?.id).toBe("b");
    expect(preferredSignatory([])).toBeNull();
  });
});
