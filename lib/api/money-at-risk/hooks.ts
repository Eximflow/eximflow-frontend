"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useOp, useOpMutation } from "@/lib/api/core/hooks";
import "./mock"; // registers the mock handlers: screens reach the domain through its hooks only
import { moneyAtRiskKeys } from "./keys";
import type { MoneyAtRiskKind } from "./types";

/** The money-at-risk list for the chosen kinds (none = all). A 403 surfaces as the query's error. */
export function useMoneyAtRisk(kinds: readonly MoneyAtRiskKind[] = [], options: { enabled?: boolean } = {}) {
  return useOp("money_at_risk", { query: kinds.length ? { kind: [...kinds] } : {} }, { retry: false, staleTime: 30_000, enabled: options.enabled });
}

/**
 * "Check again": re-runs the check; the answer replaces the list that was showing (same kinds), the other kind
 * filters and the owner dashboard refetch. Needs `finance:write`.
 */
export function useRefreshMoneyAtRisk(kinds: readonly MoneyAtRiskKind[] = []) {
  const client = useQueryClient();
  return useOpMutation("refresh_money_at_risk", {
    invalidate: [],
    onSuccess: async (data) => {
      const mine = moneyAtRiskKeys.list(kinds);
      client.setQueryData(mine, data);
      await Promise.all([
        client.invalidateQueries({ queryKey: moneyAtRiskKeys.all, predicate: (q) => JSON.stringify(q.queryKey) !== JSON.stringify(mine) }),
        client.invalidateQueries({ queryKey: ["dashboards"] }),
      ]);
    },
  });
}
