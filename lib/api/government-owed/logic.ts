import type { GovernmentOwedLine } from "./types";

/** `?group=a&group=b` as a list in the URL's order; blanks and repeats are dropped. Unknown codes stay (they filter to nothing). */
export function groupsFromParams(params: { getAll(name: string): string[] }): string[] {
  return [...new Set(params.getAll("group").filter((g) => g.trim() !== ""))];
}

/** The current search string with `group` replaced by `groups` (other parameters stay). Empty = every group, no `group`. */
export function paramsWithGroups(params: { toString(): string }, groups: readonly string[]): string {
  const sp = new URLSearchParams(params.toString());
  sp.delete("group");
  for (const g of groups) sp.append("group", g);
  return sp.toString();
}

export function toggleGroup(groups: readonly string[], group: string): string[] {
  return groups.includes(group) ? groups.filter((g) => g !== group) : [...groups, group];
}

/** The current search string for another view: `government` sets `view=government`, `all` clears it; the filters of the old view go. */
export function paramsForView(params: { toString(): string }, view: "all" | "government"): string {
  const sp = new URLSearchParams(params.toString());
  for (const name of ["view", "group", "kind", "order"]) sp.delete(name);
  if (view === "government") sp.set("view", "government");
  return sp.toString();
}

/** Which view the URL asks for. */
export function viewFromParams(params: { get(name: string): string | null }): "all" | "government" {
  return params.get("view") === "government" ? "government" : "all";
}

/** Whether to show "Waiting since today" (the server's `days_waiting` is never negative). */
export const waitingToday = (line: Pick<GovernmentOwedLine, "days_waiting">): boolean => line.days_waiting <= 0;
