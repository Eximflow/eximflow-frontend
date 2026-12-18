"use client";

/**
 * ST-05 Offline / reconnecting banner, and the session-expiry dialog that keeps unsaved work.
 *
 * Forms register what they would lose so the dialog can promise to keep it (and a copy lands in
 * sessionStorage in case the tab is closed):  useUnsavedWork("quote-QT-26-118", dirty ? draft : null)
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/cn";
import { SESSION_EXPIRED_EVENT, onSessionExpired } from "@/lib/auth/token";
import { useToast } from "@/components/ui/toast";
import { ShellIcon } from "./nav-icons";
import { useT } from "./i18n";

// ---------- connection ----------

function subscribeOnline(fn: () => void) {
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

/** "You're offline" while the connection is down, "Reconnecting…" for a moment after it returns. */
export function ConnectionBanner({ top = "bar" }: { top?: "bar" | "edge" }) {
  const t = useT("shell");
  const online = useOnline();
  const toast = useToast();
  const [phase, setPhase] = useState<"ok" | "offline" | "reconnecting">("ok");
  const wasOffline = useRef(false);

  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      const id = window.setTimeout(() => setPhase("offline"), 0);
      return () => window.clearTimeout(id);
    }
    if (!wasOffline.current) return;
    wasOffline.current = false;
    const a = window.setTimeout(() => setPhase("reconnecting"), 0);
    const b = window.setTimeout(() => {
      setPhase("ok");
      toast(t("connection.back"));
    }, 1200);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, [online, toast, t]);

  if (phase === "ok") return null;
  const offline = phase === "offline";
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "sticky z-[35] flex items-center justify-center gap-2 px-4 py-2 text-[12.5px] font-medium motion-safe:animate-[banner-in_220ms_var(--ease-out-expo)]",
        top === "bar" ? "top-14 max-shell:top-[calc(56px+env(safe-area-inset-top))]" : "top-0",
        offline ? "bg-warn-tint text-warn-ink shadow-[inset_0_-1px_0_var(--color-warn-line)]" : "bg-action-tint text-action shadow-[inset_0_-1px_0_var(--color-action-line)]",
      )}
    >
      {offline ? <ShellIcon name="wifiOff" size={14} /> : <span aria-hidden="true" className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      <span>{offline ? t("connection.offline") : t("connection.reconnecting")}</span>
    </div>
  );
}

// ---------- unsaved work ----------

const drafts = new Map<string, unknown>();
export function hasUnsavedWork(): boolean {
  return drafts.size > 0;
}

const DRAFTS_KEY = "ef.drafts";

/** Register a draft that must survive a session expiry (null = nothing unsaved). */
export function useUnsavedWork(id: string, value: unknown | null): void {
  useEffect(() => {
    if (value === null || value === undefined) drafts.delete(id);
    else drafts.set(id, value);
    return () => {
      drafts.delete(id);
    };
  }, [id, value]);
}

/** A draft saved when the session ended, if any (read it once when the form mounts again). */
export function takeSavedDraft<T>(id: string): T | null {
  try {
    const all = JSON.parse(window.sessionStorage.getItem(DRAFTS_KEY) ?? "{}") as Record<string, T>;
    const v = all[id] ?? null;
    if (v !== null) {
      delete all[id];
      window.sessionStorage.setItem(DRAFTS_KEY, JSON.stringify(all));
    }
    return v;
  } catch {
    return null;
  }
}

function persistDrafts(): number {
  try {
    const prev = JSON.parse(window.sessionStorage.getItem(DRAFTS_KEY) ?? "{}") as Record<string, unknown>;
    window.sessionStorage.setItem(DRAFTS_KEY, JSON.stringify({ ...prev, ...Object.fromEntries(drafts) }));
  } catch {
    // storage blocked: the drafts stay in memory on this page
  }
  return drafts.size;
}

/**
 * The session ended (a 401 from any call): F0 core's SessionGuard shows the "Sign in again" dialog over the page.
 * This keeper copies every registered draft to sessionStorage at that moment, so after signing in again the
 * form restores it with takeSavedDraft(id).
 */
export function UnsavedWorkKeeper() {
  useEffect(() => {
    const keep = () => {
      persistDrafts();
    };
    const off = onSessionExpired(keep);
    window.addEventListener(SESSION_EXPIRED_EVENT, keep);
    return () => {
      off();
      window.removeEventListener(SESSION_EXPIRED_EVENT, keep);
    };
  }, []);
  return null;
}
