"use client";

/**
 * Quotation and proforma documents (QUO-04, PI-02). The server renders them: before a version exists,
 * `POST /documents/generate/preview {type, quotation_id | sales_order_id}`; after, `GET /generated-documents/{id}/html`
 * and a signed link to the stored PDF. API requests carry the tenant and auth headers.
 * The signed file is fetched separately. Mock mode renders the
 * paper on the client from the record (no HTML), so these are http-only.
 */
import { useQuery } from "@tanstack/react-query";
import { startDownload } from "@/lib/api/gov-files/logic";
import { callOp } from "@/lib/api/core/ops";
import { apiUrl, getApiMode } from "@/lib/api/core";
import { apiErrorFrom } from "@/lib/api/core/errors";
import { getAccessToken, tenantHeaders } from "@/lib/auth/token";
import { getLocaleContext } from "@/lib/locale-context";

export type SalesDocRequest = { generatedDocumentId: string } | { type: "QUOTATION"; quotation_id: string } | { type: "PI"; sales_order_id: string };

async function headers(accept: string, language?: string): Promise<Record<string, string>> {
  const token = await getAccessToken();
  return { Accept: accept, "Accept-Language": language ?? getLocaleContext().uiLocale, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...tenantHeaders() };
}

async function fail(res: Response): Promise<never> {
  let body: Record<string, unknown> = {};
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  throw apiErrorFrom({ title: res.statusText, ...body, status: res.status });
}

export async function fetchDocumentHtml(req: SalesDocRequest, language?: string, signal?: AbortSignal): Promise<string> {
  const res =
    "generatedDocumentId" in req
      ? await fetch(apiUrl(`/generated-documents/${encodeURIComponent(req.generatedDocumentId)}/html`), { signal, headers: await headers("text/html", language) })
      : await fetch(apiUrl("/documents/generate/preview"), { method: "POST", signal, headers: { "Content-Type": "application/json", ...(await headers("text/html", language)) }, body: JSON.stringify(req) });
  if (!res.ok) await fail(res);
  return res.text();
}

/** Render a draft without generating a numbered version or opening the browser print UI. */
export async function downloadDraftPdf(request: Exclude<SalesDocRequest, { generatedDocumentId: string }> | { type: "SUPPLIER_PO"; purchase_order_id: string; doc_date: string; template_id: string | null; ai_assist: boolean }, filename: string, language?: string) {
  const res = await fetch(apiUrl("/documents/generate/preview"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await headers("application/pdf", language)) },
    body: JSON.stringify(request),
  });
  await savePdf(res, filename);
}

async function savePdf(res: Response, filename: string) {
  if (!res.ok) await fail(res);
  const bytes = await res.arrayBuffer();
  if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") throw new Error("Invalid PDF response");
  const blob = new Blob([bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2_000);
}

/** HTML of the document (http mode only; null in mock mode, where the screen draws the paper itself). */
export function useSalesDocumentHtml(req: SalesDocRequest | null, language?: string) {
  const http = getApiMode() === "http";
  return useQuery({
    queryKey: ["orders", "document-html", req, language],
    queryFn: ({ signal }) => fetchDocumentHtml(req as SalesDocRequest, language, signal),
    enabled: http && !!req,
    staleTime: 30_000,
  });
}

/** The generated record and stored file have different IDs. Export only supports Word and Excel. */
export async function downloadGeneratedPdf(generatedDocumentId: string, filename: string): Promise<void> {
  const generated = await callOp("get_generated_document", { path: { generated_document_id: generatedDocumentId } });
  const signed = await callOp("download_document", { path: { document_id: generated.document_id } });
  // The API signs an attachment disposition. Navigation works even when storage
  // does not allow a cross-origin JavaScript read of the PDF.
  if (!startDownload(signed.url, filename)) throw new Error("Invalid download link");
}
