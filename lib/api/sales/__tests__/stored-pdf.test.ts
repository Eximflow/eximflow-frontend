import { afterEach, expect, it, vi } from "vitest";
import { callOp } from "@/lib/api/core/ops";
import { downloadGeneratedPdf } from "../documents";

const file = vi.hoisted(() => ({ url: "https://storage.example.test/signed" }));
vi.mock("@/lib/api/core/ops", () => ({
  callOp: vi.fn(async (op: string) => op === "get_generated_document" ? { document_id: "stored" } : file),
}));

afterEach(() => {
  file.url = "https://storage.example.test/signed";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("saves the signed attachment without reading the storage host through fetch", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const link = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  await downloadGeneratedPdf("version", "quote.pdf");
  expect(callOp).toHaveBeenCalledWith("get_generated_document", { path: { generated_document_id: "version" } });
  expect(callOp).toHaveBeenCalledWith("download_document", { path: { document_id: "stored" } });
  expect(fetcher).not.toHaveBeenCalled();
  expect(link).toHaveBeenCalledTimes(1);
  expect(link.mock.contexts[0]).toMatchObject({ href: file.url, download: "quote.pdf" });
});

it("refuses an invalid signed link", async () => {
  file.url = "about:blank";
  await expect(downloadGeneratedPdf("version", "quote.pdf")).rejects.toThrow("Invalid download link");
});
