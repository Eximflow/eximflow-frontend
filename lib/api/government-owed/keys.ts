import { opKey } from "@/lib/api/core/ops";

/** The query for the groups: `group` repeated, nothing when every group is wanted. */
export function governmentOwedQuery(groups: readonly string[] = []) {
  return groups.length ? { group: [...groups] } : {};
}

/** Query keys (first segment = the API domain, `money-at-risk`, so a money-at-risk refresh reaches them too). */
export const governmentOwedKeys = {
  all: ["money-at-risk"] as const,
  list: (groups: readonly string[] = []) => opKey("owed_by_government", { query: governmentOwedQuery(groups) }),
};
