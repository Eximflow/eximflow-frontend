/**
 * HTTP adapter for stock. None of these endpoints are in openapi.json yet (API_PLAN §6, P1): every call is MOCK,
 * on the paths the plan names, with the same conventions (cursor pages, If-Match, Idempotency-Key).
 */
import { etagFor } from "@/lib/api/core/etag";
import { request } from "@/lib/api/core/http";
import { ApiError } from "@/lib/api/core/errors";
import type { StockApi } from "./api";
import { locationNames, lotDetailFromApi, lotFromApi, receiptFromApi, warehouseFromApi, type RealLocation, type RealLot, type RealLotDetail, type RealReceipt } from "./real";
import type { GoodsReceipt, Inspection, LotDetail, Page, StockRow } from "./types";

const enc = encodeURIComponent;

/** The workspace's warehouses. A role that may not read locations (403) or a workspace without any (404) gets none; any other failure is reported. */
const loadWarehouses = (signal?: AbortSignal) =>
  request<{ items: RealLocation[] }>("/locations", { query: { kind: "warehouse", limit: 200 }, signal })
    .then((p) => p.items.map(warehouseFromApi))
    .catch((e) => {
      if (e instanceof ApiError && (e.status === 403 || e.status === 404)) return [];
      throw e;
    });
const names = (signal?: AbortSignal) => loadWarehouses(signal).then(locationNames);

export const httpStockApi: StockApi = {
  // Warehouses are locations of kind warehouse; the same lookup names the rows' warehouses.
  warehouses: loadWarehouses,
  // The list rows have no lines or warehouse filter; the backend filters by purchase order, status and cursor.
  receipts: (query = {}, signal) =>
    request<Page<RealReceipt>>("/goods-receipts", { query: { purchase_order_id: query.purchase_order_id, status: query.status, cursor: query.cursor, limit: query.limit }, signal }).then(async (p) => {
      const n = await names(signal);
      return { ...p, items: p.items.map((r) => receiptFromApi(r, n)) };
    }),
  receipt: (id, signal) => Promise.all([request<RealReceipt>(`/goods-receipts/${enc(id)}`, { signal }), names(signal)]).then(([r, n]) => receiptFromApi(r, n)),
  // MOCK: POST /goods-receipts not in openapi.json
  createReceipt: (body, opts) => request<GoodsReceipt>("/goods-receipts", { method: "POST", body, idempotencyKey: opts?.idempotencyKey }),
  // MOCK: PATCH /goods-receipts/{id} not in openapi.json
  updateReceipt: (id, body, version) => request<GoodsReceipt>(`/goods-receipts/${enc(id)}`, { method: "PATCH", body, ifMatch: etagFor(version) }),
  // MOCK: POST /goods-receipts/{id}/reverse not in openapi.json
  reverseReceipt: (id, reason, version) => request<GoodsReceipt>(`/goods-receipts/${enc(id)}/reverse`, { method: "POST", body: { reason }, ifMatch: etagFor(version), idempotencyKey: false }),
  // MOCK: GET /stock not in openapi.json
  stock: (query = {}, signal) => request<{ items: StockRow[] }>("/stock", { query: { ...query }, signal }).then((p) => p.items),
  lots: (query = {}, signal) =>
    request<Page<RealLot>>("/lots", {
      query: { q: query.q, product_id: query.product_id, location_id: query.warehouse_id, expiring_within_days: query.expiring_within_days, with_stock: query.include_empty ? undefined : true, cursor: query.cursor, limit: query.limit },
      signal,
    }).then(async (p) => {
      const n = await names(signal);
      return { ...p, items: p.items.map((l) => lotFromApi(l, n)) };
    }),
  lot: (id, signal) => Promise.all([request<RealLotDetail>(`/lots/${enc(id)}`, { signal }), names(signal)]).then(([l, n]) => lotDetailFromApi(l, n)),
  // MOCK: POST /lots not in openapi.json
  createLot: (body, opts) => request<LotDetail>("/lots", { method: "POST", body, idempotencyKey: opts?.idempotencyKey }),
  // MOCK: PATCH /lots/{id} not in openapi.json
  updateLot: (id, body, version) => request<LotDetail>(`/lots/${enc(id)}`, { method: "PATCH", body, ifMatch: etagFor(version) }),
  // MOCK: POST /lots/{id}/allocations not in openapi.json
  allocate: (lotId, body, opts) => request<LotDetail>(`/lots/${enc(lotId)}/allocations`, { method: "POST", body, idempotencyKey: opts?.idempotencyKey }),
  // MOCK: DELETE /lots/{id}/allocations/{alloc_id} not in openapi.json
  deallocate: (lotId, allocationId) => request<LotDetail>(`/lots/${enc(lotId)}/allocations/${enc(allocationId)}`, { method: "DELETE" }),
  // MOCK: GET /inspections not in openapi.json
  inspections: (query = {}, signal) => request<{ items: Inspection[] }>("/inspections", { query: { ...query }, signal }).then((p) => p.items),
  // MOCK: POST /inspections not in openapi.json
  createInspection: (body, opts) => request<Inspection>("/inspections", { method: "POST", body, idempotencyKey: opts?.idempotencyKey }),
};
