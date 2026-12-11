import { callOp } from "@/lib/api/core/ops";
import type { OwnerDashboardApi } from "./api";

/** The typed call by operationId; in mock mode `callOp` runs the handler in `./mock`. */
export const ownerDashboardHttp: OwnerDashboardApi = {
  get: (period = "month", signal) => callOp("owner_dashboard", { query: { period }, signal }),
};
