/**
 * Template from a sample (#662, ADR 0712; screens TPL-01, TPL-04): one uploaded sample (PDF, scan or photo, Word or
 * Excel) becomes an inactive designer template, with the values it could not map listed for the person.
 *
 * Backend checks, in order: the person needs `settings:manage` and the `form_drafts` switch (409
 * `ai_feature_disabled`); the document is theirs (404); `sample_format_unsupported` (422); the pages are rendered
 * (409 `document_not_ready`); at most 10 pages (422 `sample_too_long`); then the draft itself (503 `draft_deferred`
 * when the AI provider or budget is unavailable, 422 `draft_failed` with `run_id`).
 */
import { useQueryClient } from "@tanstack/react-query";
import { useOp, useOpMutation } from "@/lib/api/core/hooks";
import { callOp, defineMockOp, opKey } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import { mockAiFeatures } from "@/lib/api/me/mock";
import { mockUuid, nowIso, problem, requirePermission } from "@/lib/api/setup/mock-kit";
import { catalogueOf, defaultLayout, toWire } from "./logic/layout";
import { mockDocumentsApi } from "./mock/adapter";
import { mockLayoutSchema } from "./mock/layout";

export type TemplateFromSampleCreate = Schema<"TemplateFromSampleCreate">;
export type TemplateSampleRun = Schema<"TemplateSampleRunRead">;
export type UnmappedValue = Schema<"UnmappedValueRead">;
export type UnmappedReason = UnmappedValue["reason"];

/** The most pages a sample may have (the backend answers 422 `sample_too_long` above it). */
export const SAMPLE_MAX_PAGES = 10;
/** The file kinds a sample can be. */
export const SAMPLE_ACCEPT = ".pdf,.png,.jpg,.jpeg,.tif,.tiff,.docx,.xlsx";
/** Word and Excel files have no pages to render, so the dialog doesn't wait for one. */
export const isOfficeSample = (name: string) => /\.(docx|xlsx)$/i.test(name);

export function createTemplateFromSample(body: TemplateFromSampleCreate, idempotencyKey: string, signal?: AbortSignal): Promise<TemplateSampleRun> {
  return callOp("create_template_from_sample", { body, idempotencyKey, signal });
}

export function getTemplateSampleRun(runId: string, signal?: AbortSignal): Promise<TemplateSampleRun> {
  return callOp("get_template_sample_run", { path: { template_sample_run_id: runId }, signal });
}

/** "Create from a sample": one Idempotency-Key per logical create (kept for a retry, renewed after success). */
export function useCreateTemplateFromSample() {
  const qc = useQueryClient();
  return useOpMutation("create_template_from_sample", {
    // The domain's queries refresh after a write; the run is also seeded so the designer opens without a second read.
    onSuccess: (run) => {
      qc.setQueryData(runKey(run.id), run);
    },
  });
}

const runKey = (id: string) => opKey("get_template_sample_run", { path: { template_sample_run_id: id } });

/** A drafted run again, with what it could not map (the designer's panel). */
export function useTemplateSampleRun(runId: string | null | undefined) {
  return useOp("get_template_sample_run", { path: { template_sample_run_id: runId ?? "" } }, { enabled: !!runId, retry: false, staleTime: 60_000 });
}

/* ---------------- mock mode ---------------- */

const runs = new Map<string, TemplateSampleRun>();

/** Forget the runs the mock holds (tests). */
export function resetTemplateSampleMock(): void {
  runs.clear();
}

function mockCreate(body: TemplateFromSampleCreate): Promise<TemplateSampleRun> {
  return (async () => {
    requirePermission("settings:manage");
    if (mockAiFeatures().features.find((f) => f.key === "form_drafts")?.enabled === false || !mockAiFeatures().enabled) {
      throw problem(409, "AI drafting is switched off for this workspace.", { code: "ai_feature_disabled" });
    }
    const doc = await mockDocumentsApi.get(body.document_id).catch(() => {
      throw problem(404, "The uploaded file is no longer available.", { code: "document_not_found" });
    });
    const name = doc.original_filename;
    const office = isOfficeSample(name);
    if (!office && !/\.(pdf|png|jpe?g|tiff?)$/i.test(name)) throw problem(422, "This kind of file can't be used.", { code: "sample_format_unsupported" });
    if (!office && doc.render_status !== "ready") throw problem(409, "The file is still being prepared.", { code: "document_not_ready" });
    if (!office && (doc.page_count ?? 1) > SAMPLE_MAX_PAGES) throw problem(422, "Use a sample of 10 pages or fewer.", { code: "sample_too_long" });
    if (/unreadable/i.test(name)) {
      const run_id = mockUuid();
      throw problem(422, "We couldn't draft a template from this sample.", { code: "draft_failed", details: { run_id } });
    }
    if (/deferred/i.test(name)) throw problem(503, "Drafting isn't available right now.", { code: "draft_deferred" });

    const cat = catalogueOf(mockLayoutSchema());
    const locale = body.locale ?? "en";
    const layout = toWire(defaultLayout(body.document_type_code, locale, cat), cat);
    const id = mockUuid();
    const template = await mockDocumentsApi.createTemplate({
      document_type_code: body.document_type_code,
      name: body.name?.trim() || `From sample: ${name}`,
      locale,
      variant: `sample-${id.replace(/-/g, "").slice(0, 6)}`,
      is_default: false,
      is_active: false,
      letterhead_lines: [],
      layout,
      logo_document_id: null,
    });
    const refs = layout.blocks.find((b) => b.kind === "references");
    const run: TemplateSampleRun = {
      id,
      status: "drafted",
      document_id: body.document_id,
      document_type_code: body.document_type_code,
      locale,
      source_mode: office ? "text" : "vision",
      template,
      unmapped: [
        { text: "Container seal no. as per BL", page: office ? null : 1, block_id: refs?.id ?? null, cell: office ? "B7" : null, reason: "no_field" },
        { text: "Shipping marks: AN/DXB/26", page: office ? null : 1, block_id: null, cell: office ? "C12" : null, reason: "no_field" },
      ],
      added_items: [],
      confidence: "0.9100",
      prompt_version: "template_from_sample/v1",
      model: "mock",
      escalated: false,
      cost_usd: "0.412300",
      ai_run_id: mockUuid(),
      error_code: null,
      created_at: nowIso(),
    };
    runs.set(id, run);
    return structuredClone(run);
  })();
}

async function mockGet(runId: string): Promise<TemplateSampleRun> {
  requirePermission("settings:manage");
  const run = runs.get(runId);
  if (!run) throw problem(404, "This drafted template isn't available any more.", { code: "run_not_found" });
  return structuredClone(run);
}

/** Registered at import, like the other domains' mock adapters. */
export function registerTemplateSampleMocks(): void {
  defineMockOp("create_template_from_sample", ({ body }) => mockCreate(body as TemplateFromSampleCreate));
  defineMockOp("get_template_sample_run", ({ path }) => mockGet((path as { template_sample_run_id: string }).template_sample_run_id));
}
registerTemplateSampleMocks();
