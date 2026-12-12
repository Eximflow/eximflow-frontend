"use client";

import { keepPreviousData } from "@tanstack/react-query";
import { useOp } from "@/lib/api/core/hooks";
import "./mock"; // registers the mock handler: screens reach the domain through its hooks only
import { governmentOwedQuery } from "./keys";

/**
 * What the government owes, for the chosen groups (none = all). A 403 surfaces as the query's error. While a new
 * filter loads the previous answer stays (`isPlaceholderData`), so the screen and the pressed tab stay put.
 */
export function useGovernmentOwed(groups: readonly string[] = [], options: { enabled?: boolean } = {}) {
  return useOp("owed_by_government", { query: governmentOwedQuery(groups) }, { retry: false, staleTime: 30_000, enabled: options.enabled, placeholderData: keepPreviousData });
}
