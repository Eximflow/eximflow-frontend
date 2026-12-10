import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, setApiMode } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { problemCode } from "@/lib/api/core/errors";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { ENTITY_HK, ENTITY_IN } from "@/lib/api/entities/fixtures";
import { scopeBody, scopeState, scopeTone, sortedPhases } from "../logic";
import "../mock";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });

beforeEach(() => {
  resetSetupMocks();
  setCurrentDemo("demo_owner");
  setApiMode("mock");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("e-invoicing on the real API (http mode)", () => {
  it("calls the list and the put with their method, path, body and If-Match", async () => {
    setApiMode("http");
    const calls: { path: string; method: string; headers: Headers; body?: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit = {}) => {
        calls.push({ path: new URL(url, "http://x").pathname.replace(/^\/api\/v1/, ""), method: init.method ?? "GET", headers: new Headers(init.headers), body: init.body ? JSON.parse(String(init.body)) : undefined });
        return json({ items: [] });
      }),
    );
    await callOp("list_entity_e_invoicing", { path: { entity_id: "e1" } });
    await callOp("put_entity_e_invoicing", { path: { entity_id: "e1", scheme_code: "IN-IRN" }, body: { in_scope: true, since: "2023-08-01", basis: "Turnover" }, ifMatch: 'W/"2"' });
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["GET /entities/e1/e-invoicing", "PUT /entities/e1/e-invoicing/IN-IRN"]);
    expect(calls[1].headers.get("If-Match")).toBe('W/"2"');
    expect(calls[1].body).toEqual({ in_scope: true, since: "2023-08-01", basis: "Turnover" });
  });
});

describe("e-invoicing mock adapter", () => {
  it("lists the schemes of an entity's country, none for a country without one", async () => {
    const india = await callOp("list_entity_e_invoicing", { path: { entity_id: ENTITY_IN } });
    expect(india.items.map((s) => s.scheme_code)).toEqual(["IN-IRN", "IN-EWB"]);
    expect(india.items[0]).toMatchObject({ in_scope: null, since: null, version: null });
    expect((await callOp("list_entity_e_invoicing", { path: { entity_id: ENTITY_HK } })).items).toEqual([]);
  });

  it("saves an answer (first write needs no If-Match, later ones do) and bumps the version", async () => {
    const first = await callOp("put_entity_e_invoicing", { path: { entity_id: ENTITY_IN, scheme_code: "IN-IRN" }, body: { in_scope: true, since: "2023-08-01", basis: "  Turnover  " } });
    expect(first).toMatchObject({ in_scope: true, since: "2023-08-01", basis: "Turnover", version: 1 });
    expect((await fails(callOp("put_entity_e_invoicing", { path: { entity_id: ENTITY_IN, scheme_code: "IN-IRN" }, body: { in_scope: false } }))).problem.status).toBe(428);
    expect((await fails(callOp("put_entity_e_invoicing", { path: { entity_id: ENTITY_IN, scheme_code: "IN-IRN" }, body: { in_scope: false }, ifMatch: 'W/"7"' }))).problem.status).toBe(412);
    const next = await callOp("put_entity_e_invoicing", { path: { entity_id: ENTITY_IN, scheme_code: "IN-IRN" }, body: { in_scope: false }, ifMatch: 'W/"1"' });
    expect(next).toMatchObject({ in_scope: false, since: null, version: 2 });
  });

  it("refuses in scope without a date (422 e_invoice_since_required)", async () => {
    const err = await fails(callOp("put_entity_e_invoicing", { path: { entity_id: ENTITY_IN, scheme_code: "IN-IRN" }, body: { in_scope: true } }));
    expect(err.problem.status).toBe(422);
    expect(problemCode(err.problem) ?? JSON.stringify(err.problem)).toContain("e_invoice_since_required");
  });

  it("refuses writes without settings:manage and unknown schemes (422 e_invoice_scheme_unknown)", async () => {
    expect((await fails(callOp("put_entity_e_invoicing", { path: { entity_id: ENTITY_IN, scheme_code: "NOPE" }, body: { in_scope: true } }))).problem.status).toBe(422);
    setCurrentDemo("demo_viewer");
    expect((await fails(callOp("put_entity_e_invoicing", { path: { entity_id: ENTITY_IN, scheme_code: "IN-IRN" }, body: { in_scope: true } }))).problem.status).toBe(403);
    expect((await callOp("list_entity_e_invoicing", { path: { entity_id: ENTITY_IN } })).items).toHaveLength(2);
  });
});

describe("e-invoicing logic", () => {
  it("maps in_scope to the three states and tones", () => {
    expect(scopeState({ in_scope: true })).toBe("in");
    expect(scopeState({ in_scope: false })).toBe("out");
    expect(scopeState({ in_scope: null })).toBe("unanswered");
    expect([scopeTone("in"), scopeTone("out"), scopeTone("unanswered")]).toEqual(["ok", "neutral", "warn"]);
  });
  it("sends the date only when in scope and trims the basis", () => {
    expect(scopeBody("in", "2023-08-01", " why ")).toEqual({ in_scope: true, since: "2023-08-01", basis: "why" });
    expect(scopeBody("out", "2023-08-01", "")).toEqual({ in_scope: false, since: null, basis: null });
  });
  it("orders phases by start day as text, never through Date", () => {
    expect(sortedPhases([{ starts: "2023-08-01", scope: "b", threshold: null, currency: null }, { starts: "2020-10-01", scope: "a", threshold: null, currency: null }]).map((p) => p.scope)).toEqual(["a", "b"]);
  });
});
