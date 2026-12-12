/** AI-12 over the typed client: `get_accuracy` and `list_accuracy_samples` (AC1, AC2, AC3, AC5). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { callOp } from "@/lib/api/core/ops";
import { setTokenSource } from "@/lib/auth/token";
import { autonomyApi, resetAutonomyMock } from "../index";
import { accuracyFixtures } from "../mock/fixtures";

const calls: { url: string; method: string }[] = [];
let release: () => void;

function stub(body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET" });
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
}

const BASE = "http://localhost:3000/api/v1";
const last = () => calls[calls.length - 1];

beforeEach(() => {
  calls.length = 0;
  resetAutonomyMock();
  release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
});
afterEach(() => {
  setApiMode(null);
  release();
  vi.unstubAllGlobals();
});

describe("ac1_http_get_accuracy", () => {
  it("calls get_accuracy and returns every job with its rate, interval and n", async () => {
    setApiMode("http");
    const body = accuracyFixtures();
    stub(body);
    const a = await autonomyApi.accuracy();
    expect(last()).toEqual({ url: `${BASE}/ai/accuracy`, method: "GET" });
    expect(a.jobs).toHaveLength(7);
    for (const j of a.jobs) expect(j.match_rate).toEqual(expect.objectContaining({ n: expect.any(Number), lower: expect.any(Number), upper: expect.any(Number) }));
    expect(a).toEqual(body);
  });

  it("ac3: the GETs are generated operations, not hand-written requests", () => {
    const http = readFileSync(join(process.cwd(), "lib/api/autonomy/http.ts"), "utf8");
    expect(http).not.toMatch(/MOCK: GET \/ai\/accuracy/);
    expect(http).toContain('callOp("get_accuracy"');
    expect(http).toContain('callOp("list_accuracy_samples"');
    const types = readFileSync(join(process.cwd(), "lib/api/autonomy/types.ts"), "utf8");
    expect(types).toContain('Schema<"AccuracyRead">');
    expect(types).not.toMatch(/interface (AccuracyOverview|JobAccuracy)/);
  });
});

describe("ac2_samples_paging_filter", () => {
  it("calls list_accuracy_samples with the verdict, critical and the cursor", async () => {
    setApiMode("http");
    stub({ items: [], next_cursor: null });
    await autonomyApi.samples("follow_ups", { verdict: "miss", critical: true }, { cursor: "abc", limit: 25 });
    expect(last().url).toBe(`${BASE}/ai/accuracy/follow_ups/samples?verdict=miss&critical=true&cursor=abc&limit=25`);
    await autonomyApi.samples("document_reading", { verdict: "pending" });
    expect(last().url).toBe(`${BASE}/ai/accuracy/document_reading/samples?verdict=pending`);
    await autonomyApi.samples("document_reading");
    expect(last().url).toBe(`${BASE}/ai/accuracy/document_reading/samples`);
  });

  it("pages through the mock with the cursor, newest first", async () => {
    setApiMode("mock");
    const first = await autonomyApi.samples("follow_ups", {}, { limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.next_cursor).toBeTruthy();
    const second = await autonomyApi.samples("follow_ups", {}, { limit: 2, cursor: first.next_cursor });
    expect(second.items.map((s) => s.id)).not.toContain(first.items[0].id);
    const all = await autonomyApi.samples("follow_ups", {}, { limit: 50 });
    expect(all.items.map((s) => s.created_at)).toEqual([...all.items.map((s) => s.created_at)].sort().reverse());
    expect(all.next_cursor).toBeNull();
  });
});

describe("ac5_mock_mode", () => {
  it("serves the same schema types through the registered mock operations", async () => {
    setApiMode("mock");
    const a = await callOp("get_accuracy");
    expect(a.jobs.map((j) => j.job)).toContain("follow_ups");
    const page = await callOp("list_accuracy_samples", { path: { job: "follow_ups" }, query: { verdict: "match" } });
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.items.every((s) => s.match?.verdict === "match" && s.job === "follow_ups")).toBe(true);
    expect(page.items[0].output).toBeTruthy();
  });
});
