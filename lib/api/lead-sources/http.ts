import { callOp } from "@/lib/api/core/ops";
import type { LeadSourcesApi } from "./api";

/** The typed calls by operationId; in mock mode `callOp` runs the handlers in `./mock`. */
export const leadSourcesHttp: LeadSourcesApi = {
  list: (query = {}) => callOp("list_lead_sources", { query }),
  get: (source_id) => callOp("get_lead_source", { path: { source_id } }),
  // No Idempotency-Key on create or rotate: a stored replay would have to keep the secret.
  create: (body) => callOp("create_lead_source", { body, idempotencyKey: false }),
  update: (source_id, body, ifMatch) => callOp("update_lead_source", { path: { source_id }, body, ifMatch }),
  archive: (source_id) => callOp("archive_lead_source", { path: { source_id } }),
  rotateSecret: (source_id) => callOp("rotate_lead_source_secret", { path: { source_id }, idempotencyKey: false }),
};
