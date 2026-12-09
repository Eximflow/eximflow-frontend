import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, setApiMode } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { etagOf } from "@/lib/api/core/etag";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { memberMembershipId, resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { isZeroAmount, scopeCodes, validateEntityForm } from "../logic";
import { ENTITY_HK, ENTITY_IN, ENTITY_OLD } from "../fixtures";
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

describe("entities on the real API (http mode)", () => {
  it("calls all eleven operations with their method, path, query and If-Match", async () => {
    setApiMode("http");
    const calls: { path: string; method: string; search: string; headers: Headers; body?: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const u = new URL(url, "http://x");
        calls.push({ path: u.pathname.replace(/^\/api\/v1/, ""), method: init.method ?? "GET", search: u.search, headers: new Headers(init.headers), body: init.body ? JSON.parse(String(init.body)) : undefined });
        return init.method === "DELETE" ? new Response(null, { status: 204 }) : json({ items: [], next_cursor: null });
      }),
    );
    await callOp("list_entities", { query: { include_archived: true, limit: 50 } });
    await callOp("get_entity", { path: { entity_id: "e1" } });
    await callOp("create_entity", { body: { code: "X", legal_name: "X Ltd", country: "HK", base_currency: "HKD", fiscal_year_start_month: 1, timezone: "Asia/Hong_Kong" } });
    await callOp("update_entity", { path: { entity_id: "e1" }, body: { is_default: true }, ifMatch: 'W/"3"' });
    await callOp("delete_entity", { path: { entity_id: "e1" } });
    await callOp("get_group_summary");
    await callOp("list_intercompany_links", { query: { entity_id: "e1", limit: 25 } });
    await callOp("list_entity_numbering_series", { path: { entity_id: "e1" } });
    await callOp("put_entity_numbering_series", { path: { entity_id: "e1", key: "invoice" }, body: { template: "X-{seq:4}", reset: "never" }, ifMatch: 'W/"2"' });
    await callOp("get_member_entities", { path: { member_id: "m1" } });
    await callOp("put_member_entities", { path: { member_id: "m1" }, body: { entity_ids: ["e1"] } });
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "GET /entities",
      "GET /entities/e1",
      "POST /entities",
      "PATCH /entities/e1",
      "DELETE /entities/e1",
      "GET /entities/group-summary",
      "GET /entities/intercompany-links",
      "GET /entities/e1/numbering-series",
      "PUT /entities/e1/numbering-series/invoice",
      "GET /workspace/members/m1/entities",
      "PUT /workspace/members/m1/entities",
    ]);
    expect(calls[0].search).toContain("include_archived=true");
    expect(calls[6].search).toContain("entity_id=e1");
    expect(calls[2].headers.get("Idempotency-Key")).toBeTruthy();
    expect(calls[3].headers.get("If-Match")).toBe('W/"3"');
    expect(calls[8].headers.get("If-Match")).toBe('W/"2"');
    expect(calls[10].body).toEqual({ entity_ids: ["e1"] });
  });
});

describe("entities mock adapter", () => {
  it("lists the default entity first and hides archived ones unless asked", async () => {
    const page = await callOp("list_entities", {});
    expect(page.items.map((e) => e.code)).toEqual(["SYN-IN", "SYN-HK"]);
    expect(page.items[0].is_default).toBe(true);
    const all = await callOp("list_entities", { query: { include_archived: true } });
    expect(all.items.map((e) => e.code)).toContain("SYN-OLD");
  });

  it("shows registrations and counts on the detail", async () => {
    const d = await callOp("get_entity", { path: { entity_id: ENTITY_IN } });
    expect(d.registrations?.map((r) => r.type_code)).toEqual(["IEC", "GSTIN"]);
    expect(d).toMatchObject({ bank_account_count: 2, location_count: 3 });
  });

  it("needs If-Match to update, refuses a stale one with 412, and moves the default", async () => {
    const hk = await callOp("get_entity", { path: { entity_id: ENTITY_HK } });
    expect((await fails(callOp("update_entity", { path: { entity_id: ENTITY_HK }, body: { trade_name: "HK" } }))).status).toBe(428);
    const saved = await callOp("update_entity", { path: { entity_id: ENTITY_HK }, body: { is_default: true }, ifMatch: etagOf(hk) });
    expect(saved).toMatchObject({ is_default: true, version: 2 });
    expect((await fails(callOp("update_entity", { path: { entity_id: ENTITY_HK }, body: { trade_name: "HK" }, ifMatch: etagOf(hk) }))).status).toBe(412);
    const page = await callOp("list_entities", {});
    expect(page.items.map((e) => [e.code, e.is_default])).toEqual([["SYN-HK", true], ["SYN-IN", false]]);
  });

  it("validates per field and keeps codes unique", async () => {
    const base = { code: "SYN-AE", legal_name: "Synthetic Gulf FZE", country: "ae", base_currency: "aed", fiscal_year_start_month: 1, timezone: "Asia/Dubai" };
    const bad = await fails(callOp("create_entity", { body: { ...base, legal_name: " " } }));
    expect(bad.fieldErrors).toHaveProperty("legal_name");
    expect((await fails(callOp("create_entity", { body: { ...base, code: "syn-in" } }))).fieldErrors).toHaveProperty("code");
    const ok = await callOp("create_entity", { body: base });
    expect(ok).toMatchObject({ country: "AE", base_currency: "AED", is_default: false, version: 1 });
  });

  it("refuses to delete an entity that has records (409) and removes an empty one", async () => {
    const err = await fails(callOp("delete_entity", { path: { entity_id: ENTITY_HK } }));
    expect(err.status).toBe(409);
    expect(err.message).toMatch(/has records/);
    const created = await callOp("create_entity", { body: { code: "TMP", legal_name: "Temp Ltd", country: "SG", base_currency: "SGD", fiscal_year_start_month: 1, timezone: "Asia/Singapore" } });
    await callOp("delete_entity", { path: { entity_id: created.id } });
    expect((await callOp("list_entities", {})).items.map((e) => e.code)).not.toContain("TMP");
    expect((await fails(callOp("delete_entity", { path: { entity_id: ENTITY_IN } }))).status).toBe(409);
  });

  it("gates writes and reads by permission", async () => {
    setMockActor({ role: "sales" });
    expect((await fails(callOp("create_entity", { body: { code: "Z", legal_name: "Z", country: "SG", base_currency: "SGD", fiscal_year_start_month: 1, timezone: "Asia/Singapore" } }))).status).toBe(403);
    expect((await fails(callOp("get_group_summary"))).status).toBe(403);
    expect((await callOp("list_entities", {})).items.length).toBe(2);
  });

  it("keeps numbering per entity, with If-Match on a changed series", async () => {
    const hk = await callOp("list_entity_numbering_series", { path: { entity_id: ENTITY_HK } });
    expect(hk.map((s) => s.key)).toEqual(["invoice", "sales_order"]);
    const inv = hk[0];
    const saved = await callOp("put_entity_numbering_series", { path: { entity_id: ENTITY_HK, key: "invoice" }, body: { template: "HKX-{seq:4}", reset: "never" }, ifMatch: etagOf(inv) });
    expect(saved).toMatchObject({ template: "HKX-{seq:4}", version: 2 });
    expect((await fails(callOp("put_entity_numbering_series", { path: { entity_id: ENTITY_HK, key: "invoice" }, body: { template: "HKY-{seq:4}", reset: "never" }, ifMatch: etagOf(inv) }))).status).toBe(412);
    expect((await fails(callOp("put_entity_numbering_series", { path: { entity_id: ENTITY_HK, key: "invoice" }, body: { template: "NO-SEQUENCE", reset: "never" }, ifMatch: etagOf(saved) }))).fieldErrors).toHaveProperty("template");
    const inr = await callOp("list_entity_numbering_series", { path: { entity_id: ENTITY_IN } });
    expect(inr.find((s) => s.key === "invoice")?.template).toBe("SYN/{fy}/{seq:4}");
  });

  it("serves the group summary and filters inter-company links by entity", async () => {
    const g = await callOp("get_group_summary");
    expect(g.entities.map((e) => e.code)).toEqual(["SYN-IN", "SYN-HK"]);
    expect(g.consolidated.map((c) => c.measure)).toContain("open_sales_orders");
    const all = await callOp("list_intercompany_links", {});
    expect(all.items).toHaveLength(3);
    const some = await callOp("list_intercompany_links", { query: { entity_id: ENTITY_OLD } });
    expect(some.items).toHaveLength(0);
    const paged = await callOp("list_intercompany_links", { query: { limit: 2 } });
    expect(paged.items).toHaveLength(2);
    expect(paged.next_cursor).toBeTruthy();
  });

  it("limits a member to chosen entities; null or empty means all; owners are never limited", async () => {
    const kiran = memberMembershipId(5);
    expect(await callOp("get_member_entities", { path: { member_id: kiran } })).toMatchObject({ entity_ids: [ENTITY_HK], home_entity_id: ENTITY_HK, restricted: true });
    expect(await callOp("put_member_entities", { path: { member_id: kiran }, body: { entity_ids: null } })).toMatchObject({ entity_ids: [], restricted: false });
    expect(await callOp("put_member_entities", { path: { member_id: kiran }, body: { entity_ids: [ENTITY_IN, ENTITY_HK] } })).toMatchObject({ home_entity_id: ENTITY_IN, restricted: true });
    expect((await fails(callOp("put_member_entities", { path: { member_id: kiran }, body: { entity_ids: ["nope"] } }))).fieldErrors).toHaveProperty("entity_ids");
    const owner = memberMembershipId(1);
    expect((await fails(callOp("put_member_entities", { path: { member_id: owner }, body: { entity_ids: [ENTITY_HK] } }))).status).toBe(422);
    setMockActor({ role: "sales" });
    expect((await fails(callOp("put_member_entities", { path: { member_id: kiran }, body: { entity_ids: [] } }))).status).toBe(403);
  });
});

describe("entity helpers", () => {
  it("checks the form like the backend and reads amounts and scopes", () => {
    expect(Object.keys(validateEntityForm({}))).toEqual(["code", "legal_name", "country", "base_currency", "fiscal_year_start_month", "timezone"]);
    expect(validateEntityForm({ code: "SYN-HK", legal_name: "X", country: "HK", base_currency: "HKD", fiscal_year_start_month: "1", timezone: "Asia/Hong_Kong" })).toEqual({});
    expect(isZeroAmount("0.00")).toBe(true);
    expect(isZeroAmount("310000.00")).toBe(false);
    expect(scopeCodes({ restricted: false, entity_ids: [] }, [])).toBeNull();
    expect(scopeCodes({ restricted: true, entity_ids: ["a"] }, [{ id: "a", code: "SYN-HK" }])).toEqual(["SYN-HK"]);
  });
});
