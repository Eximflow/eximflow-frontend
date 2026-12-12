import type { DashboardPeriod, OwnerDashboard, OwnerProfit } from "./types";

/**
 * The owner dashboard (HOM-04): one read, `GET /dashboards/owner?period=`. Needs `finance:read` or `trade:read`;
 * without `finance:read` the money amounts come back null while counts and names stay.
 */
export interface OwnerDashboardApi {
  get(period?: DashboardPeriod, signal?: AbortSignal): Promise<OwnerDashboard>;
}

/**
 * The owner dashboard's shipment profit card (#246): `GET /dashboards/owner/profit?period=`. Needs `finance:read` or
 * `trade:read`; without `finance:read` the amounts come back null (`amounts_visible: false`) while counts stay.
 */
export interface OwnerProfitApi {
  get(period?: DashboardPeriod, signal?: AbortSignal): Promise<OwnerProfit>;
}
