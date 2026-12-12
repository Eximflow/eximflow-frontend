/**
 * Alerts (HOM-04): interface, typed calls (`callOp`, which runs `./mock` in mock mode), query keys and rules.
 * Hooks live in `./hooks`.
 */
import { alertsHttp } from "./http";
import { alertsMock } from "./mock";

export type * from "./api";
export * from "./types";
export * from "./logic";
export { alertKeys, alertsQuery } from "./keys";
export { alertsHttp, alertsMock };

/** One adapter: the typed calls dispatch to the registered mock handlers in mock mode. */
export const alertsApi = alertsHttp;
