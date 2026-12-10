import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConflictError, type ApiError } from "@/lib/api/core/errors";
import { callOp, setApiMode } from "@/lib/api/core";
import { etagFor } from "@/lib/api/core/etag";
import { dgWrite, mockProductsApi as api, packingCreate, productCreate, registerPackingUsers, registerProductDependents, resetProductsMock, setMockPermissions } from "../index";
import { packId, pid } from "../fixtures";
import type { SpecParameterIn } from "../types";
import { BUYERS, SUPPLIERS } from "../parties";

const P = (name: string, o: Partial<SpecParameterIn> = {}): SpecParameterIn => ({ name, kind: "numeric", min_inclusive: true, max_inclusive: true, required: true, ...o });

async function err(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected an error");
}

beforeEach(() => {
  resetProductsMock();
  setMockPermissions(null);
});
afterEach(() => setMockPermissions(null));

describe("products mock: list and board", () => {
  it("lists live products by name with search, filters and cursor pages", async () => {
    const all = await api.list();
    expect(all.items.every((p) => !p.archived_at)).toBe(true);
    const names = all.items.map((p) => p.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    expect((await api.list({ q: "pepper" })).items.map((p) => p.sku).sort()).toEqual(["SPC-BP-500", "SPC-BP-550"]);
    expect((await api.list({ is_dg: true })).items.map((p) => p.sku).sort()).toEqual(["CHM-AA-GL", "CHM-IPA-99", "CHM-THN-NC"]);
    expect((await api.list({ hs_chapter: "09" })).items).toHaveLength(3);
    expect((await api.list({ origin_country: "none" })).items.map((p) => p.sku)).toEqual(["MISC-SMPL"]);
    const p1 = await api.list({ limit: 5 });
    const p2 = await api.list({ limit: 5, cursor: p1.next_cursor });
    expect(p1.items).toHaveLength(5);
    expect(p2.items[0].id).not.toBe(p1.items[4].id);
  });

  it("shows archived products only to owners and admins", async () => {
    expect((await api.list({ include_archived: true })).items.some((p) => p.archived_at)).toBe(true);
    setMockPermissions(["master:read", "master:write"]);
    expect((await err(api.list({ include_archived: true }))).status).toBe(403);
  });

  it("groups a board with labels and empty groups on request", async () => {
    const b = await api.board({ group_by: "category", show_empty: true });
    expect(b.groups.map((g) => g.key)).toContain("pharma");
    expect(b.groups.find((g) => g.key === "chemicals")).toMatchObject({ label: "Chemicals", count: 4 });
    const hs = await api.board({ group_by: "hs_chapter" });
    expect(hs.groups.at(-1)).toMatchObject({ key: "none", label: "Not stated" });
    const dg = await api.board({ group_by: "dg" });
    expect(dg.groups.find((g) => g.key === "dg")?.count).toBe(3);
  });

  it("is reachable through callOp in mock mode", async () => {
    setApiMode("mock");
    const page = await callOp("list_products", { query: { q: "rice" } });
    expect("items" in page && page.items[0].sku).toBe("RCE-1121-SLA");
    const dg = await callOp("get_dangerous_goods", { path: { product_id: pid(1) } });
    expect(dg.un_number).toBe("1219");
    expect((await err(callOp("get_dangerous_goods", { path: { product_id: pid(3) } }))).status).toBe(404);
    setApiMode(null);
  });
});

describe("products mock: create, update, archive", () => {
  it("creates with normalised CAS and refuses a taken SKU or a bad check digit", async () => {
    const p = await api.create(productCreate({ sku: "CHM-ETH-96", name: "Ethanol 96%", unit: "KGM", cas_number: "CAS 64 17 5", hs_code: "22071000", category: "chemicals" }));
    expect(p).toMatchObject({ cas_number: "64-17-5", version: 1, category: "chemicals" });
    expect((await err(api.create(productCreate({ sku: "CHM-ETH-96", name: "Again", unit: "KGM" })))).status).toBe(409);
    const bad = await err(api.create(productCreate({ sku: "X-2", name: "Bad CAS", unit: "KGM", cas_number: "64-17-6" })));
    expect(bad.status).toBe(422);
    expect(bad.fieldErrors).toEqual({ cas_number: "cas_check_digit" });
  });

  it("updates with If-Match: 412 when stale, 409 when archived", async () => {
    const p = await api.get(pid(4));
    const saved = await api.update(p.id, { grade: "550 GL FAQ" }, p.version);
    expect(saved).toMatchObject({ grade: "550 GL FAQ", version: p.version + 1 });
    const stale = await err(api.update(p.id, { grade: "x" }, p.version));
    expect(stale).toBeInstanceOf(ConflictError);
    expect((stale as ConflictError).serverVersion).toBe(p.version + 1);
    const archived = await api.get(pid(16));
    expect((await err(api.update(archived.id, { name: "x" }, archived.version))).code).toBe("subject_archived");
  });

  it("clearing is_dg removes the DG details; saving DG sets is_dg", async () => {
    const ipa = await api.get(pid(1));
    await api.update(ipa.id, { is_dg: false }, ipa.version);
    expect(await api.dangerousGoods(ipa.id)).toBeNull();
    const dye = await api.get(pid(3));
    expect(dye.is_dg).toBe(false);
    await api.saveDangerousGoods(dye.id, { un_number: "3077", proper_shipping_name: "ENVIRONMENTALLY HAZARDOUS SUBSTANCE, SOLID, N.O.S.", imdg_class: "9", packing_group: "III", marine_pollutant: true });
    expect((await api.get(dye.id)).is_dg).toBe(true);
    expect((await err(api.saveDangerousGoods(dye.id, dgWrite({ un_number: "30", proper_shipping_name: "X", imdg_class: "9" })))).fieldErrors).toEqual({ un_number: "un_number_format" });
  });

  it("archive lists dependents (409) and restore needs records:archived", async () => {
    const pepper = await api.get(pid(5));
    const blocked = await err(api.archive(pepper.id, pepper.version));
    expect(blocked.kind).toBe("has_dependents");
    expect(blocked.dependents[0]).toMatchObject({ subject_type: "sales_order", refs: ["SO-26-0055"] });

    const off = registerProductDependents((id) => (id === pid(17) ? [{ subject_type: "purchase_order", label: "Open purchase orders", count: 1, refs: ["PO-26-0001"] }] : []));
    const samples = await api.get(pid(17));
    expect((await err(api.archive(samples.id, samples.version))).dependents[0].refs).toEqual(["PO-26-0001"]);
    off();
    await api.archive(samples.id, samples.version);
    expect((await api.get(samples.id)).archived_at).not.toBeNull();

    setMockPermissions(["master:read", "master:write"]);
    expect((await err(api.restore(samples.id))).status).toBe(403);
    setMockPermissions(null);
    expect((await api.restore(samples.id)).archived_at).toBeNull();
  });

  it("archive without If-Match is 428", async () => {
    setApiMode("mock");
    const e = await err(callOp("delete_product", { path: { product_id: pid(17) } }));
    expect(e.status).toBe(428);
    await callOp("delete_product", { path: { product_id: pid(17) }, ifMatch: etagFor((await api.get(pid(17))).version) });
    setApiMode(null);
  });

  it("duplicates as a variant with DG, codes, units and live packings", async () => {
    const v = await api.duplicate(pid(1), { sku: "CHM-IPA-99-V2", name: "Isopropyl alcohol 99.9%, electronic grade" });
    expect(v.variant_of_id).toBe(pid(1));
    expect((await api.dangerousGoods(v.id))?.un_number).toBe("1219");
    expect((await api.classifications(v.id)).map((c) => c.country)).toEqual(["DE", "IN", "US"]);
    expect((await api.units(v.id)).conversions.map((c) => c.unit)).toContain("XDR");
    expect(await api.packings(v.id)).toHaveLength(2);
    expect((await err(api.duplicate(pid(1), { sku: "CHM-IPA-99-V2" }))).status).toBe(409);
  });
});

describe("products mock: classification", () => {
  it("returns codes with India pack policy and RoDTEP rates", async () => {
    const c = await api.classification(pid(4), "IN");
    expect(c.export_tariff).toMatchObject({ code: "09041110", formatted: "0904.11.10", schedule: "ITC-HS" });
    expect(c.export_policy).toMatchObject({ policy: "free", basis: "default", rules_complete: false });
    expect(c.export_policy?.note).toMatch(/Confirm the export policy/);
    expect(c.incentive_rates[0]).toMatchObject({ programme: "rodtep", rate_pct: "1.00" });
    const rice = await api.classification(pid(6), "IN");
    expect(rice.export_policy).toMatchObject({ basis: "listed", matched_prefix: "10063020" });
  });

  it("creates (no If-Match), replaces (If-Match) and warns on HS6 mismatch and missing pack data", async () => {
    const created = await api.saveClassification(pid(1), "br", { import_code: "2905.12.00" }, null);
    expect(created).toMatchObject({ country: "BR", version: 1, import_tariff: { code: "29051200" } });
    expect((await err(api.saveClassification(pid(1), "BR", { import_code: "29051200" }, null))).status).toBe(428);
    expect((await err(api.saveClassification(pid(1), "KE", { import_code: "29051200" }, 3))).status).toBe(412);
    const replaced = await api.saveClassification(pid(1), "BR", { import_code: "29152100", export_code: "29051200" }, 1);
    expect(replaced.version).toBe(2);
    expect(replaced.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(["hs6_differs", "no_pack_data"]));
  });

  it("refuses a code of the wrong length for the schedule", async () => {
    const e = await err(api.saveClassification(pid(1), "US", { import_code: "29051220" }, 1));
    expect(e.status).toBe(422);
    expect(e.code).toBe("tariff_code_invalid");
  });
});

describe("products mock: units and packings", () => {
  it("replaces conversions, fills fixed ones, refuses stranding a packing", async () => {
    const p = await api.get(pid(4));
    const u = await api.saveUnits(p.id, { conversions: [{ unit: "XBG", factor: "25" }, { unit: "TNE" }] }, p.version);
    expect(u.conversions).toEqual(expect.arrayContaining([expect.objectContaining({ unit: "TNE", factor: "1000", fixed: true }), expect.objectContaining({ unit: "XBG", fixed: false })]));
    expect(u.version).toBe(p.version + 1);
    const bad = await err(api.saveUnits(p.id, { conversions: [{ unit: "TNE", factor: "999" }] }, u.version));
    expect(bad.code).toBe("units_invalid");
    const cloth = await api.get(pid(7));
    // Poplin rolls are counted in MTR (the base), so dropping every conversion strands nothing.
    expect((await api.saveUnits(cloth.id, { conversions: [] }, cloth.version)).conversions).toEqual([]);
    const ipa = await api.get(pid(9));
    await api.createPacking(ipa.id, packingCreate({ name: "Single tile", package_type: "BX", quantity_per_package: "1", quantity_unit: "C62" }));
    const e = await err(api.saveUnits(ipa.id, { conversions: [{ unit: "XBX", factor: "1.44" }] }, (await api.get(ipa.id)).version));
    expect(e.code).toBe("unit_in_use");
  });

  it("creates packings with derived weights and volume; the first one is the default", async () => {
    const p = await api.create(productCreate({ sku: "NEW-1", name: "New thing", unit: "KGM" }));
    const first = await api.createPacking(p.id, packingCreate({ name: "25 kg bag", package_type: "BG", quantity_per_package: "25", net_weight: "25", gross_weight: "25.2", length: "60", width: "40", height: "15" }));
    expect(first).toMatchObject({ is_default: true, tare_weight: "0.2", weight_unit: "KGM", volume_cbm: "0.036000", dimension_unit: "CMT", quantity_unit: "KGM", package_type_name: "Bag" });
    const second = await api.createPacking(p.id, packingCreate({ name: "50 kg bag", package_type: "BG", quantity_per_package: "50", is_default: true }));
    const list = await api.packings(p.id);
    expect(list.map((x) => [x.name, x.is_default])).toEqual([
      ["50 kg bag", true],
      ["25 kg bag", false],
    ]);
    expect(second.is_default).toBe(true);
    const bad = await err(api.createPacking(p.id, packingCreate({ name: "x", package_type: "BG", quantity_per_package: "1", net_weight: "10", tare_weight: "1", gross_weight: "12" })));
    expect(bad.fieldErrors).toEqual({ gross_weight: "weights_disagree" });
  });

  it("re-derives gross when tare changes and keeps versions", async () => {
    const drum = await api.packing(pid(1), packId(1));
    const next = await api.updatePacking(pid(1), drum.id, { tare_weight: "10" }, drum.version);
    expect(next).toMatchObject({ net_weight: "160", tare_weight: "10", gross_weight: "170", version: drum.version + 1 });
    expect((await err(api.updatePacking(pid(1), drum.id, { notes: "x" }, drum.version))).status).toBe(412);
  });

  it("archive is blocked while a price list uses the packing", async () => {
    const off = registerPackingUsers((id) => (id === packId(5) ? { subject_type: "price_list", label: "Price lists", count: 1, refs: ["PL-0001"] } : null));
    const bag = await api.packing(pid(4), packId(5));
    expect((await err(api.archivePacking(pid(4), bag.id, bag.version))).kind).toBe("has_dependents");
    off();
    await api.archivePacking(pid(4), bag.id, bag.version);
    expect((await api.packings(pid(4))).map((p) => p.id)).not.toContain(bag.id);
    expect((await api.packings(pid(4), true)).find((p) => p.id === bag.id)?.is_default).toBe(false);
  });
});

describe("products mock: price history, specs, suppliers", () => {
  it("lists prices newest first with per-buyer summaries; drafts on request", async () => {
    const h = await api.priceHistory(pid(1));
    expect(h.items[0].ref).toBe("QT-26-0172");
    const rheinwerk = h.buyers.find((b) => b.buyer_name.startsWith("Rheinwerk"))!;
    expect(rheinwerk).toMatchObject({ count: 3, last_price: "1.3850", min_price: "1.3850", max_price: "1.4200" });
    expect((await api.priceHistory(pid(6))).items.some((i) => i.status === "draft")).toBe(false);
    expect((await api.priceHistory(pid(6), { include_drafts: true })).items.some((i) => i.status === "draft")).toBe(true);
    expect((await api.priceHistory(pid(1), { kind: "sales_order" })).items.every((i) => i.kind === "sales_order")).toBe(true);
  });

  it("keeps spec limits in order and parameter names unique", async () => {
    const s = await api.createSpec(pid(1), { grade: "Pharma", parameters: [P("Acidity", { unit: "%", max_value: "0.002" })] });
    expect(s.parameters[0]).toMatchObject({ name: "Acidity", max_value: "0.002", kind: "numeric" });
    expect((await err(api.createSpec(pid(1), { parameters: [P("x", { min_value: "5", max_value: "1" })] }))).fieldErrors).toEqual({ "parameters.0.max_value": "limits_order" });
    expect((await err(api.createSpec(pid(1), { parameters: [P("x"), P(" X ")] }))).code).toBe("parameter_duplicate");
  });

  it("keeps one preferred supplier and hides prices from roles that can't see costs", async () => {
    expect((await err(api.addSupplier(pid(4), { supplier_id: BUYERS[0].id, approval_status: "pending", preferred: false }))).fieldErrors).toEqual({ supplier_id: "supplier_unknown" });
    const link = await api.addSupplier(pid(4), { supplier_id: SUPPLIERS[6].id, last_price: "600", last_price_currency: "INR", approval_status: "approved", preferred: true });
    const after = (await api.suppliers(pid(4))).items;
    expect(after.filter((s) => s.preferred).map((s) => s.id)).toEqual([link.id]);
    setMockPermissions(["master:read"]);
    const hidden = (await api.suppliers(pid(4))).items;
    expect(hidden.every((s) => s.last_price === null && s.costs_visible === false)).toBe(true);
  });
});
