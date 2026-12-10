/** Proceeds over the typed operations; extension / write-off requests call the API_PLAN §12 path (not in openapi.json yet). */
import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import { request } from "@/lib/api/core/http";
import type { ProceedsApi, RealisationRequest } from "./api";

export const proceedsHttp: ProceedsApi = {
  realisations: (query) => callOp("list_realisations", { query }),
  recordStage: (id, body, version) => callOp("record_realisation_stage", { path: { realisation_id: id }, body, ifMatch: version === undefined ? undefined : etagFor(version) }),
  remittances: (query) => callOp("list_irms", { query }),
  remittance: (id) => callOp("get_irm", { path: { irm_id: id } }),
  createRemittance: (body, opts) => callOp("create_irm", { body, idempotencyKey: opts?.idempotencyKey }),
  allocateRemittance: (id, body, version, opts) => callOp("allocate_irm", { path: { irm_id: id }, body, ifMatch: etagFor(version), idempotencyKey: opts?.idempotencyKey }),
  undoRemittanceAllocation: (id, allocationId, version, reason) => callOp("undo_irm_allocation", { path: { irm_id: id, allocation_id: allocationId }, query: { reason: reason || undefined }, ifMatch: etagFor(version) }),
  certificates: (query) => callOp("list_ebrcs", { query }),
  importCertificates: (file, opts) => {
    const form = new FormData();
    form.append("file", file);
    return callOp("import_ebrcs", { form, idempotencyKey: opts?.idempotencyKey });
  },
  // MOCK: GET /realisation-requests not in openapi.json (API_PLAN §12 RLS-05, status "new").
  requests: () => request<{ items: RealisationRequest[]; next_cursor: string | null }>("/realisation-requests"),
  // MOCK: POST /realisation-requests not in openapi.json.
  createRequest: (body, opts) => request<RealisationRequest>("/realisation-requests", { method: "POST", body, idempotencyKey: opts?.idempotencyKey }),
  // MOCK: PATCH /realisation-requests/{id} not in openapi.json.
  updateRequest: (id, body, version) => request<RealisationRequest>(`/realisation-requests/${encodeURIComponent(id)}`, { method: "PATCH", body, ifMatch: etagFor(version) }),
};
