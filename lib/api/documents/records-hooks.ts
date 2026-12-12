"use client";

/**
 * Hooks over the record lookups (records.ts) and the archived templates list. Keys sit under the owning domain
 * where there is one ("shipments", "parties") so those modules' live events refresh them too.
 */
import { useQuery } from "@tanstack/react-query";
import { getApiMode } from "@/lib/api/core/config";
import { request } from "@/lib/api/core/http";
import { mockResponse } from "@/lib/api/core/mock";
import { listArchivedTemplates } from "./mock/state";
import { recordsApi, type PartyRole, type RecordKind } from "./records";
import type { DocumentTemplate } from "./types";

const DOMAIN: Record<RecordKind, string> = { shipment: "shipments", sales_order: "orders", purchase_order: "orders", quotation: "orders" };

/** Records of a kind for a picker (searched by reference or party). */
export function useRecordOptions(kind: RecordKind | null, q = "", options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: [DOMAIN[kind ?? "shipment"], "documents-picker", kind, q],
    queryFn: ({ signal }) => recordsApi().records(kind as RecordKind, { q, signal }),
    enabled: !!kind && options.enabled !== false,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
}

/** One record's reference and party (labels on documents: "EXP-0409 · Rhein Chemie"). */
export function useRecordBrief(kind: RecordKind, id: string | null | undefined) {
  return useQuery({
    queryKey: [DOMAIN[kind], "documents-brief", kind, id],
    queryFn: ({ signal }) => recordsApi().record(kind, id as string, { signal }),
    enabled: !!id,
    staleTime: 5 * 60_000,
  });
}

/** Every shipment's brief, for the labels of a list of documents (one request, cached). */
export function useShipmentBriefs() {
  return useQuery({
    queryKey: ["shipments", "documents-briefs"],
    queryFn: ({ signal }) => recordsApi().records("shipment", { signal }),
    staleTime: 5 * 60_000,
  });
}

export function useParties(q = "", options: { enabled?: boolean; roles?: PartyRole[] } = {}) {
  const roles = options.roles;
  return useQuery({
    queryKey: ["parties", "documents-picker", q, roles ?? null],
    queryFn: ({ signal }) => recordsApi().parties({ q, roles, signal }),
    enabled: options.enabled !== false,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
}

export function useContacts(partyId: string | null | undefined) {
  return useQuery({
    queryKey: ["parties", "documents-contacts", partyId],
    queryFn: ({ signal }) => recordsApi().contacts(partyId as string, { signal }),
    enabled: !!partyId,
    staleTime: 60_000,
  });
}

/** TPL-01 "Show archived": templates that were archived (restore brings one back). */
export function useArchivedTemplates(enabled: boolean) {
  return useQuery({
    queryKey: ["document-templates", "archived"],
    queryFn: async ({ signal }) => {
      if (getApiMode() === "mock") return mockResponse(listArchivedTemplates());
      // GET /document-templates?include_archived=true (backend #611, needs records:archived): every page, then the archived ones.
      const out: DocumentTemplate[] = [];
      let cursor: string | null = null;
      do {
        const page: { items: DocumentTemplate[]; next_cursor?: string | null } = await request("/document-templates", {
          query: { include_archived: true, limit: 200, ...(cursor ? { cursor } : {}) },
          signal,
        });
        out.push(...page.items.filter((t) => t.archived_at));
        cursor = page.next_cursor ?? null;
      } while (cursor);
      return out;
    },
    enabled,
  });
}
