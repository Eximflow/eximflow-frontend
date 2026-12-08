"use client";

/**
 * Render-less bridge from Clerk's organisations to the access screens (sign-up step 2, invitations, sign-in
 * continuation). Loaded through next/dynamic from ./clerk.ts and rendered only in Clerk mode, so the demo bundle
 * never ships Clerk. Workspaces are created by our backend (ADR 0457); this only activates them.
 */
import { useAuth, useClerk } from "@clerk/nextjs";
import { useEffect } from "react";
import type { ClerkOrgApi, ClerkOrgBridgeProps } from "./clerk-org-api";

interface Membership {
  createdAt: Date;
  organization: { id: string };
  publicMetadata: unknown;
}

const PAGE_SIZE = 100;
/** A safety stop: 50 pages of 100 memberships is far beyond any real person. */
const MAX_PAGES = 50;

export default function ClerkOrgBridge({ onReady }: ClerkOrgBridgeProps) {
  const clerk = useClerk();
  const { isLoaded, isSignedIn, orgId } = useAuth();
  const email = clerk.user?.primaryEmailAddress?.emailAddress ?? null;

  useEffect(() => {
    if (!isLoaded) {
      onReady(null);
      return;
    }
    /** Every membership, fresh from Clerk (a just-accepted invitation or a just-created org isn't cached yet). */
    const load = async (): Promise<Membership[]> => {
      const user = clerk.user;
      if (!user) return [];
      const all: Membership[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const res = await user.getOrganizationMemberships({ initialPage: page, pageSize: PAGE_SIZE });
        all.push(...(res.data as Membership[]));
        if (res.data.length < PAGE_SIZE || all.length >= res.total_count) break;
      }
      return all;
    };
    const api: ClerkOrgApi = {
      isSignedIn: Boolean(isSignedIn),
      activeOrgId: orgId ?? null,
      email,
      setActiveOrg: (id) => clerk.setActive({ organization: id }),
      signOut: (redirectUrl) => clerk.signOut({ redirectUrl }),
      // TODO(verify) with a live key: Clerk copies the invitation's public_metadata (eximflow_invitation_id) to the
      // membership's publicMetadata on acceptance (backend app/clients/auth/clerk.py docstring says so).
      orgForInvitation: async (invitationId) => {
        const found = (await load()).find((m) => (m.publicMetadata as Record<string, unknown> | null)?.eximflow_invitation_id === invitationId);
        return found?.organization.id ?? null;
      },
      memberOrgIds: async () =>
        (await load())
          .slice()
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .map((m) => m.organization.id),
    };
    onReady(api);
  }, [clerk, isLoaded, isSignedIn, orgId, email, onReady]);

  return null;
}
