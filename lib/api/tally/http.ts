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
  // A plain retry sends no body (the contract types it `RetryRequest | null`; an absent body is the same to the server).
  retry: (id, opts) => callOp("retry_tally_sync_item", { path: { tally_sync_item_id: id }, body: (opts?.confirmInTally ? { confirm_in_tally: true } : undefined) as RetryBody }),
  bridgeKeys: (query = {}) => callOp("list_tally_bridge_keys", { query }),
  createBridgeKey: (label) => callOp("create_tally_bridge_key", { body: { label } }),
  rotateBridgeKey: (id, body) => callOp("rotate_tally_bridge_key", { path: { bridge_key_id: id }, body: { overlap_hours: body?.overlap_hours ?? 24, ...(body?.label ? { label: body.label } : {}) } }),
  revokeBridgeKey: (id) => callOp("revoke_tally_bridge_key", { path: { bridge_key_id: id } }),
};
