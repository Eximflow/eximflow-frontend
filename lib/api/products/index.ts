/**
 * Products domain (screen group E: PRD-01…PRD-06). Screens use the hooks (`./hooks`); everything else here is
 * the data layer: the interface, both adapters, pure logic and the exact-decimal helpers.
 *
 *   productsApi()          the adapter for the current mode (NEXT_PUBLIC_API_MODE, default mock)
 *   productKeys            query keys (operationId-based, so `["products"]` invalidates the whole domain)
 *   ./logic                CAS, HS, units, packing, DG checks; guards; view models
 *   ./decimal              exact arithmetic (shared by price lists, purchasing and stock)
 */
import { getApiMode } from "@/lib/api/core/config";
import { opKey } from "@/lib/api/core/ops";
import { registerStreamInvalidation } from "@/lib/api/stream/registry";
import type { ProductsApi, ProductBoardParams, ProductListParams } from "./api";
import { httpProductsApi } from "./http";
import { mockProductsApi } from "./mock";
import { registerProductMockOps } from "./mock-ops";
import type { PriceHistoryQuery } from "./types";

export type * from "./types";
export type * from "./api";
export * from "./logic";
export * from "./specs";
export * from "./bom";
export * from "./hs-review";
export { mockHsReviewApi, setMockHsReview } from "./hs-review-mock";
export { httpProductsApi } from "./http";
export { mockProductsApi, resetProductsMock, registerProductDependents, registerPackingUsers, mockProduct, mockProducts, mockPacking, mockPackingsOf, mockConverter } from "./mock";
export { setMockPermissions } from "./mock-kit";

/** The adapter for the mode in force now (tests and the dev catalogue can switch it with setApiMode). */
export function productsApi(): ProductsApi {
  return getApiMode() === "http" ? httpProductsApi : mockProductsApi;
}

registerProductMockOps();

export const productKeys = {
  all: ["products"] as const,
  list: (q: ProductListParams = {}) => [...opKey("list_products", { query: q }), "infinite"] as const,
  board: (q: ProductBoardParams) => opKey("list_products", { query: q }),
  detail: (id: string) => opKey("get_product", { path: { product_id: id } }),
  classifications: (id: string, date?: string | null) => opKey("list_product_classifications", { path: { product_id: id }, query: { date } }),
  classification: (id: string, country: string, date?: string | null) => opKey("get_product_classification", { path: { product_id: id, country }, query: { date } }),
  dangerousGoods: (id: string) => opKey("get_dangerous_goods", { path: { product_id: id } }),
  units: (id: string) => opKey("get_product_units", { path: { product_id: id } }),
  packings: (id: string, includeArchived = false) => opKey("list_product_packings", { path: { product_id: id }, query: { include_archived: includeArchived || undefined } }),
  packing: (id: string, packingId: string) => opKey("get_product_packing", { path: { product_id: id, packing_id: packingId } }),
  priceHistory: (id: string, q: PriceHistoryQuery = {}) => [...opKey("get_product_price_history", { path: { product_id: id }, query: q }), "infinite"] as const,
  /** Prefix of every specs query of the product (lists with and without archived). */
  specs: (id: string) => ["products", "specs", id] as const,
  /** The flat lines of the revision in force (CoA screens); under the `specs` prefix so writes refresh it. */
  specLines: (id: string) => ["products", "specs", id, "lines"] as const,
  specList: (id: string, includeArchived = false) => ["products", "specs", id, { includeArchived }] as const,
  suppliers: (id: string) => ["products", "suppliers", id] as const,
  bom: (id: string) => opKey("get_bom", { path: { product_id: id } }),
  bomRevisions: (id: string) => opKey("list_bom_revisions", { path: { product_id: id } }),
  supplierList: (id: string, includeArchived = false) => ["products", "suppliers", id, { includeArchived }] as const,
};

/** Live updates (`GET /stream`): product events refetch products (the default) and price lists, whose lines carry
 * product names, archived flags and packings. Registered once at import. */
let streamRegistered = false;
export function registerProductStream(): void {
  if (streamRegistered) return;
  streamRegistered = true;
  registerStreamInvalidation("product.", () => [productKeys.all, ["price-lists"]]);
}
registerProductStream();
