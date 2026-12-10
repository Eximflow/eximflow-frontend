/**
 * Outbound webhooks (SET-20, ADR 0147): interface, typed calls (`callOp`, which runs `./mock` in mock mode),
 * query keys and rules. Hooks live in `./hooks`.
 */
import { registerStreamInvalidation } from "@/lib/api/stream";
import { webhooksHttp } from "./http";
import { webhooksMock } from "./mock";

export type * from "./api";
export * from "./logic";
export { webhookKeys } from "./keys";
export { webhooksHttp, webhooksMock };

/** One adapter: the typed calls dispatch to the registered mock handlers in mock mode. */
export const webhooksApi = webhooksHttp;

// `webhook_subscription.created|updated|archived|secret_rotated|enabled|disabled|test_queued|redelivery_queued`
// (backend `_log`): refresh the subscriptions and their delivery logs.
registerStreamInvalidation("webhook_subscription.", () => [["webhook-subscriptions"], ["webhook-deliveries"]]);
