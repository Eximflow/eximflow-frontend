import { describe, expect, it } from "vitest";
import { chainSources, outOfDateDocumentIds, reissuable, type StaleFact, type StaleSource } from "../mock-out-of-date";

const fact = (over: Partial<StaleFact> = {}): StaleFact => ({ status: "issued", out_of_date: true, is_current: true, ...over });
const source = (facts: Record<string, StaleFact>, sets: Record<string, string[]> = {}): StaleSource => ({ fact: (id) => facts[id], setItems: (id) => sets[id] ?? [] });

describe("send-time out of date (#551, copies BE out_of_date_documents + reissuable)", () => {
  it("reissuable: issued, current and flagged, nothing else", () => {
    expect(reissuable(fact())).toBe(true);
    expect(reissuable(fact({ status: "proposed" }))).toBe(false);
    expect(reissuable(fact({ status: "superseded" }))).toBe(false);
    expect(reissuable(fact({ is_current: false }))).toBe(false);
    expect(reissuable(fact({ out_of_date: false }))).toBe(false);
    expect(reissuable(undefined)).toBe(false);
  });

  it("flags attached documents in attachment order; uploads and drafts never count", () => {
    const s = source({ a: fact(), b: fact({ out_of_date: false }), c: fact(), d: fact({ status: "proposed" }) });
    expect(outOfDateDocumentIds(["c", "b", "a", "d", "upload"], s)).toEqual(["c", "a"]);
    expect(outOfDateDocumentIds([], s)).toEqual([]);
  });

  it("a merged set file expands to its out-of-date items, sorted after the attached ones", () => {
    const s = source({ i1: fact(), i2: fact({ out_of_date: false }), i3: fact(), own: fact() }, { merged: ["i3", "i2", "i1"] });
    expect(outOfDateDocumentIds(["merged", "own"], s)).toEqual(["merged", "own", "i1", "i3"]);
    // no out-of-date item: the merged file is not flagged either
    expect(outOfDateDocumentIds(["merged"], source({ i2: fact({ out_of_date: false }) }, { merged: ["i2"] }))).toEqual([]);
    // a superseded item does not count
    expect(outOfDateDocumentIds(["merged"], source({ i1: fact({ is_current: false }) }, { merged: ["i1"] }))).toEqual([]);
  });

  it("chains sources: the first fact wins, set items add up", () => {
    const chained = chainSources(source({ a: fact({ out_of_date: false }) }, { m: ["x"] }), source({ a: fact(), x: fact() }, { m: ["y"] }));
    expect(chained.fact("a")?.out_of_date).toBe(false);
    expect(chained.setItems("m")).toEqual(["x", "y"]);
  });
});
