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
  /** The signed-in person's primary email (compared masked with an invitation's `email_masked`; never shown in full). */
  email: string | null;
  /** Sign out of Clerk, then go to `redirectUrl`. */
  signOut(redirectUrl: string): Promise<void>;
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

/**
 * The backend's mask (`invitation_preview_service.mask_email`): `nina@harbourlane.example` → `n***@h***.example`,
 * the first letter of the mailbox and of the domain, and the top-level domain.
 */
export function maskEmail(address: string): string {
  const a = address.trim().toLowerCase();
  const at = a.lastIndexOf("@");
  const local = at >= 0 ? a.slice(0, at) : "";
  const domain = at >= 0 ? a.slice(at + 1) : "";
  if (at < 0 || !local || !domain) return "***";
  const dot = domain.lastIndexOf(".");
  const host = dot >= 0 ? domain.slice(0, dot) : "";
  const tld = dot >= 0 ? domain.slice(dot + 1) : "";
  const masked = dot >= 0 && host && tld ? `${host[0]}***.${tld}` : `${domain[0]}***`;
  return `${local[0]}***@${masked}`;
}
