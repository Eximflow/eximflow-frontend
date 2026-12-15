/** Sales orders over the typed operations (real paths and schema types from openapi.json). */
import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import { isApiError } from "@/lib/api/core/errors";
import type { SalesOrderBoard, SalesOrderPage } from "@/lib/api/sales/types";
import type { SalesOrdersApi } from "./api";
import { pickValue } from "./logic";

const ifMatch = (version?: number) => (version === undefined ? undefined : etagFor(version));
const path = (sales_order_id: string) => ({ sales_order_id });

export const salesOrdersHttp: SalesOrdersApi = {
  list: async (query) => (await callOp("list_sales_orders", { query })) as SalesOrderPage,
  board: async (query) => (await callOp("list_sales_orders", { query })) as SalesOrderBoard,
  get: (id) => callOp("get_sales_order", { path: path(id) }),
  create: (body, opts) => callOp("create_sales_order", { body, idempotencyKey: opts?.idempotencyKey }),
  update: (id, body, version) => callOp("update_sales_order", { path: path(id), body, ifMatch: etagFor(version) }),
  archive: async (id, version) => {
    await callOp("delete_sales_order", { path: path(id), ifMatch: etagFor(version) });
  },
  restore: (id) => callOp("restore_sales_order", { path: path(id) }),
  transition: (id, body, version) => callOp("transition_sales_order", { path: path(id), body, ifMatch: ifMatch(version) }),
  amend: (id, body, version) => callOp("amend_sales_order", { path: path(id), body, ifMatch: etagFor(version) }),
  versions: (id) => callOp("list_sales_order_versions", { path: path(id) }),
  cancelLine: (id, lineId, body, version) => callOp("cancel_sales_order_line", { path: { sales_order_id: id, line_id: lineId }, body, ifMatch: ifMatch(version) }),
  fulfilment: (id) => callOp("get_sales_order_fulfilment", { path: path(id) }),
  requiredDocuments: (id, mode) => callOp("get_sales_order_requirements", { path: path(id), query: { mode } }),
  payments: async (id) => {
    // Neither list filters by order: read the buyer's invoices and the LCs, keep the ones on this order.
    const so = await callOp("get_sales_order", { path: path(id) });
    const [inv, lcs] = await Promise.all([callOp("list_invoices", { query: { customer_id: so.customer_id, limit: 200 } }), callOp("list_letters_of_credit", { query: { limit: 200, role: "beneficiary" } })]);
    const invoices = "items" in inv ? inv.items.filter((i) => i.sales_order_id === id) : [];
    const letters_of_credit = lcs.items.filter((l) => l.sales_order_id === id || (l.links ?? []).some((k) => k.subject_type === "sales_order" && k.subject_id === id));
    return { invoices, letters_of_credit };
  },
  issueProforma: (id, body, version) => callOp("issue_proforma", { path: path(id), body, ifMatch: ifMatch(version) }),
  createPurchaseOrders: (id, body, opts) => callOp("create_purchase_orders", { path: path(id), body, idempotencyKey: opts?.idempotencyKey }),
  createShipment: async (id, body, picks, opts) => {
    const shipment = await callOp("create_shipment_from_order", { path: path(id), body: { ...body, copy_lines: !picks }, idempotencyKey: opts?.idempotencyKey });
    if (!picks?.length) return shipment;
    // Add the picked lines one by one; each add bumps the shipment's version (If-Match).
    let version = shipment.version;
    const orders = new Map<string, Awaited<ReturnType<typeof salesOrdersHttp.get>>>();
    for (const pick of picks) {
      if (!orders.has(pick.sales_order_id)) orders.set(pick.sales_order_id, await salesOrdersHttp.get(pick.sales_order_id));
      const order = orders.get(pick.sales_order_id)!;
      const line = order.lines.find((l) => l.id === pick.line_id);
      if (!line) continue;
      const lineBody = {
        product_id: line.product_id,
        sales_order_line_id: line.id,
        description: line.description,
        quantity: pick.quantity,
        quantity_unit: line.unit,
        value_amount: pickValue(line, pick.quantity, order.currency),
        value_currency: line.unit_price ? order.currency : null,
      };
      try {
        await callOp("add_line", { path: { shipment_id: shipment.id }, body: lineBody, ifMatch: etagFor(version) });
      } catch (err) {
        if (!isApiError(err, "precondition_failed")) throw err;
        version = (await callOp("get_shipment", { path: { shipment_id: shipment.id } })).version;
        await callOp("add_line", { path: { shipment_id: shipment.id }, body: lineBody, ifMatch: etagFor(version) });
      }
      version += 1;
    }
    return callOp("get_shipment", { path: { shipment_id: shipment.id } }) as unknown as typeof shipment;
  },
  creditExposure: (partyId, orderId) => callOp("get_exposure", { path: { party_id: partyId }, ...(orderId ? { query: { order_id: orderId } } : {}) }),
};
