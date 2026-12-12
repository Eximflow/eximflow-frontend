import { describe, expect, it } from "vitest";
import type { DraftField } from "@/lib/api/ai-drafts";
import type { ProductRead } from "@/lib/api/products";
import { applyPriceListHeader, applyPriceListLines, isGridDraftPath, isHeaderDraftPath, priceListLinesCurrent } from "../draft-adapter";
import { blankPlRow, type PlRow } from "../lines-grid";

const f = (path: string, value: string, extra: Partial<DraftField> = {}): DraftField => ({ path, label: path, value, confidence: 0.9, evidence: [], ...extra });
const pepper = { id: "p4", sku: "SPC-BP-550", name: "Black pepper", unit: "KGM", archived_at: null } as unknown as ProductRead;
const products = new Map([["p4", pepper]]);

describe("price list draft adapter", () => {
  it("routes header paths to the New price list dialog and line paths to the grid", () => {
    expect(isHeaderDraftPath("name")).toBe(true);
    expect(isHeaderDraftPath("lines.0.unit_price")).toBe(false);
    expect(isGridDraftPath("lines.2.unit_price")).toBe(true);
    expect(isGridDraftPath("lines.0.description")).toBe(false);
    expect(isGridDraftPath("name")).toBe(false);
  });

  it("applies header values, upper-casing a currency and an incoterm", () => {
    const r = applyPriceListHeader([f("name", "Q1"), f("currency", "usd"), f("incoterm", "fob"), f("lines.0.unit", "KGM")]);
    expect(r.patch).toEqual({ name: "Q1", currency: "USD", incoterm: "FOB" });
    expect(r.applied.map((x) => x.path)).toEqual(["name", "currency", "incoterm"]);
  });

  it("describes only the live rows as the draft's current values", () => {
    expect(priceListLinesCurrent([blankPlRow(), blankPlRow()])).toEqual({});
    const row: PlRow = { ...blankPlRow(), product_id: "p4", sku: "SPC-BP-550", unit: "KGM", unit_price: "6.2" };
    expect(priceListLinesCurrent([row, blankPlRow()])).toEqual({ lines: [{ product_id: "p4", unit: "KGM", unit_price: "6.2" }] });
  });

  it("fills blank rows (a line past the live rows takes the next blank one), and remembers prices read from the source", () => {
    const rows = [blankPlRow(), blankPlRow(), blankPlRow()];
    const r = applyPriceListLines(rows, [f("lines.0.product_id", "p4"), f("lines.0.unit_price", "6.20", { from_source: true }), f("lines.0.moq", "500"), f("lines.3.unit_price", "9.10", { from_source: true }), f("lines.3.product_id", "unknown", { display: "SKU-9 · Nine" })], products, blankPlRow);
    expect(r.applied).toHaveLength(5);
    expect(r.rows).toHaveLength(3);
    expect(r.rows[0]).toMatchObject({ product_id: "p4", sku: "SPC-BP-550", unit: "KGM", unit_price: "6.20", moq: "500" });
    expect(r.rows[1]).toMatchObject({ product_id: "unknown", sku: "SKU-9", product_name: "Nine", unit_price: "9.10" });
    expect(Object.values(r.sourced).sort()).toEqual(["6.20", "9.10"]);
    // The grid the caller held is not changed.
    expect(rows[0]!.unit_price).toBe("");
  });

  it("adds a row when no blank one is left", () => {
    const full: PlRow = { ...blankPlRow(), product_id: "p4", sku: "SPC-BP-550", unit_price: "1" };
    const r = applyPriceListLines([full], [f("lines.1.unit_price", "2.5")], products, blankPlRow);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[1]!.unit_price).toBe("2.5");
  });

  it("skips a product it cannot name", () => {
    const r = applyPriceListLines([blankPlRow()], [f("lines.0.product_id", "unknown")], products, blankPlRow);
    expect(r.applied).toEqual([]);
    expect(r.rows[0]!.product_id).toBeNull();
  });
});
