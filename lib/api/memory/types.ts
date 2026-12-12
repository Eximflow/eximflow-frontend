/**
 * Memory: facts, preferences and procedures the AI learned, awaiting a person's confirmation (AI-07, plan §6.10).
 * All from openapi.json; `scope_label` is a display extension (MOCK) — in http mode the screen resolves the
 * party/product name from `scope_id` with the parties/products hooks.
 */
import type { Schema } from "@/lib/api/core/typed";

export type MemoryRead = Schema<"MemoryRead">;
export type MemoryPageRead = Schema<"MemoryPage">;
export type MemoryStatus = Schema<"MemoryStatus">;
export type MemoryScope = Schema<"MemoryScope">;
export type MemoryKind = Schema<"MemoryKind">;
export type MemorySource = Schema<"MemorySource">;
export type MemoryDecision = Schema<"MemoryDecision">;

export interface MemoryDisplayFields {
  /** "Demo Noor Foodstuff Trading LLC", "Cumin seeds 99%", "INNSA-DEHAM". */
  scope_label?: string | null;
}
export type Memory = MemoryRead & MemoryDisplayFields;

export interface MemoryPage extends Omit<MemoryPageRead, "items"> {
  items: Memory[];
}

/** Query of `GET /memory` (list_memory). */
export interface MemoryFilters {
  status?: MemoryStatus | null;
  scope?: MemoryScope | null;
  scope_id?: string | null;
  needs_review?: boolean | null;
}

/** One provenance entry as the backend stores it (`ProvenanceEntry`). */
export interface ProvenanceEntry {
  kind: string;
  ref: string;
  summary: string;
  at?: string | null;
}
