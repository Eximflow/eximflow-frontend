import { describe, expect, it } from "vitest";
import { rowsFixture } from "../fixtures";
import { searchRows } from "../logic";

describe("Operations search", () => {
  const rows = rowsFixture();

  it("matches ref, customer, cargo and ports, ignoring case", () => {
    expect(searchRows(rows, "exp-0409").map((r) => r.ref)).toEqual(["EXP-0409"]);
    expect(searchRows(rows, "chemie").map((r) => r.ref)).toEqual(["EXP-0418"]);
    expect(searchRows(rows, "crankshafts").map((r) => r.ref)).toEqual(["EXP-0421"]);
    expect(searchRows(rows, "AEJEA").map((r) => r.ref)).toEqual(["EXP-0402"]);
  });

  it("needs every word to match, and an empty query keeps everything", () => {
    expect(searchRows(rows, "INNSA chemie").map((r) => r.ref)).toEqual(["EXP-0418"]);
    expect(searchRows(rows, "  ")).toHaveLength(rows.length);
    expect(searchRows(rows, "nothing like this")).toEqual([]);
  });
});
