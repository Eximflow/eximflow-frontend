"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getApiMode } from "@/lib/api/core/config";
import { useSession } from "@/lib/auth/session-context";
import type { ClerkSessionsApi } from "@/components/settings/security/clerk-sessions-api";
import { removeFrom, useSetupMutation } from "@/lib/api/setup/query";
import type { SecurityPolicy, SecurityPolicyUpdate, SessionInfo } from "./api";
import { securityApi } from "./index";

export const securityKeys = { policy: ["workspace", "security"] as const, sessions: ["me", "sessions"] as const, clerkSessions: ["me", "sessions", "clerk"] as const };

export function useSecurityPolicy() {
  return useQuery({ queryKey: securityKeys.policy, queryFn: () => securityApi().policy() });
}

/** Save the policy (no `If-Match`); the cache takes the server's answer. */
export function useSaveSecurityPolicy() {
  const client = useQueryClient();
  return useSetupMutation({
    mutationFn: (body: SecurityPolicyUpdate) => securityApi().savePolicy(body),
    optimistic: [{ key: securityKeys.policy, update: (old, body) => (old ? { ...(old as SecurityPolicy), ...body } : old) }],
    onSuccess: (saved) => client.setQueryData(securityKeys.policy, saved),
    invalidate: () => [["audit"]],
  });
}

/**
 * Sessions are Clerk-owned (E03, backend #4; no backend route). Mock mode reads the mock; Clerk mode reads Clerk's
 * client SDK through `ClerkSessionsBridge` (pass its API, `null` until it's ready); any other mode makes no request.
 */
export function useSessions(clerk?: ClerkSessionsApi | null) {
  const viaClerk = useSession().kind === "clerk" && getApiMode() !== "mock";
  return useQuery({
    queryKey: viaClerk ? securityKeys.clerkSessions : securityKeys.sessions,
    queryFn: () => (viaClerk ? clerk!.list() : securityApi().sessions()),
    enabled: viaClerk ? clerk != null : getApiMode() === "mock",
  });
}

export function useRevokeSession(clerk?: ClerkSessionsApi | null) {
  const viaClerk = useSession().kind === "clerk" && getApiMode() !== "mock";
  const key = viaClerk ? securityKeys.clerkSessions : securityKeys.sessions;
  return useSetupMutation({
    mutationFn: (s: SessionInfo) => {
      if (!viaClerk) return securityApi().revokeSession(s.id);
      if (!clerk) return Promise.reject(new Error("Sign-in provider not ready."));
      return clerk.revoke(s.id);
    },
    optimistic: [{ key, update: (old, s) => removeFrom<SessionInfo>(old, s.id) }],
    invalidate: () => [key],
  });
}
