import { addDays, weekStart } from "@/lib/dates";
import type { FilterClause } from "@/components/patterns/list/filters";

// Task due buckets use Monday through Sunday. Keep overdue days out of this shortcut.
export function dueThisWeek(today: string): FilterClause {
  return { field: "due", op: "between", values: [today, addDays(weekStart(today, 1), 6)] };
}
