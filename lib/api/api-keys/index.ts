/**
 * Workspace API keys (SET-19, ADR 0146): interface, typed calls (`callOp`, which runs `./mock` in mock mode),
 * query keys and rules. Hooks live in `./hooks`.
 */
import { registerStreamInvalidation } from "@/lib/api/stream";
import { apiKeysHttp } from "./http";
import { apiKeysMock } from "./mock";

export type * from "./api";
export * from "./logic";
export { apiKeyKeys } from "./keys";
export { apiKeysHttp, apiKeysMock };

/** One adapter: the typed calls dispatch to the registered mock handlers in mock mode. */
export const apiKeysApi = apiKeysHttp;

// `api_key.created|updated|rotated|revoked` (backend `_log`): refresh the lists and logs.
registerStreamInvalidation("api_key.", () => [["api-keys"]]);
