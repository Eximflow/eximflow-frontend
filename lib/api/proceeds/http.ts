/** Proceeds over the typed operations (realisation, remittances, certificates, extension / write-off requests). */
import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import type { ProceedsApi } from "./api";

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
  requests: (query) => callOp("list_realisation_requests", { query }),
  createRequest: (body, opts) => callOp("create_realisation_request", { body, idempotencyKey: opts?.idempotencyKey }),
  updateRequest: (id, body, version) => callOp("update_realisation_request", { path: { realisation_request_id: id }, body, ifMatch: etagFor(version) }),
  draftRequestLetter: (id) => callOp("draft_realisation_request_letter", { path: { realisation_request_id: id } }),
  sendRequest: (id, body, version) => callOp("send_realisation_request", { path: { realisation_request_id: id }, body, ifMatch: etagFor(version) }),
  // --- #353 countdown
  exportProceeds: (query) => callOp("list_export_proceeds", { query }),
  exportProceedsDetail: (id) => callOp("get_export_proceeds", { path: { declaration_id: id } }),
  // --- end #353
  // --- bank view (#488)
  bankConfirmation: (id) => callOp("get_proceeds_bank_confirmation", { path: { declaration_id: id } }),
  putBankConfirmation: (id, body, version) => callOp("put_proceeds_bank_confirmation", { path: { declaration_id: id }, body, ifMatch: version === undefined ? undefined : etagFor(version) }),
  // --- end bank view
};
