"use client";

import { useInfiniteOp, useOp, useOpMutation } from "@/lib/api/core/hooks";
import "./mock"; // registers the mock handlers: screens reach the domain through its hooks only
import { alertKeys, alertsQuery } from "./keys";
import { ALERTS_PAGE_SIZE, NO_FILTERS } from "./logic";
import type { AlertFilters, SnoozeWhen } from "./types";

/**
 * The alerts list for the filters, a page at a time (`loadMore()` follows `next_cursor`). Order is the server's.
 * `first?.counts` holds the header counts: they follow the filters and ignore the paging. The limit is part of the
 * query key, so the dashboard card (5) and the page (50) never share a cache entry.
 */
export function useAlerts(filters: Partial<AlertFilters> = NO_FILTERS, options: { enabled?: boolean; limit?: number } = {}) {
  const query = alertsQuery(filters, { limit: options.limit ?? ALERTS_PAGE_SIZE });
  return useInfiniteOp("list_alerts", { query }, { enabled: options.enabled, staleTime: 30_000 });
}

/** The unfiltered counts (snoozed alerts are left out of `total`). */
export function useAlertCount(options: { enabled?: boolean } = {}) {
  return useOp("count_alerts", undefined, { enabled: options.enabled, staleTime: 30_000 });
}

/** After a write the list and the counts refetch (the alert may leave or enter the list). */
const invalidate = [alertKeys.all] as const;

export function useSnoozeAlert() {
  const m = useOpMutation("snooze_alert", { invalidate });
  return { isPending: m.isPending, snooze: (key: string, when: SnoozeWhen) => m.mutateAsync({ path: { alert_key: key }, body: when, idempotencyKey: false }) };
}

export function useUnsnoozeAlert() {
  const m = useOpMutation("unsnooze_alert", { invalidate });
  return { isPending: m.isPending, unsnooze: (key: string) => m.mutateAsync({ path: { alert_key: key } }) };
}

export function useAssignAlert() {
  const m = useOpMutation("assign_alert", { invalidate });
  return { isPending: m.isPending, assign: (key: string, userId: string | null) => m.mutateAsync({ path: { alert_key: key }, body: { assignee_user_id: userId } }) };
}
