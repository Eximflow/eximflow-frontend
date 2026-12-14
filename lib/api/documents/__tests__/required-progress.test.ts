import { expect, it } from "vitest";
import { requiredProgress } from "../logic/required-progress";

it("keeps optional items out of both sides of the required count", () => {
  const docs = Array.from({ length: 10 }, () => ({ level: "mandatory", status: "missing" }));
  docs.push({ level: "conditional", status: "approved" });
  expect(requiredProgress(docs)).toEqual({ done: 0, total: 10, pct: 0 });
  docs[0].status = "approved";
  docs[1].status = "waived";
  expect(requiredProgress(docs)).toEqual({ done: 2, total: 10, pct: 20 });
  expect(requiredProgress([])).toEqual({ done: 0, total: 0, pct: 0 });
});
