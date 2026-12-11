import { describe, expect, it } from "vitest";
import { hasMockOp } from "@/lib/api/core/ops";
// Only the hooks module is imported: that is all the screens import, and in mock mode it must be enough.
import { useMoneyAtRisk, useRefreshMoneyAtRisk } from "../hooks";

describe("money at risk hooks", () => {
  it("importing the hooks alone registers the mock operations", () => {
    expect(useMoneyAtRisk).toBeTypeOf("function");
    expect(useRefreshMoneyAtRisk).toBeTypeOf("function");
    expect(hasMockOp("money_at_risk")).toBe(true);
    expect(hasMockOp("refresh_money_at_risk")).toBe(true);
  });
});
