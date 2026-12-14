import { expect, it } from "vitest";
import { afterDeadline } from "../reminder";

it("only flags reminders strictly after the deadline, comparing instants across time zones", () => {
  const due = "2026-12-16T12:00:00+05:30";
  expect(afterDeadline(due, "2026-12-16T06:29:00Z")).toBe(false);
  expect(afterDeadline(due, "2026-12-16T06:30:00Z")).toBe(false);
  expect(afterDeadline(due, "2026-12-17T06:30:00Z")).toBe(true);
  expect(afterDeadline(null, due)).toBe(false);
  expect(afterDeadline(due, null)).toBe(false);
});
