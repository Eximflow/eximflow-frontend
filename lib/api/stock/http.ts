/**
 * HTTP adapter for stock. Lot and stock reads (GET /stock, /lots, /lots/{id}) use the typed client and return the
 * backend's schema types as they are. Receipt writes, lot writes and inspections are still MOCK (not wired to the
 * contract yet): the paths the plan names, with the same conventions (cursor pages, If-Match, Idempotency-Key).
 */
import { etagFor } from "@/lib/api/core/etag";
import { request } from "@/lib/api/core/http";
import { api } from "@/lib/api/core/typed";
import { ApiError } from "@/lib/api/core/errors";
import type { StockApi } from "./api";
import { locationNames, type LocationNames, receiptFromApi, warehouseFromApi, type RealLocation, type RealReceipt } from "./real";
import type { GoodsReceipt, Inspection, LotCoa, LotDetail, Page } from "./types";

const enc = encodeURIComponent;

/** Warehouses for the filter: a role that may not read locations (403) or a workspace without any (404) gets none; any other failure is reported. */
const loadWarehouses = (signal?: AbortSignal) =>
  request<{ items: RealLocation[] }>("/locations", { query: { kind: "warehouse", limit: 200 }, signal })
    .then((p) => p.items.map(warehouseFromApi))
    .catch((e) => {
      if (e instanceof ApiError && (e.status === 403 || e.status === 404)) return [];
      throw e;
    });

/**
 * Location names for the lots and receipts rows: every live location kind (a lot may sit in a plant or branch), looked
 * up once and shared for a minute. The adapters have no QueryClient to hand, so this is a small module cache. Naming
 * is a nicety: on any failure the rows fall back to their bin label and the list still loads.
 */
const NAMES_TTL_MS = 60_000;
let namesCache: { at: number; value: Promise<LocationNames> } | null = null;
export const resetLocationNames = (): void => {
  namesCache = null;
};
const names = (): Promise<LocationNames> => {
  if (namesCache && Date.now() - namesCache.at < NAMES_TTL_MS) return namesCache.value;
  const value = request<{ items: RealLocation[] }>("/locations", { query: { limit: 200 } })
    .then((p) => locationNames(p.items.map(warehouseFromApi)))
    .catch((): LocationNames => {
      if (namesCache?.value === value) namesCache = null;
      return new Map();
    });
  namesCache = { at: Date.now(), value };
  return value;
};

export const httpStockApi: StockApi = {
  // Warehouses are locations of kind warehouse; the same lookup names the rows' warehouses.
  warehouses: loadWarehouses,
  // The list rows have no lines or warehouse filter; the backend filters by purchase order, status and cursor.
  receipts: (query = {}, signal) =>
    request<Page<RealReceipt>>("/goods-receipts", { query: { purchase_order_id: query.purchase_order_id, status: query.status, cursor: query.cursor, limit: query.limit }, signal }).then(async (p) => {
      const n = await names();
      return { ...p, items: p.items.map((r) => receiptFromApi(r, n)) };
    }),
  receipt: (id, signal) => Promise.all([request<RealReceipt>(`/goods-receipts/${enc(id)}`, { signal }), names()]).then(([r, n]) => receiptFromApi(r, n)),
  // MOCK: POST /goods-receipts not in openapi.json
  createReceipt: (body, opts) => request<GoodsReceipt>("/goods-receipts", { method: "POST", body, idempotencyKey: opts?.idempotencyKey }),
  // MOCK: PATCH /goods-receipts/{id} not in openapi.json
  updateReceipt: (id, body, version) => request<GoodsReceipt>(`/goods-receipts/${enc(id)}`, { method: "PATCH", body, ifMatch: etagFor(version) }),
  // MOCK: POST /goods-receipts/{id}/reverse not in openapi.json
  reverseReceipt: (id, reason, version) => request<GoodsReceipt>(`/goods-receipts/${enc(id)}/reverse`, { method: "POST", body: { reason }, ifMatch: etagFor(version), idempotencyKey: false }),
  locationNames: () => names(),
  stock: (query = {}, signal) =>
    api.get("/stock", {
      query: { group_by: query.group_by ?? "product", product_id: query.product_id, location_id: query.location_id, expiring_within_days: query.expiring_within_days, include_empty: query.include_empty, cursor: query.cursor, limit: query.limit },
      signal,
    }),
  lots: (query = {}, signal) =>
    api.get("/lots", {
      query: { q: query.q, product_id: query.product_id, location_id: query.location_id, status: query.status ? [query.status] : undefined, expiring_within_days: query.expiring_within_days, with_stock: query.include_empty ? undefined : true, cursor: query.cursor, limit: query.limit },
      signal,
    }),
  lot: (lot_id, signal) => api.get("/lots/{lot_id}", { path: { lot_id }, signal }),
  // TRANSITIONAL: removed by the QC-02 follow-up. The backend keeps results on inspections, so the lot has none.
  lotCoa: async (lotId): Promise<LotCoa> => ({ lot_id: lotId, results: [], coa_document_id: null }),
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
