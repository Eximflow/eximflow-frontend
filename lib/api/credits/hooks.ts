"use client";

import { useInfiniteOp, useOp, useOpMutation } from "@/lib/api/core/hooks";
import { registerCreditMockOps } from "./mock";

// Screens import the hooks, not the barrel: the mock handlers must be there either way.
registerCreditMockOps();

const MINUTE = 60_000;

/** The state and balance for any member (app-wide banners, AI buttons). `{enabled}` skips the call. */
export function useCreditStatus(options: { enabled?: boolean } = {}) {
  return useOp("get_credit_status", undefined, { staleTime: MINUTE, enabled: options.enabled });
}

/** The Usage & credits page: balance, usage by feature and meter, rates (needs `settings:manage`). */
export function useCreditsOverview(options: { enabled?: boolean } = {}) {
  return useOp("get_credits", undefined, { staleTime: 30_000, enabled: options.enabled });
}

/** The ledger, newest first (cursor pages of 50). */
export function useCreditLedger(options: { enabled?: boolean } = {}) {
  return useInfiniteOp("list_credit_ledger", undefined, { enabled: options.enabled });
}

/** Ask the EximFlow team for more credits; every credits query refetches afterwards. */
export function useRequestCredits() {
  const m = useOpMutation("request_credits", { invalidate: ["billing"] });
  return { ...m, request: (reason: string) => m.mutateAsync({ body: { reason } }) };
}
