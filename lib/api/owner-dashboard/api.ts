import type { DashboardPeriod, OwnerDashboard } from "./types";

/**
 * The owner dashboard (HOM-04): one read, `GET /dashboards/owner?period=`. Needs `finance:read` or `trade:read`;
 * without `finance:read` the money amounts come back null while counts and names stay.
 */
export interface OwnerDashboardApi {
  get(period?: DashboardPeriod, signal?: AbortSignal): Promise<OwnerDashboard>;
}
