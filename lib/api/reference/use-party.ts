"use client";

import { useQuery } from "@tanstack/react-query";
import { callOp, getApiMode, hasMockOp, mockResponse, opKey, type OperationId, type OpInit, type OpResult } from "@/lib/api/core";
import { PICKER_PARTIES, type PartyRead } from "./fixtures";

/** Call the real operation (http, or a mock the owning domain registered); otherwise run the local fallback. */
export async function callOr<K extends OperationId>(id: K, init: OpInit<K>, fallback: () => Promise<OpResult<K>>): Promise<OpResult<K>> {
  if (getApiMode() === "http" || hasMockOp(id)) return (callOp as unknown as (id: K, init: OpInit<K>) => Promise<OpResult<K>>)(id, init);
  return fallback();
}

export const localParties: PartyRead[] = [...PICKER_PARTIES];

export function useParty(id: string | null | undefined) {
  return useQuery({
    queryKey: opKey("get_party", { path: { party_id: id ?? "" } }),
    queryFn: ({ signal }) =>
      callOr("get_party", { path: { party_id: id! }, signal }, async () => {
        const p = localParties.find((x) => x.id === id);
        // A direct reload can precede registration of the parties directory mock.
        if (!p) {
          const { mockPartiesApi } = await import("@/lib/api/parties/mock/adapter");
          return mockPartiesApi.get(id!);
        }
        return mockResponse(p) as Promise<OpResult<"get_party">>;
      }),
    enabled: !!id,
    staleTime: 60_000,
  });
}
