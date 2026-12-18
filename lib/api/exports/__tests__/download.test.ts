import { afterEach, expect, it, vi } from "vitest";
import { downloadExport } from "../download";
vi.mock("@/lib/auth/token", () => ({
  getAccessToken: async () => "qa",
  tenantHeaders: () => ({ "X-Tenant-Id": "qa" }),
  emitUnauthenticated: vi.fn(),
}));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
it("launch hold authenticates export downloads and refuses stale direct links", async () => {
  const fetch = vi.fn(async () => new Response("private", { status: 403 }));
  vi.stubGlobal("fetch", fetch);
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  await expect(downloadExport({ id: "x", download_url: "https://example.invalid/file" })).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  await expect(downloadExport({ id: "x", download_url: "/exports/x/download" })).rejects.toThrow();
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/exports/x/download"), expect.objectContaining({
    headers: expect.objectContaining({ Authorization: "Bearer qa", "X-Tenant-Id": "qa" }),
  }));
  expect(click).not.toHaveBeenCalled();
});

it("saves the authenticated response bytes using the export filename", async () => {
  const file = new Blob(["order,amount\n1,90"]);
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, headers: new Headers(), status: 200, blob: async () => file })));
  const create = vi.fn(() => "blob:qa");
  class ExportURL extends URL {
    static createObjectURL = create;
    static revokeObjectURL = vi.fn();
  }
  vi.stubGlobal("URL", ExportURL);
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.download).toBe("orders.csv");
    expect(this.href).toBe("blob:qa");
  });
  await downloadExport({ id: "x", download_url: "/exports/x/download", file_name: "orders.csv" });
  expect(create).toHaveBeenCalledWith(file);
  expect(click).toHaveBeenCalledOnce();
});
