import type { CursorPage } from "@/lib/api/core/pagination";
import type { Webhook, WebhookCreate, WebhookDelivery, WebhookDeliveryDetail, WebhookDeliveryStatus, WebhookEventType, WebhookSecret, WebhookUpdate } from "./logic";

export interface WebhookListQuery {
  include_archived?: boolean;
  cursor?: string | null;
  limit?: number | null;
}

export interface WebhookDeliveryQuery {
  status?: WebhookDeliveryStatus | null;
  cursor?: string | null;
  limit?: number | null;
}

/**
 * Outbound webhooks (SET-20, ADR 0147). Subscriptions and their deliveries need `integrations:manage`, reads
 * included (backend `webhook_subscriptions.py`: `READ = manager`); only the event catalogue is `tenant:read`.
 * `create` and `rotateSecret` answer with the signing secret once; callers hand it to the one-time dialog and never
 * cache it.
 */
export interface WebhooksApi {
  list(query?: WebhookListQuery): Promise<CursorPage<Webhook>>;
  get(id: string): Promise<Webhook>;
  /** No Idempotency-Key: a stored replay would have to keep the secret. */
  create(body: WebhookCreate): Promise<WebhookSecret>;
  /** `ifMatch` = `etagOf(webhook)`. */
  update(id: string, body: WebhookUpdate, ifMatch: string): Promise<Webhook>;
  /** Archive (DELETE); returns the archived row. */
  archive(id: string): Promise<Webhook>;
  enable(id: string): Promise<Webhook>;
  disable(id: string): Promise<Webhook>;
  rotateSecret(id: string, overlapHours: number): Promise<WebhookSecret>;
  /** Queues a `webhook.test` delivery (202). */
  test(id: string): Promise<WebhookDelivery>;
  deliveries(id: string, query?: WebhookDeliveryQuery): Promise<CursorPage<WebhookDelivery>>;
  delivery(deliveryId: string): Promise<WebhookDeliveryDetail>;
  /** Queues the same event again as a new delivery (202). */
  redeliver(deliveryId: string): Promise<WebhookDelivery>;
  events(): Promise<WebhookEventType[]>;
}
