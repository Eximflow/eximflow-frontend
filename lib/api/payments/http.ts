/** Payments over the typed operations; P1 resources call the paths API_PLAN §11 names (not in openapi.json yet). */
import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import { request } from "@/lib/api/core/http";
import type { Query } from "@/lib/api/core/config";
import type { PaymentsApi } from "./api";
import { vendorBillFromApi, vendorBillQueryToApi, type RealVendorBill } from "./real-bills";
import type { ForwardContract, Page, ShipmentMargin, VendorBill } from "./types";

const id = (v: string) => encodeURIComponent(v);
const q = (o: object | undefined) => o as Query | undefined;

export const paymentsHttp: PaymentsApi = {
  summary: () => callOp("payments_summary"),
  ageing: (query) => callOp("payments_ageing", { query }),
  settings: () => callOp("get_payment_settings"),
  updateSettings: (body, version) => callOp("update_payment_settings", { body, ifMatch: version === undefined ? undefined : etagFor(version) }),

  forwards: (query) => callOp("list_fx_contracts", { query }) as Promise<Page<ForwardContract>>,
  forward: (fid) => callOp("get_fx_contract", { path: { fx_contract_id: fid } }),
  bookForward: (body, opts) => callOp("create_fx_contract", { body, idempotencyKey: opts?.idempotencyKey }),
  utiliseForward: (fid, body, version) => callOp("utilise_fx_contract", { path: { fx_contract_id: fid }, body, ifMatch: etagFor(version) }),
  rolloverForward: (fid, body, version) => callOp("rollover_fx_contract", { path: { fx_contract_id: fid }, body, ifMatch: etagFor(version) }),
  cancelForward: (fid, body, version) => callOp("cancel_fx_contract", { path: { fx_contract_id: fid }, body, ifMatch: etagFor(version) }),
  undoForwardUtilisation: (fid, utilisationId, reason, version) =>
    callOp("undo_fx_contract_utilisation", { path: { fx_contract_id: fid, utilisation_id: utilisationId }, query: { reason }, ifMatch: etagFor(version) }),

  // The list maps the backend's real bill rows (no lines or allocations on a list row).
  vendorBills: (query) => {
    const params = vendorBillQueryToApi(query);
    // The backend has no "disputed" status: asking for only that matches nothing (an empty status list would match everything).
    if (query?.status?.length && params.status.length === 0) return Promise.resolve<Page<VendorBill>>({ items: [], next_cursor: null });
    return request<Page<RealVendorBill>>("/vendor-bills", { query: q(params) }).then((p) => ({ ...p, items: p.items.map((r) => ({ ...vendorBillFromApi(r), listed_category: query?.category ?? null })) }));
  },
  vendorBill: (bid) => request<RealVendorBill>(`/vendor-bills/${id(bid)}`).then(vendorBillFromApi),
  // MOCK: POST /vendor-bills not in openapi.json.
  createVendorBill: (body, opts) => request<VendorBill>("/vendor-bills", { method: "POST", body, idempotencyKey: opts?.idempotencyKey }),
  // MOCK: PATCH /vendor-bills/{id} not in openapi.json.
  updateVendorBill: (bid, body, version) => request<VendorBill>(`/vendor-bills/${id(bid)}`, { method: "PATCH", body, ifMatch: etagFor(version) }),
  // MOCK: DELETE /vendor-bills/{id} not in openapi.json.
  archiveVendorBill: (bid, version) => request<VendorBill>(`/vendor-bills/${id(bid)}`, { method: "DELETE", ifMatch: etagFor(version) }),

  // MOCK: GET /shipments/{id}/margin not in openapi.json (API_PLAN §11 MRG-01, status "new").
  shipmentMargin: (sid) => request<ShipmentMargin>(`/shipments/${id(sid)}/margin`),
};
