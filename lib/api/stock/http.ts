/**
 * HTTP adapter for stock. Goods receipts, lot and stock reads and lot writes (create, update, allocate, release) use the typed
 * client and return the backend's schema types as they are; so do inspections (create with an Idempotency-Key, update with If-Match).
 */
import { etagFor } from "@/lib/api/core/etag";
import { request } from "@/lib/api/core/http";
import { api } from "@/lib/api/core/typed";
import { ApiError } from "@/lib/api/core/errors";
import type { StockApi } from "./api";
import { locationNames, type LocationNames, warehouseFromApi, type RealLocation } from "./real";
import type { LotCoa } from "./types";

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
  receipts: (query = {}, signal) =>
    api.get("/goods-receipts", { query: { purchase_order_id: query.purchase_order_id, supplier_id: query.supplier_id, status: query.status, q: query.q, cursor: query.cursor, limit: query.limit }, signal }),
  receipt: (goods_receipt_id, signal) => api.get("/goods-receipts/{goods_receipt_id}", { path: { goods_receipt_id }, signal }),
  createReceipt: (body, opts) => api.post("/goods-receipts", { body, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal }),
  updateReceipt: (goods_receipt_id, body, version) => api.patch("/goods-receipts/{goods_receipt_id}", { path: { goods_receipt_id }, body, ifMatch: etagFor(version) }),
  reverseReceipt: (goods_receipt_id, reason, version) =>
    api.post("/goods-receipts/{goods_receipt_id}/reverse", { path: { goods_receipt_id }, body: { reason }, ifMatch: etagFor(version), idempotencyKey: false }),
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
  lotCoa: async (lot_id, signal): Promise<LotCoa> => {
    const empty = { lot_id, results: [], coa_document_id: null };
    const page = await api.get("/inspections", { query: { lot_id, status: "completed", limit: 1 }, signal });
    const latest = page.items[0];
    if (!latest) return empty;
    const check = await api.get("/inspections/{inspection_id}", { path: { inspection_id: latest.id }, signal });
    // A cancellation between the two reads must not become a certificate.
    if (check.lot_id !== lot_id || check.status !== "completed") return empty;
    const { ref, results, outcome, product_id } = check;
    return { lot_id, results: [], inspection: { id: check.id, batch_number: check.batch_number, manufactured_on: check.manufactured_on, expires_on: check.expires_on, disposition: check.disposition, ref, results, outcome, product_id }, coa_document_id: check.coa?.document_id ?? null };
  },
  createLot: (body, opts) => api.post("/lots", { body, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal }),
  updateLot: (lot_id, body, version) => api.patch("/lots/{lot_id}", { path: { lot_id }, body, ifMatch: etagFor(version) }),
  // allocate_lot has If-Match only: a retry would reserve twice, so no Idempotency-Key is sent.
  allocate: (lot_id, body, version) => api.post("/lots/{lot_id}/allocations", { path: { lot_id }, body, ifMatch: etagFor(version), idempotencyKey: false }),
  deallocate: (lot_id, allocation_id, reason, version) =>
    api.delete("/lots/{lot_id}/allocations/{allocation_id}", { path: { lot_id, allocation_id }, query: { reason: reason || undefined }, ifMatch: etagFor(version) }),
  suggestFefo: (query, signal) => api.get("/stock/fefo-suggestion", { query, signal }),
  // TRANSITIONAL: removed by the QC-02 follow-up. The backend keeps results on inspections: the CoA screen is read-only here, so nothing is sent.
  saveLotCoa: async (lotId): Promise<LotCoa> => ({ lot_id: lotId, results: [], coa_document_id: null }),
  inspections: (query = {}, signal) => api.get("/inspections", { query, signal }),
  inspection: (inspection_id, signal) => api.get("/inspections/{inspection_id}", { path: { inspection_id }, signal }),
  createInspection: (body, opts) => api.post("/inspections", { body, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal }),
  updateInspection: (inspection_id, body, version) => api.patch("/inspections/{inspection_id}", { path: { inspection_id }, body, ifMatch: etagFor(version) }),
};
