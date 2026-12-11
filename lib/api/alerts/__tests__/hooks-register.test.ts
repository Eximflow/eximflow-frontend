import { describe, expect, it } from "vitest";
import { hasMockOp } from "@/lib/api/core/ops";
// Only the hooks module is imported: that is all the screens import, and in mock mode it must be enough.
import { useAlertCount, useAlerts, useAssignAlert, useSnoozeAlert, useUnsnoozeAlert } from "../hooks";

describe("alerts hooks", () => {
  it("importing the hooks alone registers the mock operations", () => {
    for (const hook of [useAlerts, useAlertCount, useSnoozeAlert, useUnsnoozeAlert, useAssignAlert]) expect(hook).toBeTypeOf("function");
    for (const op of ["list_alerts", "count_alerts", "snooze_alert", "unsnooze_alert", "assign_alert"] as const) expect(hasMockOp(op)).toBe(true);
  });
});
