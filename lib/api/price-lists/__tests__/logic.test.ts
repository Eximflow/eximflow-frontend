import { describe, expect, it } from "vitest";
import { toFixed, toPlain } from "@/lib/api/products/decimal";
import { UnitConverter, unitFacts } from "@/lib/api/products/logic";
import { UNITS } from "@/lib/api/products/reference";
import {
  adjustPrice,
  changeSummary,
  checkClone,
  checkHeader,
  convertPrice,
  daysToExpiry,
  evaluateLookup,
  normalizePastedNumber,
  parsePastedTable,
  previewBulkUpdate,
  priceFor,
  priceListGuards,
  priceText,
  roundPrice,
  toGridRows,
  toLinesWrite,
  validateGrid,
  validityState,
  type Convert,
  type GridRow,
  type LineFacts,
  type ListFacts,
} from "../logic";

const FACTS = unitFacts(UNITS);

describe("price arithmetic (price_list_math.py)", () => {
  it("rounds to 4 places or to a step by mode", () => {
    expect(toFixed(roundPrice("1.23456"))).toBe("1.2346");
    expect(toFixed(roundPrice("1.23", "0.05"))).toBe("1.2500");
    expect(toFixed(roundPrice("1.22", "0.05"))).toBe("1.2000");
    expect(toFixed(roundPrice("1.21", "0.05", "up"))).toBe("1.2500");
    expect(toFixed(roundPrice("1.249", "0.05", "down"))).toBe("1.2000");
    expect(toFixed(roundPrice("-1.21", "0.05", "down"))).toBe("-1.2500");
    expect(toFixed(roundPrice("1234", "10"))).toBe("1230.0000");
    expect(() => roundPrice("1", "0")).toThrow();
  });

  it("adjusts by percent or amount and converts currency", () => {
    expect(toFixed(adjustPrice("1.4200", "percent", "5"))).toBe("1.4910");
    expect(toFixed(adjustPrice("1.4200", "percent", "-2.5"))).toBe("1.3845");
    expect(toFixed(adjustPrice("1.4200", "amount", "-0.25"))).toBe("1.1700");
    expect(toFixed(adjustPrice("7.25", "percent", "3", "0.05"))).toBe("7.4500");
    expect(toFixed(convertPrice("1.42", "1.0835"))).toBe("1.5386");
    expect(toFixed(convertPrice("1.42", "1.0835", "0.01", "up"))).toBe("1.5400");
    expect(() => convertPrice("1", "0")).toThrow();
  });

  it("shows stored prices with at least two decimals and never rounds them", () => {
    expect(priceText("1.4")).toBe("1.40");
    expect(priceText("1.3850")).toBe("1.385");
    expect(priceText("0.0125")).toBe("0.0125");
  });
});

describe("bulk change preview (PRL-03)", () => {
  const lines = [
    { id: "l1", product_id: "p1", sku: "A", category: "chemicals", unit_price: "1.4500", breaks: [{ min_quantity: "12800", unit_price: "1.4200" }] },
    { id: "l2", product_id: "p2", sku: "B", category: "agri", unit_price: "7.2500", breaks: [] },
  ];

  it("changes base prices and breaks of the chosen lines", () => {
    const r = previewBulkUpdate(lines, { method: "percent", value: "10", category: "chemicals", include_breaks: true, rounding: { mode: "half_up" } });
    expect(r).toEqual({
      ok: true,
      lines: 1,
      changes: [
        { line_id: "l1", product_id: "p1", sku: "A", break_min_quantity: null, old_price: "1.4500", new_price: "1.5950" },
        { line_id: "l1", product_id: "p1", sku: "A", break_min_quantity: "12800", old_price: "1.4200", new_price: "1.5620" },
      ],
    });
    const noBreaks = previewBulkUpdate(lines, { method: "amount", value: "0.1", include_breaks: false, rounding: { mode: "half_up" } });
    expect(noBreaks.ok && noBreaks.changes).toHaveLength(2);
  });

  it("refuses nothing matched, negative results and a bad step", () => {
    expect(previewBulkUpdate(lines, { method: "percent", value: "5", product_ids: ["zz"], include_breaks: true, rounding: { mode: "half_up" } })).toMatchObject({ ok: false, issue: { code: "nothing_matched" } });
    expect(previewBulkUpdate(lines, { method: "amount", value: "-2", include_breaks: true, rounding: { mode: "half_up" } })).toMatchObject({ ok: false, issue: { code: "price_negative", params: { count: "2" } } });
    expect(previewBulkUpdate(lines, { method: "amount", value: "1", include_breaks: true, rounding: { mode: "half_up", step: "0" } })).toMatchObject({ ok: false, issue: { code: "step_positive" } });
  });

  it("summarises a change set", () => {
    expect(changeSummary([{ old_price: "1.00", new_price: "1.10" }, { old_price: "2", new_price: "2.2" }])).toEqual({ count: 2, oldTotal: "3", newTotal: "3.3" });
  });
});

describe("clone and header checks", () => {
  it("needs a rate only when the currency changes", () => {
    expect(checkClone("EUR", { name: "X", currency: "USD" }).map((i) => i.code)).toEqual(["rate_required"]);
    expect(checkClone("EUR", { name: "X", currency: "EUR", exchange_rate: "1.1" }).map((i) => i.code)).toEqual(["rate_not_needed"]);
    expect(checkClone("EUR", { name: "", currency: "USD", exchange_rate: "-1", valid_from: "2027-01-02", valid_to: "2027-01-01" }).map((i) => i.code)).toEqual(["name_required", "rate_positive", "validity_order"]);
    expect(checkClone("EUR", { name: "X", currency: "USD", exchange_rate: "1.08" })).toEqual([]);
  });

  it("checks the header", () => {
    expect(checkHeader({ name: " ", valid_from: "2027-02-01", valid_to: "2027-01-01", incoterm_place: "Hamburg" }).map((i) => i.code)).toEqual(["name_required", "validity_order", "incoterm_place_without_incoterm"]);
  });
});

describe("grid (PRL-02)", () => {
  const conv = UnitConverter.of("KGM", [{ unit: "XBG", factor: "25" }], FACTS);
  const ctx = {
    product: (id: string) => (id === "p1" ? { archived: false, converter: conv, sku: "A" } : id === "p2" ? { archived: true, converter: conv, sku: "B" } : undefined),
    packing: (id: string) => (id === "k1" ? { product_id: "p1", archived: false } : id === "k2" ? { product_id: "p9", archived: false } : undefined),
  };
  const row = (o: Partial<GridRow>): GridRow => ({ key: "r", product_id: "p1", sku: "A", product_name: "A", product_archived: false, packing_id: null, packing_name: null, unit: "KGM", moq: "", unit_price: "1.5", breaks: [], notes: "", ...o });

  it("flags each bad cell with its column", () => {
    const issues = validateGrid(
      [
        row({}),
        row({ key: "2" }),
        row({ key: "3", product_id: "p2", unit: "LTR", unit_price: "-1" }),
        row({ key: "4", packing_id: "k2", unit_price: "1.23456" }),
        row({ key: "5", product_id: null }),
        row({ key: "6", unit: "XBG", moq: "x", breaks: [{ min_quantity: "100", unit_price: "1.4" }, { min_quantity: "50", unit_price: "" }, { min_quantity: "0", unit_price: "1" }] }),
      ],
      ctx,
    );
    expect(issues.map((i) => [i.row, i.column, i.code])).toEqual([
      [1, "product", "line_duplicate"],
      [2, "product", "product_archived"],
      [2, "unit", "unit_not_convertible"],
      [2, "unit_price", "price_negative_one"],
      [3, "packing", "packing_unknown"],
      [3, "unit_price", "price_too_precise"],
      [4, "product", "product_required"],
      [5, "moq", "number_invalid"],
      [5, "breaks.1.min_quantity", "breaks_ascending"],
      [5, "breaks.1.unit_price", "price_required"],
      [5, "breaks.2.min_quantity", "break_quantity_positive"],
    ]);
  });

  it("maps lines to rows and rows to the PUT body", () => {
    const rows = toGridRows([
      { id: "b", product_id: "p1", sku: "A", product_name: "A", product_archived: false, packing_id: null, packing_name: null, unit: "KGM", moq: null, unit_price: "2", breaks: [], position: 1, notes: null },
      { id: "a", product_id: "p1", sku: "A", product_name: "A", product_archived: false, packing_id: "k1", packing_name: "Bag", unit: "KGM", moq: "100.000000", unit_price: "1", breaks: [{ min_quantity: "500", unit_price: "0.9" }], position: 0, notes: "n" },
    ]);
    expect(rows.map((r) => r.key)).toEqual(["a", "b"]);
    rows[0].breaks.push({ min_quantity: "200", unit_price: "0.95" });
    expect(toLinesWrite([...rows, row({ product_id: null })])).toEqual([
      { product_id: "p1", packing_id: "k1", unit: "KGM", moq: "100", unit_price: "1", breaks: [{ min_quantity: "200", unit_price: "0.95" }, { min_quantity: "500", unit_price: "0.9" }], notes: "n" },
      { product_id: "p1", packing_id: null, unit: "KGM", moq: null, unit_price: "2", breaks: [], notes: null },
    ]);
  });

  it("parses pasted Excel cells and locale numbers", () => {
    expect(parsePastedTable("CHM-1\t1,234.50\r\nCHM-2\t7\n")).toEqual([
      ["CHM-1", "1,234.50"],
      ["CHM-2", "7"],
    ]);
    expect(normalizePastedNumber("1,234.50")).toBe("1234.50");
    expect(normalizePastedNumber("1.234,50", ",")).toBe("1234.50");
    expect(normalizePastedNumber("€ 12.5")).toBe("12.5");
    expect(normalizePastedNumber("USD 3")).toBe("3");
    expect(normalizePastedNumber("abc")).toBeNull();
  });
});

describe("lookup ranking (price_lookup.py)", () => {
  const list = (id: string, o: Partial<ListFacts> = {}): ListFacts => ({ id, ref: `PL-${id}`, name: id, status: "active", currency: "USD", incoterm: "FOB", incoterm_place: null, valid_from: "2026-01-01", valid_to: null, buyer_ids: [], countries: [], created_at: "2026-01-01T00:00:00Z", ...o });
  const line = (id: string, listId: string, o: Partial<LineFacts> = {}): LineFacts => ({ id, price_list_id: listId, packing_id: null, unit: "KGM", moq: null, unit_price: "10", breaks: [], ...o });
  const conv = UnitConverter.of("KGM", [{ unit: "XBG", factor: "25" }], FACTS);
  const convert: Convert = (q, a, b) => conv.convert(q, a, b);

  it("prefers buyer over country over general, regardless of price", () => {
    const lists = [list("gen"), list("cty", { countries: ["DE"] }), list("buy", { buyer_ids: ["b1"] })];
    const lines = [line("g", "gen", { unit_price: "5" }), line("c", "cty", { unit_price: "8" }), line("b", "buy", { unit_price: "12" })];
    const r = evaluateLookup({ on: "2026-06-01", unit: "KGM", buyer_id: "b1", buyer_country: "DE" }, lists, lines, convert);
    expect(r.match?.list.id).toBe("buy");
    expect(r.candidates.map((c) => [c.list.id, c.outcome])).toEqual([
      ["buy", "matched"],
      ["cty", "outranked"],
      ["gen", "outranked"],
    ]);
    const other = evaluateLookup({ on: "2026-06-01", unit: "KGM", buyer_id: "b2", buyer_country: "FR" }, lists, lines, convert);
    expect(other.match?.list.id).toBe("gen");
    expect(other.candidates.filter((c) => c.outcome === "buyer_not_covered").map((c) => c.list.id)).toEqual(["buy", "cty"]);
  });

  it("refuses by reason in order and explains each", () => {
    const lists = [list("off", { status: "draft" }), list("old", { valid_to: "2026-03-01" }), list("eur", { currency: "EUR" }), list("cif", { incoterm: "CIF" })];
    const lines = [line("1", "off"), line("2", "old"), line("3", "eur"), line("4", "cif")];
    const r = evaluateLookup({ on: "2026-06-01", unit: "KGM", currency: "USD", incoterm: "FOB" }, lists, lines, convert);
    expect(r.match).toBeNull();
    expect(r.candidates.map((c) => c.outcome)).toEqual(["not_active", "not_valid_on_date", "currency_mismatch", "incoterm_mismatch"]);
  });

  it("converts the asked unit, applies breaks and MOQ, and prices per asked unit", () => {
    const lists = [list("a")];
    const lines = [line("x", "a", { moq: "1000", unit_price: "1.50", breaks: [{ min_quantity: "5000", unit_price: "1.40" }, { min_quantity: "10000", unit_price: "1.30" }] })];
    const big = evaluateLookup({ on: "2026-06-01", unit: "XBG", quantity: "240" }, lists, lines, convert);
    expect(big.match).toMatchObject({ quantity_in_line_unit: "6000", unit_price: "1.40", break_min_quantity: "5000", unit_price_per_asked_unit: "35.0000" });
    const small = evaluateLookup({ on: "2026-06-01", unit: "XBG", quantity: "10" }, lists, lines, convert);
    expect(small.candidates[0]).toMatchObject({ outcome: "below_moq", quantity_in_line_unit: "250" });
    const ltr = evaluateLookup({ on: "2026-06-01", unit: "LTR" }, lists, lines, convert);
    expect(ltr.candidates[0].outcome).toBe("unit_not_convertible");
  });

  it("ties go to the exact packing, then the most recent start", () => {
    const lists = [list("old", { valid_from: "2026-01-01" }), list("new", { valid_from: "2026-05-01" })];
    const lines = [line("o", "old", { packing_id: "k1" }), line("n", "new")];
    expect(evaluateLookup({ on: "2026-06-01", unit: "KGM", packing_id: "k1" }, lists, lines, convert).match?.list.id).toBe("old");
    expect(evaluateLookup({ on: "2026-06-01", unit: "KGM" }, lists, lines, convert).match?.list.id).toBe("new");
    expect(evaluateLookup({ on: "2026-06-01", unit: "KGM", packing_id: "k2" }, lists, [line("o", "old", { packing_id: "k1" })], convert).candidates[0].outcome).toBe("packing_mismatch");
  });

  it("picks the largest reached break", () => {
    expect(priceFor({ unit_price: "10", breaks: [{ min_quantity: "100", unit_price: "9" }, { min_quantity: "50", unit_price: "9.5" }] }, "75")).toEqual({ price: "9.5", min_quantity: "50" });
    expect(priceFor({ unit_price: "10", breaks: [] }, null)).toEqual({ price: "10", min_quantity: null });
    expect(toPlain("9.50")).toBe("9.5");
  });
});

describe("validity and guards", () => {
  it("places today in the validity window", () => {
    expect(validityState({ valid_from: null, valid_to: null }, "2026-06-01")).toBe("open");
    expect(validityState({ valid_from: "2026-07-01", valid_to: null }, "2026-06-01")).toBe("upcoming");
    expect(validityState({ valid_from: null, valid_to: "2026-06-01" }, "2026-06-01")).toBe("current");
    expect(validityState({ valid_from: null, valid_to: "2026-05-31" }, "2026-06-01")).toBe("expired");
    expect(daysToExpiry({ valid_to: "2026-06-11" }, "2026-06-01")).toBe(10);
  });

  it("offers activate only with lines, currency change only without", () => {
    const perms = ["master:read", "master:write"];
    expect(priceListGuards({ status: "draft", archived_at: null, line_count: 0 }, perms)).toMatchObject({ canActivate: false, activateBlocked: "empty", canChangeCurrency: true });
    expect(priceListGuards({ status: "draft", archived_at: null, line_count: 3 }, perms)).toMatchObject({ canActivate: true, canChangeCurrency: false });
    expect(priceListGuards({ status: "active", archived_at: null, line_count: 3 }, perms)).toMatchObject({ canActivate: false, canDeactivate: true });
    expect(priceListGuards({ status: "active", archived_at: "x", line_count: 3 }, perms)).toMatchObject({ canEdit: false, canRestore: false, readOnlyReason: "archived" });
  });
});
