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

describe("money at risk stream", () => {
  it("money_at_risk.refreshed refreshes the lists and the dashboard", async () => {
    await import("..");
    const { keysForEvent } = await import("@/lib/api/stream/registry");
    const keys = keysForEvent({ type: "money_at_risk.refreshed", subject_type: null, subject_id: null, payload: {} } as never);
    expect(keys).toContainEqual(["money-at-risk"]);
    expect(keys).toContainEqual(["dashboards"]);
  });
});
