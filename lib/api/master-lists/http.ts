import { api } from "@/lib/api/core/typed";
import type { MasterEntry, MasterListsApi } from "./api";

/** Most pages one list follows; a workspace's own codes fit in one or two. */
const MAX_PAGES = 20;

/** Custom list entries (SET-10) on the typed client. The standard lists are the `/reference/*` operations in `lib/api/reference`. */
export const masterListsHttp: MasterListsApi = {
  async list(kind, query = {}) {
    const items: MasterEntry[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await api.get("/master-lists/{kind}", { path: { kind }, query: { ...(query.include_archived ? { include_archived: true } : {}), limit: 200, ...(cursor ? { cursor } : {}) } });
      items.push(...res.items);
      if (!res.next_cursor) return { items, next_cursor: null };
      cursor = res.next_cursor;
    }
    return { items, next_cursor: cursor ?? null };
  },
  create: (kind, body, opts) => api.post("/master-lists/{kind}", { path: { kind }, body, idempotencyKey: opts?.idempotencyKey }),
  update: (kind, entry_id, body, ifMatch) => api.patch("/master-lists/{kind}/{entry_id}", { path: { kind, entry_id }, body, ifMatch }),
  archive: async (kind, entry_id, ifMatch) => {
    await api.delete("/master-lists/{kind}/{entry_id}", { path: { kind, entry_id }, ifMatch });
  },
  restore: (kind, entry_id) => api.post("/master-lists/{kind}/{entry_id}/restore", { path: { kind, entry_id } }),
};
