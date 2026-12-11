/**
 * Money at risk (HOM-04): interface, typed calls (`callOp`, which runs `./mock` in mock mode), query keys and rules.
 * Hooks live in `./hooks`.
 */
import { registerStreamInvalidation } from "@/lib/api/stream/registry";
import { moneyAtRiskHttp } from "./http";
import { moneyAtRiskMock } from "./mock";

export type * from "./api";
export * from "./types";
export * from "./logic";
export { moneyAtRiskKeys } from "./keys";
export { moneyAtRiskHttp, moneyAtRiskMock };

/** One adapter: the typed calls dispatch to the registered mock handlers in mock mode. */
export const moneyAtRiskApi = moneyAtRiskHttp;

// `money_at_risk.refreshed` (backend, after a check): refresh the lists and the dashboard block, in this and other tabs.
registerStreamInvalidation("money_at_risk.", () => [["money-at-risk"], ["dashboards"]]);
