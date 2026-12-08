"use client";

/**
 * Contact support (SH-05, ST-02) and Ask for access (ST-03): POST /support/requests and POST /access-requests.
 * http: typed operations. mock: contract-shaped answers; the same access path asked twice says "already asked".
 */
import { useMutation } from "@tanstack/react-query";
import { callOp, getApiMode, isApiError, mockResponse, type Schema } from "@/lib/api/core";

export type SupportRequestCreate = Schema<"SupportRequestCreate">;
export type SupportRequestRead = Schema<"SupportRequestRead">;
export type AccessRequestCreate = Schema<"AccessRequestCreate">;
export type AccessRequestRead = Schema<"AccessRequestRead">;

/** Fixed English text for the one-click error report. Support staff read it; it is not UI text. */
export const ERROR_REPORT_MESSAGE = "Reported from the error screen.";

const REFERENCE = /^[A-Za-z0-9._:-]{1,100}$/;
const PAGE = /^\/([^/\s]\S*)?$/;

function validReference(v: unknown): string | null {
  return typeof v === "string" && REFERENCE.test(v) ? v : null;
}

/** The id to quote for an error: the API's traceId first, else Next's digest, else null. */
export function errorReference(error: unknown): string | null {
  const tr = isApiError(error) ? validReference(error.traceId) : null;
  if (tr) return tr;
  const digest = (error as { digest?: unknown } | null | undefined)?.digest;
  return validReference(digest);
}

/** The message sent with an error report. */
export function errorReportMessage(error: unknown): string {
  const m = (error as { message?: unknown } | null | undefined)?.message;
  return typeof m === "string" && m ? `${ERROR_REPORT_MESSAGE}\n\n${m.slice(0, 500)}` : ERROR_REPORT_MESSAGE;
}

/** `page` for a support request: the path without a query string, or null when it doesn't fit the contract. */
export function supportPage(pathname: string | null | undefined): string | null {
  if (!pathname || pathname.length > 300 || !PAGE.test(pathname)) return null;
  return pathname;
}

/** `path` for an access request: only the characters the contract allows, at most 201 long, "/" if empty. */
export function accessPath(pathname: string | null | undefined): string {
  const cleaned = (pathname ?? "").replace(/[^A-Za-z0-9/_\-[\]]/g, "").slice(0, 201);
  return cleaned || "/";
}

/** `what` for an access request: a short label, at most 80 characters. */
export function accessWhat(text: string): string {
  return text.slice(0, 80);
}

// ---------- mock state ----------

const askedPaths = new Set<string>();
const SUP_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789";

export function resetSupportMock(): void {
  askedPaths.clear();
}

function mockReference(): string {
  let s = "SUP-";
  for (let i = 0; i < 8; i++) s += SUP_CHARS[Math.floor(Math.random() * SUP_CHARS.length)];
  return s;
}

export async function createSupportRequest(body: SupportRequestCreate): Promise<SupportRequestRead> {
  if (getApiMode() === "mock") {
    return mockResponse({ id: crypto.randomUUID(), kind: body.kind, created_at: new Date().toISOString(), reference: mockReference() });
  }
  return callOp("create_support_request", { body });
}

export async function createAccessRequest(body: AccessRequestCreate): Promise<AccessRequestRead> {
  if (getApiMode() === "mock") {
    const repeat = askedPaths.has(body.path);
    askedPaths.add(body.path);
    return mockResponse({ requested_at: new Date().toISOString(), notified: repeat ? 0 : 2, already_requested: repeat });
  }
  return callOp("create_access_request", { body });
}

// ---------- hooks ----------

export function useCreateSupportRequest() {
  return useMutation({ mutationFn: createSupportRequest });
}

export function useCreateAccessRequest() {
  return useMutation({ mutationFn: createAccessRequest });
}
