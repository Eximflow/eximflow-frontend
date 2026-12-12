import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, setApiMode } from "@/lib/api/core";
import { resetMockGates, setMockWorkspaceAi } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { documentsApi, mockDocumentsApi, resetDocumentsMock } from "../index";
import { createTemplateFromSample, getTemplateSampleRun, resetTemplateSampleMock } from "../template-sample";

beforeEach(() => {
  resetDocumentsMock();
  resetTemplateSampleMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

const pdf = (name = "alnoor-invoice.pdf") => new File(["%PDF-1.4 sample"], name, { type: "application/pdf" });
const sampleDoc = async (name?: string) => documentsApi.upload({ file: pdf(name), source: "manual" });
const code = async (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof ApiError ? `${e.status}:${e.code}` : String(e)));

describe("template from a sample (operations)", () => {
  it("ac2_create_sends_idempotency_key: POST /document-templates/from-sample with the body, the key and the run id in the GET path", async () => {
    setApiMode("http");
    const seen: { url: URL; method: string; headers: Record<string, string>; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        seen.push({ url: new URL(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined });
        return new Response(JSON.stringify({ id: "run-1", status: "drafted", unmapped: [] }), { status: 201, headers: { "Content-Type": "application/json" } });
      }),
    );
    const body = { document_id: "0f3e0000-0000-4000-8000-000000000001", document_type_code: "CI" as const, locale: "en", name: "Demo Noor Trading invoice format" };
    await createTemplateFromSample(body, "key-123");
    await getTemplateSampleRun("run-1");
    expect(seen[0].method).toBe("POST");
    expect(seen[0].url.pathname).toMatch(/\/document-templates\/from-sample$/);
    expect(seen[0].headers["Idempotency-Key"]).toBe("key-123");
    expect(seen[0].body).toEqual(body);
    expect(seen[1].method).toBe("GET");
    expect(seen[1].url.pathname).toMatch(/\/document-templates\/from-sample\/run-1$/);
  });

  it("ac8_mock_matches_schema: the mock drafts an inactive template with a layout and two unmapped values, and reads the run again", async () => {
    setApiMode("mock");
    const doc = await sampleDoc();
    const before = (await documentsApi.templates("CI")).items.length;
    const run = await createTemplateFromSample({ document_id: doc.id, document_type_code: "CI", locale: "en", name: "Demo Noor invoice" }, "k1");
    expect(run).toMatchObject({ status: "drafted", document_id: doc.id, document_type_code: "CI", locale: "en", error_code: null, escalated: false });
    expect(["vision", "text"]).toContain(run.source_mode);
    expect(run.template).toMatchObject({ name: "Demo Noor invoice", is_active: false, is_default: false, version: 1 });
    expect(run.template?.variant).toMatch(/^sample-[0-9a-f]{6}$/);
    expect(run.template?.layout?.blocks.length).toBeGreaterThan(0);
    expect(run.unmapped).toHaveLength(2);
    expect(run.unmapped[0]).toMatchObject({ text: expect.any(String), reason: "no_field", page: 1 });
    expect(Array.isArray(run.added_items)).toBe(true);
    expect((await documentsApi.templates("CI")).items).toHaveLength(before + 1);
    expect(await getTemplateSampleRun(run.id)).toEqual(run);
    expect(await code(getTemplateSampleRun("00000000-0000-4000-8000-00000000dead"))).toBe("404:run_not_found");
  });

  it("names the draft from the file when no name is given", async () => {
    setApiMode("mock");
    const doc = await sampleDoc("buyer-format.pdf");
    const run = await createTemplateFromSample({ document_id: doc.id, document_type_code: "CI", locale: "en", name: null }, "k2");
    expect(run.template?.name).toBe("From sample: buyer-format.pdf");
  });

  it("answers in the backend's check order: switch off, missing document, format, then drafting failures", async () => {
    setApiMode("mock");
    const doc = await sampleDoc();
    const ask = (document_id: string) => createTemplateFromSample({ document_id, document_type_code: "CI", locale: "en", name: null }, "k");
    expect(await code(ask("00000000-0000-4000-8000-00000000dead"))).toBe("404:document_not_found");
    const unreadable = await sampleDoc("unreadable.pdf");
    expect(await code(ask(unreadable.id))).toBe("422:draft_failed");
    const deferred = await sampleDoc("deferred.pdf");
    expect(await code(ask(deferred.id))).toBe("503:draft_deferred");
    setMockWorkspaceAi(false);
    expect(await code(ask(doc.id))).toBe("409:ai_feature_disabled");
  });

  it("needs settings:manage", async () => {
    setApiMode("mock");
    const doc = await sampleDoc();
    setCurrentDemo("demo_viewer");
    expect(await code(createTemplateFromSample({ document_id: doc.id, document_type_code: "CI", locale: "en", name: null }, "k"))).toMatch(/^403:/);
  });

  it("a Word or Excel sample is not held to the page limit (only rendered pages are)", async () => {
    setApiMode("mock");
    const doc = await sampleDoc("format.pdf");
    const ask = () => createTemplateFromSample({ document_id: doc.id, document_type_code: "CI", locale: "en", name: null }, "k");
    const real = await documentsApi.get(doc.id);
    const spy = vi.spyOn(mockDocumentsApi, "get");
    spy.mockResolvedValueOnce({ ...real, page_count: 30 });
    expect(await code(ask())).toBe("422:sample_too_long");
    spy.mockResolvedValueOnce({ ...real, original_filename: "format.docx", page_count: 30, render_status: "pending" });
    expect(await ask()).toMatchObject({ status: "drafted", source_mode: "text" });
  });
});
