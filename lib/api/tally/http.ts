/** Tally over the typed operations (real paths and schema types from openapi.json). */
import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import type { Schema } from "@/lib/api/core/typed";
import type { TallyApi } from "./api";

type RetryBody = Schema<"RetryRequest"> | null;

export const tallyHttp: TallyApi = {
  status: () => callOp("get_tally_status"),
  mappings: () => callOp("get_tally_mappings"),
  saveMappings: (body, version) => callOp("set_tally_mappings", { body, ifMatch: etagFor(version) }),
  refreshMasters: () => callOp("refresh_tally_masters"),
  syncLog: (query = {}) => callOp("list_tally_sync_log", { query }),
  syncItem: (id) => callOp("get_tally_sync_item", { path: { tally_sync_item_id: id } }),
  // The generated type requires `body`, but the backend treats a missing body as RetryRequest() (a plain retry).
  retry: (id, opts) => callOp("retry_tally_sync_item", { path: { tally_sync_item_id: id }, body: (opts?.confirmInTally ? { confirm_in_tally: true } : undefined) as RetryBody }),
  reviews: (query = {}) => callOp("list_tally_reviews", { query }),
  resolveReview: (id, body) => callOp("resolve_tally_review", { path: { tally_review_id: id }, body }),
  bridgeKeys: (query = {}) => callOp("list_tally_bridge_keys", { query }),
  createBridgeKey: (label) => callOp("create_tally_bridge_key", { body: { label } }),
  rotateBridgeKey: (id, body) => callOp("rotate_tally_bridge_key", { path: { bridge_key_id: id }, body: { overlap_hours: body?.overlap_hours ?? 24, ...(body?.label ? { label: body.label } : {}) } }),
  revokeBridgeKey: (id) => callOp("revoke_tally_bridge_key", { path: { bridge_key_id: id } }),
};
