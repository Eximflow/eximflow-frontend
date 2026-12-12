/**
 * Owed by the government (HOM-04): interface, typed calls (`callOp`, which runs `./mock` in mock mode), query keys
 * and rules. Hooks live in `./hooks`.
 */
import { governmentOwedHttp } from "./http";
import { governmentOwedMock } from "./mock";

export type * from "./api";
export * from "./types";
export * from "./logic";
export { governmentOwedKeys, governmentOwedQuery } from "./keys";
export { governmentOwedHttp, governmentOwedMock };

/** One adapter: the typed call dispatches to the registered mock handler in mock mode. */
export const governmentOwedApi = governmentOwedHttp;
