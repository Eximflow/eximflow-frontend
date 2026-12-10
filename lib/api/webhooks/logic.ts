/**
 * Outbound webhooks (SET-20, ADR 0147): types from the contract and the small rules the screen and the mock share.
 * The signing secret exists only in `WebhookSubscriptionSecret`, the answer to create and rotate; `splitSecret`
 * separates it from the subscription so nothing but the one-time dialog ever holds it.
 */
import type { Schema } from "@/lib/api/core/typed";
import type { Permission, Role } from "@/lib/api/roles/logic";

export type Webhook = Schema<"WebhookSubscriptionRead">;
export type WebhookSecret = Schema<"WebhookSubscriptionSecret">;
export type WebhookCreate = Schema<"WebhookSubscriptionCreate">;
export type WebhookUpdate = Schema<"WebhookSubscriptionUpdate">;
export type WebhookStatus = Schema<"WebhookStatus">;
export type WebhookDisabledReason = Schema<"WebhookDisabledReason">;
export type WebhookEventType = Schema<"WebhookEventTypeRead">;
export type WebhookDelivery = Schema<"WebhookDeliveryRead">;
export type WebhookDeliveryDetail = Schema<"WebhookDeliveryDetail">;
export type WebhookAttempt = Schema<"WebhookAttemptRead">;
export type WebhookDeliveryStatus = Schema<"WebhookDeliveryStatus">;
export type WebhookTrigger = Schema<"WebhookTrigger">;
export type RoleRef = Schema<"RoleRef">;

export const DELIVERY_STATUSES: readonly WebhookDeliveryStatus[] = ["pending", "retrying", "succeeded", "failed", "cancelled"];
export const DELIVERY_SOURCES: readonly WebhookTrigger[] = ["event", "test", "redelivery"];

/** The backend's limits (schemas/platform_access.py, platform_constants.py). */
export const MAX_OVERLAP_HOURS = 24 * 7;
export const DEFAULT_OVERLAP_HOURS = 24;
export const MAX_URL_LENGTH = 2000;
export const MAX_DESCRIPTION_LENGTH = 300;
export const MAX_EVENT_TYPES = 50;
export const MAX_SUBSCRIPTIONS = 25;
/** ADR 0147 §1: a subscription acts as a fixed role other than owner (default viewer) or a custom role. */
export const DEFAULT_ROLE: Role = "viewer";

/** What the one-time dialog gets: the subscription without its secret, and the secret. */
export interface IssuedSecret {
  webhook: Webhook;
  secret: string;
}

/** Split create/rotate's answer: the subscription (safe to cache and show) and the secret (shown once, never stored). */
export function splitSecret(answer: WebhookSecret): IssuedSecret {
  const { secret, ...webhook } = answer;
  return { webhook, secret };
}

/** The status the list shows: Active, Disabled — failing (turned off after failures), Disabled (by hand), Archived. */
export type WebhookState = "active" | "failing" | "disabled" | "archived";
export function stateOf(w: Pick<Webhook, "status" | "disabled_reason" | "archived_at">): WebhookState {
  if (w.archived_at) return "archived";
  if (w.status === "active") return "active";
  return w.disabled_reason === "failing" ? "failing" : "disabled";
}
export function stateTone(state: WebhookState): "ok" | "block" | "neutral" {
  return state === "active" ? "ok" : state === "failing" ? "block" : "neutral";
}

export function deliveryTone(status: WebhookDeliveryStatus): "ok" | "warn" | "block" | "neutral" | "info" {
  return status === "succeeded" ? "ok" : status === "failed" ? "block" : status === "retrying" ? "warn" : status === "pending" ? "info" : "neutral";
}

/** Writes on a live (not archived) subscription; test and redeliver only while it is on. */
export const isLive = (w: Pick<Webhook, "archived_at">) => !w.archived_at;
export const canSend = (w: Pick<Webhook, "archived_at" | "status">) => !w.archived_at && w.status === "active";

/** The role picker's value: `role:<fixed role>` or `custom:<custom role id>`. */
export function roleValueOf(ref: Pick<RoleRef, "role" | "custom_role_id">): string {
  if (ref.custom_role_id) return `custom:${ref.custom_role_id}`;
  return `role:${ref.role ?? DEFAULT_ROLE}`;
}
/** The picker's value as the body fields (`role` xor `custom_role_id`). */
export function roleFieldsOf(value: string): { role: Role } | { custom_role_id: string } {
  return value.startsWith("custom:") ? { custom_role_id: value.slice("custom:".length) } : { role: (value.slice("role:".length) || DEFAULT_ROLE) as Role };
}

/** Can a role with these permissions receive this event? Unknown permissions (roles still loading) never block. */
export function eventAllowed(event: Pick<WebhookEventType, "requires">, permissions: ReadonlySet<Permission> | null): boolean {
  return !permissions || permissions.has(event.requires);
}

/** `https://`, at most 2000 characters, no user name or password. The server checks the rest (public address). */
export function urlProblem(url: string): "required" | "https" | "credentials" | "too_long" | null {
  const v = url.trim();
  if (!v) return "required";
  if (v.length > MAX_URL_LENGTH) return "too_long";
  let parsed: URL;
  try {
    parsed = new URL(v);
  } catch {
    return "https";
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) return "https";
  if (parsed.username || parsed.password) return "credentials";
  return null;
}

/** Only the fields that changed (WebhookSubscriptionUpdate), or null when nothing did. */
export function updateOf(w: Webhook, next: { url: string; description: string; event_types: string[]; roleValue: string }): WebhookUpdate | null {
  const out: WebhookUpdate = {};
  if (next.url.trim() !== w.url) out.url = next.url.trim();
  const description = next.description.trim() || null;
  if (description !== (w.description ?? null)) out.description = description;
  if ([...next.event_types].sort().join() !== [...w.event_types].sort().join()) out.event_types = [...next.event_types].sort();
  if (next.roleValue !== roleValueOf(w.acts_as)) Object.assign(out, roleFieldsOf(next.roleValue));
  return Object.keys(out).length ? out : null;
}

/** A payload as text for a code block (never as HTML). */
export function payloadText(payload: unknown): string {
  return JSON.stringify(payload ?? {}, null, 2);
}
