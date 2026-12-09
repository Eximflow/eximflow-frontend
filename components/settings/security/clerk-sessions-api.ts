"use client";

/**
 * What Security (SET-15) needs from Clerk's sessions, without importing Clerk (the demo bundle never ships it).
 * Sessions are Clerk-owned (E03, backend #4): there is no backend route. `ClerkSessionsBridge` (./clerk-sessions.tsx,
 * loaded with next/dynamic from ./clerk-sessions-loader.ts and rendered only when `useSession().kind === "clerk"`)
 * hands the screen this API through `onReady`; `null` until Clerk has loaded.
 */
import { useCallback, useState } from "react";
import type { SessionInfo } from "@/lib/api/security";

export interface ClerkSessionsApi {
  /** The signed-in person's sessions: the current one first, then the most recently active. */
  list(): Promise<SessionInfo[]>;
  /** End another session. Rejects for the current session (the list never offers it). */
  revoke(id: string): Promise<void>;
}

export interface ClerkSessionsBridgeProps {
  onReady: (api: ClerkSessionsApi | null) => void;
}

/** Holds the bridge's API: `const { api, onReady } = useClerkSessionsApi()`, then `<ClerkSessionsBridge onReady={onReady} />`. */
export function useClerkSessionsApi(): { api: ClerkSessionsApi | null; onReady: (api: ClerkSessionsApi | null) => void } {
  const [api, setApi] = useState<ClerkSessionsApi | null>(null);
  const onReady = useCallback((next: ClerkSessionsApi | null) => setApi(next), []);
  return { api, onReady };
}
