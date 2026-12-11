"use client";

/**
 * Web push on the real API: the server says whether push is on and hands out the public (VAPID) key
 * (`get_push_config`); a browser subscription is stored with `create_push_subscription` and removed with
 * `delete_push_subscription`. The private key never reaches the browser. Mock mode answers in memory.
 */
import { useOp } from "@/lib/api/core/hooks";
import { mockResponse } from "@/lib/api/core/mock";
import { callOp, defineMockOp, type OpResult } from "@/lib/api/core/ops";

export type PushConfig = OpResult<"get_push_config">;

/** A browser subscription as the backend wants it (from `PushSubscription.toJSON()`). */
export interface BrowserSubscription {
  endpoint?: string;
  keys?: { p256dh?: string; auth?: string };
}

export function getPushConfig(): Promise<PushConfig> {
  return callOp("get_push_config");
}

/** The body of `create_push_subscription`; null when the browser handed back an incomplete subscription. */
export function subscriptionBody(sub: BrowserSubscription, userAgent: string) {
  const { endpoint, keys } = sub;
  if (!endpoint || !keys?.p256dh || !keys.auth) return null;
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, user_agent: userAgent.slice(0, 300) };
}

export async function savePushSubscription(sub: BrowserSubscription): Promise<void> {
  const body = subscriptionBody(sub, typeof navigator === "undefined" ? "" : navigator.userAgent);
  if (!body) throw new Error("The browser returned an incomplete push subscription.");
  await callOp("create_push_subscription", { body });
}

export async function removePushSubscription(endpoint: string): Promise<void> {
  await callOp("delete_push_subscription", { body: { endpoint } });
}

/** Whether this workspace can send push, and the public key to subscribe with. */
export function usePushConfig() {
  return useOp("get_push_config", undefined, { staleTime: 5 * 60_000 });
}

/** Browsers want the public key as bytes (it travels as URL-safe base64). */
export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const mockSubscriptions = new Set<string>();
let registered = false;

/** Registers the mock operations (idempotent; called on import). */
export function registerPushMocks(): void {
  if (registered) return;
  registered = true;
  defineMockOp("get_push_config", () => mockResponse({ enabled: true, public_key: "BAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4vMDEyMzQ1Njc4OTo7PD0-P0A" }));
  defineMockOp("create_push_subscription", ({ body }) => {
    mockSubscriptions.add(body!.endpoint);
    return mockResponse({ id: crypto.randomUUID() });
  });
  defineMockOp("delete_push_subscription", ({ body }) => {
    mockSubscriptions.delete(body!.endpoint);
    return mockResponse(undefined as never);
  });
}
registerPushMocks();
