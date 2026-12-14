"use client";

import { useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useOp, useOpMutation } from "@/lib/api/core/hooks";
import { callOpLoose, opKey, type OpResult } from "@/lib/api/core/ops";
import { isConflictError } from "@/lib/api/core/errors";
import type { OpInit } from "@/lib/api/core/ops";
import { resetLocationNames } from "@/lib/api/stock/http";
import "./mock";

export type LocationFilters = NonNullable<OpInit<"list_locations">["query"]>;

/** Sites of the workspace, filtered on the server; `loadMore` pages on. The previous list stays while a new filter loads. */
export function useLocations(filters: LocationFilters = {}, enabled = true) {
  type Page = OpResult<"list_locations">;
  const query = useInfiniteQuery({
    queryKey: [...opKey("list_locations", { query: filters }), "infinite"],
    queryFn: ({ pageParam, signal }) => callOpLoose("list_locations", { query: { ...filters, limit: 50, ...(pageParam ? { cursor: pageParam } : {}) }, signal }) as Promise<Page>,
    initialPageParam: null as string | null,
    getNextPageParam: (last: Page) => last.next_cursor ?? undefined,
    placeholderData: (prev) => prev,
    enabled,
  });
  const items = useMemo(() => (query.data?.pages ?? []).flatMap((p) => p.items), [query.data]);
  return { query, items, hasMore: !!query.hasNextPage, loadMore: () => (query.hasNextPage && !query.isFetchingNextPage ? query.fetchNextPage() : undefined), isLoadingMore: query.isFetchingNextPage };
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

// Stock keeps both the picker and a separate display-name lookup.
function useRefreshStockLocations() {
  const client = useQueryClient();
  return async () => {
    resetLocationNames();
    await Promise.all([
      client.invalidateQueries({ queryKey: ["stock", "warehouses"] }),
      client.invalidateQueries({ queryKey: ["stock", "location-names"] }),
    ]);
  };
}

export const useCreateLocation = () => useOpMutation("create_location", { invalidate: ["locations"], onSuccess: useRefreshStockLocations() });
export function useUpdateLocation() {
  return useOpMutation("update_location", { invalidate: ["locations"], onError: useRefetchOnConflict(), onSuccess: useRefreshStockLocations() });
}
export function useArchiveLocation() {
  return useOpMutation("delete_location", { invalidate: ["locations"], onError: useRefetchOnConflict(), onSuccess: useRefreshStockLocations() });
}
