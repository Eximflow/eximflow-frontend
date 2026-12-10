import { callOp } from "@/lib/api/core/ops";
import type { WebhooksApi } from "./api";

/** The typed calls by operationId; in mock mode `callOp` runs the handlers in `./mock`. */
export const webhooksHttp: WebhooksApi = {
  list: (query = {}) => callOp("list_webhook_subscriptions", { query }),
  get: (webhook_subscription_id) => callOp("get_webhook_subscription", { path: { webhook_subscription_id } }),
  // No Idempotency-Key on create or rotate: a stored replay would have to keep the secret.
  create: (body) => callOp("create_webhook_subscription", { body, idempotencyKey: false }),
  update: (webhook_subscription_id, body, ifMatch) => callOp("update_webhook_subscription", { path: { webhook_subscription_id }, body, ifMatch }),
  archive: (webhook_subscription_id) => callOp("archive_webhook_subscription", { path: { webhook_subscription_id } }),
  enable: (webhook_subscription_id) => callOp("enable_webhook_subscription", { path: { webhook_subscription_id } }),
  disable: (webhook_subscription_id) => callOp("disable_webhook_subscription", { path: { webhook_subscription_id } }),
  rotateSecret: (webhook_subscription_id, overlap_hours) => callOp("rotate_webhook_secret", { path: { webhook_subscription_id }, body: { overlap_hours }, idempotencyKey: false }),
  test: (webhook_subscription_id) => callOp("test_webhook_subscription", { path: { webhook_subscription_id } }),
  deliveries: (webhook_subscription_id, query = {}) => callOp("list_webhook_deliveries", { path: { webhook_subscription_id }, query }),
  delivery: (webhook_delivery_id) => callOp("get_webhook_delivery", { path: { webhook_delivery_id } }),
  redeliver: (webhook_delivery_id) => callOp("redeliver_webhook", { path: { webhook_delivery_id } }),
  events: () => callOp("list_webhook_events"),
};
