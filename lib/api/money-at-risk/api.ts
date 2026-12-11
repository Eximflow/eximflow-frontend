import type { MoneyAtRisk, MoneyAtRiskKind, MoneyAtRiskParams } from "./types";

/**
 * Money at risk (HOM-04). `list` needs `finance:read`, `refresh` needs `finance:write` (403 otherwise). `kinds`
 * filters the items; an empty list means every kind. Refresh re-runs the check now (no body, no If-Match, no
 * Idempotency-Key) and answers with the default-order list for the same kinds.
 */
export interface MoneyAtRiskApi {
  list(params?: MoneyAtRiskParams, signal?: AbortSignal): Promise<MoneyAtRisk>;
  refresh(kinds?: readonly MoneyAtRiskKind[]): Promise<MoneyAtRisk>;
}
