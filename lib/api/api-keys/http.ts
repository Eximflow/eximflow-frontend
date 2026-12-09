import { callOp } from "@/lib/api/core/ops";
import type { ApiKeysApi } from "./api";

/** The typed calls by operationId; in mock mode `callOp` runs the handlers in `./mock`. */
export const apiKeysHttp: ApiKeysApi = {
  list: (query = {}) => callOp("list_api_keys", { query }),
  get: (api_key_id) => callOp("get_api_key", { path: { api_key_id } }),
  create: (body, idempotencyKey) => callOp("create_api_key", { body, idempotencyKey }),
  update: (api_key_id, body, ifMatch) => callOp("update_api_key", { path: { api_key_id }, body, ifMatch }),
  rotate: (api_key_id, overlap_hours, idempotencyKey) => callOp("rotate_api_key", { path: { api_key_id }, body: { overlap_hours }, idempotencyKey }),
  revoke: (api_key_id, idempotencyKey) => callOp("revoke_api_key", { path: { api_key_id }, idempotencyKey }),
  requests: (api_key_id, query = {}) => callOp("list_api_key_requests", { path: { api_key_id }, query }),
  scopes: () => callOp("list_api_scopes"),
};
