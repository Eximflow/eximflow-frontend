/** Inbox over the real API: typed client, real paths from openapi.json. */
import { api } from "@/lib/api/core";
import type { InboxApi } from "./api";
import type { LinkTargetOption } from "./types";

export const inboxHttp: InboxApi = {
  listThreads: (q, signal) => api.get("/inbox/threads", { query: q, signal }),
  getThread: (id, signal) => api.get("/inbox/threads/{thread_id}", { path: { thread_id: id }, signal }),
  updateThread: (id, body, ifMatch) => api.patch("/inbox/threads/{thread_id}", { path: { thread_id: id }, body, ifMatch }),
  linkThread: (id, body, ifMatch) => api.post("/inbox/threads/{thread_id}/link", { path: { thread_id: id }, body, ifMatch, idempotencyKey: false }),
  analysis: (id, signal) => api.get("/inbox/threads/{thread_id}/analysis", { path: { thread_id: id }, signal }),
  draftReply: (id, body, opts) => api.post("/inbox/threads/{thread_id}/draft-reply", { path: { thread_id: id }, body, idempotencyKey: opts?.idempotencyKey }),
  reply: (id, body, opts) => api.post("/inbox/threads/{thread_id}/replies", { path: { thread_id: id }, body, idempotencyKey: opts?.idempotencyKey }),
  messageBody: (messageId, signal) => api.get("/inbox/messages/{message_id}/body", { path: { message_id: messageId }, signal }),
  saveAttachment: (messageId, attachmentId, body) =>
    api.post("/inbox/messages/{message_id}/attachments/{attachment_id}/save", { path: { message_id: messageId, attachment_id: attachmentId }, body }),
  linkTargets: async (q, signal) => {
    const [ships, orders] = await Promise.all([
      api.get("/shipments", { query: { q, limit: 10 }, signal }),
      api.get("/orders/sales-orders", { query: { q, limit: 10 }, signal }),
    ]);
    const orderItems = "items" in orders ? orders.items : [];
    return [
      ...ships.items.map((s): LinkTargetOption => ({ kind: "shipment", id: s.id, label: s.ref, line: [s.customer_name, s.pol && s.pod ? `${s.pol} → ${s.pod}` : null].filter(Boolean).join(" · ") })),
      ...orderItems.map((o): LinkTargetOption => ({ kind: "order", id: o.id, label: o.ref, line: [o.customer_name, o.customer_po_number ? `PO ${o.customer_po_number}` : null].filter(Boolean).join(" · ") })),
    ];
  },
};
