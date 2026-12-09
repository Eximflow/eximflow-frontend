/**
 * Origin worksheets (ORG-01): a product's bill of materials against a trade agreement, the pass/fail result and
 * its confirmation. Screens use ./hooks.
 */
import { getApiMode } from "@/lib/api/core/config";
import { defineMockOp, opKey } from "@/lib/api/core/ops";
import { versionFrom } from "@/lib/api/products/mock-kit";
import type { OriginApi } from "./api";
import { httpOriginApi } from "./http";
import { mockOriginApi as m } from "./mock";
import type { OriginWorksheetQuery } from "./types";

export type * from "./types";
export type * from "./api";
export * from "./logic";
export { httpOriginApi } from "./http";
export { mockOriginApi, resetOriginMock } from "./mock";

export function originApi(): OriginApi {
  return getApiMode() === "http" ? httpOriginApi : m;
}

let registered = false;
/** Serve the operationIds from the mock in mock mode (generic callOp / useOp callers). */
export function registerOriginMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_origin_agreements", () => m.agreements());
  defineMockOp("list_origin_worksheets", ({ path, query }) => m.list(path!.product_id, query ?? {}));
  defineMockOp("create_origin_worksheet", ({ path, body }) => m.create(path!.product_id, body!));
  defineMockOp("get_origin_worksheet", ({ path }) => m.get(path!.worksheet_id));
  defineMockOp("update_origin_worksheet", ({ path, body, ifMatch }) => m.update(path!.worksheet_id, body!, versionFrom(ifMatch)));
  defineMockOp("confirm_origin_worksheet", ({ path, ifMatch }) => m.confirm(path!.worksheet_id, versionFrom(ifMatch)));
}
registerOriginMockOps();

export const originKeys = {
  /** Every worksheet list (the operation's domain is "products"; this prefix leaves the products alone). */
  lists: ["products", "list_origin_worksheets"] as const,
  list: (productId: string, q: OriginWorksheetQuery = {}) => opKey("list_origin_worksheets", { path: { product_id: productId }, query: q }),
  detail: (id: string) => opKey("get_origin_worksheet", { path: { worksheet_id: id } }),
  agreements: opKey("list_origin_agreements"),
};
