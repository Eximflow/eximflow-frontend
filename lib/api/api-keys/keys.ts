import { opKey } from "@/lib/api/core/ops";

/** Query keys (first segment = the API domain, so `["api-keys"]` refreshes every key list and log). */
export const apiKeyKeys = {
  all: ["api-keys"] as const,
  list: (includeRevoked: boolean) => [...opKey("list_api_keys", { query: { include_revoked: includeRevoked || undefined } }), "infinite"] as const,
  detail: (id: string) => opKey("get_api_key", { path: { api_key_id: id } }),
  requests: (id: string) => [...opKey("list_api_key_requests", { path: { api_key_id: id } }), "infinite"] as const,
  scopes: () => opKey("list_api_scopes"),
};
