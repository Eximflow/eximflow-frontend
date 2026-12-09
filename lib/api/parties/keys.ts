/**
 * Query keys for parties, on the core convention (`[domain, "list" | "detail", …]`), so one prefix refreshes a
 * whole area: `["parties"]` everything, `["parties", "detail", id]` one party and all its tabs.
 */
import type { QueryClient } from "@tanstack/react-query";
import { registerStreamInvalidation } from "@/lib/api/stream/registry";
import type { PartyFilters, PartyGroupBy } from "./types";

export type PartyPart = "summary" | "contacts" | "addresses" | "bank-accounts" | "document-requirements" | "facts" | "screenings" | "credit-limits" | "exposure" | "merge-preview";

export const partiesKeys = {
  all: ["parties"] as const,
  lists: () => ["parties", "list"] as const,
  list: (filters: PartyFilters, limit?: number) => ["parties", "list", { ...filters, ...(limit ? { limit } : {}) }] as const,
  boards: () => ["parties", "board"] as const,
  board: (groupBy: PartyGroupBy, filters: PartyFilters & { show_empty?: boolean }) => ["parties", "board", groupBy, filters] as const,
  detail: (partyId: string) => ["parties", "detail", partyId] as const,
  /** Anything shown on one party's tabs: `["parties", "detail", id, part, params?]`. */
  part: (partyId: string, part: PartyPart, params?: Record<string, unknown>) =>
    (params ? ["parties", "detail", partyId, part, params] : ["parties", "detail", partyId, part]) as readonly unknown[],
  /** The AI memory views (AI-07) list the same facts. */
  memory: ["memory"] as const,
};

/**
 * Live updates (`GET /stream`, domain events): the caches an event refreshes beyond the registry's defaults
 * (which already refetch `["parties"]` for party events). Registered with the stream registry on import.
 */
export interface PartyStreamEvent {
  type: string;
  subject_type?: string | null;
  subject_id?: string | null;
  payload?: Record<string, unknown>;
}

export function partyEventKeys(e: PartyStreamEvent): (readonly unknown[])[] {
  const partyId = (e.payload?.party_id as string | undefined) ?? (e.subject_type === "party" ? (e.subject_id ?? undefined) : undefined);
  const t = e.type;
  if (t === "party.created") return [partiesKeys.lists(), partiesKeys.boards()];
  if (t === "party.updated" || t === "party.archived" || t === "party.restored") return [partiesKeys.lists(), partiesKeys.boards(), ...(partyId ? [partiesKeys.detail(partyId)] : [])];
  if (t.startsWith("contact.") && partyId) return [partiesKeys.detail(partyId)];
  if (t.startsWith("party_bank_account.") && partyId) return [partiesKeys.part(partyId, "bank-accounts"), partiesKeys.part(partyId, "summary")];
  if (t.startsWith("party.document_requirement") && partyId) return [partiesKeys.part(partyId, "document-requirements")];
  if (t.startsWith("memory.")) return [partiesKeys.memory, ...(partyId ? [partiesKeys.part(partyId, "facts")] : [["parties"] as const])];
  if (partyId && /^(shipment|sales_order|invoice|payment|quotation|purchase_order)\./.test(t)) return [partiesKeys.part(partyId, "summary"), partiesKeys.part(partyId, "exposure")];
  return [];
}

export async function invalidateForPartyEvent(qc: QueryClient, e: PartyStreamEvent): Promise<void> {
  await Promise.all(partyEventKeys(e).map((queryKey) => qc.invalidateQueries({ queryKey })));
}

/** Event prefixes whose derived caches the registry's defaults don't cover. */
export const PARTY_STREAM_PREFIXES = ["party.", "contact.", "party_bank_account.", "memory.", "shipment.", "sales_order.", "invoice.", "payment.", "quotation.", "purchase_order."] as const;

let streamRegistered = false;

/** Register the parties rules with the live-update registry (idempotent). */
export function registerPartiesStream(): void {
  if (streamRegistered) return;
  streamRegistered = true;
  for (const prefix of PARTY_STREAM_PREFIXES) registerStreamInvalidation(prefix, (e) => partyEventKeys(e));
}
