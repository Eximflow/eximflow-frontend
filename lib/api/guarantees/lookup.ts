"use client";

/** Pickers for the guarantee form: any party, and the one record a guarantee can secure. Mock mode answers from the demo directory. */
import { useQuery } from "@tanstack/react-query";
import { getApiMode } from "@/lib/api/core/config";
import { callOp } from "@/lib/api/core/ops";
import { mockResponse } from "@/lib/api/core/mock";
import { LINK_DIRECTORY, PICKABLE_PARTIES } from "./fixtures";
import type { LinkKind, LinkOption, PartyOption } from "./types";

const match = (q: string, ...hay: (string | null | undefined)[]) => !q || hay.some((h) => (h ?? "").toLowerCase().includes(q.toLowerCase()));

export async function searchAnyParty(q: string): Promise<PartyOption[]> {
  if (getApiMode() !== "http") {
    await mockResponse(null);
    return PICKABLE_PARTIES.filter((p) => match(q, p.name)).map((p) => ({ ...p }));
  }
  const page = await callOp("list_parties", { query: { q: q || undefined, limit: 30 } });
  return ("items" in page ? page.items : []).map((p) => ({ id: p.id, name: p.display_name || p.legal_name, country: p.country }));
}

export async function searchLinkable(kind: LinkKind, q: string): Promise<LinkOption[]> {
  if (getApiMode() !== "http") {
    await mockResponse(null);
    return LINK_DIRECTORY[kind].filter((o) => match(q, o.ref, o.hint)).map((o) => ({ ...o }));
  }
  switch (kind) {
    case "sales_order_id": {
      const page = await callOp("list_sales_orders", { query: { q: q || undefined, limit: 30 } });
      return ("items" in page ? page.items : []).map((o) => ({ id: o.id, ref: o.ref, hint: o.customer_name ?? null }));
    }
    case "purchase_order_id": {
      const page = await callOp("list_purchase_orders", { query: { q: q || undefined, limit: 30 } });
      return ("items" in page ? page.items : []).map((o) => ({ id: o.id, ref: o.ref, hint: o.supplier_name ?? null }));
    }
    case "lc_id": {
      const page = await callOp("list_letters_of_credit", { query: { limit: 100 } });
      return page.items.filter((l) => match(q, l.lc_number)).map((l) => ({ id: l.id, ref: l.lc_number ?? l.id, hint: null }));
    }
    default: {
      const page = await callOp("list_customs_declarations", { query: { limit: 100 } });
      return page.items.filter((d) => match(q, d.number)).map((d) => ({ id: d.id, ref: d.number ?? d.id, hint: d.shipment_ref ?? null }));
    }
  }
}

const LOOKUP = ["guarantee-lookup"] as const;

export function useAnyPartySearch(q: string, enabled = true) {
  return useQuery({ queryKey: [...LOOKUP, "parties", q], queryFn: () => searchAnyParty(q), staleTime: 60_000, enabled });
}

export function useLinkSearch(kind: LinkKind | null, q: string) {
  return useQuery({ queryKey: [...LOOKUP, "link", kind, q], queryFn: () => searchLinkable(kind as LinkKind, q), staleTime: 60_000, enabled: !!kind });
}
