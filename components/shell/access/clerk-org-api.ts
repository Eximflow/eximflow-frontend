"use client";

/**
 * What the access screens need from Clerk's organisations, without importing Clerk (the demo bundle never ships it).
 * `ClerkOrgBridge` (./clerk-org.tsx, loaded with next/dynamic and rendered only when `useSession().kind === "clerk"`)
 * hands the screen this API through `onReady`; `null` until Clerk has loaded.
 */
import { useCallback, useState } from "react";

export interface ClerkOrgApi {
  isSignedIn: boolean;
  activeOrgId: string | null;
  /** await clerk.setActive({ organization: orgId }) */
  setActiveOrg(orgId: string): Promise<void>;
  /** Org id of the membership whose publicMetadata.eximflow_invitation_id === invitationId, else null (reload memberships first). */
  orgForInvitation(invitationId: string): Promise<string | null>;
  /** Org ids of all the person's memberships, most recently created first. */
  memberOrgIds(): Promise<string[]>;
}

export interface ClerkOrgBridgeProps {
  onReady: (api: ClerkOrgApi | null) => void;
}

/** Holds the bridge's API for a screen: `const { org, onReady } = useClerkOrgApi()`, then `<ClerkOrgBridge onReady={onReady} />`. */
export function useClerkOrgApi(): { org: ClerkOrgApi | null; onReady: (api: ClerkOrgApi | null) => void } {
  const [org, setOrg] = useState<ClerkOrgApi | null>(null);
  const onReady = useCallback((api: ClerkOrgApi | null) => setOrg(api), []);
  return { org, onReady };
}
