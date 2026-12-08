"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getApiMode } from "@/lib/api/core/config";
import { removeFrom, useSetupMutation } from "@/lib/api/setup/query";
import type { SecurityPolicy, SecurityPolicyUpdate, SessionInfo } from "./api";
import { securityApi } from "./index";

export const securityKeys = { policy: ["workspace", "security"] as const, sessions: ["me", "sessions"] as const };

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

/** Sessions are Clerk-owned (E03, backend #4): only the mock serves them, so http mode makes no request. */
export function useSessions() {
  return useQuery({ queryKey: securityKeys.sessions, queryFn: () => securityApi().sessions(), enabled: getApiMode() === "mock" });
}

export function useRevokeSession() {
  return useSetupMutation({
    mutationFn: (s: SessionInfo) => securityApi().revokeSession(s.id),
    optimistic: [{ key: securityKeys.sessions, update: (old, s) => removeFrom<SessionInfo>(old, s.id) }],
    invalidate: () => [securityKeys.sessions],
  });
}
