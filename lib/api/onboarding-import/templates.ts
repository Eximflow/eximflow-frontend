"use client";

// IMX-05 suggested templates (backend #692): for each kind of document the customer issues again and again, one file of
// the batch to hand to template from a sample. Rules only on the backend; the mock below copies them.
import { useOp } from "@/lib/api/core/hooks";
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import { respond } from "@/lib/api/setup/mock-kit";
import { COMPOSE_TYPES } from "@/lib/api/documents/logic/status";
import type { ComposeDocType } from "@/lib/api/documents/types";
import { fetchOnboardingFileContent } from "./http";
import { onboardingImportMock, mockOnboardingFileContent } from "./mock";
import type { OnboardingFile } from "./types";
import { getApiMode } from "@/lib/api/core/config";

export type TemplateCandidate = Schema<"TemplateCandidateRead">;
export type TemplateCandidates = Schema<"TemplateCandidates">;

/** The kinds the backend offers, in the order it lists them, with the compose type each becomes. */
export const CANDIDATE_DOC_TYPES = {
  commercial_invoice: "CI",
  proforma_invoice: "PI",
  packing_list: "PL",
  quotation: "QUOTATION",
  certificate_of_origin: "COO",
} as const satisfies Record<string, ComposeDocType>;

/**
 * The compose type of a candidate's `doc_type`, or null for a value this app doesn't know (a future backend value):
 * such a row is not shown.
 */
export function toComposeType(docType: string): ComposeDocType | null {
  const type = (CANDIDATE_DOC_TYPES as Record<string, ComposeDocType | undefined>)[docType];
  return type && COMPOSE_TYPES.some((c) => c.type === type) ? type : null;
}

/** `GET /onboarding-imports/{id}/template-candidates` (needs `master:write`; 404 `onboarding_import_not_found`). */
export function listTemplateCandidates(importId: string, signal?: AbortSignal): Promise<TemplateCandidates> {
  return callOp("list_template_candidates", { path: { onboarding_import_id: importId }, signal });
}

/** The candidates of a batch. Not fetched while `enabled` is false (reading, or no permission). */
export function useTemplateCandidates(importId: string | null | undefined, enabled = true) {
  return useOp("list_template_candidates", { path: { onboarding_import_id: importId ?? "" } }, { enabled: enabled && !!importId, staleTime: 10_000, retry: false });
}

/** A candidate's file as the `File` template from a sample takes: its bytes, named after the candidate. 404 `file_not_stored` when it wasn't kept. */
export async function candidateSampleFile(importId: string, candidate: Pick<TemplateCandidate, "sample_file_id" | "filename">): Promise<File> {
  const blob = await (getApiMode() === "mock" ? mockOnboardingFileContent(importId, candidate.sample_file_id) : fetchOnboardingFileContent(importId, candidate.sample_file_id));
  return new File([blob], candidate.filename, { type: "application/pdf" });
}

/* ---------------- mock mode: the backend's rules over the batch's files ---------------- */

const CANDIDATE_ORDER = Object.keys(CANDIDATE_DOC_TYPES);
const MIN_FILES = 2;
const MIN_PAGES = 1;
const MAX_PAGES = 5;
// Invoices someone else issued to the customer are not layouts the customer would reuse.
const THIRD_PARTY = ["freight", "supplier", "vendor", "purchase"];

/** A stored document type (a type code or a title) as one of the candidate kinds; null for anything else (backend `canonical_doc_type`). */
export function canonicalDocType(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const text = raw.toLowerCase().replace(/-/g, " ").replace(/[\s_]+/g, " ").trim();
  if (!text) return null;
  if (text === "pi" || text.includes("proforma") || text.includes("pro forma")) return "proforma_invoice";
  if (THIRD_PARTY.some((w) => text.includes(w))) return null;
  if (text.includes("invoice") || text === "ci") return "commercial_invoice";
  if (text.includes("packing") || text === "pl") return "packing_list";
  if (text.includes("quotation") || text.includes("quote") || text.includes("offer")) return "quotation";
  if (text.includes("certificate of origin") || text.includes("eur.1") || ["coo", "coo pref", "co"].includes(text)) return "certificate_of_origin";
  return null;
}

const qualifies = (f: OnboardingFile) => f.status === "read" && f.source_kind === "pdf" && f.page_count != null && f.page_count >= MIN_PAGES && f.page_count <= MAX_PAGES;

/** Most proposals first, then the latest read, then the smallest id (backend `_sample_order`). */
const sampleOrder = (a: OnboardingFile, b: OnboardingFile) =>
  b.proposals_count - a.proposals_count || (b.read_at ?? "").localeCompare(a.read_at ?? "") || a.id.localeCompare(b.id);

/** One candidate per kind with at least two qualifying files, in the backend's order. */
export function pickCandidates(files: readonly OnboardingFile[]): TemplateCandidate[] {
  const byType = new Map<string, OnboardingFile[]>();
  for (const f of files) {
    const kind = canonicalDocType(f.doc_type);
    if (kind && qualifies(f)) byType.set(kind, [...(byType.get(kind) ?? []), f]);
  }
  const out: TemplateCandidate[] = [];
  for (const kind of CANDIDATE_ORDER) {
    const group = byType.get(kind) ?? [];
    if (group.length < MIN_FILES) continue;
    const sample = [...group].sort(sampleOrder)[0]!;
    out.push({ doc_type: kind, files: group.length, sample_file_id: sample.id, filename: sample.filename, page_count: sample.page_count ?? 0 });
  }
  return out;
}

/** The backend's order: `master:write` (403), then the batch (404 `onboarding_import_not_found`). */
export function mockTemplateCandidates(importId: string) {
  return respond<TemplateCandidates>({ items: pickCandidates(onboardingImportMock.currentFiles(importId)) });
}

export function registerTemplateMockOps(): void {
  defineMockOp("list_template_candidates", ({ path }) => mockTemplateCandidates(path!.onboarding_import_id));
}
registerTemplateMockOps();
