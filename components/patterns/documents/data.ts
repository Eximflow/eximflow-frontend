"use client";

/**
 * Data hooks for the document surfaces, over the documents operations in the contract:
 *   POST /documents/generate/preview · POST /documents/{id}/finalize · POST /documents/{id}/revise {reason}
 *   GET /documents/{id}/versions · GET /documents/{id}/diff?against= · GET /documents/{id}/fields
 *   POST /documents/{id}/fields/{key}/confirm · PATCH /documents/{id}/fields/{key}
 * Mock handlers are registered only if the documents module hasn't registered its own.
 */
import { useQuery } from "@tanstack/react-query";
import { apiUrl, callOp, defineMockOp, getApiMode, hasMockOp, mockError, mockResponse, fromNow, DAY, HOUR } from "@/lib/api/core";
import { useOp, useOpMutation } from "@/lib/api/core/hooks";
import type { Schema } from "@/lib/api/core/typed";
import { getAccessToken, tenantHeaders } from "@/lib/auth/token";
import { apiErrorFrom } from "@/lib/api/core/errors";
import { getLocaleContext } from "@/lib/locale-context";
import { demoPerson } from "@/lib/auth/demo-person";
import { SAMPLE_FIELDS, boxOf, quoteOf } from "./sample";

export type GenerateRequest = Schema<"GenerateRequest">;
export type DocumentVersion = Schema<"DocumentVersionRead">;
export type DocumentFields = Schema<"DocumentFieldsRead">;
export type DocField = Schema<"FieldRead">;

// ---------- mock state ----------

interface MockDoc {
  locked: boolean;
  versions: DocumentVersion[];
  fields: DocField[];
}
const docs = new Map<string, MockDoc>();

/** HTML the demo's preview renders (set by the generated-document demo as the form changes). */
export const mockPreview: { render: (req: GenerateRequest) => string } = {
  render: (req) => `<html><body style="font-family:system-ui;padding:40px;color:#1f2a3a"><h1 style="font-size:20px">${req.type}</h1><p>Preview</p></body></html>`,
};

function version(id: string, v: number, o: Partial<DocumentVersion> = {}): DocumentVersion {
  return {
    id: v === 1 ? id : `${id}_v${v}`,
    version: v,
    is_current: true,
    doc_number: "PI-26-0142",
    original_filename: `PI-26-0142-v${v}.pdf`,
    status: "draft",
    source: "generated",
    generated_document_id: null,
    generated_status: "proposed",
    created_at: fromNow(-(3 - v) * DAY),
    created_by: demoPerson().id,
    locked_at: null,
    locked_by: null,
    archived_at: null,
    override_count: 0,
    revision_reason: null,
    sha256: "0".repeat(64),
    ...o,
  };
}

function field(f: (typeof SAMPLE_FIELDS)[number], i: number): DocField {
  return {
    id: `fld_${i}`,
    key: f.key,
    label: f.label,
    field_group: f.group,
    data_type: f.type ?? "text",
    value: f.value,
    normalized: f.value,
    confidence: f.confidence,
    status: f.status,
    is_high_stakes: f.key === "total_amount" || f.key === "port_of_discharge",
    evidence: [{ page_number: 1, bbox: boxOf(f.line), boxes: [boxOf(f.line)], quote: quoteOf(f.line), source: "text", reader_model: "mock-reader" }],
    ai_run_id: "run_mock_read_1",
    model: "mock-reader",
    prompt_version: "v1",
    reviewed_at: null,
    reviewed_by: null,
    row_index: null,
    version: 1,
  };
}

export function mockDoc(id: string): MockDoc {
  let d = docs.get(id);
  if (!d) {
    d = { locked: false, versions: [version(id, 1, { is_current: true })], fields: SAMPLE_FIELDS.map(field) };
    docs.set(id, d);
  }
  return d;
}

export function resetDocumentsMock() {
  docs.clear();
}

function docRead(id: string): Schema<"DocumentRead"> {
  const d = mockDoc(id);
  const cur = d.versions.find((v) => v.is_current)!;
  return {
    id: cur.id,
    lineage_id: id,
    version: cur.version,
    doc_number: cur.doc_number,
    document_type_code: "PI",
    status: cur.status,
    source: "generated",
    is_current: true,
    mime_type: "application/pdf",
    original_filename: cur.original_filename,
    size_bytes: 48_000,
    page_count: 1,
    sha256: cur.sha256,
    created_at: cur.created_at,
    created_by: cur.created_by,
    updated_at: new Date().toISOString(),
    locked_at: cur.locked_at,
    locked_by: cur.locked_by,
    has_text_layer: true,
    issued_on: null,
    received_at: null,
    received_via_message_id: null,
    render_error: null,
    render_status: "rendered",
    rendered_at: new Date().toISOString(),
    purchase_order_id: null,
    sales_order_id: null,
    shipment_id: null,
    supersedes_id: null,
  } as unknown as Schema<"DocumentRead">;
}

if (!hasMockOp("preview_document")) defineMockOp("preview_document", ({ body }) => mockResponse(mockPreview.render(body!), 180) as unknown as Promise<undefined>); // the API answers text/html
if (!hasMockOp("finalize_document"))
  defineMockOp("finalize_document", ({ path }) => {
    const d = mockDoc(path!.document_id);
    if (d.locked) throw mockError(409, "This version is already final.");
    d.locked = true;
    d.versions = d.versions.map((v) => (v.is_current ? { ...v, status: "issued", generated_status: "issued", locked_at: new Date().toISOString(), locked_by: demoPerson().id } : v));
    return mockResponse({ document: docRead(path!.document_id), closed_approval_ids: [] } as unknown as Schema<"FinalizeResult">);
  });
if (!hasMockOp("revise_document"))
  defineMockOp("revise_document", ({ path, body }) => {
    const d = mockDoc(path!.document_id);
    if (!body?.reason.trim()) throw mockError(422, "Say why it is being revised", undefined, "Validation failed");
    const cur = d.versions.find((v) => v.is_current)!;
    d.versions = [...d.versions.map((v) => ({ ...v, is_current: false, generated_status: v.is_current ? ("superseded" as const) : v.generated_status })), version(path!.document_id, cur.version + 1, { revision_reason: body.reason.trim(), created_at: new Date().toISOString() })];
    d.locked = false;
    return mockResponse({ document: docRead(path!.document_id), previous_document_id: cur.id, dropped_overrides: [] } as unknown as Schema<"RevisionRead">);
  });
if (!hasMockOp("list_document_versions")) defineMockOp("list_document_versions", ({ path }) => mockResponse([...mockDoc(path!.document_id).versions].reverse()));
if (!hasMockOp("diff_document_versions"))
  defineMockOp("diff_document_versions", ({ path, query }) => {
    const d = mockDoc(path!.document_id);
    const cur = d.versions.find((v) => v.is_current)!;
    const against = d.versions.find((v) => v.id === query?.against) ?? d.versions.find((v) => v.version === cur.version - 1);
    return mockResponse({
      document_id: cur.id,
      version: cur.version,
      against_id: against?.id ?? cur.id,
      against_version: against?.version ?? cur.version,
      basis: "data",
      changes: against
        ? [
            { path: "lines[0].quantity", label: "Line 1 · Quantity", old: "18.000 MT", new: "18.400 MT" },
            { path: "payment_terms", label: "Payment terms", old: "30 days after B/L", new: "45 days after B/L" },
            { path: "totals.total", label: "Total", old: "26,100.00 USD", new: "26,680.00 USD" },
          ]
        : [],
    });
  });
if (!hasMockOp("get_document_fields"))
  defineMockOp("get_document_fields", ({ path }) => {
    const d = mockDoc(path!.document_id);
    const groups = [...new Set(d.fields.map((f) => f.field_group))].map((g) => {
      const fs = d.fields.filter((f) => f.field_group === g);
      return { group: g, label: g.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()), fields: fs, lowest_confidence: Math.min(...fs.map((f) => f.confidence ?? 1)) };
    });
    const c = (s: DocField["status"]) => d.fields.filter((f) => f.status === s).length;
    const lowest = [...d.fields].sort((a, b) => (a.confidence ?? 1) - (b.confidence ?? 1))[0];
    return mockResponse({
      document_id: path!.document_id,
      document_type_code: "CI",
      groups,
      missing: [{ key: "lc_number", label: "LC number" }],
      summary: { total: d.fields.length, auto_accepted: c("auto_accepted"), needs_review: c("needs_review"), confirmed: c("confirmed"), corrected: c("corrected"), lowest_confidence: lowest?.confidence ?? null, lowest_confidence_field: lowest?.label ?? null },
    });
  });
if (!hasMockOp("confirm_document_field"))
  defineMockOp("confirm_document_field", ({ path }) => {
    const d = mockDoc(path!.document_id);
    const i = d.fields.findIndex((f) => f.key === path!.field_key);
    if (i < 0) throw mockError(404, "Field not found");
    d.fields[i] = { ...d.fields[i], status: "confirmed", reviewed_at: new Date().toISOString(), reviewed_by: demoPerson().id, version: d.fields[i].version + 1 };
    return mockResponse(d.fields[i]);
  });
if (!hasMockOp("correct_document_field"))
  defineMockOp("correct_document_field", ({ path, body }) => {
    const d = mockDoc(path!.document_id);
    const i = d.fields.findIndex((f) => f.key === path!.field_key);
    if (i < 0) throw mockError(404, "Field not found");
    d.fields[i] = { ...d.fields[i], value: body?.value ?? null, normalized: body?.value ?? null, status: "corrected", reviewed_at: new Date().toISOString(), reviewed_by: demoPerson().id, version: d.fields[i].version + 1 };
    return mockResponse(d.fields[i]);
  });

void HOUR;

// ---------- hooks ----------

/**
 * POST /documents/generate/preview answers text/html, which the JSON client can't parse, so http mode fetches the
 * text directly (same auth, tenant and language headers as the request layer). The workspace header goes through
 * `tenantHeaders()`, which is off while the backend does not allow `X-Tenant-Id` in CORS: sending it anyway failed the
 * preflight, so the browser reported the call as blocked (status 0) and the PO preview showed its error state (FE #432).
 */
export type PreviewSource = GenerateRequest | { generatedDocumentId: string };

export async function previewHtml(request: PreviewSource, signal?: AbortSignal): Promise<string> {
  if ("generatedDocumentId" in request) {
    const { fetchDocumentHtml } = await import("@/lib/api/sales/documents");
    return fetchDocumentHtml(request, undefined, signal);
  }
  if (getApiMode() === "mock") return (await callOp("preview_document", { body: request, signal })) as unknown as string;
  const token = await getAccessToken();
  const res = await fetch(apiUrl("/documents/generate/preview"), {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", Accept: "text/html", "Accept-Language": getLocaleContext().uiLocale, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...tenantHeaders() },
    body: JSON.stringify(request),
  });
  if (!res.ok) {
    let body: Record<string, unknown> = {};
    try {
      body = await res.json();
    } catch {
      /* not JSON */
    }
    throw apiErrorFrom({ title: res.statusText, ...body, status: res.status });
  }
  return res.text();
}

/** The query key of one live preview (what `useDocumentPreview` caches under). */
export const documentPreviewKey = (request: PreviewSource, key: unknown) => ["documents", "preview", request, key] as const;

/** Live preview HTML for a document being prepared (POST /documents/generate/preview), debounced by the caller. */
export function useDocumentPreview(request: PreviewSource, key: unknown, enabled = true) {
  return useQuery({
    queryKey: documentPreviewKey(request, key),
    queryFn: ({ signal }) => previewHtml(request, signal),
    enabled,
    placeholderData: (prev) => prev,
    staleTime: 0,
  });
}
export const useFinalizeDocument = () => useOpMutation("finalize_document", { invalidate: ["documents"] });
export const useReviseDocument = () => useOpMutation("revise_document", { invalidate: ["documents"] });
export function useDocumentVersions(id: string | null) {
  return useOp("list_document_versions", { path: { document_id: id ?? "" } }, { enabled: !!id });
}
export function useDocumentDiff(id: string | null, against?: string | null) {
  return useOp("diff_document_versions", { path: { document_id: id ?? "" }, query: { against: against ?? undefined } }, { enabled: !!id });
}
export function useDocumentFields(id: string) {
  return useOp("get_document_fields", { path: { document_id: id } });
}
export const useConfirmField = () => useOpMutation("confirm_document_field", { invalidate: ["documents"] });
export const useCorrectField = () => useOpMutation("correct_document_field", { invalidate: ["documents"] });

/** A URL the PDF viewer can load: the bearer-authenticated download as an object URL (http), the sample (mock). */
export function useDocumentFileUrl(id: string, mockSrc = "/ui/patterns/sample-document.pdf") {
  return useQuery({
    queryKey: ["documents", "file-url", id],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      if (getApiMode() === "mock") return mockSrc;
      const token = await getAccessToken();
      const res = await fetch(apiUrl(`/documents/${encodeURIComponent(id)}/download`), { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error(res.statusText);
      return URL.createObjectURL(await res.blob());
    },
  });
}
