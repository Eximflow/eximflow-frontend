"use client";

import { keepPreviousData, useQueryClient } from "@tanstack/react-query";
import { useOp, useOpMutation } from "@/lib/api/core/hooks";
import "./mock"; // registers the mock handlers: screens reach the domain through its hooks only
import { moneyAtRiskKeys, moneyAtRiskQuery } from "./keys";
import type { MoneyAtRiskKind, MoneyAtRiskParams } from "./types";

/**
 * The money-at-risk list for the chosen kinds (none = all) and order. A 403 surfaces as the query's error. While a
 * new filter loads, the previous answer stays (`isPlaceholderData`), so the screen and the pressed chip stay put.
 */
export function useMoneyAtRisk(params: MoneyAtRiskParams = {}, options: { enabled?: boolean } = {}) {
  return useOp("money_at_risk", { query: moneyAtRiskQuery(params) }, { retry: false, staleTime: 30_000, enabled: options.enabled, placeholderData: keepPreviousData });
}

/**
 * "Check again": re-runs the check; the answer replaces the list for the kinds that were sent (taken from the call,
 * not from what the screen shows now), the other lists and the owner dashboard refetch. Needs `finance:write`.
 * The answer is in the default order: #248 must invalidate instead of writing it under an `order=ai` key.
 */
export function useRefreshMoneyAtRisk() {
  const client = useQueryClient();
  return useOpMutation("refresh_money_at_risk", {
    invalidate: [],
    onSuccess: async (data, vars) => {
      const sent = ((vars?.query as { kind?: MoneyAtRiskKind[] } | undefined)?.kind ?? []) as MoneyAtRiskKind[];
      const mine = moneyAtRiskKeys.list({ kinds: sent });
      client.setQueryData(mine, data);
      await Promise.all([
        client.invalidateQueries({ queryKey: moneyAtRiskKeys.all, predicate: (q) => JSON.stringify(q.queryKey) !== JSON.stringify(mine) }),
        client.invalidateQueries({ queryKey: ["dashboards"] }),
      ]);
    },
  });
}

// --- #248 (marked block) ---
/**
 * "Draft next step": the answer is an approval waiting in Approvals, nothing is sent. The list stays as it is (the
 * item is still at risk); Approvals and the dashboard refetch.
 */
export function useDraftMoneyAtRisk() {
  return useOpMutation("draft_money_at_risk", { invalidate: [["approvals"], ["dashboards"]], retry: false });
}
