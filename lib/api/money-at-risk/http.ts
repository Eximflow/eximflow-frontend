import { callOp } from "@/lib/api/core/ops";
import type { MoneyAtRiskApi } from "./api";

/** The typed calls by operationId; in mock mode `callOp` runs the handlers in `./mock`. */
export const moneyAtRiskHttp: MoneyAtRiskApi = {
  list: (kinds = [], signal) => callOp("money_at_risk", { query: kinds.length ? { kind: [...kinds] } : {}, signal }),
  refresh: (kinds = []) => callOp("refresh_money_at_risk", { query: kinds.length ? { kind: [...kinds] } : {}, idempotencyKey: false }),
};
