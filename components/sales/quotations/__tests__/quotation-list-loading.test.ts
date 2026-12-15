import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("keeps the board drag handlers off the initial list path and the keyboard dialog eager", () => {
  const source = readFileSync("components/sales/quotations/quotations-screen.tsx", "utf8");
  expect(source).not.toMatch(/from ["'](?:@\/components\/views(?:\/board)?|\.\.\/stage-moves)["']/);
  expect(source).toContain('import("./quotation-board")');
  expect(source).toContain('from "./new-quotation-dialog"');
});

it("loads party adapters only for quotation creation with a preselected buyer", () => {
  const source = readFileSync("components/sales/quotations/quotations-screen.tsx", "utf8");
  expect(source).not.toContain("@/lib/api/parties/");
  expect(source).toContain('import("./buyer-quotation-dialog")');
});
