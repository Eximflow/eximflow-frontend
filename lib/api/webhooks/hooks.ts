"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { etagOf } from "@/lib/api/core/etag";
import { useInfiniteOp, useOp, useOpMutation } from "@/lib/api/core/hooks";
import { webhooksApi } from "./index";
import { webhookKeys } from "./keys";
import { splitSecret, type IssuedSecret, type Webhook, type WebhookCreate, type WebhookDeliveryStatus, type WebhookSecret, type WebhookUpdate } from "./logic";

const INVALIDATE = [webhookKeys.all, webhookKeys.deliveriesAll];

/** The subscription list (cursor pages); archived ones only when asked. Needs `integrations:manage`. */
export function useWebhooks(includeArchived: boolean, enabled = true) {
  return useInfiniteOp("list_webhook_subscriptions", { query: { include_archived: includeArchived || undefined } }, { enabled });
}

/** The event catalogue with the server's labels, required permission and sample `data`. */
export function useWebhookEvents(enabled = true) {
  return useOp("list_webhook_events", undefined, { staleTime: Infinity, enabled });
}

/** One subscription's deliveries, newest first (cursor pages), optionally by status. */
export function useWebhookDeliveries(id: string | null, status: WebhookDeliveryStatus | null) {
  return useInfiniteOp("list_webhook_deliveries", { path: { webhook_subscription_id: id ?? "" }, query: { status: status ?? undefined } }, { enabled: !!id });
}

/** One delivery with its payload and attempt log. */
export function useWebhookDelivery(id: string | null) {
  return useOp("get_webhook_delivery", { path: { webhook_delivery_id: id ?? "" } }, { enabled: !!id });
}

/** Edit URL, events, role or description; sends `If-Match` with the subscription's version (412 when it moved on). */
export function useUpdateWebhook() {
  const m = useOpMutation("update_webhook_subscription", { invalidate: INVALIDATE });
  return { ...m, save: (w: Webhook, body: WebhookUpdate) => m.mutateAsync({ path: { webhook_subscription_id: w.id }, body, ifMatch: etagOf(w) }) };
}

export function useArchiveWebhook() {
  const m = useOpMutation("archive_webhook_subscription", { invalidate: INVALIDATE });
  return { ...m, archive: (w: Webhook) => m.mutateAsync({ path: { webhook_subscription_id: w.id } }) };
}

/** Enable (also after an automatic disable: resets the failure count) or disable by hand. */
export function useSetWebhookEnabled() {
  const on = useOpMutation("enable_webhook_subscription", { invalidate: INVALIDATE });
  const off = useOpMutation("disable_webhook_subscription", { invalidate: INVALIDATE });
  return {
    isPending: on.isPending || off.isPending,
    setEnabled: (w: Webhook, enabled: boolean) => (enabled ? on : off).mutateAsync({ path: { webhook_subscription_id: w.id } }),
  };
}

/** Queue a `webhook.test` delivery (202). */
export function useTestWebhook() {
  const m = useOpMutation("test_webhook_subscription", { invalidate: INVALIDATE });
  return { ...m, send: (w: Webhook) => m.mutateAsync({ path: { webhook_subscription_id: w.id } }) };
}

/** Queue the same event again as a new delivery (202). */
export function useRedeliverWebhook() {
  const m = useOpMutation("redeliver_webhook", { invalidate: INVALIDATE });
  return { ...m, redeliver: (deliveryId: string) => m.mutateAsync({ path: { webhook_delivery_id: deliveryId } }) };
}

/**
 * A write whose answer carries the signing secret. The secret goes to `onSecret` (the screen's local state, cleared
 * when its dialog closes) and never into TanStack Query: the mutation's result is the subscription *without* the
 * secret, and the mutation is dropped from the cache as soon as nothing observes it (`gcTime: 0`). Nothing is logged.
 */
function useSecretMutation<V>(run: (vars: V) => Promise<WebhookSecret>, onSecret: (issued: IssuedSecret) => void) {
  const client = useQueryClient();
  const handler = useRef(onSecret);
  useEffect(() => {
    handler.current = onSecret;
  }, [onSecret]);
  return useMutation<Webhook, Error, V>({
    mutationFn: async (vars) => {
      const issued = splitSecret(await run(vars));
      handler.current(issued);
      return issued.webhook;
    },
    gcTime: 0,
    onSuccess: async () => {
      await Promise.all(INVALIDATE.map((queryKey) => client.invalidateQueries({ queryKey })));
    },
  });
}

/** Create a subscription; the secret is handed to `onSecret` once. */
export function useCreateWebhook(onSecret: (issued: IssuedSecret) => void) {
  return useSecretMutation((body: WebhookCreate) => webhooksApi.create(body), onSecret);
}

/** Rotate the signing secret (the old one also signs for `overlapHours`); the new secret is handed to `onSecret` once. */
export function useRotateWebhookSecret(onSecret: (issued: IssuedSecret) => void) {
  return useSecretMutation(({ webhook, overlapHours }: { webhook: Webhook; overlapHours: number }) => webhooksApi.rotateSecret(webhook.id, overlapHours), onSecret);
}
