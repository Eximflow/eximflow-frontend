/**
 * Security (SET-15). The workspace sign-in policy is the backend's `GET/PUT /workspace/security` (ADR 0119 §3–§4):
 * owners and admins require two-step sign-in for everyone; `sso` is the server's explanatory sentence.
 * Sessions are Clerk-owned (E03, backend #4); their shapes are ours and only the mock serves them.
 */
import type { Schema } from "@/lib/api/core/typed";

export type SecurityPolicy = Schema<"SecurityPolicyRead">;
export type SecurityPolicyUpdate = Schema<"SecurityPolicyUpdate">;

export interface SessionInfo {
  id: string;
  device: string;
  browser: string;
  location: string;
  ip_masked: string;
  last_active_at: string;
  current: boolean;
}

export interface SecurityApi {
  policy(): Promise<SecurityPolicy>;
  /** No `If-Match`: the policy has no version. 409 `two_factor_enable_first` when enabling without your own second factor. */
  savePolicy(body: SecurityPolicyUpdate): Promise<SecurityPolicy>;
  /** My signed-in devices (Clerk sessions). */
  sessions(): Promise<SessionInfo[]>;
  revokeSession(id: string): Promise<void>;
}

/**
 * Sessions through Clerk's client SDK (Clerk mode): `ClerkSessionsBridge` (components/settings/security) hands the
 * screen this API. There is no backend sessions route.
 */
export interface ClerkSessionsApi {
  /** The signed-in person's sessions: the current one first, then the most recently active. */
  list(): Promise<SessionInfo[]>;
  /** End another session. Rejects for the current session (the list never offers it). */
  revoke(id: string): Promise<void>;
}
