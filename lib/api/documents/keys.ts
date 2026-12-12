/**
 * Query keys for Group I on the core convention (`[domain, "list" | "detail", …]`), so one prefix refreshes a whole
 * area: `["documents"]` every document, `["documents", "detail", id]` one document and everything shown on it.
 * Required documents use the operation's own key (`opKey("shipment_requirements", …)`) so a shipments screen calling
 * `useOp("shipment_requirements")` shares the cache.
 */
import type { QueryClient } from "@tanstack/react-query";
import { opKey } from "@/lib/api/core/ops";
import { makeTranslator, matchLocale, preloadNamespaces } from "@/lib/i18n";
import { getLocaleContext } from "@/lib/locale-context";
import { registerStreamAttention, registerStreamInvalidation } from "@/lib/api/stream/registry";
import type { ComposeDocType, DiscrepancyFilters, DocumentFilters, GenerateRequest, GeneratedFilters } from "./types";

export type DocumentPart = "fields" | "extraction" | "data" | "versions" | "diff" | "download";

export const documentsKeys = {
  all: ["documents"] as const,
  lists: () => ["documents", "list"] as const,
  list: (filters: DocumentFilters, limit?: number) => ["documents", "list", { ...filters, ...(limit ? { limit } : {}) }] as const,
  detail: (id: string) => ["documents", "detail", id] as const,
  part: (id: string, part: DocumentPart, params?: Record<string, unknown>) => (params ? ["documents", "detail", id, part, params] : ["documents", "detail", id, part]) as readonly unknown[],
  preview: (req: GenerateRequest) => ["documents", "preview", req] as const,
  types: ["document-types"] as const,
  /** Outside `templates.all` on purpose: saving a template must not refetch what only a release changes. */
  templateLayoutSchema: ["document-template-layout-schema"] as const,
  canonicalFields: ["canonical-fields"] as const,
  thresholds: ["extraction", "thresholds"] as const,

  generated: {
    all: ["generated-documents"] as const,
    lists: () => ["generated-documents", "list"] as const,
    list: (filters: GeneratedFilters) => ["generated-documents", "list", filters] as const,
    detail: (id: string) => ["generated-documents", "detail", id] as const,
    html: (id: string) => ["generated-documents", "detail", id, "html"] as const,
  },

  check: {
    discrepancies: ["discrepancies"] as const,
    list: (filters: DiscrepancyFilters) => ["discrepancies", "list", filters] as const,
    discrepancy: (id: string) => ["discrepancies", "detail", id] as const,
    run: (id: string) => ["check-runs", "detail", id] as const,
    consistency: (shipmentId: string) => ["shipments", "detail", shipmentId, "consistency"] as const,
  },

  requirements: (shipmentId: string) => opKey("shipment_requirements", { path: { shipment_id: shipmentId } }),

  templates: {
    all: ["document-templates"] as const,
    list: (type: ComposeDocType | null) => ["document-templates", "list", type ?? "all"] as const,
    detail: (id: string) => ["document-templates", "detail", id] as const,
    builtin: ["document-templates", "builtin"] as const,
    preview: (key: unknown) => ["document-templates", "preview", key] as const,
    variants: (type: ComposeDocType) => ["document-templates", "variants", type] as const,
    brand: ["workspace", "brand"] as const,
  },

  sets: {
    all: ["document-sets"] as const,
    list: (shipmentId: string | null) => ["document-sets", "list", shipmentId ?? "all"] as const,
    detail: (id: string) => ["document-sets", "detail", id] as const,
  },

  dispatches: {
    all: ["courier-dispatches"] as const,
    list: (shipmentId: string | null) => ["courier-dispatches", "list", shipmentId ?? "all"] as const,
    detail: (id: string) => ["courier-dispatches", "detail", id] as const,
  },

  /** Approvals the documents flows create (finalise, correction requests, sending a set). */
  approvals: ["approvals"] as const,
};

/* ---------------- live updates ---------------- */

export interface DocumentStreamEvent {
  type: string;
  subject_type?: string | null;
  subject_id?: string | null;
  payload?: Record<string, unknown>;
}

const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/**
 * The caches an event refreshes beyond the registry's defaults (which already refetch `["documents"]` for document
 * events and `["shipments"]` for shipment events): generated-document lists, the shipment's required documents and
 * consistency view, discrepancies, sets and dispatches.
 */
export function documentEventKeys(e: DocumentStreamEvent): (readonly unknown[])[] {
  const t = e.type;
  const shipmentId = str(e.payload?.shipment_id) ?? (e.subject_type === "shipment" ? str(e.subject_id) : null);
  const docId = e.subject_type === "document" ? str(e.subject_id) : null;
  const out: (readonly unknown[])[] = [];
  const forShipment = () => (shipmentId ? [documentsKeys.requirements(shipmentId), documentsKeys.check.consistency(shipmentId)] : []);
  if (t.startsWith("document.") || t.startsWith("extraction.")) {
    out.push(documentsKeys.generated.all, ...forShipment());
    if (docId) out.push(documentsKeys.detail(docId));
    if (t === "document.data_changed" || t === "document.issued" || t === "document.finalized" || t === "document.revised") out.push(documentsKeys.check.discrepancies, documentsKeys.sets.all);
  } else if (t.startsWith("discrepancy.") || t.startsWith("check_run.")) {
    out.push(documentsKeys.check.discrepancies, ["check-runs"], ...forShipment());
  } else if (t.startsWith("document_template.")) {
    out.push(documentsKeys.templates.all);
  } else if (t.startsWith("document_set.")) {
    out.push(documentsKeys.sets.all, documentsKeys.all);
  } else if (t.startsWith("courier_dispatch.")) {
    out.push(documentsKeys.dispatches.all, documentsKeys.sets.all);
  } else if (t.startsWith("shipment.requirements")) {
    out.push(...forShipment());
  } else if (t.startsWith("workspace.brand")) {
    out.push(documentsKeys.templates.brand);
  }
  return out;
}

export async function invalidateForDocumentEvent(qc: QueryClient, e: DocumentStreamEvent): Promise<void> {
  await Promise.all(documentEventKeys(e).map((queryKey) => qc.invalidateQueries({ queryKey })));
}

export const DOCUMENT_STREAM_PREFIXES = ["document.", "extraction.", "discrepancy.", "check_run.", "document_template.", "document_set.", "courier_dispatch.", "shipment.requirements", "workspace.brand"] as const;

let streamRegistered = false;

/** Register the documents rules with the live-update registry (idempotent). */
export function registerDocumentsStream(): void {
  if (streamRegistered) return;
  streamRegistered = true;
  for (const prefix of DOCUMENT_STREAM_PREFIXES) registerStreamInvalidation(prefix, (e) => documentEventKeys(e));
  // The toast below is built outside React, from the lazily loaded `documents` catalogue (#133): fetch it now, so it
  // is there by the time an extraction finishes (makeTranslator would otherwise load it on the first event).
  if (typeof window !== "undefined") void preloadNamespaces(matchLocale(getLocaleContext().uiLocale), ["documents"]);
  // A person needs to know when a received document is read and waiting for review (not for routine updates).
  registerStreamAttention("extraction.completed", (e) =>
    e.payload?.status === "needs_review" && e.subject_id ? { text: makeTranslator("documents", matchLocale(getLocaleContext().uiLocale))("stream.readyForReview"), tone: "info", href: `/documents/${e.subject_id}/review` } : null,
  );
}
