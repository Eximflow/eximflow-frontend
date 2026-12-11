import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import { setTokenSource } from "@/lib/auth/token";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { CLOSED_BATCH_ID, OPEN_BATCH_ID } from "../fixtures";
import { UNFINISHED_IMPORT_ID } from "@/lib/api/data-imports/fixtures";
import { FILE_REASONS, PROPOSAL_KINDS, chunk, mapColumnsHref, onboardingFileContent, onboardingImportMock, registerOnboardingImportMockOps, uploadInChunks } from "..";

/** The text of a Blob from either realm: Node's has `text()`, jsdom's only a FileReader. */
const textOf = (b: Blob): Promise<string> =>
  typeof b.text === "function"
    ? b.text()
    : new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(r.error);
        r.readAsText(b);
      });
const file = (name: string, body = "x".repeat(64)) => new File([body], name, { type: "application/pdf" });

beforeEach(() => {
  resetSetupMocks();
});
afterEach(() => {
  setApiMode(null);
  registerOnboardingImportMockOps();
  vi.unstubAllGlobals();
});

describe("onboarding import upload", () => {
  it("ac3_upload_chunks_of_20: 23 dropped files go up as 20 + 3, each request with multipart `files`, rows in upload order", async () => {
    const sizes: number[] = [];
    defineMockOp("upload_onboarding_files", ({ path, form }) => {
      sizes.push(form!.getAll("files").length);
      return onboardingImportMock.upload(path!.onboarding_import_id, form);
    });
    const dropped = Array.from({ length: 23 }, (_, i) => file(`inv-${String(i).padStart(2, "0")}.pdf`, `body ${i}`));
    const progress: number[] = [];
    const res = await uploadInChunks(OPEN_BATCH_ID, dropped, (_r, sent) => progress.push(sent));
    expect(sizes).toEqual([20, 3]);
    expect(progress).toEqual([20, 23]);
    expect(res.error).toBeNull();
    expect(res.items.map((r) => r.filename)).toEqual(dropped.map((f) => f.name));
    expect(res.items.every((r) => r.status === "queued" && r.source_kind === "pdf")).toBe(true);
    const listed = await callOp("list_onboarding_files", { path: { onboarding_import_id: OPEN_BATCH_ID }, query: { limit: 200 } });
    expect(listed.items.slice(-23).map((r) => r.filename)).toEqual(dropped.map((f) => f.name));
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it("ac3_upload_chunks_of_20: a file sent twice is one row; an empty file is skipped with its reason; unsupported ones are still recorded", async () => {
    const res = await uploadInChunks(OPEN_BATCH_ID, [file("a.pdf", "same"), file("a.pdf", "same"), file("empty.pdf", ""), file("notes.docx", "doc")]);
    expect(res.items.map((r) => [r.filename, r.status, r.reason])).toEqual([
      ["a.pdf", "queued", null],
      ["notes.docx", "failed", "unsupported_type"],
    ]);
    expect(res.skipped).toMatchObject([{ filename: "empty.pdf", reason: "empty" }]);
  });

  it("ac3_upload_chunks_of_20: the run stops at the first refused request and says how many files were not sent", async () => {
    const res = await uploadInChunks(CLOSED_BATCH_ID, Array.from({ length: 25 }, (_, i) => file(`f${i}.pdf`, `b${i}`)));
    expect(res.items).toHaveLength(0);
    expect(res.error).toMatchObject({ status: 409, code: "onboarding_import_closed" });
    expect(res.notSent).toBe(25);
  });

  it("refuses a batch past 200 files with onboarding_import_too_many_files and stores nothing", async () => {
    for (let i = 0; i < 9; i++) await uploadInChunks(OPEN_BATCH_ID, Array.from({ length: 20 }, (_, j) => file(`bulk-${i}-${j}.pdf`, `c${i}-${j}`)));
    const before = (await onboardingImportMock.get(OPEN_BATCH_ID)).files.total;
    expect(before).toBe(185);
    const res = await uploadInChunks(OPEN_BATCH_ID, Array.from({ length: 20 }, (_, j) => file(`over-${j}.pdf`, `o${j}`)));
    expect(res.error).toMatchObject({ status: 422, code: "onboarding_import_too_many_files" });
    expect((await onboardingImportMock.get(OPEN_BATCH_ID)).files.total).toBe(before);
    await expect(callOp("upload_onboarding_files", { path: { onboarding_import_id: OPEN_BATCH_ID }, form: new FormData() })).rejects.toMatchObject({ code: "no_files" });
  });
});

describe("onboarding import content", () => {
  it("ac6_content_is_blob_download: http mode fetches the content route with the bearer token and returns a Blob", async () => {
    setApiMode("http");
    const release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
    const seen: { url: string; headers: Headers }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        seen.push({ url, headers: new Headers(init.headers) });
        return new Response("%PDF-1.4 synthetic", { status: 200, headers: { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="a.pdf"' } });
      }),
    );
    try {
      const blob = await onboardingFileContent("imp-1", "file-1");
      expect(blob).toMatchObject({ size: 18, type: "application/pdf" });
      expect(await textOf(blob)).toBe("%PDF-1.4 synthetic");
      expect(seen[0]!.url).toMatch(/\/onboarding-imports\/imp-1\/files\/file-1\/content$/);
      expect(seen[0]!.headers.get("Authorization")).toBe("Bearer fake:org_demo_meridian:demo_ops");
    } finally {
      release();
    }
  });

  it("ac6_content_is_blob_download: a 404 file_not_stored arrives as an ApiError with that code", async () => {
    setApiMode("http");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ title: "Not found", status: 404, details: { code: "file_not_stored" } }), { status: 404, headers: { "Content-Type": "application/problem+json" } })));
    await expect(onboardingFileContent("imp-1", "gone")).rejects.toMatchObject({ status: 404, code: "file_not_stored" });
  });

  it("ac6_content_is_blob_download: mock mode gives the file's bytes, and 404 file_not_stored for a file that wasn't kept", async () => {
    const up = await uploadInChunks(OPEN_BATCH_ID, [file("keep.pdf", "hello"), file("notes.docx", "doc")]);
    const [kept, refused] = up.items;
    expect(await textOf(await onboardingFileContent(OPEN_BATCH_ID, kept!.id))).toBe("hello");
    await expect(onboardingFileContent(OPEN_BATCH_ID, refused!.id)).rejects.toMatchObject({ status: 404, code: "file_not_stored" });
  });

  it("builds the wizard link with the batch to come back to", () => {
    expect(mapColumnsHref("imp 1", "/settings/data/onboarding-import/b1")).toBe("/settings/data/import?import=imp%201&return=%2Fsettings%2Fdata%2Fonboarding-import%2Fb1");
  });
});

describe("onboarding import: the mock behaves like the backend", () => {
  it("ac3_upload_chunks_of_20: a chunk of only empty files (422 empty_file) becomes skipped rows and the run goes on", async () => {
    const empties = Array.from({ length: 20 }, (_, i) => file(`blank-${i}.pdf`, ""));
    const real = Array.from({ length: 3 }, (_, i) => file(`real-${i}.pdf`, `real ${i}`));
    const sent: number[] = [];
    defineMockOp("upload_onboarding_files", ({ path, form }) => {
      sent.push(form!.getAll("files").length);
      return onboardingImportMock.upload(path!.onboarding_import_id, form);
    });
    const res = await uploadInChunks(OPEN_BATCH_ID, [...empties, ...real]);
    expect(sent).toEqual([20, 3]);
    expect(res.error).toBeNull();
    expect(res.skipped.map((s) => s.filename)).toEqual(empties.map((f) => f.name));
    expect(res.skipped.every((s) => s.reason === "empty")).toBe(true);
    expect(res.items.map((r) => r.filename)).toEqual(real.map((f) => f.name));
  });

  it("upload errors come in the backend's order and with its codes and limits", async () => {
    const form = (n: number, size = 4) => {
      const f = new FormData();
      for (let i = 0; i < n; i++) f.append("files", file(`o-${i}.pdf`, "x".repeat(size)));
      return f;
    };
    // Closed beats no_files.
    await expect(callOp("upload_onboarding_files", { path: { onboarding_import_id: CLOSED_BATCH_ID }, form: new FormData() })).rejects.toMatchObject({ status: 409, code: "onboarding_import_closed" });
    await expect(callOp("upload_onboarding_files", { path: { onboarding_import_id: OPEN_BATCH_ID }, form: form(21) })).rejects.toMatchObject({ status: 422, code: "onboarding_import_too_many_files_in_request", problem: { details: { limit: 20 } } });
    await expect(callOp("upload_onboarding_files", { path: { onboarding_import_id: OPEN_BATCH_ID }, form: form(2, 0) })).rejects.toMatchObject({ status: 422, code: "empty_file", problem: { details: { filenames: ["o-0.pdf", "o-1.pdf"] } } });
  });

  it("close: closed (409) comes before reading (409) before the version (412), and a repeated close is a 409", async () => {
    const close = (id: string, ifMatch: string) => callOp("close_onboarding_import", { path: { onboarding_import_id: id }, ifMatch });
    await expect(close(CLOSED_BATCH_ID, 'W/"99"')).rejects.toMatchObject({ status: 409, code: "onboarding_import_closed" });
    await expect(close(OPEN_BATCH_ID, 'W/"99"')).rejects.toMatchObject({ status: 409, code: "onboarding_import_reading" });
    const id = OPEN_BATCH_ID;
    for (let i = 0; i < 2; i++) await callOp("list_onboarding_files", { path: { onboarding_import_id: id } });
    await expect(close(id, 'W/"99"')).rejects.toMatchObject({ status: 412 });
    await close(id, 'W/"1"');
    await expect(close(id, 'W/"2"')).rejects.toMatchObject({ status: 409, code: "onboarding_import_closed" });
  });

  it("the content route's 404 for an unknown file is file_not_found", async () => {
    await expect(onboardingFileContent(OPEN_BATCH_ID, "00000000-0000-4000-8000-00000000dead")).rejects.toMatchObject({ status: 404, code: "file_not_found" });
  });
});

// ---- schema agreement ------------------------------------------------------

type Schema = { properties?: Record<string, unknown>; required?: string[]; $ref?: string; enum?: string[]; items?: Schema; anyOf?: Schema[]; type?: string; additionalProperties?: Schema | boolean };
const spec = JSON.parse(readFileSync(join(process.cwd(), "contracts/openapi.json"), "utf8")) as { components: { schemas: Record<string, Schema> } };
const schemas = spec.components.schemas;
const deref = (s: Schema): Schema => (s.$ref ? schemas[s.$ref.split("/").pop()!]! : s);

/** Problems found when `value` doesn't fit `schema` (missing or unknown fields, bad enum values, wrong primitive types). */
function misfits(value: unknown, schema: Schema, path = "$"): string[] {
  const s = deref(schema);
  if (s.anyOf) {
    const tries = s.anyOf.map((a) => misfits(value, a, path));
    return tries.some((t) => t.length === 0) ? [] : tries[0]!;
  }
  if (value === null) return s.type === "null" ? [] : [`${path}: null`];
  if (s.enum) return s.enum.includes(value as string) ? [] : [`${path}: "${String(value)}" not in enum`];
  if (s.properties) {
    if (typeof value !== "object" || Array.isArray(value)) return [`${path}: not an object`];
    const obj = value as Record<string, unknown>;
    const out: string[] = [];
    for (const k of s.required ?? []) if (!(k in obj)) out.push(`${path}.${k}: missing`);
    for (const [k, v] of Object.entries(obj)) {
      const sub = (s.properties as Record<string, Schema>)[k];
      if (!sub) out.push(`${path}.${k}: not in schema`);
      else out.push(...misfits(v, sub, `${path}.${k}`));
    }
    return out;
  }
  if (s.type === "array") return (Array.isArray(value) ? value : []).flatMap((v, i) => misfits(v, s.items ?? {}, `${path}[${i}]`));
  if (s.type === "object" && s.additionalProperties && typeof s.additionalProperties === "object")
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => misfits(v, s.additionalProperties as Schema, `${path}.${k}`));
  if (s.type === "string") return typeof value === "string" ? [] : [`${path}: not a string`];
  if (s.type === "integer") return Number.isInteger(value) ? [] : [`${path}: not an integer`];
  if (s.type === "boolean") return typeof value === "boolean" ? [] : [`${path}: not a boolean`];
  return [];
}

describe("onboarding import mock and http adapters", () => {
  it("ac8_mock_matches_schema: every mock answer fits the contract's schema, through reading to the end", async () => {
    const created = await callOp("create_onboarding_import", { body: { name: "Check" } });
    expect(misfits(created, { $ref: "#/components/schemas/OnboardingImportRead" })).toEqual([]);
    await uploadInChunks(created.id, [file("a.pdf", "1"), file("b.xlsx", "2"), file("c.xml", "3"), file("d.docx", "4")]);
    for (let poll = 0; poll < 4; poll++) {
      const files = await callOp("list_onboarding_files", { path: { onboarding_import_id: created.id } });
      expect(misfits(files, { $ref: "#/components/schemas/Page_OnboardingFileRead_" })).toEqual([]);
    }
    const done = await callOp("get_onboarding_import", { path: { onboarding_import_id: created.id } });
    expect(misfits(done, { $ref: "#/components/schemas/OnboardingImportRead" })).toEqual([]);
    expect(done.reading).toBe(false);
    // Like the backend, only kinds with something to review are listed.
    expect(Object.keys(done.proposals_by_kind).every((k) => (PROPOSAL_KINDS as readonly string[]).includes(k))).toBe(true);
    expect(Object.keys(done.proposals_by_kind)).toEqual(["party", "product"]);
    const page = await callOp("list_onboarding_imports");
    expect(misfits(page, { $ref: "#/components/schemas/Page_OnboardingImportRead_" })).toEqual([]);
    const upload = await callOp("upload_onboarding_files", { path: { onboarding_import_id: created.id }, form: (() => { const f = new FormData(); f.append("files", file("e.pdf", "5")); f.append("files", file("empty.pdf", "")); return f; })() });
    expect(misfits(upload, { $ref: "#/components/schemas/OnboardingUploadResult" })).toEqual([]);
    expect(upload.skipped).toHaveLength(1);
  });

  it("ac8_mock_matches_schema: the mock's reasons and the UI's reason list are the contract's FileReason values", () => {
    expect([...FILE_REASONS].sort()).toEqual([...(schemas.FileReason!.enum as string[])].sort());
  });

  it("ac8_mock_matches_schema: mock reading advances one step per poll and ends with the fixtures' outcomes (AI off)", async () => {
    const id = OPEN_BATCH_ID;
    const status = async () => (await callOp("list_onboarding_files", { path: { onboarding_import_id: id } })).items.map((f) => `${f.filename}:${f.status}${f.reason ? `/${f.reason}` : ""}`);
    expect((await callOp("get_onboarding_import", { path: { onboarding_import_id: id } })).reading).toBe(true);
    expect(await status()).toEqual(["INV-2025-118.pdf:reading", "PL-2025-118.pdf:reading", "buyers.xlsx:reading", "tally-masters.xml:reading", "notes.docx:failed/unsupported_type"]);
    expect(await status()).toEqual(["INV-2025-118.pdf:needs_manual/ai_off", "PL-2025-118.pdf:needs_manual/ai_off", "buyers.xlsx:read", "tally-masters.xml:read", "notes.docx:failed/unsupported_type"]);
    const batch = await callOp("get_onboarding_import", { path: { onboarding_import_id: id } });
    expect(batch).toMatchObject({ reading: false, ai: { enabled: false }, files: { read: 2, needs_manual: 2, failed: 1, total: 5 } });
    expect(batch.proposals_by_kind.party.proposed).toBe(8);
    const sheet = (await callOp("list_onboarding_files", { path: { onboarding_import_id: id } })).items.find((f) => f.filename === "buyers.xlsx")!;
    // The import the data-imports mock really holds, so "Map columns" opens a wizard that finds it.
    expect(sheet.import_id).toBe(UNFINISHED_IMPORT_ID);
  });

  it("ac8_mock_matches_schema: http mode sends each operation to the contract's method and path, with Idempotency-Key and If-Match", async () => {
    setApiMode("http");
    const release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
    const seen: { url: string; method: string; headers: Headers; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        seen.push({ url, method: init.method ?? "GET", headers: new Headers(init.headers), body: init.body });
        return new Response(JSON.stringify({ items: [], next_cursor: null }), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    try {
      await callOp("create_onboarding_import", { body: { name: null }, idempotencyKey: "key-1" });
      await callOp("list_onboarding_imports", { query: { limit: 50 } });
      await callOp("get_onboarding_import", { path: { onboarding_import_id: "b1" } });
      await callOp("list_onboarding_files", { path: { onboarding_import_id: "b1" }, query: { limit: 200 } });
      await uploadInChunks("b1", [file("a.pdf")]);
      await callOp("close_onboarding_import", { path: { onboarding_import_id: "b1" }, ifMatch: 'W/"4"' });
      const row = (i: number) => `${seen[i]!.method} ${new URL(seen[i]!.url, "http://x").pathname}`;
      expect([0, 1, 2, 3, 4, 5].map(row)).toEqual([
        "POST /api/v1/onboarding-imports",
        "GET /api/v1/onboarding-imports",
        "GET /api/v1/onboarding-imports/b1",
        "GET /api/v1/onboarding-imports/b1/files",
        "POST /api/v1/onboarding-imports/b1/files",
        "POST /api/v1/onboarding-imports/b1/close",
      ]);
      expect(seen[0]!.headers.get("Idempotency-Key")).toBe("key-1");
      expect(seen[4]!.body).toBeInstanceOf(FormData);
      expect((seen[4]!.body as FormData).getAll("files")).toHaveLength(1);
      expect(seen[5]!.headers.get("If-Match")).toBe('W/"4"');
    } finally {
      release();
    }
  });
});
