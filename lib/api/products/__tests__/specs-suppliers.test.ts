import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, setApiMode } from "@/lib/api/core";
import { etagFor } from "@/lib/api/core/etag";
import { setTokenSource } from "@/lib/auth/token";
import type { ApiError } from "@/lib/api/core/errors";
import { activeSpecLines, groupByGrade, httpProductsApi, mockProductsApi as api, resetProductsMock, setMockPermissions, type SpecParameterIn } from "../index";
import { pid } from "../fixtures";
import { SUPPLIERS } from "../parties";

const P = (name: string, o: Partial<SpecParameterIn> = {}): SpecParameterIn => ({ name, kind: "numeric", min_inclusive: true, max_inclusive: true, required: true, ...o });

async function err(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected an error");
}

describe("specifications and suppliers: mock adapter", () => {
  beforeEach(() => {
    resetProductsMock();
    setMockPermissions(null);
  });
  afterEach(() => setMockPermissions(null));

  it("list_product_specs: revisions per grade, archived only on request, filters", async () => {
    const all = (await api.specs(pid(1))).items;
    expect(all.map((s) => [s.revision, s.status])).toEqual([
      [3, "draft"],
      [2, "active"],
      [1, "superseded"],
    ]);
    expect(all.find((s) => s.status === "active")).toMatchObject({ status_label: "Active", grade: "Standard" });
    expect((await api.specs(pid(2))).items.map((s) => s.revision)).toEqual([1]);
    expect((await api.specs(pid(2), { include_archived: true })).items.map((s) => s.revision)).toEqual([2, 1]);
    expect((await api.specs(pid(1), { status: "draft" })).items).toHaveLength(1);
    expect((await api.specs(pid(1), { grade: "Pharma" })).items).toHaveLength(0);
    expect(groupByGrade(all)).toHaveLength(1);
  });

  it("create_product_spec: a draft; based_on copies the parameters as the next revision", async () => {
    const active = (await api.specs(pid(1), { status: "active" })).items[0];
    const draft = await api.createSpec(pid(1), { based_on_spec_id: active.id });
    expect(draft).toMatchObject({ status: "draft", revision: 4, based_on_id: active.id, grade: "Standard" });
    expect(draft.parameters.map((p) => p.name)).toEqual(active.parameters.map((p) => p.name));
    expect(draft.parameters[0].id).not.toBe(active.parameters[0].id);
    const fresh = await api.createSpec(pid(1), { grade: "Pharma", title: "Pharma grade" });
    expect(fresh).toMatchObject({ revision: 1, grade: "Pharma", parameters: [] });
  });

  it("update_product_spec: edits a draft with If-Match, activates it and supersedes the one in force", async () => {
    const draft = (await api.specs(pid(1), { status: "draft" })).items[0];
    expect((await err(api.updateSpec(pid(1), draft.id, { title: "x" }, draft.version + 5))).status).toBe(412);
    const edited = await api.updateSpec(pid(1), draft.id, { parameters: [P("Water", { max_value: "0.05", unit: "%" })], effective_from: "2099-01-01" }, draft.version);
    expect(edited).toMatchObject({ version: draft.version + 1, effective_from: "2099-01-01" });
    expect(edited.parameters).toHaveLength(1);
    const live = await api.updateSpec(pid(1), draft.id, { status: "active" }, edited.version);
    expect(live.status).toBe("active");
    const now = (await api.specs(pid(1))).items;
    const old = now.find((s) => s.revision === 2)!;
    expect(old).toMatchObject({ status: "superseded", effective_to: "2098-12-31" });
    expect(activeSpecLines(now).map((l) => l.parameter)).toEqual(["Water"]);
  });

  it("update_product_spec: an active revision is frozen except title and notes; activating needs a date and parameters", async () => {
    const active = (await api.specs(pid(1), { status: "active" })).items[0];
    expect((await err(api.updateSpec(pid(1), active.id, { parameters: [P("x")] }, active.version))).code).toBe("spec_frozen");
    expect((await api.updateSpec(pid(1), active.id, { notes: "Reviewed" }, active.version)).notes).toBe("Reviewed");
    const blank = await api.createSpec(pid(4), { grade: "Plain" });
    expect((await err(api.updateSpec(pid(4), blank.id, { status: "active" }, blank.version))).fieldErrors).toEqual({ effective_from: "effective_from_required" });
    const dated = await api.updateSpec(pid(4), blank.id, { effective_from: "2026-01-01" }, blank.version);
    expect((await err(api.updateSpec(pid(4), blank.id, { status: "active" }, dated.version))).code).toBe("spec_empty");
  });

  it("get_product_spec and delete_product_spec: archives with If-Match", async () => {
    const draft = (await api.specs(pid(1), { status: "draft" })).items[0];
    expect((await api.spec(pid(1), draft.id)).id).toBe(draft.id);
    await api.deleteSpec(pid(1), draft.id, draft.version);
    expect((await api.specs(pid(1), { status: "draft" })).items).toHaveLength(0);
    expect((await api.spec(pid(1), draft.id)).archived_at).not.toBeNull();
  });

  it("the CoA lines come from the revision in force for the product's grade only", async () => {
    const standard = (await api.specs(pid(1), { status: "active" })).items[0];
    const pharma = await api.createSpec(pid(1), { grade: "Pharma", effective_from: "2026-01-01", parameters: [P("Assay", { min_value: "99" })] });
    await api.updateSpec(pid(1), pharma.id, { status: "active" }, pharma.version);
    const all = (await api.specs(pid(1))).items;
    expect(activeSpecLines(all, "Pharma").map((l) => l.parameter)).toEqual(["Assay"]);
    expect(activeSpecLines(all, "standard").map((l) => l.parameter)).toEqual(standard.parameters.map((p) => p.name));
    // No matching grade, several in force: the Standard one.
    expect(activeSpecLines(all, "Technical")[0].parameter).toBe(standard.parameters[0].name);
    // No matching grade, a single one in force: that one.
    expect(activeSpecLines((await api.specs(pid(6))).items, "Whatever").length).toBeGreaterThan(0);
  });

  it("the generic operations answer in mock mode", async () => {
    const page = await callOp("list_product_specs", { path: { product_id: pid(1) } });
    expect(page.items.length).toBeGreaterThan(0);
    const sup = await callOp("list_product_suppliers", { path: { product_id: pid(1) } });
    expect(sup.items[0]).toHaveProperty("approval_label");
  });

  it("list/create/update/delete_product_supplier: approval, preferred rules, costs, archive", async () => {
    const list = (await api.suppliers(pid(1))).items;
    expect(list[0]).toMatchObject({ preferred: true, last_purchase_order_ref: "PO-26-0042", costs_visible: true });
    expect((await api.suppliers(pid(1), { approval_status: "pending" })).items).toHaveLength(1);
    const link = await api.addSupplier(pid(4), { supplier_id: SUPPLIERS[6].id, approval_status: "pending", preferred: false, moq: 16, moq_unit: "KGM", supplier_product_code: "NB-1" });
    expect(link).toMatchObject({ approval_label: "Pending approval", moq: "16", supplier_product_code: "NB-1" });
    expect((await err(api.addSupplier(pid(4), { supplier_id: SUPPLIERS[6].id, approval_status: "pending", preferred: false }))).code).toBe("supplier_duplicate");
    expect((await err(api.updateSupplier(pid(4), link.id, { preferred: true }, link.version))).code).toBe("preferred_not_approved");
    const ok = await api.updateSupplier(pid(4), link.id, { approval_status: "approved", preferred: true, last_price: "2.4", last_price_currency: "USD" }, link.version);
    expect(ok).toMatchObject({ approval_status: "approved", preferred: true, last_price: "2.4", last_price_source: "manual" });
    expect((await api.suppliers(pid(4))).items.filter((s) => s.preferred).map((s) => s.id)).toEqual([ok.id]);
    expect((await err(api.updateSupplier(pid(4), link.id, { notes: "x" }, link.version))).status).toBe(412);
    await api.removeSupplier(pid(4), link.id, ok.version);
    expect((await api.suppliers(pid(4))).items.map((s) => s.id)).not.toContain(link.id);
  });

  it("hides prices from roles without cost access", async () => {
    setMockPermissions(["master:read"]);
    const [first] = (await api.suppliers(pid(1))).items;
    expect(first).toMatchObject({ costs_visible: false, last_price: null, last_purchase_order_ref: null });
  });
});

describe("specifications and suppliers: http adapter on the real paths", () => {
  const calls: { url: string; method: string; body: unknown; headers: Headers }[] = [];
  let release: () => void;
  beforeEach(() => {
    calls.length = 0;
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) });
        return new Response(init.method === "DELETE" ? null : JSON.stringify({ items: [], next_cursor: null }), { status: init.method === "DELETE" ? 204 : 200, headers: { "Content-Type": "application/json" } });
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

  it("specs: list with filters, create with Idempotency-Key, update with If-Match, archive", async () => {
    await httpProductsApi.specs("p1", { grade: "USP", status: "active", include_archived: true, limit: 200 });
    expect(last()).toMatchObject({ method: "GET", url: `${BASE}/products/p1/specs?grade=USP&status=active&include_archived=true&limit=200` });
    await httpProductsApi.spec("p1", "s1");
    expect(last().url).toBe(`${BASE}/products/p1/specs/s1`);
    await httpProductsApi.createSpec("p1", { based_on_spec_id: "s1" }, { idempotencyKey: "k-1" });
    expect(last()).toMatchObject({ method: "POST", url: `${BASE}/products/p1/specs`, body: { based_on_spec_id: "s1" } });
    expect(last().headers.get("Idempotency-Key")).toBe("k-1");
    await httpProductsApi.updateSpec("p1", "s1", { status: "active", effective_from: "2026-12-10" }, 3);
    expect(last()).toMatchObject({ method: "PATCH", url: `${BASE}/products/p1/specs/s1`, body: { status: "active" } });
    expect(last().headers.get("If-Match")).toBe(etagFor(3));
    await httpProductsApi.deleteSpec("p1", "s1", 4);
    expect(last()).toMatchObject({ method: "DELETE", url: `${BASE}/products/p1/specs/s1` });
    expect(last().headers.get("If-Match")).toBe(etagFor(4));
  });

  it("suppliers: list, create with Idempotency-Key, update with If-Match, archive", async () => {
    await httpProductsApi.suppliers("p1", { approval_status: "approved", include_archived: true });
    expect(last().url).toBe(`${BASE}/products/p1/suppliers?approval_status=approved&include_archived=true`);
    await httpProductsApi.addSupplier("p1", { supplier_id: "x", approval_status: "pending", preferred: false }, { idempotencyKey: "k-2" });
    expect(last()).toMatchObject({ method: "POST", url: `${BASE}/products/p1/suppliers` });
    expect(last().headers.get("Idempotency-Key")).toBe("k-2");
    await httpProductsApi.updateSupplier("p1", "l1", { notes: "n" }, 2);
    expect(last()).toMatchObject({ method: "PATCH", url: `${BASE}/products/p1/suppliers/l1`, body: { notes: "n" } });
    expect(last().headers.get("If-Match")).toBe(etagFor(2));
    await httpProductsApi.removeSupplier("p1", "l1", 5);
    expect(last()).toMatchObject({ method: "DELETE", url: `${BASE}/products/p1/suppliers/l1` });
    expect(last().headers.get("If-Match")).toBe(etagFor(5));
  });
});
