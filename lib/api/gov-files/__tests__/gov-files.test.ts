import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { setApiMode } from "@/lib/api/core/config";
import { setTokenSource } from "@/lib/auth/token";
import { setCurrentDemo } from "@/lib/auth/demo";
import { invoicesApi } from "@/lib/api/invoices";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { EXPORT_KINDS } from "./export-kinds.fixture";
import { GOV_FILE_MAX_RECORDS, govFilesApi, setMockGovFileKinds, incompleteRecords, outcomeCounts, resetGovFilesMock, safeDownloadUrl, startDownload } from "..";

describe("gov-files mock", () => {
  beforeEach(() => {
    setApiMode("mock");
    resetAllMoneyMocks();
    resetGovFilesMock();
    setCurrentDemo("demo_owner");
  });
  afterEach(() => {
    setApiMode(null);
    setCurrentDemo(null);
  });

  it("kinds follow the workspace's pack and the record type", async () => {
    // Default = what the backend's India pack declares today.
    expect(await govFilesApi.kinds("invoice")).toEqual([expect.objectContaining({ code: "IN_EINVOICE_RESPONSE", name: "E-invoice response (IRP)", direction: "import_response" })]);
    expect(await govFilesApi.kinds("shipment")).toEqual([]);
    setMockGovFileKinds(EXPORT_KINDS);
    expect((await govFilesApi.kinds("invoice")).map((k) => k.code)).toEqual(["IN_EINVOICE_RESPONSE", "IN_EINVOICE_JSON"]);
    expect((await govFilesApi.kinds("shipment")).map((k) => k.code)).toEqual(["IN_EWAYBILL_JSON"]);
    setCurrentDemo("demo_owner", "org_demo_nordhafen");
    expect(await govFilesApi.kinds("invoice")).toEqual([]);
    await expect(govFilesApi.generate("IN_EINVOICE_JSON", ["x"])).rejects.toMatchObject({ status: 422, code: "gov_file_kind_not_in_pack" });
  });

  it("ac2_generate_and_incomplete: one bad record refuses the whole file and names every problem record", async () => {
    setMockGovFileKinds(EXPORT_KINDS);
    const open = (await invoicesApi.list({ status: ["open"], limit: 50 })).items.find((i) => i.ref)!;
    const draft = (await invoicesApi.list({ status: ["draft"], limit: 50 })).items[0];
    const run = await govFilesApi.generate("IN_EINVOICE_JSON", [open.id]);
    expect(run).toMatchObject({ kind_code: "IN_EINVOICE_JSON", row_count: 1, problems: [] });
    expect(run.download_url).toMatch(/^data:application\/json/);
    const err = await govFilesApi.generate("IN_EINVOICE_JSON", [open.id, draft.id]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(incompleteRecords(err)).toEqual([{ record_id: draft.id, record_ref: null, missing: ["ref"], message: null, code: null }]);
    await expect(govFilesApi.generate("IN_EINVOICE_JSON", Array.from({ length: GOV_FILE_MAX_RECORDS + 1 }, () => open.id))).rejects.toMatchObject({ status: 422 });
    expect((await govFilesApi.runs()).items).toHaveLength(1);
  });

  it("incompleteRecords ignores other errors and reads odd payloads defensively", () => {
    expect(incompleteRecords(new Error("x"))).toBeNull();
    const other = new ApiError({ title: "x", status: 422, detail: "x", details: { code: "validation" } } as never);
    expect(incompleteRecords(other)).toBeNull();
    const odd = new ApiError({ title: "x", status: 422, detail: "x", details: { code: "gov_file_inputs_incomplete", records: [{ record_id: "a", missing: ["f", 3], record_ref: 9 }, null, { missing: [] }] } } as never);
    expect(incompleteRecords(odd)).toEqual([{ record_id: "a", record_ref: null, missing: ["f"], message: null, code: null }]);
  });

  it("outcomeCounts and download links: only links from the API are opened", () => {
    expect(outcomeCounts([{ outcome: "applied" }, { outcome: "applied" }, { outcome: "invalid" }])).toMatchObject({ applied: 2, invalid: 1, not_found: 0 });
    expect(safeDownloadUrl("https://files.example/x.json?sig=1")).toBe("https://files.example/x.json?sig=1");
    expect(safeDownloadUrl("http://localhost:8000/x")).toBe("http://localhost:8000/x");
    expect(safeDownloadUrl("data:application/json;charset=utf-8,%7B%7D")).toMatch(/^data:/);
    for (const bad of ["/api/v1/x", "http://files.example/x", "javascript:alert(1)", "data:text/html,<script>1</script>", "//evil.example/x", "", null, undefined]) expect(safeDownloadUrl(bad as never)).toBeNull();
    expect(startDownload("javascript:alert(1)")).toBe(false);
    setApiMode("http");
    expect(safeDownloadUrl("data:application/json;charset=utf-8,%7B%7D")).toBeNull();
    setApiMode("mock");
  });
});

describe("gov-files http adapter", () => {
  const calls: { url: string; method: string; body: unknown }[] = [];
  let release: () => void;
  beforeEach(() => {
    calls.length = 0;
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, method: init.method ?? "GET", body: init.body });
        return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
  });
  afterEach(() => {
    setApiMode(null);
    release();
    vi.unstubAllGlobals();
  });

  it("calls the four operations with the contract's paths, query and body", async () => {
    await govFilesApi.kinds("invoice");
    await govFilesApi.generate("IN_EINVOICE_JSON", ["a", "b"]);
    await govFilesApi.runs({ kind_code: "IN_EINVOICE_JSON", limit: 20 });
    await govFilesApi.importResponse("IN_EINVOICE_RESPONSE", new File(["[]"], "r.json"));
    expect(calls.map((c) => `${c.method} ${new URL(c.url, "http://x").pathname}${new URL(c.url, "http://x").search}`)).toEqual([
      "GET /api/v1/gov-files/kinds?record_type=invoice",
      "POST /api/v1/gov-files/generate",
      "GET /api/v1/gov-files/runs?kind_code=IN_EINVOICE_JSON&limit=20",
      "POST /api/v1/gov-files/import",
    ]);
    expect(JSON.parse(String(calls[1].body))).toEqual({ kind_code: "IN_EINVOICE_JSON", record_ids: ["a", "b"] });
    const form = calls[3].body as FormData;
    expect(form.get("kind_code")).toBe("IN_EINVOICE_RESPONSE");
    expect((form.get("file") as File).name).toBe("r.json");
  });
});
