import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, setApiMode } from "@/lib/api/core";
import type { ApiError } from "@/lib/api/core/errors";
import { etagFor } from "@/lib/api/core/etag";
import { setTokenSource } from "@/lib/auth/token";
import { answersOf, httpHsReviewApi, isFullIndianCode, mockHsReviewApi as api, mockProductsApi, openRun, resetProductsMock, setMockHsReview, setMockPermissions, type HsAnswer, type HsRun } from "../index";
import { pid } from "../fixtures";

const SHRIMP = pid(18);
async function err(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected an error");
}
const ask = (answers: HsAnswer[] = [], productId = SHRIMP) => api.run(productId, { country: "IN", answers });
const species = (value: string | null): HsAnswer => ({ fact: "species", value });
const codes = (r: HsRun) => r.options.map((o) => o.line.code);

describe("hs review: helpers", () => {
  it("a full Indian code has 8 digits; a prefix or a longer code has not", () => {
    expect(["03061720", "0306.17.20"].map(isFullIndianCode)).toEqual([true, true]);
    expect(["", "0306", "030617", "0306172000", "0306172X"].map(isFullIndianCode)).toEqual([false, false, false, false, false]);
  });

  it("answersOf keeps every earlier answer, null included, and replaces the same fact", () => {
    const facts = [
      { id: "f1", fact: "name", value: "Shrimp", source: "product" as const },
      { id: "f2", fact: "species", value: null, source: "answer" as const },
      { id: "f3", fact: "process", value: "Dried", source: "answer" as const },
    ];
    const run = { facts } as unknown as HsRun;
    expect(answersOf(run)).toEqual([species(null), { fact: "process", value: "Dried" }]);
    expect(answersOf(run, species("Flower"))).toEqual([{ fact: "process", value: "Dried" }, species("Flower")]);
    expect(answersOf(null)).toEqual([]);
  });
});

describe("hs review: mock adapter", () => {
  beforeEach(() => {
    resetProductsMock();
    setMockPermissions(null);
  });

  it("an unstated species leads to a question, scampi to a second, and answers to the right lines", async () => {
    const first = await ask();
    expect(first).toMatchObject({ state: "question", question: { fact: "species" }, options: [] });
    expect(codes(await ask([species("Vannamei (whiteleg)")]))[0]).toBe("03061720");
    expect(codes(await ask([species("Indian white")]))[0]).toBe("03061730");
    expect(codes(await ask([species("Black tiger")]))[0]).toBe("03061740");
    expect(codes(await ask([species("Flower")]))[0]).toBe("03061750");
    expect(codes(await ask([species("Another species")]))).toEqual(["03061790"]);
    const scampi = await ask([species("Scampi (Macrobrachium)")]);
    expect(scampi.question?.fact).toBe("process");
    const [dried, frozen] = scampi.question!.choices;
    expect(codes(await ask([species("Scampi (Macrobrachium)"), { fact: "process", value: dried }]))[0]).toBe("03061711");
    expect(codes(await ask([species("Scampi (Macrobrachium)"), { fact: "process", value: frozen }]))[0]).toBe("03061719");
  });

  it("I don't know gives three uncertain options that say what is open", async () => {
    const run = await ask([species(null)]);
    expect(run.options).toHaveLength(3);
    for (const o of run.options) {
      expect(o.unresolved).toHaveLength(1);
      expect(o.confidence).toBeLessThan(0.9);
    }
    expect(run.facts.at(-1)).toMatchObject({ fact: "species", value: null, source: "answer" });
  });

  it("unresolved for other goods and for a date before the schedule", async () => {
    expect(await ask([], pid(4))).toMatchObject({ state: "unresolved", reason: "no_suitable_line" });
    expect(await api.run(SHRIMP, { country: "IN", on: "2020-01-01", answers: [] })).toMatchObject({ state: "unresolved", reason: "country_not_loaded" });
  });

  it("asking and rejecting save nothing; approving does, and the version is checked", async () => {
    const run = await ask([species("Flower")]);
    const decide = (body: object, version: number | null) => api.decide(SHRIMP, { country: "IN", outcome: "approved", run_id: run.id, on: run.classified_on, ...body }, version);
    await decide({ outcome: "rejected", reason: "Wrong shrimp" }, null);
    expect((await api.overview(SHRIMP, "IN"))!.classification).toBeNull();
    expect((await err(decide({ code: "03061720" }, null))).code).toBe("hs_code_not_offered");
    expect((await err(decide({ outcome: "corrected", code: "030617", reason: "x" }, null))).code).toBe("hs_code_not_full");
    expect((await err(decide({ outcome: "corrected", code: "03061799", reason: "x" }, null))).code).toBe("hs_code_not_in_force");
    const { classification } = await decide({ code: "03061750" }, null);
    expect(classification).toMatchObject({ version: 1, export_tariff: { formatted: "0306.17.50" } });
    expect((await err(decide({ code: "03061750" }, null))).status).toBe(428);
    expect((await err(decide({ code: "03061750" }, 7))).status).toBe(412);
    const overview = (await api.overview(SHRIMP, "IN"))!;
    expect(overview.decisions.map((d) => d.outcome)).toEqual(["approved", "rejected"]);
    expect(openRun(overview)).toBeNull();
  });

  it("a changed product makes the suggestion stale and the saved code need review", async () => {
    const run = await ask([species("Flower")]);
    const body = { country: "IN", outcome: "approved" as const, run_id: run.id, code: "03061750" };
    await api.decide(SHRIMP, body, null);
    const p = await mockProductsApi.get(SHRIMP);
    await mockProductsApi.update(SHRIMP, { description: "Cooked and peeled" }, p.version);
    expect((await err(api.decide(SHRIMP, body, 1))).code).toBe("hs_run_stale");
    expect((await api.overview(SHRIMP, "IN"))!.review_reasons).toEqual(["facts_changed"]);
  });

  it("off = null for the panel and 404 from the operations", async () => {
    setMockHsReview(false);
    expect(await api.overview(SHRIMP, "IN")).toBeNull();
    expect((await err(callOp("get_hs_classification", { path: { product_id: SHRIMP }, query: { country: "IN" } }))).status).toBe(404);
    expect((await err(ask())).status).toBe(404);
  });
});

describe("hs review: http adapter on the real paths", () => {
  const calls: { url: string; method: string; body: unknown; headers: Headers }[] = [];
  let release: () => void;
  let status = 200;
  beforeEach(() => {
    calls.length = 0;
    status = 200;
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) });
        return new Response(JSON.stringify(status === 200 ? {} : { title: "x", status }), { status, headers: { "Content-Type": status === 200 ? "application/json" : "application/problem+json" } });
      }),
    );
  });
  afterEach(() => {
    setApiMode(null);
    release();
    vi.unstubAllGlobals();
  });
  const BASE = "http://localhost:3000/api/v1/products/p1/hs-classification";

  it("overview: GET with the country; 404 reads as off, anything else is an error", async () => {
    await httpHsReviewApi.overview("p1", "IN");
    expect(calls[0]).toMatchObject({ method: "GET", url: `${BASE}?country=IN` });
    status = 404;
    expect(await httpHsReviewApi.overview("p1", "IN")).toBeNull();
    status = 403;
    expect((await err(httpHsReviewApi.overview("p1", "IN"))).status).toBe(403);
  });

  it("run: POST with the date and every answer, null for I don't know", async () => {
    const body = { country: "IN", on: "2026-12-22", answers: [species(null), { fact: "process", value: "Dried" }] };
    await httpHsReviewApi.run("p1", body);
    expect(calls[0]).toMatchObject({ method: "POST", url: `${BASE}/runs`, body });
  });

  it("decide: POST, If-Match only when a classification is saved", async () => {
    const body = { country: "IN", outcome: "approved" as const, run_id: "r1", on: "2026-12-22", code: "03061720" };
    await httpHsReviewApi.decide("p1", body, 3);
    expect(calls[0]).toMatchObject({ method: "POST", url: `${BASE}/decisions`, body });
    expect(calls[0].headers.get("If-Match")).toBe(etagFor(3));
    await httpHsReviewApi.decide("p1", body, null);
    expect(calls[1].headers.get("If-Match")).toBeNull();
  });
});
