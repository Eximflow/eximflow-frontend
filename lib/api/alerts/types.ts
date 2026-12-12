/** Alerts (HOM-04): every shape comes from openapi.json. */
import type { Schema } from "@/lib/api/core/typed";

export type AlertItem = Schema<"AlertItem">;
export type AlertPage = Schema<"AlertPage">;
export type AlertCounts = Schema<"AlertCounts">;
export type AlertKind = Schema<"AlertKind">;
export type AlertSeverity = Schema<"AlertSeverity">;
export type AlertAction = Schema<"AlertAction">;

/** The list filters. `assignee`: `me`, `none` or a member's user id; empty = everyone. */
export interface AlertFilters {
  kinds: readonly AlertKind[];
  severities: readonly AlertSeverity[];
  assignee: string | null;
  /** YYYY-MM-DD. */
  dueBefore: string | null;
  includeSnoozed: boolean;
}

/** One snooze: for a number of days, or until an instant. Exactly one of the two. */
export type SnoozeWhen = { days: number; until?: undefined } | { until: string; days?: undefined };
