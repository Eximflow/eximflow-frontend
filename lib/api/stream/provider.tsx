"use client";

import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useToast } from "@/components/ui/toast";
import { apiUrl, getApiMode } from "@/lib/api/core/config";
import { isPortalPath } from "@/lib/auth/config";
import { useSession } from "@/lib/auth/session-context";
import { emitUnauthenticated, getAccessToken, tenantHeaders } from "@/lib/auth/token";
import { useT } from "@/lib/i18n/provider";
import { connectStream } from "./client";
import { subscribeMockStream } from "./mock";
import { attentionForEvent, keysForEvent, registerStreamAttention } from "./registry";
import type { StreamEvent, StreamState } from "./types";

type Listener = (e: StreamEvent) => void;
interface StreamContextValue {
  state: StreamState;
  subscribe: (fn: Listener) => () => void;
}

const listeners = new Set<Listener>();
const StreamContext = createContext<StreamContextValue>({ state: "idle", subscribe: (fn) => (listeners.add(fn), () => listeners.delete(fn)) });

const LAST_ID_KEY = "ef_stream_last_id";
function readLastId(): string | null {
  try {
    return sessionStorage.getItem(LAST_ID_KEY);
  } catch {
    return null;
  }
}
function writeLastId(id: string) {
  try {
    sessionStorage.setItem(LAST_ID_KEY, id);
  } catch {
    /* private mode */
  }
}

/**
 * Keeps one live connection per tab while signed in. Each event invalidates the queries it affects (registry),
 * raises a toast when it needs someone's attention, and reaches `useStreamEvent` listeners.
 */
export function StreamProvider({ children }: { children: ReactNode }) {
  const { status } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const t = useT("common");
  const router = useRouter();
  // No member event stream for outside people on /portal (#440).
  const onPortal = isPortalPath(usePathname());
  const [state, setState] = useState<StreamState>("idle");
  const tRef = useRef(t);
  const toastRef = useRef(toast);
  useEffect(() => {
    tRef.current = t;
    toastRef.current = toast;
  }, [t, toast]);

  // Default attention: a new approval addressed to the workspace.
  useEffect(
    () =>
      registerStreamAttention("approval.created", (e) => {
        const title = typeof e.payload.title === "string" ? e.payload.title : typeof e.payload.summary === "string" ? e.payload.summary : null;
        return { text: title ? tRef.current("stream.attention.approval", { title }) : tRef.current("stream.attention.approvalGeneric"), tone: "info", href: "/approvals" };
      }),
    [],
  );

  useEffect(() => {
    if (status !== "signed-in" || onPortal) return;
    const handle = (e: StreamEvent) => {
      for (const key of keysForEvent(e)) void qc.invalidateQueries({ queryKey: key });
      for (const a of attentionForEvent(e)) {
        toastRef.current(a.text, { tone: a.tone ?? "info", action: a.href ? { label: tRef.current("stream.view"), onClick: () => router.push(a.href!) } : undefined });
      }
      for (const fn of listeners) fn(e);
    };

    if (getApiMode() === "mock") {
      const off = subscribeMockStream(handle);
      const id = setTimeout(() => setState("open"), 0);
      return () => {
        clearTimeout(id);
        off();
        setState("idle");
      };
    }

    const conn = connectStream({
      url: apiUrl("/stream"),
      lastEventId: readLastId(),
      headers: async () => {
        const token = await getAccessToken();
        if (!token) return null;
        return { Authorization: `Bearer ${token}`, ...tenantHeaders() };
      },
      onEvent: handle,
      onState: setState,
      onLastEventId: writeLastId,
      onReset: () => {
        void qc.invalidateQueries();
      },
      onUnauthorized: () => emitUnauthenticated({ title: "Unauthenticated", status: 401 }),
    });
    const online = () => conn.retryNow();
    const offline = () => setState("offline");
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      conn.close();
    };
  }, [status, onPortal, qc, router]);

  return <StreamContext.Provider value={{ state, subscribe: (fn) => (listeners.add(fn), () => listeners.delete(fn)) }}>{children}</StreamContext.Provider>;
}

/** Connection state for the "Live" / "Reconnecting…" indicator. */
export function useStreamState(): StreamState {
  return useContext(StreamContext).state;
}

/** Run `handler` for every live event whose type starts with `prefix` ("*" for all). */
export function useStreamEvent(prefix: string, handler: (e: StreamEvent) => void): void {
  const { subscribe } = useContext(StreamContext);
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  }, [handler]);
  useEffect(() => subscribe((e) => (prefix === "*" || e.type === prefix || e.type.startsWith(prefix) ? ref.current(e) : undefined)), [prefix, subscribe]);
}
