/**
 * Money at risk (HOM-04): interface, typed calls (`callOp`, which runs `./mock` in mock mode), query keys and rules.
 * Hooks live in `./hooks`.
 */
import { moneyAtRiskHttp } from "./http";
import { moneyAtRiskMock } from "./mock";

export type * from "./api";
export * from "./types";
export * from "./logic";
export { moneyAtRiskKeys } from "./keys";
export { moneyAtRiskFixture, moneyAtRiskBlockFixture } from "./fixtures";
export { moneyAtRiskHttp, moneyAtRiskMock };

/** One adapter: the typed calls dispatch to the registered mock handlers in mock mode. */
export const moneyAtRiskApi = moneyAtRiskHttp;
