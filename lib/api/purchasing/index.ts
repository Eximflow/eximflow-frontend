/**
 * Purchasing (screen group G: PO-01…PO-05). Purchase orders on /orders/purchase-orders; supplier advances on
 * /outgoing-payments (recorded, never sent). Screens use ./hooks.
 */
import { getApiMode } from "@/lib/api/core/config";
import { defineMockOp, hasMockOp, opKey } from "@/lib/api/core/ops";
import { mockResponse } from "@/lib/api/core/mock";
import { registerStreamInvalidation } from "@/lib/api/stream/registry";
import { newId, nowIso, todayIso, versionFrom } from "@/lib/api/products/mock-kit";
import type { PurchaseOrderBoardParams, PurchaseOrderListParams, PurchasingApi } from "./api";
import { httpPurchasingApi } from "./http";
import { createPayment, generateMockPoDocument, getPayment, listPaymentsOp, mockPurchasingApi as m, transitionPayment, updatePayment } from "./mock";
import type { PurchaseOrderBoard, PurchaseOrderPage } from "./types";

export type * from "./types";
export type * from "./api";
export * from "./logic";
export { httpPurchasingApi } from "./http";
export { mockPurchasingApi, resetPurchasingMock, registerPurchaseOrderDependents, mockPurchaseOrder, mockPurchaseOrders } from "./mock";
export { SALES_ORDERS, SHIPMENTS } from "./fixtures";

export function purchasingApi(): PurchasingApi {
  return getApiMode() === "http" ? httpPurchasingApi : m;
}

let registered = false;
export function registerPurchasingMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_purchase_orders", ({ query }) => (query?.group_by ? m.board({ ...query, group_by: query.group_by }) : m.list(query ?? {})) as Promise<PurchaseOrderPage | PurchaseOrderBoard>);
  defineMockOp("get_purchase_order", ({ path }) => m.get(path!.purchase_order_id));
  defineMockOp("create_purchase_order", ({ body }) => m.create(body!));
  defineMockOp("update_purchase_order", ({ path, body, ifMatch }) => m.update(path!.purchase_order_id, body!, versionFrom(ifMatch)));
  defineMockOp("transition_purchase_order", ({ path, body, ifMatch }) => m.transition(path!.purchase_order_id, body!, ifMatch ? versionFrom(ifMatch) : null));
  defineMockOp("delete_purchase_order", async ({ path, ifMatch }) => void (await m.archive(path!.purchase_order_id, versionFrom(ifMatch))));
  defineMockOp("restore_purchase_order", ({ path }) => m.restore(path!.purchase_order_id));
  defineMockOp("list_outgoing_payments", ({ query }) => listPaymentsOp(query ?? {}));
  defineMockOp("create_outgoing_payment", ({ body }) => createPayment(body!));
  defineMockOp("get_outgoing_payment", ({ path }) => getPayment(path!.outgoing_payment_id));
  defineMockOp("update_outgoing_payment", ({ path, body, ifMatch }) => updatePayment(path!.outgoing_payment_id, body!, versionFrom(ifMatch)));
  defineMockOp("transition_outgoing_payment", ({ path, body, ifMatch }) => transitionPayment(path!.outgoing_payment_id, body!, versionFrom(ifMatch)));
  // PO-03: generate the supplier PO and send it. The documents and messages modules own these operations; these
  // stand in only until they register theirs.
  if (!hasMockOp("generate_document"))
    defineMockOp("generate_document", ({ body }) => {
      if (body?.type !== "SUPPLIER_PO" || !body.purchase_order_id) throw new Error("Not available in demo");
      const doc = generateMockPoDocument(body.purchase_order_id);
      return mockResponse({ id: doc.generated_document_id, lineage_id: doc.document_id, document_id: doc.document_id, doc_number: doc.doc_number, document_version: doc.document_version, document_type_code: "SUPPLIER_PO", document_type_name: "Purchase order", status: "proposed", doc_date: todayIso(), created_at: doc.created_at, issued_at: null, filename: `${doc.doc_number}-v${doc.document_version}.pdf`, mime_type: "application/pdf", locale: "en", template_id: body.template_id ?? null, template_ref: "supplier_po@1", variant: "standard", purchase_order_id: body.purchase_order_id, sales_order_id: null, shipment_id: null, quotation_id: null, approval_id: null, approval_status: null, blocking_count: 0, check_run_id: null, ai_explanation: null, ai_run_id: null, findings: [] } as never);
    });
  if (!hasMockOp("send_message"))
    defineMockOp("send_message", ({ body }) =>
      mockResponse({ id: newId(0x49), outbox_item_id: newId(0x4a), approval_id: newId(0x4b), attachments: [], body: body?.body ?? "", channel: body?.channel ?? "email", contacts: [], created_at: nowIso(), error: null, party_id: body?.party_id ?? "", party_name: null, send_at: body?.send_at ?? null, sent_at: null, sent_by: null, status: "queued", status_label: "Queued", subject: body?.subject ?? null, subject_id: body?.subject_id ?? "", subject_type: body?.subject_type ?? "purchase_order", template_id: null, thread_id: null, undo_until: new Date(Date.now() + 30_000).toISOString(), whatsapp_template_name: null } as never),
    );
}
registerPurchasingMockOps();

/** Keys under the operations' domain ("orders"), narrowed to purchase orders so sales lists don't refetch. */
export const purchasingKeys = {
  all: ["orders", "list_purchase_orders"] as const,
  list: (q: PurchaseOrderListParams = {}) => [...opKey("list_purchase_orders", { query: q }), "infinite"] as const,
  board: (q: PurchaseOrderBoardParams) => opKey("list_purchase_orders", { query: q }),
  detail: (id: string) => opKey("get_purchase_order", { path: { purchase_order_id: id } }),
  payments: (id: string) => ["outgoing-payments", "purchase_order", id] as const,
};

/**
 * Live updates. The default rule refetches `["purchase-orders"]` (DOMAIN_OF), but these queries live under the
 * operations' `orders` domain, narrowed to purchase orders so sales lists don't refetch; supplier payments refetch on `outgoing_payment.` events.
 */
let streamRegistered = false;
export function registerPurchasingStream(): void {
  if (streamRegistered) return;
  streamRegistered = true;
  registerStreamInvalidation("purchase_order.", (e) => [purchasingKeys.all, e.subject_id ? purchasingKeys.detail(e.subject_id) : ["orders", "get_purchase_order"]]);
  registerStreamInvalidation("outgoing_payment.", () => [["outgoing-payments"]]);
}
registerPurchasingStream();
