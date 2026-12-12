"use client";

import { useOp } from "@/lib/api/core/hooks";
import "./mock"; // registers the mock handler: screens reach the domain through its hooks only
import type { DashboardPeriod } from "./types";

/** The owner dashboard for one period (`month` by default). A 403 surfaces as the query's error. */
export function useOwnerDashboard(period: DashboardPeriod = "month") {
  return useOp("owner_dashboard", { query: { period } }, { retry: false, staleTime: 30_000 });
}

/** The shipment profit card's read for one period. A 403 surfaces as the query's error (the card then stays out). */
export function useOwnerProfit(period: DashboardPeriod = "month") {
  return useOp("owner_profit", { query: { period } }, { retry: false, staleTime: 30_000 });
}
