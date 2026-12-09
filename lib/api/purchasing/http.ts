/** HTTP adapter for purchasing: the typed client on /orders/purchase-orders; supplier payments on /outgoing-payments. */
import { etagFor } from "@/lib/api/core/etag";
import { api } from "@/lib/api/core/typed";
import type { PurchasingApi } from "./api";
import type { OutgoingPayment, PurchaseOrderBoard, PurchaseOrderPage } from "./types";

export const httpPurchasingApi: PurchasingApi = {
  list: (query = {}, signal) => api.get("/orders/purchase-orders", { query, signal }) as Promise<PurchaseOrderPage>,
  board: (query, signal) => api.get("/orders/purchase-orders", { query, signal }) as Promise<PurchaseOrderBoard>,
  get: (purchase_order_id, signal) => api.get("/orders/purchase-orders/{purchase_order_id}", { path: { purchase_order_id }, signal }),
  create: (body, opts) => api.post("/orders/purchase-orders", { body, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal }),
  update: (purchase_order_id, body, version) => api.patch("/orders/purchase-orders/{purchase_order_id}", { path: { purchase_order_id }, body, ifMatch: etagFor(version) }),
  transition: (purchase_order_id, body, version) =>
    api.post("/orders/purchase-orders/{purchase_order_id}/transitions", { path: { purchase_order_id }, body, ifMatch: version === null ? undefined : etagFor(version), idempotencyKey: false }),
  archive: async (purchase_order_id, version) => {
    await api.delete("/orders/purchase-orders/{purchase_order_id}", { path: { purchase_order_id }, ifMatch: etagFor(version) });
  },
  restore: (purchase_order_id) => api.post("/orders/purchase-orders/{purchase_order_id}/restore", { path: { purchase_order_id } }),


  payments: async (purchase_order_id, signal) => {
    const items: OutgoingPayment[] = [];
    let cursor: string | undefined;
    do {
      const page = await api.get("/outgoing-payments", { query: { purchase_order_id, limit: 200, cursor }, signal });
      items.push(...page.items);
      cursor = page.next_cursor ?? undefined;
    } while (cursor);
    return items;
  },
  createPayment: (body, opts) => api.post("/outgoing-payments", { body, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal }),
  updatePayment: (outgoing_payment_id, body, version) => api.patch("/outgoing-payments/{outgoing_payment_id}", { path: { outgoing_payment_id }, body, ifMatch: etagFor(version) }),
  transitionPayment: (outgoing_payment_id, body, version) =>
    api.post("/outgoing-payments/{outgoing_payment_id}/transitions", { path: { outgoing_payment_id }, body, ifMatch: etagFor(version), idempotencyKey: false }),
};
