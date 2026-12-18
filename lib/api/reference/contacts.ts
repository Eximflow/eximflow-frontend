"use client";

import { useQuery } from "@tanstack/react-query";
import { mockResponse, opKey, type OpResult } from "@/lib/api/core";
import { callOr } from "./use-party";
import { PICKER_CONTACTS } from "./fixtures";

export function useContacts(partyId: string | null | undefined) {
  return useQuery({
    queryKey: opKey("list_contacts", { path: { party_id: partyId ?? "" } }),
    queryFn: ({ signal }) => callOr("list_contacts", { path: { party_id: partyId! }, signal }, () => mockResponse(PICKER_CONTACTS.filter((c) => c.party_id === partyId)) as Promise<OpResult<"list_contacts">>),
    enabled: !!partyId,
    staleTime: 60_000,
  });
}
