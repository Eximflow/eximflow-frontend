"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useInfiniteOp, useOp, useOpMutation } from "@/lib/api/core/hooks";
import { isConflictError } from "@/lib/api/core/errors";
import type { OpInit } from "@/lib/api/core/ops";
import "./mock";

export type LocationFilters = NonNullable<OpInit<"list_locations">["query"]>;

/** Sites of the workspace, filtered on the server; `loadMore` pages on. */
export function useLocations(filters: LocationFilters = {}, enabled = true) {
  return useInfiniteOp("list_locations", { query: filters }, { limit: 50, enabled });
}

/** One site with its registrations (read-only). */
export function useLocation(location_id: string | null | undefined) {
  return useOp("get_location", { path: { location_id: location_id ?? "" } }, { enabled: !!location_id });
}

/** After a 412 the cached record is stale: refetch so a retry sends the current ETag. */
function useRefetchOnConflict() {
  const client = useQueryClient();
  return (err: unknown) => {
    if (isConflictError(err)) void client.invalidateQueries({ queryKey: ["locations"] });
  };
}

export const useCreateLocation = () => useOpMutation("create_location", { invalidate: ["locations"] });
export function useUpdateLocation() {
  return useOpMutation("update_location", { invalidate: ["locations"], onError: useRefetchOnConflict() });
}
export function useArchiveLocation() {
  return useOpMutation("delete_location", { invalidate: ["locations"], onError: useRefetchOnConflict() });
}
