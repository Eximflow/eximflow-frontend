"use client";

/**
 * PWA: registers the service worker (public/sw.js: offline shell + push), and the web-push seam.
 *
 * Push: `subscribeToPush()` reads the public key from the backend (`get_push_config`), asks permission,
 * subscribes with it and stores the subscription (`create_push_subscription`). `unsubscribeFromPush()` deletes it
 * on the backend, then in the browser. Mock mode keeps a localStorage demo switch.
 */
import { useEffect } from "react";
import { getApiMode } from "@/lib/api/core/config";
import { getPushConfig, removePushSubscription, savePushSubscription, urlBase64ToUint8Array, type PushConfig } from "@/lib/api/push/push";

const SW_URL = "/sw.js";

function swEnabled(): boolean {
  // Dev servers rebuild constantly; a caching worker there only gets in the way. Opt in with NEXT_PUBLIC_SW=1.
  return typeof navigator !== "undefined" && "serviceWorker" in navigator && (process.env.NODE_ENV === "production" || process.env.NEXT_PUBLIC_SW === "1");
}

export function PwaRegistrar() {
  useEffect(() => {
    if (!swEnabled()) return;
    navigator.serviceWorker.register(SW_URL, { scope: "/", updateViaCache: "none" }).catch(() => {
      // Not fatal: the app works without the worker.
    });
  }, []);
  return null;
}

/** The browser holds a push subscription it will not let us replace (rare; the person can retry or reset site settings). */
export class PushStateError extends Error {
  constructor() {
    super("The browser could not switch push subscriptions.");
    this.name = "PushStateError";
  }
}

export type PushState = "unsupported" | "denied" | "unavailable" | "off" | "on";

export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

const DEMO_KEY = "ef.demo-push";

function demoMode(): boolean {
  return getApiMode() === "mock" || !swEnabled();
}

export async function getPushState(): Promise<PushState> {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (demoMode()) {
    try {
      return window.localStorage.getItem(DEMO_KEY) === "on" && Notification.permission === "granted" ? "on" : "off";
    } catch {
      return "off";
    }
  }
  const reg = await navigator.serviceWorker.getRegistration(SW_URL);
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

function sameKey(sub: PushSubscription, publicKey: string): boolean {
  const have = sub.options?.applicationServerKey;
  if (!have) return false;
  const a = new Uint8Array(have);
  const b = urlBase64ToUint8Array(publicKey);
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * Brings the browser's subscription and the server in line (http mode, push enabled). A subscription made with a
 * different key (the server's key was rotated) is dropped on both sides and reads "off"; one with the current key is
 * quietly stored again (idempotent; clears a server-side "disabled" mark).
 */
export async function syncPushSubscription(config: PushConfig): Promise<PushState> {
  if (!pushSupported() || demoMode()) return getPushState();
  const reg = await navigator.serviceWorker.getRegistration(SW_URL);
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return "off";
  if (!config.enabled || !config.public_key) return "on";
  if (!sameKey(sub, config.public_key)) {
    await removePushSubscription(sub.endpoint).catch(() => undefined);
    await sub.unsubscribe().catch(() => undefined);
    return "off";
  }
  await savePushSubscription(sub.toJSON()).catch(() => undefined);
  return "on";
}

/**
 * Turns push on. Pass the config the screen already loaded so the permission prompt is the first thing awaited
 * inside the click (Safari and iOS drop the prompt after a network wait); without it the config is fetched first.
 */
export async function subscribeToPush(loaded?: PushConfig): Promise<PushState> {
  if (!pushSupported()) return "unsupported";
  const demo = demoMode();
  let config = loaded;
  if (!demo) {
    // When push is off for the workspace there is no permission prompt at all.
    config ??= await getPushConfig();
    if (!config.enabled || !config.public_key) return "unavailable";
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const key = config?.public_key;
  if (demo || !key) {
    try {
      window.localStorage.setItem(DEMO_KEY, "on");
    } catch {
      /* ignore */
    }
    return "on";
  }
  const reg = await navigator.serviceWorker.register(SW_URL, { scope: "/", updateViaCache: "none" });
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, key)) {
    // Made with an older key: the browser refuses a second subscription with another key, so drop it first.
    await removePushSubscription(sub.endpoint).catch(() => undefined);
    await sub.unsubscribe();
    sub = null;
  }
  const created = !sub;
  if (!sub) {
    try {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
    } catch (e) {
      if (e instanceof DOMException && e.name === "InvalidStateError") throw new PushStateError();
      throw e;
    }
  }
  try {
    await savePushSubscription(sub.toJSON());
  } catch (e) {
    // The server never learned of a new subscription; do not leave one it cannot push to.
    if (created) await sub.unsubscribe().catch(() => undefined);
    throw e;
  }
  return "on";
}

export async function unsubscribeFromPush(): Promise<PushState> {
  if (!pushSupported()) return "unsupported";
  if (demoMode()) {
    try {
      window.localStorage.removeItem(DEMO_KEY);
    } catch {
      /* ignore */
    }
    return "off";
  }
  const reg = await navigator.serviceWorker.getRegistration(SW_URL);
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await removePushSubscription(sub.endpoint);
    await sub.unsubscribe();
  }
  return "off";
}
