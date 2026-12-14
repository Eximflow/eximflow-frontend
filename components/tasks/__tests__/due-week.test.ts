import { expect, it } from "vitest";
import { dayKey } from "@/lib/dates";
import { matchClause } from "@/components/patterns/list/filters";
import { dueThisWeek } from "../due-week";

it.each(["2026-12-14", "2026-12-20"])("ends the %s shortcut on Sunday in the workspace", (today) => {
  const matches = (instant: string) => matchClause(dayKey(instant, "Asia/Kolkata"), dueThisWeek(today), {
    id: "due", type: "date", label: "Due", value: (date) => date,
  });
  expect(matches("2026-12-20T18:29:59Z")).toBe(true);
  expect(matches("2026-12-20T18:30:00Z")).toBe(false);
  expect(matches("2026-12-13T18:29:59Z")).toBe(false);
});

it("rolls across the year boundary", () => {
  expect(dueThisWeek("2026-12-31").values).toEqual(["2026-12-31", "2027-01-03"]);
});
