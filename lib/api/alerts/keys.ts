import { opKey } from "@/lib/api/core/ops";
import type { AlertFilters } from "./types";

/** The list query for the filters: `kind` and `severity` repeated, the rest only when set. */
export function alertsQuery(f: Partial<AlertFilters> = {}, page: { cursor?: string | null; limit?: number } = {}) {
  return {
    ...(f.kinds?.length ? { kind: [...f.kinds] } : {}),
    ...(f.severities?.length ? { severity: [...f.severities] } : {}),
    ...(f.assignee ? { assignee: f.assignee } : {}),
    ...(f.dueBefore ? { due_before: f.dueBefore } : {}),
    ...(f.includeSnoozed ? { include_snoozed: true } : {}),
    ...(page.cursor ? { cursor: page.cursor } : {}),
    ...(page.limit ? { limit: page.limit } : {}),
  };
}

/** Query keys (first segment = the API domain, `alerts`). */
export const alertKeys = {
  all: ["alerts"] as const,
  list: (f: Partial<AlertFilters> = {}, limit?: number) => opKey("list_alerts", { query: alertsQuery(f, { limit }) }),
  count: () => opKey("count_alerts"),
};
