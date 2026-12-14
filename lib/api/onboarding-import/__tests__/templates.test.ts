import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { callOp } from "@/lib/api/core/ops";
import { COMPOSE_TYPES } from "@/lib/api/documents/logic/status";
import { setTokenSource } from "@/lib/auth/token";
import { resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { mockFile, OPEN_BATCH_ID } from "../fixtures";
import { candidateSampleFile, canonicalDocType, CANDIDATE_DOC_TYPES, onboardingImportMock, pickCandidates, registerOnboardingImportMockOps, registerTemplateMockOps, toComposeType, uploadInChunks } from "..";

beforeEach(() => {
  resetSetupMocks();
});
afterEach(() => {
  setApiMode(null);
  setMockActor(null);
  registerOnboardingImportMockOps();
  registerTemplateMockOps();
  vi.unstubAllGlobals();
  document.cookie = "ef_mock_oi_ai=; max-age=0";
});

const spec = JSON.parse(readFileSync(join(process.cwd(), "contracts/openapi.json"), "utf8")) as { components: { schemas: Record<string, { properties?: Record<string, { type?: string; enum?: string[] }>; required?: string[] }> } };
const candidateSchema = spec.components.schemas.TemplateCandidateRead!;

const read = (n: number, name: string, doc_type: string | null, over: Partial<ReturnType<typeof mockFile>> = {}) =>
  mockFile("b", n, name, { status: "read", doc_type, page_count: 1, proposals_count: 1, read_at: "2026-01-01T00:00:00Z", ...over });

describe("template candidates", () => {
  it("ac2_doc_type_to_compose_type: invoice, proforma, packing list, quotation and certificate of origin map to CI, PI, PL, QUOTATION and COO", () => {
    expect(toComposeType("commercial_invoice")).toBe("CI");
    expect(toComposeType("proforma_invoice")).toBe("PI");
    expect(toComposeType("packing_list")).toBe("PL");
    expect(toComposeType("quotation")).toBe("QUOTATION");
    expect(toComposeType("certificate_of_origin")).toBe("COO");
    // A value from a future backend is not offered.
    expect(toComposeType("bill_of_lading")).toBeNull();
    // Every mapped type is one the Generate dialog composes.
    for (const type of Object.values(CANDIDATE_DOC_TYPES)) expect(COMPOSE_TYPES.map((c) => c.type)).toContain(type);
    expect(Object.keys(CANDIDATE_DOC_TYPES)).toEqual(["commercial_invoice", "proforma_invoice", "packing_list", "quotation", "certificate_of_origin"]);
  });

  it("ac4_mock_matches_schema: the mock follows the backend's rules (2+ read PDFs of 1-5 pages; most proposals, then latest read, then smallest id) and the contract's shape", () => {
    const files = [
      read(1, "pl-1.pdf", "Packing List", { proposals_count: 2 }),
      read(2, "pl-2.pdf", "PL", { proposals_count: 7 }),
      read(3, "inv-1.pdf", "Commercial Invoice", { proposals_count: 4 }),
      read(4, "inv-2.pdf", "CI"),
      read(5, "inv-3.pdf", "invoice", { proposals_count: 9 }),
      read(6, "bl-1.pdf", "Bill of Lading"),
      read(7, "bl-2.pdf", "BL"),
      read(8, "scan.pdf", "Proforma Invoice", { status: "needs_manual" }),
      read(9, "pi.pdf", "Proforma Invoice"),
      read(10, "long-1.pdf", "Quotation", { page_count: 6 }),
      read(11, "long-2.pdf", "Quotation", { page_count: 6 }),
      read(12, "freight-1.pdf", "Freight invoice"),
      read(13, "freight-2.pdf", "Freight invoice"),
    ];
    const items = pickCandidates(files);
    expect(items).toEqual([
      { doc_type: "commercial_invoice", files: 3, sample_file_id: files[4]!.id, filename: "inv-3.pdf", page_count: 1 },
      { doc_type: "packing_list", files: 2, sample_file_id: files[1]!.id, filename: "pl-2.pdf", page_count: 1 },
    ]);
    for (const item of items) {
      expect(Object.keys(item).sort()).toEqual(Object.keys(candidateSchema.properties!).sort());
      for (const k of candidateSchema.required ?? []) expect(item).toHaveProperty(k);
    }
    // The latest read wins a tie of proposals.
    const tie = pickCandidates([read(1, "old.pdf", "Quotation", { proposals_count: 3, read_at: "2025-12-01T00:00:00Z" }), read(2, "new.pdf", "Quotation", { proposals_count: 3, read_at: "2026-02-01T00:00:00Z" })]);
    expect(tie[0]!.filename).toBe("new.pdf");
    expect(canonicalDocType("EUR.1")).toBe("certificate_of_origin");
    expect(canonicalDocType("Shipping Bill")).toBeNull();
    expect(canonicalDocType(null)).toBeNull();
    // Like the backend: strip first, then collapse, so a trailing underscore is no longer "pl".
    expect(canonicalDocType("pl_")).toBeNull();
    expect(canonicalDocType(" PL ")).toBe("packing_list");
  });

  it("ac4_mock_matches_schema: read PDFs of the batch become candidates; the answer order is permission, then batch (404 onboarding_import_not_found); nothing before reading", async () => {
    expect((await callOp("list_template_candidates", { path: { onboarding_import_id: OPEN_BATCH_ID } })).items).toEqual([]);
    await expect(callOp("list_template_candidates", { path: { onboarding_import_id: "00000000-0000-4000-8000-00000000dead" } })).rejects.toMatchObject({ status: 404, code: "onboarding_import_not_found" });
    setMockActor({ role: "viewer" });
    await expect(callOp("list_template_candidates", { path: { onboarding_import_id: "00000000-0000-4000-8000-00000000dead" } })).rejects.toMatchObject({ status: 403 });
    setMockActor(null);

    // With reading on, the open batch's two PDFs (an invoice and a packing list) plus two more of each are read.
    document.cookie = "ef_mock_oi_ai=on";
    const f = (n: string) => new File([n], n, { type: "application/pdf" });
    await uploadInChunks(OPEN_BATCH_ID, [f("INV-2025-119.pdf"), f("PL-2025-119.pdf")]);
    for (let poll = 0; poll < 3; poll++) await callOp("list_onboarding_files", { path: { onboarding_import_id: OPEN_BATCH_ID } });
    const res = await callOp("list_template_candidates", { path: { onboarding_import_id: OPEN_BATCH_ID } });
    expect(res.items.map((c) => c.filename)).toEqual(["INV-2025-118.pdf", "PL-2025-119.pdf"]);
    expect(res.items.map((c) => [c.doc_type, c.files])).toEqual([
      ["commercial_invoice", 2],
      ["packing_list", 2],
    ]);
  });

  it("ac2_doc_type_to_compose_type: the sample's bytes become a File named after the candidate; a file that was not kept is 404 file_not_stored", async () => {
    const file = await candidateSampleFile(OPEN_BATCH_ID, { sample_file_id: (await callOp("list_onboarding_files", { path: { onboarding_import_id: OPEN_BATCH_ID } })).items[0]!.id, filename: "INV-2025-118.pdf" });
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe("INV-2025-118.pdf");
    expect(file.type).toBe("application/pdf");
    const notes = (await onboardingImportMock.files(OPEN_BATCH_ID)).items.find((x) => x.filename === "notes.docx")!;
    await expect(candidateSampleFile(OPEN_BATCH_ID, { sample_file_id: notes.id, filename: "notes.pdf" })).rejects.toMatchObject({ status: 404, code: "file_not_stored" });
  });

  it("ac4_mock_matches_schema: http mode sends GET /onboarding-imports/{id}/template-candidates and the file content route", async () => {
    setApiMode("http");
    const release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
    const seen: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        seen.push(`${init.method ?? "GET"} ${new URL(url, "http://x").pathname}`);
        return url.endsWith("/content") ? new Response("%PDF-1.4", { status: 200 }) : new Response(JSON.stringify({ items: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    try {
      expect(await callOp("list_template_candidates", { path: { onboarding_import_id: "b1" } })).toEqual({ items: [] });
      const file = await candidateSampleFile("b1", { sample_file_id: "f1", filename: "INV.pdf" });
      expect(file.name).toBe("INV.pdf");
      expect(seen).toEqual(["GET /api/v1/onboarding-imports/b1/template-candidates", "GET /api/v1/onboarding-imports/b1/files/f1/content"]);
    } finally {
      release();
    }
  });
});
