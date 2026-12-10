"use client";

/**
 * Render-less bridge from Clerk's sessions to Security (SET-15): lists the signed-in person's sessions and ends
 * another one. Loaded through next/dynamic from ./clerk-sessions-loader.ts and rendered only in Clerk mode, so the
 * demo bundle never ships Clerk.
 */
import { useAuth, useClerk } from "@clerk/nextjs";
import { useEffect } from "react";
import { sessionFromClerk, sortSessions } from "@/lib/api/security/logic";
import type { ClerkSessionsApi, ClerkSessionsBridgeProps } from "./clerk-sessions-api";

export default function ClerkSessionsBridge({ onReady }: ClerkSessionsBridgeProps) {
  const clerk = useClerk();
  const { isLoaded } = useAuth();

  useEffect(() => {
    if (!isLoaded) {
      onReady(null);
      return;
    }
    /** Fresh from Clerk every time (a session ended elsewhere must not come back from a stale list). */
    const sessions = async () => (clerk.user ? await clerk.user.getSessions() : []);
    const api: ClerkSessionsApi = {
      list: async () => {
        const currentId = clerk.session?.id ?? null;
        return sortSessions((await sessions()).map((s) => sessionFromClerk(s, currentId)));
      },
      revoke: async (id) => {
        if (id === clerk.session?.id) throw new Error("That's this device. Sign out instead.");
        const found = (await sessions()).find((s) => s.id === id);
        // Already gone (ended on another device): nothing to do.
        if (found) await found.revoke();
      },
    };
    onReady(api);
  }, [clerk, isLoaded, onReady]);

  return null;
}
