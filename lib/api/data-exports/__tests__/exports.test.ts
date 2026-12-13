import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setApiMode } from "@/lib/api/core";
import { mockExportTiming } from "@/lib/api/exports";
import { resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { canRequestDownload, allowedFilters, defaultColumns, exportFileName, exportsMock as m, formatBytes, isDownloadable, isRunning, statusTone } from "@/lib/api/data-exports";

beforeEach(() => {
  resetSetupMocks();
  mockExportTiming.runMs = 0;
  setApiMode("mock");
});
afterEach(() => setApiMode(null));

describe("data exports", () => {
  it("distinguishes file retention from short-lived download links", () => {
    const history = { status: "ready" as const, expires_at: "2026-12-20T00:00:00Z", download_url: null };
    const end = Date.parse(history.expires_at);
    expect(isDownloadable(history, end - 1)).toBe(false);
    expect(canRequestDownload(history, end - 1)).toBe(true);
    expect(canRequestDownload(history, end)).toBe(false);
    expect(canRequestDownload({ ...history, status: "expired" }, end - 1)).toBe(false);
  });
  it("helpers", async () => {
    const [parties] = await m.resources();
    expect(defaultColumns(parties).length).toBeGreaterThan(0);
    expect(defaultColumns(parties, ["country", "nope"])).toEqual(["country"]);
    expect(allowedFilters(parties, { q: "gmbh", status: ["x"], country: "" })).toEqual({ q: "gmbh" });
    expect(formatBytes(24_310)).toBe("24 KB");
    expect(formatBytes(2_500_000)).toBe("2.4 MB");
    expect(formatBytes(null)).toBe("");
    expect(exportFileName("sales_orders", "xlsx", new Date("2026-12-02T10:00:00Z"))).toBe("sales-orders-2026-12-02.xlsx");
    expect(statusTone("failed")).toBe("block");
    expect(isDownloadable({ status: "ready", download_url: "x", download_expires_at: "2000-01-01T00:00:00Z" })).toBe(false);
  });
  it("creates a job through the shared export operations and lists it in the history", async () => {
    const job = await m.create({ resource: "parties", format: "csv" });
    expect(isRunning(job)).toBe(true);
    await new Promise((r) => setTimeout(r, 5));
    const ready = await m.get(job.id);
    expect(ready.status).toBe("ready");
    expect(isDownloadable(ready)).toBe(true);
    expect((await m.list()).items.map((e) => e.id)).toContain(job.id);
  });
  it("checks the resource's read permission", async () => {
    setMockActor({ role: "sales" });
    expect((await fails(m.create({ resource: "invoices" }))).status).toBe(403);
  });
});
