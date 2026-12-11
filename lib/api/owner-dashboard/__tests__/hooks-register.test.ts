import { describe, expect, it } from "vitest";
import { hasMockOp } from "@/lib/api/core/ops";
// Only the hooks module is imported: that is all the screen imports, and in mock mode it must be enough.
import { useOwnerDashboard } from "../hooks";

describe("owner dashboard hooks", () => {
  it("importing the hooks alone registers the mock operation", () => {
    expect(useOwnerDashboard).toBeTypeOf("function");
    expect(hasMockOp("owner_dashboard")).toBe(true);
  });
});
