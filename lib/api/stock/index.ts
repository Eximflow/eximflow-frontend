/**
 * Stock (GRN-01, STK-01…03, QC-01, QC-02): goods receipts, lots, allocations, inspections and CoA results.
 * Goods receipts and lot and stock reads are the real API (typed client); lot writes and inspections too.
 * Screens use ./hooks.
 */
import { getApiMode } from "@/lib/api/core/config";
import { registerStreamInvalidation } from "@/lib/api/stream/registry";
import type { StockApi } from "./api";
import { httpStockApi } from "./http";
import { mockStockApi } from "./mock";
import type { LotQuery, ReceiptQuery, StockQuery } from "./types";

export type * from "./types";
export type * from "./api";
export * from "./logic";
export { httpStockApi } from "./http";
export { mockStockApi, resetStockMock } from "./mock";
export { placeName, type LocationNames } from "./real";

export function stockApi(): StockApi {
  return getApiMode() === "http" ? httpStockApi : mockStockApi;
}

export const stockKeys = {
  all: ["stock"] as const,
  warehouses: ["stock", "warehouses"] as const,
  locationNames: ["stock", "location-names"] as const,
  coa: (lotId: string) => ["stock", "coa", lotId] as const,
  receipts: (q: ReceiptQuery = {}) => ["stock", "receipts", q] as const,
  receipt: (id: string) => ["stock", "receipt", id] as const,
  summary: (q: StockQuery = {}) => ["stock", "summary", q] as const,
  lots: (q: LotQuery = {}) => ["stock", "lots", q] as const,
  lot: (id: string) => ["stock", "lot", id] as const,
  inspections: (lotId?: string | null) => ["stock", "inspections", lotId ?? null] as const,
  inspection: (id: string) => ["stock", "inspection", id] as const,
};

/** Live updates: receipts, lots and inspections refetch stock; a receipt also refreshes its purchase order's progress. */
let streamRegistered = false;
export function registerStockStream(): void {
  if (streamRegistered) return;
  streamRegistered = true;
  registerStreamInvalidation("goods_receipt.", () => [stockKeys.all, ["orders", "get_purchase_order"]]);
  registerStreamInvalidation("lot.", () => [stockKeys.all]);
  registerStreamInvalidation("inspection.", () => [stockKeys.all]);
}
registerStockStream();
