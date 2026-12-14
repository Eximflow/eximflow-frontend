"use client";

/**
 * Quotation and proforma documents (QUO-04, PI-02). The server renders them: before a version exists,
 * `POST /documents/generate/preview {type, quotation_id | sales_order_id}`; after, `GET /generated-documents/{id}/html`
 * and `GET /generated-documents/{id}/export?format=pdf`. Both answer HTML / binary, which the JSON client can't
 * parse, so these fetch them directly with the same auth, tenant and language headers. Mock mode renders the
 * paper on the client from the record (no HTML), so these are http-only.
 */
import { useQuery } from "@tanstack/react-query";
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
export async function downloadDraftPdf(request: Exclude<SalesDocRequest, { generatedDocumentId: string }>, filename: string, language: string) {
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

/** Download the PDF of a generated version (`export_generated_document`). */
export async function downloadGeneratedPdf(generatedDocumentId: string, filename: string): Promise<void> {
  const res = await fetch(apiUrl(`/generated-documents/${encodeURIComponent(generatedDocumentId)}/export?format=pdf`), { headers: await headers("application/pdf, application/octet-stream") });
  if (!res.ok) await fail(res);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2_000);
}
