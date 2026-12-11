import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, setApiMode } from "@/lib/api/core";
import { etagFor } from "@/lib/api/core/etag";
import { apiErrorFrom, type ApiError } from "@/lib/api/core/errors";
import { setTokenSource } from "@/lib/auth/token";
import { bodyFromDraft, bomClientIssues, bomDraftEquals, bomErrorsByLine, draftFromBom, emptyDraftLine, httpProductsApi, mockProductsApi as api, resetProductsMock, setMockPermissions, withScrap, type BomDraft } from "../index";
import { pid } from "../fixtures";

async function err(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected an error");
}

const line = (n: number, quantity = "1", unit = "C62", scrap = "0") => ({ component_product_id: pid(n), quantity, unit, scrap_pct: scrap, note: null });

describe("bom helpers", () => {
  it("bom_draft_equals: same lines (any trailing zeros) are equal; any real change is not", async () => {
    const bom = (await api.bom(pid(8)))!;
    const draft = draftFromBom(bom);
    expect(bomDraftEquals(draft, bom)).toBe(true);
    const zeros = { ...draft, lines: draft.lines.map((l) => ({ ...l, quantity: String(Number(l.quantity)), scrap_pct: String(Number(l.scrap_pct)) })) };
    expect(bomDraftEquals(zeros, bom)).toBe(true);
    expect(bomDraftEquals({ ...draft, note: "New note" }, bom)).toBe(false);
    expect(bomDraftEquals({ ...draft, lines: draft.lines.slice(1) }, bom)).toBe(false);
    expect(bomDraftEquals({ ...draft, lines: draft.lines.map((l, i) => (i ? l : { ...l, quantity: "0.51" })) }, bom)).toBe(false);
    expect(bomDraftEquals({ note: "", lines: [] }, null)).toBe(true);
    expect(bomDraftEquals({ note: "", lines: [emptyDraftLine()] }, null)).toBe(false);
  });

  it("client_rules: component, quantity > 0 with at most 6 decimals, unit, scrap [0,100), no duplicates, not itself", () => {
    const l = (o: Partial<BomDraft["lines"][number]>) => ({ ...emptyDraftLine(), component_product_id: pid(7), quantity: "1", unit: "MTR", ...o });
    const run = (o: Partial<BomDraft["lines"][number]>) => Object.values(bomClientIssues({ note: "", lines: [l(o)] }, pid(8)))[0];
    expect(run({})).toBeUndefined();
    expect(run({ component_product_id: "" })).toBe("bom_component_required");
    expect(run({ component_product_id: pid(8) })).toBe("bom_self_component");
    expect(run({ quantity: "" })).toBe("bom_quantity_invalid");
    expect(run({ quantity: "0" })).toBe("bom_quantity_invalid");
    expect(run({ quantity: "-1" })).toBe("bom_quantity_invalid");
    expect(run({ quantity: "0.0000001" })).toBe("bom_quantity_places");
    expect(run({ quantity: "0.000001" })).toBeUndefined();
    expect(run({ unit: "" })).toBe("bom_unit_required");
    expect(run({ scrap_pct: "100" })).toBe("bom_scrap_invalid");
    expect(run({ scrap_pct: "99.99" })).toBeUndefined();
    expect(run({ scrap_pct: "-1" })).toBe("bom_scrap_invalid");
    const a = l({});
    const b = l({});
    expect(bomClientIssues({ note: "", lines: [a, b] }, pid(8))).toEqual({ [b.key]: "bom_duplicate_component" });
  });

  it("body keeps decimal strings exactly, empty scrap is 0, empty note is null", () => {
    const body = bodyFromDraft({ note: " ", lines: [{ ...emptyDraftLine(), component_product_id: pid(7), quantity: "0.0025", unit: "MTR", scrap_pct: "" }] });
    expect(body).toEqual({ note: null, lines: [{ component_product_id: pid(7), quantity: "0.0025", unit: "MTR", scrap_pct: "0", note: null }] });
  });

  it("withScrap is exact decimal arithmetic", () => {
    expect(withScrap("0.250000", "5.00")).toBe("0.2625");
    expect(withScrap("2.000000", "0.00")).toBe("2");
    expect(withScrap("0.1", "3")).toBe("0.103");
  });

  it("errors_by_line: the line a 422 names, loop path as A → B → C, units on a mismatch", () => {
    const e = (details: Record<string, unknown>) => apiErrorFrom({ title: "Unprocessable", status: 422, detail: "x", details });
    expect(bomErrorsByLine(e({ code: "bom_cycle", line_no: 1, path: ["TOTE", "STRAP", "LINER"] }))).toEqual({ byLine: { 1: { code: "bom_cycle", params: { code: "bom_cycle", line_no: 1, path: "TOTE → STRAP → LINER" } } }, general: null });
    const unit = bomErrorsByLine(e({ code: "bom_unit_incompatible", line_no: 3, unit: "KGM", component_unit: "C62" }));
    expect(unit.byLine[3]).toMatchObject({ code: "bom_unit_incompatible", params: { unit: "KGM", component_unit: "C62" } });
    for (const code of ["bom_self_component", "bom_duplicate_component", "bom_component_not_found", "bom_component_archived"]) expect(bomErrorsByLine(e({ code, line_no: 2 })).byLine[2].code).toBe(code);
    expect(bomErrorsByLine(e({ code: "bom_cycle" })).general?.code).toBe("bom_cycle");
    expect(bomErrorsByLine(e({ code: "other", line_no: 1 }))).toEqual({ byLine: {}, general: null });
    expect(bomErrorsByLine(new Error("x"))).toEqual({ byLine: {}, general: null });
  });
});

describe("bom: mock adapter", () => {
  beforeEach(() => {
    resetProductsMock();
    setMockPermissions(null);
  });
  afterEach(() => setMockPermissions(null));

  it("mock_same_shape_and_rules: read, revisions, first save without If-Match, next revision with it", async () => {
    const towel = (await api.bom(pid(8)))!;
    expect(towel).toMatchObject({ revision: 2, status: "active", product_id: pid(8) });
    expect(towel.lines.map((l) => [l.component_sku, l.quantity, l.scrap_pct, l.component_archived])).toEqual([
      ["TEX-CPW-58", "0.500000", "5.00", false],
      ["TEX-CPW-44", "0.100000", "0.00", true],
    ]);
    expect((await api.bomRevisions(pid(8))).items.map((b) => [b.revision, b.status])).toEqual([[2, "active"], [1, "superseded"]]);
    expect(await api.bom(pid(1))).toBeNull();

    const first = await api.saveBom(pid(1), { note: "x", lines: [{ component_product_id: pid(2), quantity: "0.0025", unit: "KGM", scrap_pct: "0" }] }, null);
    expect(first).toMatchObject({ revision: 1, status: "active" });
    expect(first.lines[0]).toMatchObject({ quantity: "0.002500", scrap_pct: "0.00", line_no: 1, component_sku: "CHM-AA-GL" });
    expect((await err(api.saveBom(pid(1), { lines: [line(3, "1", "KGM")] }, null))).status).toBe(428);
    expect((await err(api.saveBom(pid(1), { lines: [line(3, "1", "KGM")] }, 7))).status).toBe(412);
    const second = await api.saveBom(pid(1), { lines: [line(3, "1", "KGM")] }, 1);
    expect(second.revision).toBe(2);
    expect((await api.bomRevisions(pid(1))).items.map((b) => b.status)).toEqual(["active", "superseded"]);
  });

  it("mock_same_shape_and_rules: 422s name the line", async () => {
    const put = (lines: ReturnType<typeof line>[]) => err(api.saveBom(pid(1), { lines }, null));
    const code = (e: ApiError) => [e.status, e.code, (e.problem.details as { line_no?: number }).line_no];
    expect(code(await put([line(1)]))).toEqual([422, "bom_self_component", 1]);
    expect(code(await put([line(2, "1", "KGM"), line(2, "1", "KGM")]))).toEqual([422, "bom_duplicate_component", 2]);
    expect(code(await put([line(2, "1", "KGM"), line(16, "1", "MTR")]))).toEqual([422, "bom_component_archived", 2]);
    expect(code(await put([{ ...line(2), component_product_id: "00000000-0000-0000-0000-000000000000" }]))).toEqual([422, "bom_component_not_found", 1]);
    const unit = await put([line(2, "1", "MTR")]);
    expect(code(unit)).toEqual([422, "bom_unit_incompatible", 1]);
    expect(unit.problem.details).toMatchObject({ unit: "MTR", component_unit: "KGM" });
    // The pump's flange is a component of the pump: making the pump a component of the flange is a loop.
    const loop = await err(api.saveBom(pid(11), { lines: [line(10)] }, null));
    expect(code(loop)).toEqual([422, "bom_cycle", 1]);
    expect((loop.problem.details as { path: string[] }).path).toEqual(["ENG-CP-50", "ENG-FLG-WN4"]);
  });

  it("mock_same_shape_and_rules: 412 for a revision with no active BOM, scrap over 2 decimals, the backend's rule order", async () => {
    expect((await err(api.saveBom(pid(1), { lines: [line(2, "1", "KGM")] }, 3))).status).toBe(412);
    const scrap = await err(api.saveBom(pid(1), { lines: [line(2, "1", "KGM", "1.234")] }, null));
    expect(scrap.status).toBe(422);
    expect(scrap.fieldErrors).toHaveProperty("lines.0.scrap_pct");
    // duplicates are found before "itself": the pump twice is a duplicate on line 2, not a self-component on line 1
    const dup = await err(api.saveBom(pid(10), { lines: [line(11), line(11), line(10)] }, 1));
    expect([dup.code, (dup.problem.details as { line_no: number }).line_no]).toEqual(["bom_duplicate_component", 2]);
    // loops come last: an unknown component on line 2 wins over a loop on line 1
    const order = await err(api.saveBom(pid(11), { lines: [line(10), { ...line(2), component_product_id: "00000000-0000-0000-0000-000000000000" }] }, null));
    expect(order.code).toBe("bom_component_not_found");
  });

  it("scrap with more than 2 decimals is a client issue", () => {
    expect(Object.values(bomClientIssues({ note: "", lines: [{ ...emptyDraftLine(), component_product_id: pid(7), quantity: "1", unit: "MTR", scrap_pct: "1.234" }] }, pid(8)))[0]).toBe("bom_scrap_places");
  });

  it("retire needs If-Match, keeps the revision in the history, and the product has no BOM after", async () => {
    expect((await err(api.retireBom(pid(10), 9))).status).toBe(412);
    await api.retireBom(pid(10), 1);
    expect(await api.bom(pid(10))).toBeNull();
    expect((await api.bomRevisions(pid(10))).items.map((b) => [b.revision, b.status])).toEqual([[1, "retired"]]);
    expect((await err(api.retireBom(pid(10), 1))).code).toBe("bom_not_found");
    const next = await api.saveBom(pid(10), { lines: [line(11)] }, null);
    expect(next.revision).toBe(2);
  });

  it("permissions and archived products", async () => {
    setMockPermissions(["master:read"]);
    expect((await err(api.saveBom(pid(1), { lines: [line(2, "1", "KGM")] }, null))).status).toBe(403);
    setMockPermissions(null);
    await api.archive(pid(17), (await api.get(pid(17))).version);
    expect((await err(api.saveBom(pid(17), { lines: [line(2, "1", "KGM")] }, null))).code).toBe("product_archived");
  });

  it("the mock operations answer like the API (404 bom_not_found, revisions)", async () => {
    const miss = await err(callOp("get_bom", { path: { product_id: pid(1) } }) as Promise<unknown>);
    expect([miss.status, miss.code]).toEqual([404, "bom_not_found"]);
    expect((await callOp("get_bom", { path: { product_id: pid(8) } })).revision).toBe(2);
    expect((await callOp("list_bom_revisions", { path: { product_id: pid(8) } })).items).toHaveLength(2);
    const saved = await callOp("put_bom", { path: { product_id: pid(8) }, ifMatch: etagFor(2), body: { lines: [line(7, "1", "MTR")] } });
    expect(saved.revision).toBe(3);
  });
});

describe("bom: http adapter on the real paths", () => {
  const calls: { url: string; method: string; body: unknown; headers: Headers }[] = [];
  let release: () => void;
  let notFound = false;
  beforeEach(() => {
    calls.length = 0;
    notFound = false;
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) });
        if (init.method === "DELETE") return new Response(null, { status: 204 });
        if (notFound) return new Response(JSON.stringify({ title: "Not found", status: 404, details: { code: notFound === true ? "bom_not_found" : "x" } }), { status: 404, headers: { "Content-Type": "application/problem+json" } });
        return new Response(JSON.stringify({ revision: 2, items: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
  });
  afterEach(() => {
    setApiMode(null);
    release();
    vi.unstubAllGlobals();
  });
  const BASE = "http://localhost:3000/api/v1";
  const last = () => calls[calls.length - 1];

  it("http_calls_operations: the four paths, If-Match from the active revision, none on the first save", async () => {
    await httpProductsApi.bom("p1");
    expect(last()).toMatchObject({ method: "GET", url: `${BASE}/products/p1/bom` });
    await httpProductsApi.saveBom("p1", { lines: [] }, 2);
    expect(last()).toMatchObject({ method: "PUT", url: `${BASE}/products/p1/bom` });
    expect(last().headers.get("If-Match")).toBe(etagFor(2));
    await httpProductsApi.saveBom("p1", { lines: [] }, null);
    expect(last().headers.get("If-Match")).toBeNull();
    await httpProductsApi.retireBom("p1", 3);
    expect(last()).toMatchObject({ method: "DELETE", url: `${BASE}/products/p1/bom` });
    expect(last().headers.get("If-Match")).toBe(etagFor(3));
    await httpProductsApi.bomRevisions("p1");
    expect(last()).toMatchObject({ method: "GET", url: `${BASE}/products/p1/bom/revisions` });
  });

  it("404 bom_not_found is no BOM (null); another 404 stays an error", async () => {
    notFound = true;
    expect(await httpProductsApi.bom("p1")).toBeNull();
    notFound = "other" as unknown as boolean;
    await expect(httpProductsApi.bom("p1")).rejects.toMatchObject({ status: 404 });
  });
});
