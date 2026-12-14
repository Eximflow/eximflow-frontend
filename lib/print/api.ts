"use client";

/**
 * Print data: one interface, two adapters. The preview route asks for the structured data of one document
 * (kind + id) and renders it with the kind's layout in any document language.
 *
 * - mock: the synthetic samples (`lib/print/samples`). Two ids exercise the states: `demo-forbidden` (403, hidden
 *   for your role) and `demo-error` (503).
 * - http: the backend's structured print payload for a generated document.
 */
import { useQuery } from "@tanstack/react-query";
import { ApiError, getApiMode, mockError, mockNotFound, mockResponse, request } from "@/lib/api/core";
import { findSample } from "./samples";
import type { PrintData, PrintDataOf, PrintKind } from "./types";

export interface PrintApi {
  getDocument<K extends PrintKind>(kind: K, id: string, signal?: AbortSignal): Promise<PrintDataOf<K>>;
}

export const httpPrintApi: PrintApi = {
  async getDocument(kind, id, signal) {
    // Gallery routes use the same curated examples in every environment. Never
    // substitute a sample for a failed request for an actual document.
    const sample = findSample(kind, id);
    if (sample) return sample.data as PrintDataOf<typeof kind>;
    // MOCK: GET /print-data/{kind}/{id} not in openapi.json — the backend renders HTML today
    // (GET /generated-documents/{id}/html); the structured payload lets the web app paginate and translate.
    return request(`/print-data/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`, { signal });
  },
};

export const mockPrintApi: PrintApi = {
  async getDocument(kind, id) {
    if (id === "demo-forbidden") {
      await mockResponse(null);
      throw mockError(403, "Your role can't open this document.", { code: "forbidden" }, "Forbidden");
    }
    if (id === "demo-error") {
      await mockResponse(null);
      throw mockError(503, "The document service isn't responding.", undefined, "Service unavailable");
    }
    const sample = findSample(kind, id);
    if (!sample) {
      await mockResponse(null);
      mockNotFound("Document");
    }
    return mockResponse(sample.data as PrintDataOf<typeof kind>);
  },
};

export function printApi(): PrintApi {
  return getApiMode() === "http" ? httpPrintApi : mockPrintApi;
}

export const printKeys = {
  all: ["print"] as const,
  doc: (kind: PrintKind, id: string) => ["print", "document", kind, id] as const,
};

export function usePrintDocument<K extends PrintKind>(kind: K, id: string) {
  return useQuery<PrintData>({
    queryKey: printKeys.doc(kind, id),
    queryFn: ({ signal }) => printApi().getDocument(kind, id, signal),
    retry: (count, err) => count < 1 && !(err instanceof ApiError && (err.kind === "forbidden" || err.kind === "not_found")),
    staleTime: 60_000,
  });
}
