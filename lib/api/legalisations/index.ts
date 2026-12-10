/**
 * DOC-15 Legalisation of a shipment's documents: interface, http + mock adapters, hooks, rules.
 *   import { useLegalisations, useUpdateLegalisationStep } from "@/lib/api/legalisations";
 */
import { legalisationsHttp } from "./http";
import { legalisationsMock } from "./mock";

export type * from "./api";
export type * from "./types";
export { STEP_KINDS, JOB_STATUSES, STEP_STATUSES, LEGALISATION_ERROR_CODES } from "./types";
export * from "./logic";
export { legalisationKeys } from "./keys";
export { legalisationsHttp, legalisationsMock };
export { resetLegalisationsMock, seedLegalisationDemo } from "./mock";
export { legalisationsApi } from "./adapter";
export * from "./hooks";
