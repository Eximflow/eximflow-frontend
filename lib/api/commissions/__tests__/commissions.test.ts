/** Sales agents (#143, AGT-01): the six operations over http, and the mock's rules (ADR 0411). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, setApiMode } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { resetSalesMock, salesDb } from "@/lib/api/sales";
import { CUSTOMERS } from "@/lib/api/sales/fixtures/directory";
import { commissionsHttp, commissionsMock as m, candidatesOf, fieldForCode, termValue, validateAgreement, withFieldError } from "../index";
import { REP_PARTY_ID } from "../fixtures";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
function stubFetch(respond: (c: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const call: Call = { url, method: (init?.method ?? "GET").toUpperCase(), headers: Object.fromEntries(new Headers(init?.headers).entries()), body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      const r = respond(call);
      return r instanceof Response ? r : new Response(r === undefined ? null : JSON.stringify(r), { status: r === undefined ? 204 : 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}
const path = (c: Call) => new URL(c.url, "http://x").pathname.replace("/api/v1", "");

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected a failure");
}

const AGENT = REP_PARTY_ID;
const BODY = { agent_id: AGENT, name: "Test cover", basis: "fob_value" as const, rate_pct: "2", earned_on: "payment_received" as const, status: "active" as const, valid_from: "2026-01-01" };

afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("http: one generated operation each", () => {
  beforeEach(() => {
    setApiMode("http");
    setCurrentDemo("demo_owner");
  });

  it("calls the six operations with Idempotency-Key and If-Match where the contract wants them", async () => {
    const calls = stubFetch((c) => (c.method === "DELETE" ? undefined : c.url.includes("?") || c.url.endsWith("/commission-agreements") ? { items: [], next_cursor: null } : {}));
    await commissionsHttp.list({ agent_id: AGENT, status: ["active"], limit: 200 });
    await commissionsHttp.get("a1");
    await commissionsHttp.create(BODY, { idempotencyKey: "k-1" });
    await commissionsHttp.update("a1", { name: "x" }, 'W/"3"');
    await commissionsHttp.archive("a1", 'W/"3"');
    await commissionsHttp.setOrderAgent("so1", { agent_id: AGENT, commission_agreement_id: "a1" }, 'W/"5"');
    expect(calls.map((c) => `${c.method} ${path(c)}`)).toEqual([
      "GET /commission-agreements",
      "GET /commission-agreements/a1",
      "POST /commission-agreements",
      "PATCH /commission-agreements/a1",
      "DELETE /commission-agreements/a1",
      "PUT /orders/sales-orders/so1/agent",
    ]);
    expect(new URL(calls[0]!.url, "http://x").searchParams.get("agent_id")).toBe(AGENT);
    expect(calls[2]!.headers["idempotency-key"]).toBe("k-1");
    expect(calls[3]!.headers["if-match"]).toBe('W/"3"');
    expect(calls[4]!.headers["if-match"]).toBe('W/"3"');
    expect(calls[5]!.headers["if-match"]).toBe('W/"5"');
    expect(calls[5]!.body).toEqual({ agent_id: AGENT, commission_agreement_id: "a1" });
  });

  it("reads the ambiguous-agreement candidates out of the 409", async () => {
    stubFetch(() => new Response(JSON.stringify({ title: "Conflict", status: 409, detail: "More than one.", details: { code: "agreement_ambiguous", candidates: [{ id: "a1", name: "GCC", valid_from: "2026-01-01", valid_to: null }] } }), { status: 409, headers: { "content-type": "application/problem+json" } }));
    const err = await fails(commissionsHttp.setOrderAgent("so1", { agent_id: AGENT }, 'W/"1"'));
    expect(err.code).toBe("agreement_ambiguous");
    expect(candidatesOf(err.problem.details)).toEqual([{ id: "a1", name: "GCC", valid_from: "2026-01-01", valid_to: null }]);
  });
});

describe("form rules and server codes", () => {
  it("checks the basis fields before sending", () => {
    const ok = { name: "A", basis: "fob_value" as const, rate_pct: "2.5", amount: "", currency: "", valid_from: "2026-01-01", valid_to: "", scope_countries: ["AE"] };
    expect(validateAgreement(ok)).toEqual([]);
    expect(validateAgreement({ ...ok, rate_pct: "101" })).toEqual([{ field: "rate_pct", code: "rate_range" }]);
    expect(validateAgreement({ ...ok, basis: "fixed_per_order", rate_pct: "" })).toEqual([
      { field: "amount", code: "amount_required" },
      { field: "currency", code: "currency_required" },
    ]);
    expect(validateAgreement({ ...ok, valid_to: "2025-12-31", scope_countries: ["UAE"] }).map((i) => i.code)).toEqual(["dates_order", "country_invalid"]);
  });

  it("puts code-only 422s on the field they belong to", () => {
    expect(fieldForCode("basis_fields_invalid", "fob_value")).toBe("rate_pct");
    expect(fieldForCode("basis_fields_invalid", "fixed_per_unit")).toBe("amount");
    expect(fieldForCode("party_role_mismatch", "")).toBe("agent_id");
    expect(fieldForCode("something_else", "")).toBeNull();
  });
});

describe("terms as the server sends them", () => {
  it("shows four-decimal strings the way people write them", () => {
    expect(termValue({ basis: "fob_value", rate_pct: "2.5000", amount: null, currency: null })).toBe("2.5");
    expect(termValue({ basis: "invoice_value", rate_pct: "3.0000", amount: null, currency: null })).toBe("3");
    expect(termValue({ basis: "fixed_per_order", rate_pct: null, amount: "150.0000", currency: "USD" })).toBe("$150.00");
    expect(termValue({ basis: "fixed_per_order", rate_pct: null, amount: "12000.0000", currency: "JPY" })).toMatch(/12,000$/);
    expect(termValue({ basis: "fixed_per_unit", rate_pct: null, amount: "0.0150", currency: "USD" })).toBe("$0.015");
    expect(termValue({ basis: "fixed_per_unit", rate_pct: null, amount: "0.5000", currency: "USD" })).toBe("$0.50");
    expect(termValue({ basis: "fob_value", rate_pct: null, amount: null, currency: null })).toBeNull();
  });
});

describe("mock adapter", () => {
  beforeEach(() => {
    setApiMode("mock");
    setCurrentDemo("demo_owner");
    resetSetupMocks();
    resetSalesMock();
  });

  it("lists the agent's agreements, newest first, and reads one", async () => {
    const page = await m.list({ agent_id: AGENT, limit: 200 });
    expect(page.items.map((a) => a.name)).toEqual(["Gulf pilot", "GCC cover", "Dubai key account", "Per-order retainer"]);
    expect((await m.get(page.items[2]!.id)).name).toBe("Dubai key account");
    expect((await m.list({ agent_id: AGENT, status: ["ended"] })).items.map((a) => a.name)).toEqual(["Gulf pilot"]);
  });

  it("hides rates and amounts from a role without cost visibility, and refuses its writes", async () => {
    setCurrentDemo("demo_viewer");
    const a = (await m.list({ agent_id: AGENT })).items[0]!;
    expect(a).toMatchObject({ costs_visible: false, rate_pct: null, amount: null });
    expect((await fails(m.create(BODY))).status).toBe(403);
  });

  it("answers a basis that doesn't fit its fields with a code and no field path, like the server", async () => {
    const e = await fails(m.create({ ...BODY, rate_pct: undefined, amount: "10", currency: "USD" }));
    expect(e).toMatchObject({ status: 422, code: "basis_fields_invalid" });
    expect(e.fieldErrors).toEqual({});
    expect(((await withFieldError(e, "fob_value")) as ApiError).fieldErrors.rate_pct).toMatch(/rate/i);
    expect((await fails(m.create({ ...BODY, agent_id: CUSTOMERS[0]!.id }))).code).toMatch(/agent_not_found|party_role_mismatch/);
  });

  it("checks money precision per order, and that scope buyers are customers", async () => {
    expect((await fails(m.create({ ...BODY, basis: "fixed_per_order", rate_pct: undefined, amount: "10.505", currency: "USD" }))).code).toBe("amount_precision");
    await m.create({ ...BODY, basis: "fixed_per_unit", rate_pct: undefined, amount: "0.0150", currency: "USD" });
    expect((await fails(m.create({ ...BODY, scope_buyer_ids: [AGENT] }))).code).toBe("scope_buyer_invalid");
    expect((await m.create({ ...BODY, scope_buyer_ids: [CUSTOMERS[1]!.id] })).scope_buyer_ids).toEqual([CUSTOMERS[1]!.id]);
  });

  it("creates, updates with If-Match and archives; a stale version is a 412", async () => {
    const a = await m.create(BODY);
    expect(a).toMatchObject({ version: 1, rate_pct: "2.0000", agent_name: "Gulf Trade Representatives Synthetic", costs_visible: true });
    const b = await m.update(a.id, { basis: "fixed_per_order", amount: "120", currency: "usd" }, 'W/"1"');
    expect(b).toMatchObject({ version: 2, rate_pct: null, amount: "120.0000", currency: "USD" });
    expect((await fails(m.update(a.id, { name: "n" }, 'W/"1"'))).status).toBe(412);
    await m.archive(a.id, 'W/"2"');
    expect((await m.list({ agent_id: AGENT })).items.some((x) => x.id === a.id)).toBe(false);
  });

  it("refuses to archive an agreement an open order uses (409 agreement_in_use)", async () => {
    const so = salesDb().salesOrders.list({ filter: (o) => o.customer_id === CUSTOMERS[1]!.id && o.status === "confirmed" })[0]!;
    const gcc = (await m.list({ agent_id: AGENT })).items.find((a) => a.name === "GCC cover")!;
    await m.setOrderAgent(so.id, { agent_id: AGENT, commission_agreement_id: gcc.id }, `W/"${so.version}"`);
    const e = await fails(m.archive(gcc.id, 'W/"1"'));
    expect(e).toMatchObject({ status: 409, code: "agreement_in_use" });
    expect(e.problem.details?.sales_orders).toEqual([so.ref]);
  });

  it("sets the agent: one match applies, several are ambiguous, none warns, removing clears", async () => {
    const orders = salesDb().salesOrders.list();
    const ae = orders.find((o) => o.customer_id === CUSTOMERS[1]!.id && o.status === "confirmed")!;
    const us = orders.find((o) => o.customer_id === CUSTOMERS[5]!.id && o.status === "confirmed")!;
    const amb = await fails(m.setOrderAgent(ae.id, { agent_id: AGENT }, `W/"${ae.version}"`));
    expect(amb).toMatchObject({ status: 409, code: "agreement_ambiguous" });
    expect(candidatesOf(amb.problem.details).map((c) => c.name).sort()).toEqual(["Dubai key account", "GCC cover"]);
    const pickId = candidatesOf(amb.problem.details).find((c) => c.name === "GCC cover")!.id;
    const set = await m.setOrderAgent(ae.id, { agent_id: AGENT, commission_agreement_id: pickId }, `W/"${ae.version}"`);
    expect(set).toMatchObject({ agent_id: AGENT, commission_agreement_id: pickId, version: ae.version + 1, warnings: [] });
    const none = await m.setOrderAgent(us.id, { agent_id: AGENT }, `W/"${us.version}"`);
    expect(none.commission_agreement_id).toBeNull();
    expect(none.warnings?.[0]?.code).toBe("no_agreement");
    expect((await fails(m.setOrderAgent(us.id, { agent_id: AGENT }, `W/"${us.version}"`))).status).toBe(412);
    const cleared = await m.setOrderAgent(us.id, { agent_id: null }, `W/"${none.version}"`);
    expect(cleared).toMatchObject({ agent_id: null, commission_agreement_id: null });
    expect((await fails(m.setOrderAgent(ae.id, { agent_id: AGENT, commission_agreement_id: "00000000-0000-4000-8000-0000000000ff" }, `W/"${set.version}"`))).code).toBe("agreement_not_found");
  });
});
