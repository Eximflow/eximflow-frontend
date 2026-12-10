"use client";

/** TanStack Query hooks for supplier bills (CST-01/02, PO-02 Bills tab). Writes refetch the `vendor-bills` domain. */
import { useInfiniteOp, useOp, useOpMutation } from "@/lib/api/core/hooks";
import { etagFor } from "@/lib/api/core/etag";
import type { SupplierBillQuery } from "./types";

/** Supplier bills only (`kind=goods`): the list endpoint also carries shipment-cost bills. */
export function useSupplierBills(query: SupplierBillQuery = {}, options: { enabled?: boolean } = {}) {
  return useInfiniteOp("list_vendor_bills", { query: { kind: "goods", limit: 100, ...query } }, options);
}

export function useSupplierBill(id: string | null | undefined) {
  return useOp("get_vendor_bill", { path: { vendor_bill_id: id ?? "" } }, { enabled: !!id });
}

const bills = { invalidate: ["vendor-bills"] } as const;

/** Create from a chosen PO; keeps one Idempotency-Key per logical create until it succeeds. */
export const useCreateSupplierBill = () => useOpMutation("create_vendor_bill", bills);
/** Edit a draft; pass `ifMatch: etagFor(bill.version)` (see `billEtag`). */
export const useUpdateSupplierBill = () => useOpMutation("update_vendor_bill", bills);
export const useMatchSupplierBill = () => useOpMutation("match_vendor_bill", bills);
export const useTransitionSupplierBill = () => useOpMutation("transition_vendor_bill", bills);

export const billEtag = (b: { version: number }) => etagFor(b.version);
