/** Cases over the real API: typed client, real paths from openapi.json. */
import { api } from "@/lib/api/core";
import type { CasesApi } from "./api";
import type { CaseLinkOption } from "./types";

export const casesHttp: CasesApi = {
  list: (q, signal) => api.get("/cases", { query: q, signal }),
  get: (id, signal) => api.get("/cases/{case_id}", { path: { case_id: id }, signal }),
  create: (body, opts) => api.post("/cases", { body, idempotencyKey: opts?.idempotencyKey }),
  createFromThread: (threadId, body) => api.post("/inbox/threads/{thread_id}/case", { path: { thread_id: threadId }, body, idempotencyKey: false }),
  update: (id, body, ifMatch) => api.patch("/cases/{case_id}", { path: { case_id: id }, body, ifMatch }),
  addLink: (id, body) => api.post("/cases/{case_id}/links", { path: { case_id: id }, body, idempotencyKey: false }),
  removeLink: (id, linkId) => api.delete("/cases/{case_id}/links/{link_id}", { path: { case_id: id, link_id: linkId } }),
  transition: (id, body, ifMatch) => api.post("/cases/{case_id}/transitions", { path: { case_id: id }, body, ifMatch, idempotencyKey: false }),
  getSettings: (signal) => api.get("/settings/cases", { signal }),
  updateSettings: (body, ifMatch) => api.put("/settings/cases", { body, ifMatch }),
  partyOptions: async (q, signal) => {
    const r = await api.get("/parties", { query: { q: q.trim() || undefined, limit: 8 }, signal });
    return ((r as { items?: { id: string; legal_name?: string; name?: string; country?: string | null }[] }).items ?? []).map((p) => ({ value: p.id, label: (p.legal_name ?? p.name) as string, hint: p.country ?? undefined }));
  },
  linkTargets: async (q, signal) => {
    const needle = q.trim().toLowerCase();
    const query = { q: q.trim() || undefined, limit: 8 };
    const [orders, pos, ships, invoices, returns] = await Promise.all([
      api.get("/orders/sales-orders", { query, signal }),
      api.get("/orders/purchase-orders", { query, signal }),
      api.get("/shipments", { query, signal }),
      api.get("/invoices", { query, signal }),
      api.get("/returns", { query: { limit: 50 }, signal }),
    ]);
    const items = <T,>(r: unknown): T[] => ((r as { items?: T[] }).items ?? []) as T[];
    const out: CaseLinkOption[] = [
      ...items<{ id: string; ref: string; customer_name?: string | null }>(orders).map((o): CaseLinkOption => ({ type: "sales_order", id: o.id, label: o.ref, line: o.customer_name ?? "" })),
      ...items<{ id: string; ref: string; supplier_name?: string | null }>(pos).map((o): CaseLinkOption => ({ type: "purchase_order", id: o.id, label: o.ref, line: o.supplier_name ?? "" })),
      ...items<{ id: string; ref: string; customer_name?: string | null }>(ships).map((s): CaseLinkOption => ({ type: "shipment", id: s.id, label: s.ref, line: s.customer_name ?? "" })),
      ...items<{ id: string; ref: string; customer_name?: string | null }>(invoices).map((i): CaseLinkOption => ({ type: "invoice", id: i.id, label: i.ref, line: i.customer_name ?? "" })),
      ...items<{ id: string; ref: string; buyer_name?: string | null }>(returns)
        .filter((x) => !needle || `${x.ref} ${x.buyer_name ?? ""}`.toLowerCase().includes(needle))
        .slice(0, 8)
        .map((x): CaseLinkOption => ({ type: "return", id: x.id, label: x.ref, line: x.buyer_name ?? "" })),
    ];
    return out;
  },
};
