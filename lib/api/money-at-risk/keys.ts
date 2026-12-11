import { opKey } from "@/lib/api/core/ops";
import type { MoneyAtRiskParams } from "./types";

/** The list query for the params: `kind` repeated, `order` only when it isn't the default. */
export function moneyAtRiskQuery({ kinds = [], order }: MoneyAtRiskParams = {}) {
  return { ...(kinds.length ? { kind: [...kinds] } : {}), ...(order && order !== "default" ? { order } : {}) };
}

/** Query keys (first segment = the API domain, `money-at-risk`). */
export const moneyAtRiskKeys = {
  all: ["money-at-risk"] as const,
  list: (params: MoneyAtRiskParams = {}) => opKey("money_at_risk", { query: moneyAtRiskQuery(params) }),
};
