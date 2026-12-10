/** HTTP adapter for origin worksheets: the typed client on the real paths in openapi.json. */
import { etagFor } from "@/lib/api/core/etag";
import { api } from "@/lib/api/core/typed";
import type { OriginApi } from "./api";

export const httpOriginApi: OriginApi = {
  agreements: (signal) => api.get("/origin/agreements", { signal }),
  list: (product_id, query = {}, signal) => api.get("/products/{product_id}/origin-worksheets", { path: { product_id }, query, signal }),
  get: (worksheet_id, signal) => api.get("/origin-worksheets/{worksheet_id}", { path: { worksheet_id }, signal }),
  create: (product_id, body, opts) => api.post("/products/{product_id}/origin-worksheets", { path: { product_id }, body, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal }),
  update: (worksheet_id, body, version) => api.patch("/origin-worksheets/{worksheet_id}", { path: { worksheet_id }, body, ifMatch: etagFor(version) }),
  confirm: (worksheet_id, version) => api.post("/origin-worksheets/{worksheet_id}/confirm", { path: { worksheet_id }, ifMatch: etagFor(version), idempotencyKey: false }),
};
