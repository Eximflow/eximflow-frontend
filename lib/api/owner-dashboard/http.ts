import { callOp } from "@/lib/api/core/ops";
import type { OwnerDashboardApi, OwnerProfitApi } from "./api";

/** The typed call by operationId; in mock mode `callOp` runs the handler in `./mock`. */
export const ownerDashboardHttp: OwnerDashboardApi = {
  get: (period = "month", signal) => callOp("owner_dashboard", { query: { period }, signal }),
};

/** The profit card's typed call by operationId (`GET /dashboards/owner/profit`). */
export const ownerProfitHttp: OwnerProfitApi = {
  get: (period = "month", signal) => callOp("owner_profit", { query: { period }, signal }),
};
