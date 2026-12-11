import { opKey } from "@/lib/api/core/ops";
import type { DashboardPeriod } from "./types";

/** Query keys (first segment = the API domain, `dashboards`, so `["dashboards"]` refreshes every dashboard read). */
export const ownerDashboardKeys = {
  all: ["dashboards"] as const,
  owner: (period: DashboardPeriod) => opKey("owner_dashboard", { query: { period } }),
};
