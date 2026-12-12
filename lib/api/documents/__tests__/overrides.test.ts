import { describe, expect, it } from "vitest";
import { allowed, apply, carried, changes, diff, exists, flatten, lockReason, OverrideError, pathLabel, valueAt, withOverride, withoutOverride } from "../logic/overrides";
import type { Json } from "../types";

const base: Record<string, Json> = {
  doc_type: "CI",
  doc_number: "INV/0409/26",
  doc_date: "2026-12-01",
  master: {
    consignee_lines: ["TO THE ORDER OF DEMO NORDBANK AG", "HAMBURG"],
    notify_lines: [],
    payment_terms: "LC at sight",
    customer_po_number: null,
    bank: { iban: "DE89370400440532013000" },
    totals: { total: "42504.00" },
    lines: [
      { line_no: 1, description: "Titanium dioxide", unit_price: "2310.00", amount: "42504.00", marks: "RCH 1-736", id: "l1" },
      { line_no: 2, description: "Samples", unit_price: "0", amount: "0", marks: null, id: "l2" },
    ],
  },
};

describe("which paths a person may change (ADR 0095)", () => {
  it("allows ordinary values and refuses identity, company, bank, LC, money and ids", () => {
    expect(allowed("master.consignee_lines")).toBe(true);
    expect(allowed("master.lines.0.marks")).toBe(true);
    expect(allowed("doc_date")).toBe(true);
    for (const p of ["doc_number", "doc_type", "master.bank.iban", "master.lc.amount", "master.totals.total", "master.currency", "master.seller.name", "master.lines.0.unit_price", "master.lines.0.amount", "master.lines.1.id"]) {
      expect(allowed(p)).toBe(false);
    }
  });

  it("refuses malformed paths and matches prefixes on whole segments only", () => {
    expect(allowed("Master.Notes")).toBe(false);
    expect(allowed("master..notes")).toBe(false);
    expect(allowed("master.banking_note")).toBe(true); // not "master.bank"
  });

  it("explains why a path is read-only", () => {
    expect(lockReason("master.bank.iban")).toBe("bank");
    expect(lockReason("master.lc.goods_description")).toBe("lc");
    expect(lockReason("master.lines.0.unit_price")).toBe("money");
    expect(lockReason("master.seller.name")).toBe("company");
    expect(lockReason("doc_number")).toBe("identity");
    expect(lockReason("master.lines.0.id")).toBe("record");
    expect(lockReason("master.notify_lines")).toBeNull();
  });
});

describe("apply", () => {
  it("sets every override over master data without touching the input", () => {
    const out = apply(base, { "master.lines.0.marks": "RCH/HAM 1-736", "master.customer_po_number": "PO-1" });
    expect(valueAt(out, "master.lines.0.marks")).toBe("RCH/HAM 1-736");
    expect(valueAt(out, "master.customer_po_number")).toBe("PO-1");
    expect(valueAt(base, "master.lines.0.marks")).toBe("RCH 1-736");
  });

  it("refuses denied paths (override_path) before unknown ones, listing them sorted", () => {
    try {
      apply(base, { "master.totals.total": "1", "master.bank.iban": "x", "master.nope": 1 });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(OverrideError);
      expect((e as OverrideError).code).toBe("override_path");
      expect((e as OverrideError).paths).toEqual(["master.bank.iban", "master.totals.total"]);
    }
  });

  it("refuses paths that don't exist (override_unknown): nothing is invented, no index past the end", () => {
    expect(() => apply(base, { "master.lines.2.marks": "x" })).toThrow(/override_unknown/);
    expect(() => apply(base, { "master.new_field": "x" })).toThrow(/override_unknown/);
    expect(exists(base, "master.customer_po_number")).toBe(true); // null still counts
  });
});

describe("carried, changes, diff", () => {
  it("keeps overrides that still apply on revision and reports the dropped ones", () => {
    const next = structuredClone(base);
    ((next.master as Record<string, Json>).lines as Json[]).pop();
    const { kept, dropped } = carried(next, { "master.lines.0.marks": "A", "master.lines.1.marks": "B", "master.bank.iban": "C" });
    expect(kept).toEqual({ "master.lines.0.marks": "A" });
    expect(dropped).toEqual(["master.bank.iban", "master.lines.1.marks"]);
  });

  it("lists old → new only where values differ", () => {
    const after = apply(base, { "master.payment_terms": "LC at sight", "master.lines.0.marks": "NEW" });
    expect(changes(base, after, ["master.payment_terms", "master.lines.0.marks"])).toEqual([{ path: "master.lines.0.marks", old: "RCH 1-736", new: "NEW" }]);
  });

  it("flattens to leaves (plain lists are one leaf) and diffs two versions field by field", () => {
    const flat = flatten(base);
    expect(flat["master.consignee_lines"]).toEqual(["TO THE ORDER OF DEMO NORDBANK AG", "HAMBURG"]);
    expect(flat["master.lines.1.description"]).toBe("Samples");
    const after = apply(base, { "master.consignee_lines": ["DEMO CHEMIE"], doc_date: "2026-12-02" });
    expect(diff(base, after).map((c) => c.path)).toEqual(["doc_date", "master.consignee_lines"]);
  });
});

describe("editing helpers", () => {
  it("setting a value back to master data removes the override", () => {
    const o = withOverride(base, {}, "master.payment_terms", "Net 30");
    expect(o).toEqual({ "master.payment_terms": "Net 30" });
    expect(withOverride(base, o, "master.payment_terms", "LC at sight")).toEqual({});
    expect(withoutOverride(o, "master.payment_terms")).toEqual({});
  });

  it("labels paths for people", () => {
    expect(pathLabel("master.lines.0.marks")).toBe("Line 1 · Marks");
    expect(pathLabel("master.consignee_lines")).toBe("Consignee lines");
    expect(pathLabel("doc_date")).toBe("Doc date");
  });
});
