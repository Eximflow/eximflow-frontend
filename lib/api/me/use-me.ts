"use client";

import { useOp } from "@/lib/api/core/hooks";

/** The signed-in person, their role, permissions and workspace. Cached for 5 minutes; `["me"]` invalidates it. */
export function useMe(options: { enabled?: boolean } = {}) {
  return useOp("me", undefined, { staleTime: 5 * 60_000, enabled: options.enabled });
}
