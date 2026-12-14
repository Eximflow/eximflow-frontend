/**
 * The documents http adapter: the typed client (`api`, paths and types from openapi.json) for everything the backend
 * publishes; and a small raw fetch for
 * the three endpoints that answer HTML or a file instead of JSON.
 */
import { emitUnauthenticated, getAccessToken, tenantHeaders } from "@/lib/auth/token";
import { apiBaseUrl, apiUrl, type Query } from "@/lib/api/core/config";
import { apiErrorFrom, ApiError, type Problem } from "@/lib/api/core/errors";
import { api } from "@/lib/api/core/typed";
import { getLocaleContext } from "@/lib/locale-context";
import type { DocumentsApi } from "./api";
import type { CourierDispatch, DocumentSet, DocumentSetReissue, TemplateVariant } from "./types";

const enc = encodeURIComponent;
// `body: body as never` below: our inputs leave server-defaulted fields optional (`WithDefaults` in types.ts);
// the API fills them in, so the wire body is a valid request.

/**
 * Text and file responses. lib/api/core/http has no text/blob helper yet (`send` always parses JSON), so this
 * mirrors it: same headers, problem+json errors and session-expiry signal, returning the body as text or a Blob.
 */
async function raw(path: string, init: { method?: "GET" | "POST"; query?: Query; body?: unknown; as: "text" | "blob"; signal?: AbortSignal }): Promise<Response> {
  const headers: Record<string, string> = { Accept: init.as === "text" ? "text/html" : "*/*", "Accept-Language": getLocaleContext().uiLocale };
  const token = await getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  Object.assign(headers, tenantHeaders());
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(apiUrl(path, init.query), { method: init.method ?? "GET", headers, body: init.body === undefined ? undefined : JSON.stringify(init.body), signal: init.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError({ title: "Network error", status: 0, detail: null });
  }
  if (!res.ok) {
    let problem: Problem = { title: res.statusText || "Request failed", status: res.status };
    try {
      problem = { ...problem, ...((await res.json()) as Partial<Problem>), status: res.status };
    } catch {
      /* not JSON */
    }
    if (res.status === 401) emitUnauthenticated(problem);
    throw apiErrorFrom(problem);
  }
  return res;
}

const html = async (path: string, init: Omit<Parameters<typeof raw>[1], "as">) => (await raw(path, { ...init, as: "text" })).text();

function form(file: Blob, filename: string | undefined, fields: Record<string, string | number | boolean | null | undefined> = {}): FormData {
  const f = new FormData();
  const name = filename ?? (file instanceof File ? file.name : "document");
  f.append("file", file, name);
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null && v !== "") f.append(k, String(v));
  return f;
}

export const httpDocumentsApi: DocumentsApi = {
  documentTypes: (opts = {}) => api.get("/document-types", { signal: opts.signal }),
  canonicalFields: (opts = {}) => api.get("/canonical-fields", { signal: opts.signal }),

  list: (filters, opts = {}) => api.get("/documents", { query: { ...filters, cursor: opts.cursor ?? undefined, limit: opts.limit }, signal: opts.signal }),
  get: (id, opts = {}) => api.get("/documents/{document_id}", { path: { document_id: id }, query: { signed_pages: true }, signal: opts.signal }),
  upload: (input, opts = {}) => {
    const { file, filename, ...meta } = input;
    return api.post("/documents", { form: form(file, filename, meta as Record<string, string | null | undefined>), idempotencyKey: opts.idempotencyKey });
  },
  update: (id, body, opts) => api.patch("/documents/{document_id}", { path: { document_id: id }, body: body as never, ifMatch: opts.ifMatch }),
  archive: async (id) => {
    await api.delete("/documents/{document_id}", { path: { document_id: id } });
  },
  review: (id, body) => api.post("/documents/{document_id}/review", { path: { document_id: id }, body }),
  download: (id) => api.get("/documents/{document_id}/download", { path: { document_id: id } }),
  render: (id) => api.post("/documents/{document_id}/render", { path: { document_id: id } }),
  pageImageUrl: (id, page) => `${apiBaseUrl}/documents/${enc(id)}/pages/${page}.png`,

  fields: (id, opts = {}) => api.get("/documents/{document_id}/fields", { path: { document_id: id }, signal: opts.signal }),
  correctField: (id, key, rowIndex, body, opts = {}) =>
    api.patch("/documents/{document_id}/fields/{field_key}", { path: { document_id: id, field_key: key }, query: { row_index: rowIndex }, body, ifMatch: opts.ifMatch }),
  confirmField: (id, key, rowIndex, opts) =>
    api.post("/documents/{document_id}/fields/{field_key}/confirm", { path: { document_id: id, field_key: key }, query: { row_index: rowIndex }, ifMatch: opts.ifMatch }),
  extraction: (id, opts = {}) => api.get("/documents/{document_id}/extraction", { path: { document_id: id }, signal: opts.signal }),
  extract: (id) => api.post("/documents/{document_id}/extract", { path: { document_id: id } }),
  thresholds: (opts = {}) => api.get("/extraction/thresholds", { signal: opts.signal }),
  setThreshold: (fieldKey, body, opts = {}) => api.put("/extraction/thresholds/{field_key}", { path: { field_key: fieldKey }, body, ifMatch: opts.ifMatch }),
  deleteThreshold: async (fieldKey) => {
    await api.delete("/extraction/thresholds/{field_key}", { path: { field_key: fieldKey } });
  },
  calibrateThresholds: (body) => api.post("/extraction/thresholds/calibrate", { body: body as never }),

  generate: (body, opts = {}) => api.post("/documents/generate", { body: body as never, idempotencyKey: opts.idempotencyKey }),
  preview: (body, opts = {}) => html("/documents/generate/preview", { method: "POST", body, signal: opts.signal }),
  generatedList: (filters, opts = {}) => api.get("/generated-documents", { query: { ...filters, cursor: opts.cursor ?? undefined, limit: opts.limit }, signal: opts.signal }),
  generated: (id, opts = {}) => api.get("/generated-documents/{generated_document_id}", { path: { generated_document_id: id }, signal: opts.signal }),
  generatedHtml: (id, opts = {}) => html(`/generated-documents/${enc(id)}/html`, { signal: opts.signal }),
  // #229 out-of-date start
  reissue: (id, body, opts) => api.post("/generated-documents/{generated_document_id}/reissue", { path: { generated_document_id: id }, body, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey }),
  // #229 out-of-date end
  exportGenerated: async (id, format) => (await raw(`/generated-documents/${enc(id)}/export`, { query: { format }, as: "blob" })).blob(),
  data: (id, opts = {}) => api.get("/documents/{document_id}/data", { path: { document_id: id }, signal: opts.signal }),
  updateData: (id, body, opts) => api.put("/documents/{document_id}/data", { path: { document_id: id }, body, ifMatch: opts.ifMatch }),
  finalize: (id) => api.post("/documents/{document_id}/finalize", { path: { document_id: id }, body: {} }),
  revise: (id, reason, opts = {}) => api.post("/documents/{document_id}/revise", { path: { document_id: id }, body: { reason }, idempotencyKey: opts.idempotencyKey }),
  versions: (id, opts = {}) => api.get("/documents/{document_id}/versions", { path: { document_id: id }, signal: opts.signal }),
  diff: (id, against, opts = {}) => api.get("/documents/{document_id}/diff", { path: { document_id: id }, query: { against: against ?? undefined }, signal: opts.signal }),

  runShipmentCheck: (shipmentId) => api.post("/shipments/{shipment_id}/check-runs", { path: { shipment_id: shipmentId } }),
  createCheckRun: (body) => api.post("/check-runs", { body }),
  checkRun: (id, opts = {}) => api.get("/check-runs/{check_run_id}", { path: { check_run_id: id }, signal: opts.signal }),
  discrepancies: (filters, opts = {}) =>
    api.get("/discrepancies", { query: { shipment_id: filters.shipment_id, status: filters.status ?? undefined, severity: filters.severity, cursor: opts.cursor ?? undefined, limit: opts.limit }, signal: opts.signal }),
  discrepancy: (id, opts = {}) => api.get("/discrepancies/{discrepancy_id}", { path: { discrepancy_id: id }, signal: opts.signal }),
  acceptDiscrepancy: (id, note) => api.post("/discrepancies/{discrepancy_id}/accept", { path: { discrepancy_id: id }, body: { note: note ?? null } }),
  dismissDiscrepancy: (id, note) => api.post("/discrepancies/{discrepancy_id}/dismiss", { path: { discrepancy_id: id }, body: { note: note ?? null } }),
  requestCorrection: (id, body, opts = {}) => api.post("/discrepancies/{discrepancy_id}/request-correction", { path: { discrepancy_id: id }, body: body as never, idempotencyKey: opts.idempotencyKey }),
  aiCheckShipment: (shipmentId) => api.post("/shipments/{shipment_id}/ai-check", { path: { shipment_id: shipmentId } }),
  consistency: (shipmentId, opts = {}) => api.get("/shipments/{shipment_id}/consistency", { path: { shipment_id: shipmentId }, signal: opts.signal }),

  requirements: (shipmentId, opts = {}) => api.get("/shipments/{shipment_id}/requirements", { path: { shipment_id: shipmentId }, signal: opts.signal }),
  addRequirement: (shipmentId, body, opts = {}) => api.post("/shipments/{shipment_id}/requirements", { path: { shipment_id: shipmentId }, body: body as never, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey }),
  updateRequirement: (shipmentId, code, body, opts = {}) =>
    api.patch("/shipments/{shipment_id}/requirements/{document_type_code}", { path: { shipment_id: shipmentId, document_type_code: code }, body, ifMatch: opts.ifMatch }),
  waiveRequirement: (shipmentId, code, reason, opts = {}) =>
    api.post("/shipments/{shipment_id}/requirements/{document_type_code}/waive", { path: { shipment_id: shipmentId, document_type_code: code }, body: { reason }, ifMatch: opts.ifMatch }),
  unwaiveRequirement: (shipmentId, code, opts = {}) => api.delete("/shipments/{shipment_id}/requirements/{document_type_code}/waive", { path: { shipment_id: shipmentId, document_type_code: code }, ifMatch: opts.ifMatch }),
  refreshRequirements: (shipmentId, opts = {}) => api.post("/shipments/{shipment_id}/requirements/refresh", { path: { shipment_id: shipmentId }, ifMatch: opts.ifMatch }),

  templates: (type, opts = {}) => api.get("/document-templates", { query: { type, cursor: opts.cursor ?? undefined, limit: opts.limit }, signal: opts.signal }),
  template: (id, opts = {}) => api.get("/document-templates/{document_template_id}", { path: { document_template_id: id }, signal: opts.signal }),
  builtinTemplates: (opts = {}) => api.get("/document-templates/builtin", { signal: opts.signal }),
  templateLayoutSchema: (opts = {}) => api.get("/document-templates/layout-schema", { signal: opts.signal }),
  createTemplate: (body, opts = {}) => api.post("/document-templates", { body: body as never, idempotencyKey: opts.idempotencyKey }),
  updateTemplate: (id, body, opts) => api.patch("/document-templates/{document_template_id}", { path: { document_template_id: id }, body, ifMatch: opts.ifMatch }),
  archiveTemplate: async (id, opts) => {
    await api.delete("/document-templates/{document_template_id}", { path: { document_template_id: id }, ifMatch: opts.ifMatch });
  },
  restoreTemplate: (id) => api.post("/document-templates/{document_template_id}/restore", { path: { document_template_id: id } }),
  previewTemplate: (body, opts = {}) => html("/document-templates/preview", { method: "POST", body, signal: opts.signal }),
  brand: (opts = {}) => api.get("/workspace/brand", { signal: opts.signal }),
  uploadLogo: (file, filename) => api.put("/workspace/logo", { form: form(file, filename) }),
  uploadLetterhead: (file, filename) => api.put("/workspace/letterhead", { form: form(file, filename) }),

  variants: async (type, opts = {}) => (await api.get("/templates/{doc_type}/variants", { path: { doc_type: type }, signal: opts.signal })) as TemplateVariant[],
  createVariant: async (type, body, opts = {}) => (await api.post("/templates/{doc_type}/variants", { path: { doc_type: type }, body, idempotencyKey: opts.idempotencyKey })) as TemplateVariant,
  updateVariant: async (type, id, body, opts) => (await api.patch("/templates/{doc_type}/variants/{variant_id}", { path: { doc_type: type, variant_id: id }, body, ifMatch: opts.ifMatch })) as TemplateVariant,
  archiveVariant: async (type, id, opts) => {
    await api.delete("/templates/{doc_type}/variants/{variant_id}", { path: { doc_type: type, variant_id: id }, ifMatch: opts.ifMatch });
  },

  documentSets: (shipmentId, opts = {}) => api.get("/document-sets", { query: { shipment_id: shipmentId ?? undefined, cursor: opts.cursor ?? undefined, limit: opts.limit }, signal: opts.signal }) as Promise<{ items: DocumentSet[]; next_cursor: string | null }>,
  documentSet: async (id, opts = {}) => (await api.get("/document-sets/{set_id}", { path: { set_id: id }, signal: opts.signal })) as DocumentSet,
  createDocumentSet: async (body, opts = {}) => (await api.post("/document-sets", { body: body as never, idempotencyKey: opts.idempotencyKey })) as DocumentSet,
  updateDocumentSet: async (id, body, opts) => (await api.patch("/document-sets/{set_id}", { path: { set_id: id }, body: body as never, ifMatch: opts.ifMatch })) as DocumentSet,
  mergeDocumentSet: async (id, opts = {}) => (await api.post("/document-sets/{set_id}/merge", { path: { set_id: id }, ifMatch: opts.ifMatch })) as DocumentSet,
  sendDocumentSet: (id, body, opts = {}) => api.post("/document-sets/{set_id}/send", { path: { set_id: id }, body: body as never, idempotencyKey: opts.idempotencyKey }),
  // set reissue start
  reissueDocumentSet: async (id, opts) => (await api.post("/document-sets/{set_id}/reissue", { path: { set_id: id }, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey })) as DocumentSetReissue,
  // set reissue end
  archiveDocumentSet: async (id, opts) => {
    await api.delete("/document-sets/{set_id}", { path: { set_id: id }, ifMatch: opts.ifMatch });
  },

  dispatches: (shipmentId, opts = {}) => api.get("/courier-dispatches", { query: { shipment_id: shipmentId ?? undefined, cursor: opts.cursor ?? undefined, limit: opts.limit }, signal: opts.signal }) as Promise<{ items: CourierDispatch[]; next_cursor: string | null }>,
  dispatch: (id, opts = {}) => api.get("/courier-dispatches/{dispatch_id}", { path: { dispatch_id: id }, signal: opts.signal }),
  createDispatch: (body, opts = {}) => api.post("/courier-dispatches", { body: body as never, idempotencyKey: opts.idempotencyKey }),
  updateDispatch: (id, body, opts) => api.patch("/courier-dispatches/{dispatch_id}", { path: { dispatch_id: id }, body: body as never, ifMatch: opts.ifMatch }),
  archiveDispatch: async (id, opts) => {
    await api.delete("/courier-dispatches/{dispatch_id}", { path: { dispatch_id: id }, ifMatch: opts.ifMatch });
  },
};
