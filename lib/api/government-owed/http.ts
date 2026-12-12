import { callOp } from "@/lib/api/core/ops";
import type { GovernmentOwedApi } from "./api";
import { governmentOwedQuery } from "./keys";

/** The typed call by operationId; in mock mode `callOp` runs the handler in `./mock`. */
export const governmentOwedHttp: GovernmentOwedApi = {
  list: (groups = [], signal) => callOp("owed_by_government", { query: governmentOwedQuery(groups), signal }),
};
