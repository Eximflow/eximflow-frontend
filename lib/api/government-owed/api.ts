import type { GovernmentOwed } from "./types";

/**
 * Owed by the government (HOM-04, `finance:read`, 403 otherwise). `groups` filters the items and the total (programme
 * codes or `SCRIPS`); an empty list means every group. An unknown group answers 200 with no items.
 */
export interface GovernmentOwedApi {
  list(groups?: readonly string[], signal?: AbortSignal): Promise<GovernmentOwed>;
}
