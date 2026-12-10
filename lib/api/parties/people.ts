"use client";

/**
 * Names for the people ids the parties API returns (`details_changed_by`, `verified_by`).
 * The workspace's members list answers in both modes; in mock mode the demo identities (whose ids the parties
 * fixtures use) fill any gap. Unknown ids read as null so the screen can say "a colleague".
 */
import { useCallback } from "react";
import { DEMO_IDENTITIES } from "@/lib/auth/demo";
import { useMembers } from "@/lib/api/reference";
import { useMe } from "@/lib/api/me";

export function usePersonName(): (id: string | null | undefined) => string | null {
  const members = useMembers();
  const me = useMe();
  return useCallback(
    (id) => {
      if (!id) return null;
      if (me.data?.user_id === id) return me.data.full_name;
      const m = members.data?.find((x) => x.user_id === id);
      if (m) return m.full_name;
      return Object.values(DEMO_IDENTITIES).find((x) => x.userId === id)?.name ?? null;
    },
    [members.data, me.data],
  );
}

/** The signed-in person as the parties rules see them (second-person checks, fact decisions). */
export function usePartyActor(): { id: string; permissions: readonly string[] } | null {
  const me = useMe();
  return me.data ? { id: me.data.user_id, permissions: me.data.permissions } : null;
}
