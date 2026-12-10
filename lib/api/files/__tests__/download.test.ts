import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { setApiMode } from "@/lib/api/core";
import { fileDownloadUrl, fileObjectUrl, fileSignedUrl, previewStaleTime, useFilePreview, type FileItem } from "../index";

const item = { document_id: "doc_1", version: 1, original_filename: "note.pdf" } as FileItem;
const SIGNED = "https://files.example/signed/doc_1?sig=abc";
const PDF_BLOB = { marker: "the file bytes, %PDF-" } as unknown as Blob;

function expiresIn(ms: number) {
  return new Date(Date.now() + ms).toISOString();
}

/** The backend: the download endpoint answers JSON; storage answers the bytes (or refuses, like storage without CORS). */
function stubBackend({ storage = "ok", ttl = 300_000 }: { storage?: "ok" | "cors"; ttl?: number } = {}) {
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      urls.push(url);
      if (url.includes("/documents/doc_1/download")) return new Response(JSON.stringify({ url: SIGNED, expires_at: expiresIn(ttl) }), { status: 200, headers: { "Content-Type": "application/json" } });
      if (storage === "cors") throw new TypeError("Failed to fetch");
      return { ok: true, blob: async () => PDF_BLOB } as unknown as Response;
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
  it("download navigates to the signed URL and never reads storage", async () => {
    const urls = stubBackend();
    expect(await fileDownloadUrl(item)).toBe(SIGNED);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("/documents/doc_1/download");
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("download is null when the backend refuses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ title: "Not found", status: 404 }), { status: 404, headers: { "Content-Type": "application/problem+json" } })));
    expect(await fileDownloadUrl(item)).toBeNull();
  });

  it("preview reads the file from the signed link into an object URL that is revoked on close", async () => {
    const urls = stubBackend();
    const src = await fileObjectUrl(item);
    expect(src).toMatchObject({ src: "blob:made", revoke: true, openUrl: SIGNED });
    expect(urls[1]).toBe(SIGNED);
    expect(URL.createObjectURL).toHaveBeenCalledWith(PDF_BLOB);
  });

  it("preview falls back to an open link when storage refuses a cross-origin read", async () => {
    stubBackend({ storage: "cors" });
    expect(await fileObjectUrl(item)).toMatchObject({ src: null, revoke: false, openUrl: SIGNED });
  });

  it("the mock answers the same { url, expires_at } shape", async () => {
    setApiMode("mock");
    const signed = await fileSignedUrl(item);
    expect(Object.keys(signed).sort()).toEqual(["expires_at", "url"]);
    expect(await fileObjectUrl(item)).toBeNull();
    expect(await fileDownloadUrl(item)).toBeNull();
  });
});

describe("preview freshness", () => {
  it("is capped below the signed link's expiry", () => {
    const now = 1_000_000;
    expect(previewStaleTime({ src: null, revoke: false, openUrl: "x", expiresAt: now + 300_000 }, now)).toBe(270_000);
    expect(previewStaleTime({ src: null, revoke: false, openUrl: "x", expiresAt: now + 3_600_000 }, now)).toBe(600_000);
    expect(previewStaleTime({ src: null, revoke: false, openUrl: "x", expiresAt: now - 1 }, now)).toBe(0);
    expect(previewStaleTime(null, now)).toBe(0);
  });

  it("the preview query honours it (a 300 s link is not served stale after 270 s)", async () => {
    stubBackend({ ttl: 300_000 });
    const qc = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
    const { result } = renderHook(() => useFilePreview(item), { wrapper });
    await waitFor(() => expect(result.current.data).toBeTruthy());
    const q = qc.getQueryCache().find({ queryKey: ["files", "preview", "doc_1", 1] })!;
    const opts = (q.observers[0].options.staleTime as unknown as (q: unknown) => number);
    expect(opts(q)).toBeLessThanOrEqual(270_000);
    expect(opts(q)).toBeGreaterThan(0);
  });
});
