import { opKey } from "@/lib/api/core/ops";
import type { MoneyAtRiskKind } from "./types";

/** Query keys (first segment = the API domain, `money-at-risk`). */
export const moneyAtRiskKeys = {
  all: ["money-at-risk"] as const,
  list: (kinds: readonly MoneyAtRiskKind[]) => opKey("money_at_risk", { query: kinds.length ? { kind: [...kinds] } : {} }),
};
