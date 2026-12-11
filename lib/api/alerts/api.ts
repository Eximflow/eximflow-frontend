import type { AlertFilters, AlertItem, AlertCounts, AlertPage, SnoozeWhen } from "./types";

/**
 * Alerts (HOM-04). The server works them out; the screen never creates or deletes one. Reads need `trade:read`;
 * snooze and assign also need the source's write permission (403 otherwise). Writes are last-writer-wins: no
 * If-Match and no Idempotency-Key. Order is the server's (severity, then due date).
 */
export interface AlertsApi {
  list(filters?: Partial<AlertFilters>, page?: { cursor?: string | null; limit?: number }, signal?: AbortSignal): Promise<AlertPage>;
  count(signal?: AbortSignal): Promise<AlertCounts>;
  snooze(key: string, when: SnoozeWhen): Promise<AlertItem>;
  unsnooze(key: string): Promise<AlertItem>;
  /** `null` takes the alert off its person. */
  assign(key: string, userId: string | null): Promise<AlertItem>;
}
