/** Supplier bills over the typed operations (real paths and schema types from openapi.json). */
import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import type { SupplierBillCreate, SupplierBillQuery, SupplierBillTransitionIn, SupplierBillUpdate } from "./types";

const path = (vendor_bill_id: string) => ({ vendor_bill_id });

/** In mock mode `callOp` runs the handlers `registerSupplierBillMockOps` defines, so one adapter serves both modes. */
export const supplierBillsApi = {
  list: (query?: SupplierBillQuery) => callOp("list_vendor_bills", { query }),
  get: (id: string) => callOp("get_vendor_bill", { path: path(id) }),
  create: (body: SupplierBillCreate, opts?: { idempotencyKey?: string }) => callOp("create_vendor_bill", { body, idempotencyKey: opts?.idempotencyKey }),
  update: (id: string, body: SupplierBillUpdate, version: number) => callOp("update_vendor_bill", { path: path(id), body, ifMatch: etagFor(version) }),
  match: (id: string, version?: number) => callOp("match_vendor_bill", { path: path(id), ifMatch: version === undefined ? undefined : etagFor(version) }),
  transition: (id: string, body: SupplierBillTransitionIn, version?: number) =>
    callOp("transition_vendor_bill", { path: path(id), body, ifMatch: version === undefined ? undefined : etagFor(version) }),
};
