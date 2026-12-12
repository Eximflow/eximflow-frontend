"use client";

/**
 * Place search behind the place pickers (`GET /places`, BE #895): the workspace's own places (inland depots,
 * freight stations, terminals, warehouses, border posts) and UN/LOCODE locations. Per workspace, so the
 * results are kept for a minute, not for ever.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { components } from "@/lib/api/schema";
import { callOp, opKey, type OpInit } from "@/lib/api/core";
import "./mock";

export type PlaceRead = components["schemas"]["PlaceRead"];

/** Matches the server's `limit` default; the picker shows the first 20. */
export const PLACE_LIMIT = 20;
export const PLACE_STALE_MS = 60_000;

export function usePlaceSearch(q: string, opts: { country?: string; enabled?: boolean; limit?: number } = {}) {
  const init = { query: { q: q.trim() || undefined, country: opts.country, limit: opts.limit ?? PLACE_LIMIT } } as OpInit<"search_places">;
  return useQuery({
    queryKey: opKey("search_places", init),
    queryFn: ({ signal }) => callOp("search_places", { ...init, signal }) as Promise<PlaceRead[]>,
    enabled: opts.enabled ?? true,
    placeholderData: keepPreviousData,
    staleTime: PLACE_STALE_MS,
  });
}

/**
 * The place a stored code stands for, or `undefined` while it loads or when nothing matches (older shipments hold
 * free text, not a code). One search by the code, kept like any place search; only an exact code match counts.
 * It asks for a full page, not one row: the workspace's own places come first, so an own place such as "INMUN-CFS"
 * would take the only slot ahead of the port INMUN.
 */
export function usePlaceByCode(code: string | null | undefined) {
  const text = (code ?? "").trim();
  // Free text with spaces is never a code.
  const search = usePlaceSearch(text, { limit: PLACE_LIMIT, enabled: !!text && !/\s/.test(text) });
  return { place: search.data?.find((p) => p.code === text) };
}
