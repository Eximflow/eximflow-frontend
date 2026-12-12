/** Payments mock adapter over the shared money mock database, the switchable adapter, and mock-op handlers. */
import { defineMockOp } from "@/lib/api/core/ops";
import { mocked, switchable } from "./adapter";
import * as m from "./mock";
import type { PaymentsApi } from "./api";
import { paymentsHttp } from "./http";

export const paymentsMock: PaymentsApi = {
  summary: () => mocked(() => m.summary()),
  ageing: (q) => mocked(() => m.ageing(q)),
  settings: () => mocked(() => m.getSettings()),
  updateSettings: (body, version) => mocked(() => m.updateSettings(body, version)),
  forwards: (q) => mocked(() => m.listForwards(q)),
  forward: (id) => mocked(() => m.getForward(id)),
  bookForward: (body) => mocked(() => m.bookForward(body)),
  utiliseForward: (id, body, version) => mocked(() => m.utiliseForward(id, body, version)),
  rolloverForward: (id, body, version) => mocked(() => m.rolloverForward(id, body, version)),
  cancelForward: (id, body, version) => mocked(() => m.cancelForward(id, body, version)),
  undoForwardUtilisation: (id, utilisationId, reason, version) => mocked(() => m.undoForwardUtilisation(id, utilisationId, reason, version)),
  vendorBills: (q) => mocked(() => m.listVendorBills(q)),
  vendorBill: (id) => mocked(() => m.getVendorBill(id)),
  createVendorBill: (body) => mocked(() => m.createVendorBill(body)),
  updateVendorBill: (id, body, version) => mocked(() => m.updateVendorBill(id, body, version)),
  archiveVendorBill: (id, version) => mocked(() => m.archiveVendorBill(id, version)),
  transitionVendorBill: (id, body, version) => mocked(() => m.transitionVendorBill(id, body, version)),
  shipmentMargin: (id) => mocked(() => m.shipmentMargin(id)),
  salesOrderMargin: (id) => mocked(() => m.salesOrderMargin(id)),
};

export const paymentsApi: PaymentsApi = switchable({ mock: paymentsMock, http: paymentsHttp });

let registered = false;

export function registerPaymentsMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("payments_summary", () => mocked(() => m.summary()));
  defineMockOp("payments_ageing", ({ query }) => mocked(() => m.ageing(query)));
  defineMockOp("get_payment_settings", () => mocked(() => m.getSettings()));
  defineMockOp("update_payment_settings", ({ body, ifMatch }) => mocked(() => m.updateSettings(body!, ifMatch)));
}
