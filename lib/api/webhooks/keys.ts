import { opKey } from "@/lib/api/core/ops";
import type { WebhookDeliveryStatus } from "./logic";

/** Query keys (first segment = the API domain: `["webhook-subscriptions"]` refreshes lists and delivery logs). */
export const webhookKeys = {
  all: ["webhook-subscriptions"] as const,
  deliveriesAll: ["webhook-deliveries"] as const,
  list: (includeArchived: boolean) => [...opKey("list_webhook_subscriptions", { query: { include_archived: includeArchived || undefined } }), "infinite"] as const,
  deliveries: (id: string, status?: WebhookDeliveryStatus | null) => [...opKey("list_webhook_deliveries", { path: { webhook_subscription_id: id }, query: { status: status ?? undefined } }), "infinite"] as const,
  delivery: (id: string) => opKey("get_webhook_delivery", { path: { webhook_delivery_id: id } }),
  events: () => opKey("list_webhook_events"),
};
