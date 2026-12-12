import { describe, expect, it } from "vitest";
import { compareDecimals, divDec, decToString, formatDecimal, minorUnits, mulDecimals, parseDecimalInput, sumDecimals, toDec } from "../decimal";
import { clausesToQuery, decodeClause, encodeClause, isComplete, matchAll, matchClause, type FilterField } from "../list/filters";
import { BASE_DEFAULTS, compareValues, decodeSort, encodeSort, parseListParams, serializeListParams } from "../list/url-state";
import { groupRows, sumMoneyList, totalFor } from "../table/totals";

describe("decimal", () => {
  it("adds without float error", () => {
    expect(sumDecimals(["0.1", "0.2"])).toBe("0.3");
    expect(sumDecimals(["12.10", "0.20", null, "x"], 2)).toBe("12.30");
    expect(sumDecimals(["-5.555", "1"], 2)).toBe("-4.56");
  });
  it("multiplies and rounds half away from zero", () => {
    expect(mulDecimals("18.400", "1450.00", 2)).toBe("26680.00");
    expect(mulDecimals("0.125", "1", 2)).toBe("0.13");
    expect(mulDecimals("-0.125", "1", 2)).toBe("-0.13");
    expect(mulDecimals("", "1")).toBeNull();
  });
  it("divides to a scale", () => {
    expect(decToString(divDec(toDec("10")!, toDec("3")!, 4)!)).toBe("3.3333");
    expect(divDec(toDec("1")!, toDec("0")!, 2)).toBeNull();
  });
  it("parses what people type and paste", () => {
    expect(parseDecimalInput("1,234.50")).toBe("1234.50");
    expect(parseDecimalInput("1.234,50")).toBe("1234.50");
    expect(parseDecimalInput("12,5")).toBe("12.5");
    expect(parseDecimalInput("(1,234.5)")).toBe("-1234.5");
    expect(parseDecimalInput("$ 64,200.00")).toBe("64200.00");
    expect(parseDecimalInput("USD 1 200")).toBe("1200");
    expect(parseDecimalInput("12.50-")).toBe("-12.50");
    expect(parseDecimalInput("abc")).toBeNull();
    expect(parseDecimalInput("")).toBeNull();
  });
  it("formats with grouping, including Indian grouping", () => {
    expect(formatDecimal("1234567.5", { scale: 2 })).toBe("1,234,567.50");
    expect(formatDecimal("1234567.5", { scale: 2, locale: "en-IN" })).toBe("12,34,567.50");
    expect(formatDecimal("-42", { scale: 2 })).toBe("−42.00");
  });
  it("knows ISO minor units", () => {
    expect(minorUnits("USD")).toBe(2);
    expect(minorUnits("JPY")).toBe(0);
    expect(minorUnits("KWD")).toBe(3);
  });
  it("compares exactly", () => {
    expect(compareDecimals("10.00", "9.999")).toBe(1);
    expect(compareDecimals("1.10", "1.1")).toBe(0);
  });
});

interface R {
  id: string;
  status: string;
  value: { amount: string; currency: string };
  due: string | null;
  owner: string | null;
  name: string;
}

const fields: FilterField<R>[] = [
  { id: "status", label: "Status", type: "enum", value: (r) => r.status },
  { id: "value", label: "Value", type: "money", value: (r) => r.value.amount },
  { id: "due", label: "Due", type: "date", value: (r) => r.due },
  { id: "owner", label: "Owner", type: "user", value: (r) => r.owner },
  { id: "name", label: "Name", type: "text", value: (r) => r.name },
];
const row: R = { id: "1", status: "booked", value: { amount: "48250.00", currency: "USD" }, due: "2026-12-10", owner: "usr_a", name: "Demo Chemie GmbH" };

describe("filters", () => {
  it("round-trips clauses through the URL, with awkward values", () => {
    const c = { field: "name", op: "contains" as const, values: ["a,b:c"] };
    expect(decodeClause(encodeClause(c))).toEqual(c);
    expect(decodeClause("status:in:planning,booked")).toEqual({ field: "status", op: "in", values: ["planning", "booked"] });
    expect(decodeClause("status:bogus:x")).toBeNull();
    expect(decodeClause("value:between:1")).toBeNull();
    expect(decodeClause("due:empty")).toEqual({ field: "due", op: "empty", values: [] });
  });
  it("matches by type", () => {
    expect(matchClause(row, { field: "status", op: "in", values: ["booked", "x"] }, fields[0])).toBe(true);
    expect(matchClause(row, { field: "status", op: "not_in", values: ["booked"] }, fields[0])).toBe(false);
    expect(matchClause(row, { field: "value", op: "gte", values: ["48250"] }, fields[1])).toBe(true);
    expect(matchClause(row, { field: "value", op: "between", values: ["1000", "40000"] }, fields[1])).toBe(false);
    expect(matchClause(row, { field: "due", op: "before", values: ["2026-12-11"] }, fields[2])).toBe(true);
    expect(matchClause(row, { field: "due", op: "between", values: ["2026-12-01", "2026-12-10"] }, fields[2])).toBe(true);
    expect(matchClause(row, { field: "name", op: "contains", values: ["chemie"] }, fields[4])).toBe(true);
    expect(matchClause({ ...row, due: null }, { field: "due", op: "empty", values: [] }, fields[2])).toBe(true);
  });
  it("resolves 'me' for person fields", () => {
    expect(matchAll(row, [{ field: "owner", op: "in", values: ["me"] }], fields, { me: "usr_a" })).toBe(true);
    expect(matchAll(row, [{ field: "owner", op: "in", values: ["me"] }], fields, { me: "usr_b" })).toBe(false);
  });
  it("relative date windows use today", () => {
    const now = Date.parse("2026-12-05T06:00:00Z");
    expect(matchClause(row, { field: "due", op: "next_days", values: ["7"] }, fields[2], { now })).toBe(true);
    expect(matchClause(row, { field: "due", op: "next_days", values: ["3"] }, fields[2], { now })).toBe(false);
  });
  it("maps clauses to API params", () => {
    expect(
      clausesToQuery(
        [
          { field: "status", op: "in", values: ["a"] },
          { field: "status", op: "in", values: ["b"] },
          { field: "value", op: "between", values: ["1", "2"] },
          { field: "due", op: "after", values: ["2026-12-01"] },
        ],
        fields,
      ),
    ).toEqual({ status: ["a", "b"], value_min: "1", value_max: "2", due_from: "2026-12-02" });
  });
  it("knows when a clause is complete", () => {
    expect(isComplete({ field: "x", op: "between", values: ["1", ""] })).toBe(false);
    expect(isComplete({ field: "x", op: "in", values: [] })).toBe(false);
    expect(isComplete({ field: "x", op: "empty", values: [] })).toBe(true);
  });
});

describe("list URL state", () => {
  it("writes only what differs from the defaults", () => {
    const defaults = { view: "list" as const, sort: [{ id: "eta", desc: false }] };
    const snap = { ...BASE_DEFAULTS, ...defaults };
    expect(serializeListParams(snap, defaults).toString()).toBe("");
    const changed = serializeListParams({ ...snap, view: "board", q: "noor", filters: [{ field: "status", op: "in", values: ["a", "b"] }], group: "status", density: "compact", archived: true }, defaults, new URLSearchParams("id=keep"));
    expect(changed.get("id")).toBe("keep");
    expect(changed.get("v")).toBe("board");
    expect(changed.getAll("f")).toEqual(["status:in:a,b"]);
    expect(changed.get("d")).toBe("c");
    expect(changed.get("arch")).toBe("1");
  });
  it("parses back what it wrote", () => {
    const params = new URLSearchParams("v=board&q=noor&f=status:in:a,b&f=value:gte:100&qf=mine,blocked&g=none&s=-eta,ref&d=c");
    const s = parseListParams(params, { group: "phase" });
    expect(s).toMatchObject({ view: "board", q: "noor", quick: ["mine", "blocked"], group: null, density: "compact" });
    expect(s.filters).toHaveLength(2);
    expect(s.sort).toEqual([{ id: "eta", desc: true }, { id: "ref", desc: false }]);
  });
  it("supports a prefix for a second list on the page", () => {
    const p = serializeListParams({ ...BASE_DEFAULTS, q: "x" }, {}, new URLSearchParams(), "lines");
    expect(p.get("lines.q")).toBe("x");
    expect(parseListParams(p, {}, "lines").q).toBe("x");
    expect(parseListParams(p).q).toBe("");
  });
  it("encodes sort", () => {
    expect(encodeSort(decodeSort("-a,b"))).toBe("-a,b");
  });
  it("compares values for sorting", () => {
    expect(compareValues("10.5", "9")).toBe(1);
    expect(compareValues(null, "a")).toBe(1);
    expect(compareValues({ amount: "2", currency: "USD" }, { amount: "10", currency: "USD" })).toBe(-1);
    expect(compareValues("EXP-0009", "EXP-0010")).toBeLessThan(0);
  });
});

describe("totals and grouping", () => {
  const rows = [
    { id: "a", s: "open", v: { amount: "100.10", currency: "USD" }, b: { amount: "100.10", currency: "USD" } },
    { id: "b", s: "won", v: { amount: "50.05", currency: "EUR" }, b: { amount: "54.20", currency: "USD" } },
    { id: "c", s: "open", v: { amount: "0.01", currency: "USD" }, b: { amount: "0.01", currency: "USD" } },
  ];
  it("sums money per currency", () => {
    expect(sumMoneyList(rows.map((r) => r.v))).toEqual([
      { currency: "USD", amount: "100.11" },
      { currency: "EUR", amount: "50.05" },
    ]);
  });
  it("prefers the base-currency total", () => {
    expect(totalFor(rows, { id: "v", sum: true, money: (r) => r.v, base: (r) => r.b })).toEqual({ kind: "money", amount: "154.31", currency: "USD", base: true });
    expect(totalFor(rows, { id: "v", sum: true, money: (r) => r.v })).toMatchObject({ kind: "mixed" });
  });
  it("groups in a fixed order with Not stated last", () => {
    const g = groupRows([...rows, { id: "d", s: null as unknown as string, v: rows[0].v, b: rows[0].b }], { id: "s", label: "S", value: (r) => r.s, order: ["won", "open"] });
    expect(g.map((x) => x.key)).toEqual(["won", "open", "__none__"]);
    expect(g[1].rows).toHaveLength(2);
  });
});
