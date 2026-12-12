"use client";

/**
 * The signed-in person from `GET /me`: id, name, initials and the workspace's time zone. `null` while `/me` is
 * loading (or failed), so "me"-dependent filters match nothing instead of falling back to a fixed id.
 * Pure functions take the person as a parameter (`matchAll(..., { me })`); only hooks call this.
 */
import { useMemo } from "react";
import { useMe } from "@/lib/api/me";
import { initialsOf } from "./demo-person";

export interface CurrentPerson {
  id: string;
  name: string;
  initials: string;
  timeZone: string;
}

export function useCurrentPerson(): CurrentPerson | null {
  const me = useMe().data;
  return useMemo(() => (me ? { id: me.user_id, name: me.full_name, initials: initialsOf(me.full_name), timeZone: me.tenant.timezone } : null), [me]);
}
