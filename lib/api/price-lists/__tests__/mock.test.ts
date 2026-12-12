import { beforeEach, describe, expect, it } from "vitest";
import { callOp, setApiMode } from "@/lib/api/core";
import type { ApiError } from "@/lib/api/core/errors";
import { mockProductsApi, resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { packId, pid } from "@/lib/api/products/fixtures";
import { BUYERS } from "@/lib/api/products/parties";
import { mockPriceListsApi as api, resetPriceListsMock, toGridRows, toLinesWrite } from "../index";
import { plId } from "../fixtures";

async function err(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected an error");
}

const [rheinwerk, alNoor, sertao] = BUYERS;
const rounding = { mode: "half_up" as const };

beforeEach(() => {
  resetProductsMock();
  resetPriceListsMock();
  setMockPermissions(null);
});

describe("price lists mock: list and header", () => {
  it("lists live lists by name with filters", async () => {
    const all = await api.list();
    expect(all.items.some((l) => l.archived_at)).toBe(false);
    expect((await api.list({ status: "draft" })).items.map((l) => l.ref)).toEqual(["PL-26-0005"]);
    expect((await api.list({ currency: "EUR" })).items.map((l) => l.ref).sort()).toEqual(["PL-26-0001", "PL-26-0002"]);
    expect((await api.list({ buyer: rheinwerk.id })).items.map((l) => l.ref)).toEqual(["PL-26-0002"]);
    expect((await api.list({ product: pid(6) })).items.map((l) => l.ref).sort()).toEqual(["PL-26-0003", "PL-26-0008"]);
    expect((await api.list({ include_archived: true })).items.some((l) => l.archived_at)).toBe(true);
  });

  it("creates drafts; activating an empty list is 409; currency is fixed once there are lines", async () => {
    const l = await api.create({ name: "Brazil chemicals", currency: "USD", incoterm: "CFR", incoterm_place: "Santos", countries: ["br"] });
    expect(l).toMatchObject({ status: "draft", status_label: "Draft", countries: ["BR"], line_count: 0, version: 1 });
    expect((await err(api.update(l.id, { status: "active" }, 1))).code).toBe("price_list_empty");
    const changed = await api.update(l.id, { currency: "BRL" }, 1);
    expect(changed.currency).toBe("BRL");
    const withLines = await api.saveLines(l.id, { lines: [{ product_id: pid(2), unit_price: "4.85" }] }, changed.version);
    expect((await err(api.update(l.id, { currency: "USD" }, withLines.version))).code).toBe("currency_has_lines");
    const active = await api.update(l.id, { status: "active" }, withLines.version);
    expect(active.status_label).toBe("Active");
    expect((await err(api.update(l.id, { valid_from: "2027-02-01", valid_to: "2027-01-01" }, active.version))).code).toBe("validity_order");
    expect((await err(api.create({ name: "X", currency: "USD", buyer_ids: [pid(1)] }))).code).toBe("buyer_unknown");
  });

  it("writes need the current version", async () => {
    const l = await api.get(plId(1));
    expect((await err(api.update(l.id, { name: "x" }, l.version - 1))).status).toBe(412);
    setApiMode("mock");
    expect((await err(callOp("update_price_list", { path: { price_list_id: l.id }, body: { name: "x" } }))).status).toBe(428);
    setApiMode(null);
  });
});

describe("price lists mock: grid", () => {
  it("replaces lines with product facts filled in and breaks sorted", async () => {
    const l = await api.get(plId(5));
    const saved = await api.saveLines(
      l.id,
      {
        lines: [
          { product_id: pid(8), packing_id: packId(11), unit: "C62", moq: "12000", unit_price: "1.09", breaks: [{ min_quantity: "48000", unit_price: "1.02" }, { min_quantity: "24000", unit_price: "1.05" }] },
          { product_id: pid(8), unit: "DZN", unit_price: "12.6" },
        ],
      },
      l.version,
    );
    expect(saved.lines.map((x) => [x.sku, x.unit, x.unit_price, x.packing_name])).toEqual([
      ["TEX-TWL-500", "C62", "1.0900", "Carton of 120"],
      ["TEX-TWL-500", "DZN", "12.6000", null],
    ]);
    expect(saved.lines[0].breaks.map((b) => b.min_quantity)).toEqual(["24000", "48000"]);
    expect(saved.version).toBe(l.version + 1);
  });

  it("refuses unknown/archived products, foreign packings, unconvertible units and duplicates", async () => {
    const l = await api.get(plId(5));
    const save = (lines: Parameters<typeof api.saveLines>[1]["lines"]) => err(api.saveLines(l.id, { lines }, l.version));
    expect((await save([{ product_id: "nope", unit_price: "1" }])).code).toBe("product_unknown");
    expect((await save([{ product_id: pid(16), unit_price: "1" }])).code).toBe("product_archived");
    expect((await save([{ product_id: pid(8), packing_id: packId(1), unit_price: "1" }])).code).toBe("packing_unknown");
    expect((await save([{ product_id: pid(8), unit: "KGM", unit_price: "1" }])).code).toBe("unit_not_convertible");
    expect((await save([{ product_id: pid(8), unit_price: "1" }, { product_id: pid(8), unit: "C62", unit_price: "2" }])).code).toBe("line_duplicate");
  });

  it("round-trips through the grid mappers unchanged", async () => {
    const l = await api.get(plId(3));
    const again = await api.saveLines(l.id, { lines: toLinesWrite(toGridRows(l.lines)) }, l.version);
    expect(again.lines.map(({ id: _id, ...rest }) => (void _id, rest))).toEqual(l.lines.map(({ id: _id, ...rest }) => (void _id, rest)));
  });

  it("a packing on a live list can't be archived until the list is archived", async () => {
    const drum = await mockProductsApi.packing(pid(1), packId(1));
    expect((await err(mockProductsApi.archivePacking(pid(1), drum.id, drum.version))).dependents[0]).toMatchObject({ subject_type: "price_list", refs: ["PL-26-0001", "PL-26-0002"] });
  });
});

describe("price lists mock: bulk change and clone", () => {
  it("previews without saving, applies with If-Match", async () => {
    const l = await api.get(plId(3));
    const preview = await api.bulkUpdate(l.id, { method: "percent", value: "4", category: "agri", include_breaks: true, rounding: { mode: "half_up", step: "0.05" }, preview: true }, null);
    expect(preview.applied).toBe(false);
    expect(preview.changes.map((c) => [c.sku, c.break_min_quantity, c.old_price, c.new_price])).toEqual([
      ["SPC-BP-550", null, "7.2500", "7.5500"],
      ["SPC-BP-550", "16000", "7.1000", "7.4000"],
      ["SPC-CRD-8MM", null, "29.9000", "31.1000"],
      ["SPC-CRD-8MM", "2000", "29.5000", "30.7000"],
    ]);
    expect((await api.get(l.id)).version).toBe(l.version);
    expect((await err(api.bulkUpdate(l.id, { method: "percent", value: "4", include_breaks: true, rounding, preview: false }, null))).status).toBe(428);
    const applied = await api.bulkUpdate(l.id, { method: "percent", value: "4", category: "agri", include_breaks: true, rounding: { mode: "half_up", step: "0.05" }, preview: false }, l.version);
    expect(applied.applied).toBe(true);
    const after = await api.get(l.id);
    expect(after.lines[0].unit_price).toBe("7.5500");
    expect(after.lines[2].unit_price).toBe("1.2100"); // rice (food) untouched
    expect((await err(api.bulkUpdate(l.id, { method: "amount", value: "-50", include_breaks: true, rounding, preview: true }, null))).code).toBe("price_negative");
  });

  it("clones into another currency at a rate, as a draft, skipping archived products", async () => {
    await mockProductsApi.archive(pid(12), (await mockProductsApi.get(pid(12))).version);
    const c = await api.clone(plId(1), { name: "Solvents — UK (GBP)", currency: "GBP", exchange_rate: "0.8550", rounding: { mode: "up", step: "0.01" }, copy_buyers: false });
    expect(c).toMatchObject({ status: "draft", currency: "GBP", cloned_from_id: plId(1), countries: [], line_count: 3 });
    expect(c.lines[0].unit_price).toBe("1.2400"); // 1.45 × 0.855 = 1.239750 → up to 0.01
    expect((await err(api.clone(plId(1), { name: "x", currency: "GBP", rounding, copy_buyers: true }))).code).toBe("rate_required");
    expect((await err(api.clone(plId(1), { name: "x", exchange_rate: "1.1", rounding, copy_buyers: true }))).code).toBe("rate_not_needed");
  });

  it("archives and restores (owners and admins)", async () => {
    const l = await api.get(plId(6));
    await api.archive(l.id, l.version);
    expect((await api.list()).items.map((x) => x.id)).not.toContain(l.id);
    expect((await err(api.update(l.id, { name: "x" }, l.version + 1))).code).toBe("subject_archived");
    setMockPermissions(["master:read", "master:write"]);
    expect((await err(api.restore(l.id))).status).toBe(403);
    setMockPermissions(null);
    expect((await api.restore(l.id)).archived_at).toBeNull();
  });
});

describe("price lists mock: lookup", () => {
  it("a named buyer gets their own list, with the reason", async () => {
    const r = await api.lookup({ product: pid(1), buyer: rheinwerk.id, qty: "12800" });
    expect(r.found).toBe(true);
    expect(r.match).toMatchObject({ price_list_ref: "PL-26-0002", scope: "buyer", unit_price: "1.3850", currency: "EUR" });
    expect(r.explanation).toMatch(/^PL-26-0002 Rheinwerk contract prices \(buyer's own list, EUR CIF/);
    expect(r.candidates.find((c) => c.price_list_ref === "PL-26-0001")?.outcome).toBe("outranked");
  });

  it("a country list prices other buyers there; quantities hit breaks; bags convert", async () => {
    const r = await api.lookup({ product: pid(6), buyer: alNoor.id, qty: "4000", unit: "XBG", currency: "USD" });
    // Demo Noor's own programme (MOQ 50,000 kg) wins: 4,000 bags = 100,000 kg.
    expect(r.match).toMatchObject({ price_list_ref: "PL-26-0008", quantity_in_line_unit: "100000", unit_price: "1.1700", unit_price_per_asked_unit: "29.2500" });
    // 1,500 bags = 37,500 kg: below Demo Noor's MOQ, so the GCC country list applies at its base price.
    const small = await api.lookup({ product: pid(6), buyer: alNoor.id, qty: "1500", unit: "XBG" });
    expect(small.match).toMatchObject({ price_list_ref: "PL-26-0003", scope: "country", unit_price: "1.2100", break_min_quantity: null });
    expect(small.candidates.find((c) => c.price_list_ref === "PL-26-0008")?.outcome).toBe("below_moq");
  });

  it("falls back to the general list, and says when nothing applies", async () => {
    const r = await api.lookup({ product: pid(3), buyer: sertao.id });
    expect(r.match).toMatchObject({ price_list_ref: "PL-26-0004", scope: "general" });
    const none = await api.lookup({ product: pid(13) });
    expect(none).toMatchObject({ found: false, match: null, candidates: [] });
    expect(none.explanation).toMatch(/No active price list/);
    expect((await err(api.lookup({ product: pid(16) }))).code).toBe("subject_archived");
  });

  it("is reachable as lookup_price through callOp", async () => {
    setApiMode("mock");
    const r = await callOp("lookup_price", { query: { product: pid(4), buyer: rheinwerk.id } });
    expect(r.match?.price_list_ref).toBe("PL-26-0002");
    setApiMode(null);
  });
});
