import type { MoneyAtRisk, MoneyAtRiskDraftBody, MoneyAtRiskDraftResult, MoneyAtRiskKind, MoneyAtRiskParams } from "./types"; // #248 (draft types)

/**
 * Money at risk (HOM-04). `list` needs `finance:read`, `refresh` needs `finance:write` (403 otherwise). `kinds`
 * filters the items; an empty list means every kind. Refresh re-runs the check now (no body, no If-Match, no
 * Idempotency-Key) and answers with the default-order list for the same kinds.
 */
export interface MoneyAtRiskApi {
  list(params?: MoneyAtRiskParams, signal?: AbortSignal): Promise<MoneyAtRisk>;
  refresh(kinds?: readonly MoneyAtRiskKind[]): Promise<MoneyAtRisk>;
  // --- #248 (marked block) ---
  /**
   * "Draft next step" for one live item (`finance:write`): creates an approval that waits in Approvals, nothing is
   * sent. 404 `item_not_found` (no longer at risk), 422 `no_contact` (no contact with that channel), 422
   * `party_unavailable` (archived or foreign party), 403 without `finance:write`. No Idempotency-Key.
   */
  draft(itemKey: string, body: MoneyAtRiskDraftBody): Promise<MoneyAtRiskDraftResult>;
}
