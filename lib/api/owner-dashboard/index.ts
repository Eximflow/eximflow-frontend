/**
 * Owner dashboard (HOM-04): interface, typed call (`callOp`, which runs `./mock` in mock mode) and query keys.
 * Hooks live in `./hooks`.
 */
import { ownerDashboardHttp } from "./http";
import { ownerDashboardMock } from "./mock";

export type * from "./api";
export * from "./types";
export { ownerDashboardKeys } from "./keys";
export { ownerDashboardFixture } from "./fixtures";
export { ownerDashboardHttp, ownerDashboardMock };

/** One adapter: the typed call dispatches to the registered mock handler in mock mode. */
export const ownerDashboardApi = ownerDashboardHttp;
