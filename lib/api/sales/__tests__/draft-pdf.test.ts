import { afterEach, expect, it, vi } from "vitest";
import { downloadDraftPdf, downloadGeneratedPdf } from "../documents";

vi.mock("@/lib/auth/token", () => ({ getAccessToken: async () => "test", tenantHeaders: () => ({ "X-Tenant-Id": "example" }) }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("requests a PDF for a draft and uses the stored export for a generated version", async () => {
  const fetcher = vi.fn(async () => new Response("%PDF-1.7"));
  vi.stubGlobal("fetch", fetcher);
  const link = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  vi.stubGlobal("URL", class extends URL { static createObjectURL() { return "blob:test"; } static revokeObjectURL() {} });
  const request = { type: "QUOTATION" as const, quotation_id: "draft-1" };
  await downloadDraftPdf(request, "draft.pdf", "en");
  expect(fetcher).toHaveBeenCalledWith(expect.stringContaining("/documents/generate/preview"), expect.objectContaining({
    method: "POST", body: JSON.stringify(request), headers: expect.objectContaining({ Accept: "application/pdf", "X-Tenant-Id": "example" }),
  }));
  await downloadGeneratedPdf("stored-1", "stored.pdf");
  expect(fetcher).toHaveBeenCalledWith(expect.stringContaining("/generated-documents/stored-1/export?format=pdf"), expect.any(Object));
  expect(link).toHaveBeenCalledTimes(2);
});

it("never saves an HTML preview as a PDF", async () => {
  vi.stubGlobal("fetch", async () => new Response("<html>"));
  await expect(downloadDraftPdf({ type: "QUOTATION", quotation_id: "draft-1" }, "q.pdf", "en")).rejects.toThrow("Invalid PDF");
});
