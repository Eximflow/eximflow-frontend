import type { MoneyAtRisk, MoneyAtRiskKind } from "./types";

/**
 * Money at risk (HOM-04). `list` needs `finance:read`, `refresh` needs `finance:write` (403 otherwise). `kinds`
 * filters the items; an empty list means every kind. Refresh re-runs the check now (no body, no If-Match, no
 * Idempotency-Key) and answers with the same shape as the list.
 */
export interface MoneyAtRiskApi {
  list(kinds?: readonly MoneyAtRiskKind[], signal?: AbortSignal): Promise<MoneyAtRisk>;
  refresh(kinds?: readonly MoneyAtRiskKind[]): Promise<MoneyAtRisk>;
}
