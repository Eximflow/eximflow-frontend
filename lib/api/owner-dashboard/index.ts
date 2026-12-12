/**
 * Owner dashboard (HOM-04): interface, typed call (`callOp`, which runs `./mock` in mock mode) and query keys.
 * Hooks live in `./hooks`.
 */
import { ownerDashboardHttp, ownerProfitHttp } from "./http";
import { ownerDashboardMock, ownerProfitMock } from "./mock";

export type * from "./api";
export * from "./types";
export { ownerDashboardKeys, ownerProfitKey } from "./keys";
export { ownerDashboardFixture, ownerProfitFixture } from "./fixtures";
export { ownerDashboardHttp, ownerDashboardMock, ownerProfitHttp, ownerProfitMock };

/** One adapter: the typed call dispatches to the registered mock handler in mock mode. */
export const ownerDashboardApi = ownerDashboardHttp;

/** The shipment profit card's adapter (#246), the same way. */
export const ownerProfitApi = ownerProfitHttp;
