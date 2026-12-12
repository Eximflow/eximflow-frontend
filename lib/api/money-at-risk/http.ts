import { callOp } from "@/lib/api/core/ops";
import type { MoneyAtRiskApi } from "./api";
import { moneyAtRiskQuery } from "./keys";

/** The typed calls by operationId; in mock mode `callOp` runs the handlers in `./mock`. */
export const moneyAtRiskHttp: MoneyAtRiskApi = {
  list: (params = {}, signal) => callOp("money_at_risk", { query: moneyAtRiskQuery(params), signal }),
  refresh: (kinds = []) => callOp("refresh_money_at_risk", { query: kinds.length ? { kind: [...kinds] } : {}, idempotencyKey: false }),
};
