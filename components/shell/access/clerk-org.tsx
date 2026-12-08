"use client";

/**
 * Render-less bridge from Clerk's organisations to the access screens (sign-up step 2, invitations, sign-in
 * continuation). Loaded through next/dynamic from ./clerk.ts and rendered only in Clerk mode, so the demo bundle
 * never ships Clerk. Workspaces are created by our backend (ADR 0457); this only activates them.
 */
import { useAuth, useClerk, useOrganizationList } from "@clerk/nextjs";
import { useEffect, useRef } from "react";
import type { ClerkOrgApi, ClerkOrgBridgeProps } from "./clerk-org-api";

interface Membership {
  createdAt: Date;
  organization: { id: string };
  publicMetadata: unknown;
}

export default function ClerkOrgBridge({ onReady }: ClerkOrgBridgeProps) {
  const clerk = useClerk();
  const { isLoaded, isSignedIn, orgId } = useAuth();
  const { userMemberships } = useOrganizationList({ userMemberships: { infinite: true } });
  const memberships = useRef(userMemberships);
  useEffect(() => {
    memberships.current = userMemberships;
  }, [userMemberships]);

  useEffect(() => {
    if (!isLoaded) {
      onReady(null);
      return;
    }
    /** Fresh memberships from Clerk (a just-accepted invitation or a just-created org may not be cached yet). */
    const load = async (): Promise<Membership[]> => {
      void memberships.current?.revalidate?.();
      const page = await clerk.user?.getOrganizationMemberships({ pageSize: 100 });
      return (page?.data ?? []) as Membership[];
    };
    const api: ClerkOrgApi = {
      isSignedIn: Boolean(isSignedIn),
      activeOrgId: orgId ?? null,
      setActiveOrg: (id) => clerk.setActive({ organization: id }),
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
  }, [clerk, isLoaded, isSignedIn, orgId, onReady]);

  return null;
}
