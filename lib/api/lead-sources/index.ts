/**
 * Lead sources (LEAD-01, backend #316): interface, typed calls (`callOp`, which runs `./mock` in mock mode), query
 * keys and rules. Hooks live in `./hooks`.
 */
import { registerStreamInvalidation } from "@/lib/api/stream/registry";
import { leadSourcesHttp } from "./http";
import { leadSourcesMock } from "./mock";

export type * from "./api";
export * from "./logic";
export { leadSourceKeys } from "./keys";
export { leadSourcesHttp, leadSourcesMock };

/** One adapter: the typed calls dispatch to the registered mock handlers in mock mode. */
export const leadSourcesApi = leadSourcesHttp;

// `lead_source.created|updated|archived|secret_rotated` (backend `_log`): refresh the list.
registerStreamInvalidation("lead_source.", () => [["lead-sources"]]);
