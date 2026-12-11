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
import { getPushConfig, removePushSubscription, savePushSubscription, urlBase64ToUint8Array } from "@/lib/api/push/push";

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

export async function subscribeToPush(): Promise<PushState> {
  if (!pushSupported()) return "unsupported";
  const demo = demoMode();
  let key: string | null = null;
  if (!demo) {
    // Ask the server first: when push is off for the workspace there is no permission prompt at all.
    const config = await getPushConfig();
    if (!config.enabled || !config.public_key) return "unavailable";
    key = config.public_key;
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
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
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
  try {
    await savePushSubscription(sub.toJSON());
  } catch (e) {
    // The server never learned of it; do not leave a browser subscription it cannot push to.
    await sub.unsubscribe().catch(() => undefined);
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
