import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core";
import { fileObjectUrl, fileSignedUrl, type FileItem } from "../index";

const item = { document_id: "doc_1", version: 1, original_filename: "note.pdf" } as FileItem;
const PDF = "%PDF-1.4 uploaded bytes";

function stubBackend() {
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      urls.push(url);
      if (url.includes("/documents/doc_1/download")) return new Response(JSON.stringify({ url: "https://files.example/signed/doc_1?sig=abc", expires_at: "2026-12-10T10:00:00Z" }), { status: 200, headers: { "Content-Type": "application/json" } });
      return new Response(PDF, { status: 200, headers: { "Content-Type": "application/pdf" } });
    }),
  );
  return urls;
}

beforeEach(() => {
  setApiMode("http");
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:made"), revokeObjectURL: vi.fn() }));
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("file download from the files panel", () => {
  it("reads the signed link, then the file from it (not the JSON body)", async () => {
    const urls = stubBackend();
    const blobArg: Blob[] = [];
    (URL.createObjectURL as ReturnType<typeof vi.fn>).mockImplementation((b: Blob) => (blobArg.push(b), "blob:made"));
    expect(await fileObjectUrl(item)).toBe("blob:made");
    expect(urls[0]).toContain("/documents/doc_1/download");
    expect(urls[1]).toBe("https://files.example/signed/doc_1?sig=abc");
    const text = await new Promise<string>((res) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.readAsText(blobArg[0]);
    });
    expect(text.startsWith("%PDF-")).toBe(true);
  });

  it("returns the signed link when the storage host refuses a cross-origin read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/download")) return new Response(JSON.stringify({ url: "https://files.example/s", expires_at: "2026-12-10T10:00:00Z" }), { status: 200, headers: { "Content-Type": "application/json" } });
        throw new TypeError("Failed to fetch");
      }),
    );
    expect(await fileObjectUrl(item)).toBe("https://files.example/s");
  });

  it("returns null when the backend refuses the download", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ title: "Not found", status: 404 }), { status: 404, headers: { "Content-Type": "application/problem+json" } })));
    expect(await fileObjectUrl(item)).toBeNull();
  });

  it("the mock answers the same { url, expires_at } shape", async () => {
    setApiMode("mock");
    const signed = await fileSignedUrl(item);
    expect(Object.keys(signed).sort()).toEqual(["expires_at", "url"]);
    expect(await fileObjectUrl(item)).toBeNull();
  });
});
