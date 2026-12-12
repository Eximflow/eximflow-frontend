import { defineMockOp, mockResponse } from "@/lib/api/core";
import { masterListsTable } from "@/lib/api/master-lists/mock";
import { matchesQuery, rankByCode } from "@/lib/api/reference";
import type { PlaceRead } from "./index";

/** The mock for `GET /places`: the workspace's own live places first (code starts with, or name contains, the query), then UN/LOCODE. */
export async function searchPlacesMock(query: { q?: string | null; country?: string | null; limit?: number } = {}): Promise<PlaceRead[]> {
  const q = (query.q ?? "").trim();
  const country = query.country?.toUpperCase();
  const limit = query.limit ?? 20;
  const own: PlaceRead[] = masterListsTable
    .all()
    .filter((e) => e.kind === "place" && !e.archived_at && (!country || e.country_code === country))
    // No accent folding on custom places, like the server.
    .filter((e) => !q || e.code.toLowerCase().startsWith(q.toLowerCase()) || e.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((e) => ({ code: e.code, name: e.name, country_code: e.country_code ?? "", subdivision: e.subdivision ?? null, source: "custom", place_kind: e.place_kind ?? null, functions: [], nearest_port: e.nearest_port ?? null }));
  const { PORTS } = await import("@/lib/api/reference/data/ports");
  const hits = PORTS.filter((p) => (!country || p.country_code === country) && matchesQuery(q, p.unlocode, p.name, p.country_code, p.subdivision));
  const standard: PlaceRead[] = rankByCode(hits, q, (p) => p.unlocode, (p) => p.name).map((p) => ({ code: p.unlocode, name: p.name, country_code: p.country_code, subdivision: p.subdivision ?? null, source: "unlocode", place_kind: null, functions: p.functions, nearest_port: null }));
  return [...own, ...standard].slice(0, limit);
}

defineMockOp("search_places", async ({ query }) => {
  const rows = await searchPlacesMock(query ?? {});
  return mockResponse(rows);
});
