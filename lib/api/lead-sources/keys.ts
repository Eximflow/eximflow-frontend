import { opKey } from "@/lib/api/core/ops";

/** Query keys (first segment = the API domain, so `["lead-sources"]` refreshes lists and details). */
export const leadSourceKeys = {
  all: ["lead-sources"] as const,
  list: (includeArchived: boolean) => [...opKey("list_lead_sources", { query: { include_archived: includeArchived || undefined } }), "infinite"] as const,
};
