import { isApiError } from "@/lib/api/core/errors";
import { api } from "@/lib/api/core/typed";
import type { SigningApi } from "./api";

const CERT = "/company/signatories/{signatory_id}/signing-certificate" as const;

export const httpSigningApi: SigningApi = {
  certificate: async (signatoryId, opts) => {
    try {
      return await api.get(CERT, { path: { signatory_id: signatoryId }, signal: opts?.signal });
    } catch (e) {
      if (isApiError(e, "not_found")) return null;
      throw e;
    }
  },
  uploadCertificate: (signatoryId, file, password) => {
    // Built here and dropped with the request: the password lives only in this FormData.
    const form = new FormData();
    form.append("file", file);
    form.append("password", password);
    return api.post(CERT, { path: { signatory_id: signatoryId }, form });
  },
  removeCertificate: async (signatoryId) => {
    await api.delete(CERT, { path: { signatory_id: signatoryId } });
  },
  signatures: (documentId, opts) => api.get("/documents/{document_id}/signatures", { path: { document_id: documentId }, signal: opts?.signal }),
  finalizeSigned: (documentId, sign, opts) => api.post("/documents/{document_id}/finalize", { path: { document_id: documentId }, body: { sign }, idempotencyKey: opts?.idempotencyKey }),
};
