import { callOp } from "@/lib/api/core/ops";
import type { AlertsApi } from "./api";
import { alertsQuery } from "./keys";

/** The typed calls by operationId; in mock mode `callOp` runs the handlers in `./mock`. Writes carry no Idempotency-Key. */
export const alertsHttp: AlertsApi = {
  list: (filters = {}, page = {}, signal) => callOp("list_alerts", { query: alertsQuery(filters, page), signal }),
  count: (signal) => callOp("count_alerts", { signal }),
  snooze: (key, when) => callOp("snooze_alert", { path: { alert_key: key }, body: when, idempotencyKey: false }),
  unsnooze: (key) => callOp("unsnooze_alert", { path: { alert_key: key } }),
  assign: (key, userId) => callOp("assign_alert", { path: { alert_key: key }, body: { assignee_user_id: userId } }),
};
