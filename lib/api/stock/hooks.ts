"use client";

/** TanStack Query hooks for goods receipts, stock, lots, allocations and inspections. Receipts, lots and stock (reads and writes) are the real API. */
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCursorList } from "@/lib/api/core/pagination";
import { useOptimisticMutation } from "@/lib/api/products/optimistic";
import { purchasingKeys } from "@/lib/api/purchasing";
import { stockApi, stockKeys } from "./index";
import type { CoaResult, FefoQuery, FefoSuggestion, GoodsReceipt, GoodsReceiptCreate, GoodsReceiptDetail, GoodsReceiptUpdate, Inspection, InspectionCreate, InspectionUpdate, Lot, LotCoa, LotCreate, LotDetail, LotQuery, LotUpdate, Page, ReceiptQuery, StockQuery, StockRow } from "./types";

const PO_DETAILS = ["orders", "get_purchase_order"] as const;

export function useWarehouses() {
  return useQuery({ queryKey: stockKeys.warehouses, queryFn: ({ signal }) => stockApi().warehouses(signal), staleTime: 5 * 60_000 });
}

/** The PO record's Receipts tab and the receipts list. */
export function useGoodsReceipts(query: ReceiptQuery = {}, options: { enabled?: boolean } = {}) {
  return useCursorList<GoodsReceipt, Page<GoodsReceipt>>({
    queryKey: stockKeys.receipts(query),
    fetchPage: (cursor, signal) => stockApi().receipts({ ...query, cursor }, signal),
    enabled: options.enabled,
  });
}

export function useGoodsReceipt(id: string | null | undefined) {
  return useQuery({ queryKey: stockKeys.receipt(id ?? ""), queryFn: ({ signal }) => stockApi().receipt(id!, signal), enabled: !!id });
}

/** The receipts' details (lines and lots), one request each: a PO has few receipts. Details are in `ids` order; undefined while loading. */
export function useGoodsReceiptDetails(ids: readonly string[]) {
  const results = useQueries({
    queries: ids.map((id) => ({ queryKey: stockKeys.receipt(id), queryFn: ({ signal }: { signal: AbortSignal }) => stockApi().receipt(id, signal) })),
  });
  return {
    details: results.map((r) => r.data as GoodsReceiptDetail | undefined),
    isLoading: results.some((r) => r.isLoading),
    error: results.find((r) => r.error)?.error ?? null,
    /** Fetch again the details that failed. */
    retry: () => void Promise.all(results.filter((r) => r.error).map((r) => r.refetch())),
  };
}

/** GRN-01. */
export function useCreateGoodsReceipt() {
  return useOptimisticMutation<GoodsReceiptDetail, GoodsReceiptCreate>({
    mutationFn: (body, idempotencyKey) => stockApi().createReceipt(body, { idempotencyKey }),
    invalidate: (body) => [stockKeys.all, purchasingKeys.detail(body.purchase_order_id), PO_DETAILS],
  });
}

export function useUpdateGoodsReceipt(id: string) {
  return useOptimisticMutation<GoodsReceiptDetail, { body: GoodsReceiptUpdate; version: number }>({
    mutationFn: ({ body, version }) => stockApi().updateReceipt(id, body, version),
    optimistic: ({ body }) => [{ key: stockKeys.receipt(id), apply: (old) => ({ ...(old as GoodsReceiptDetail), ...body }) }],
    invalidate: () => [stockKeys.all],
  });
}

export function useReverseGoodsReceipt(id: string) {
  const client = useQueryClient();
  return useOptimisticMutation<GoodsReceiptDetail, { reason: string; version: number }>({
    mutationFn: ({ reason, version }) => stockApi().reverseReceipt(id, reason, version),
    // The detail and every cached receipts list (a list row is what the PO-02 tab and GRN-01 show) read "reversed" at once.
    optimistic: ({ reason }) => {
      const patch = { status: "reversed" as const, reversal_reason: reason, reversed_at: new Date().toISOString() };
      return [
        { key: stockKeys.receipt(id), apply: (old) => ({ ...(old as GoodsReceiptDetail), ...patch }) },
        ...client.getQueryCache().findAll({ queryKey: ["stock", "receipts"] }).map((q) => ({
          key: q.queryKey,
          apply: (old: unknown) => {
            const data = old as { pages: Page<GoodsReceipt>[]; pageParams: unknown[] };
            return { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.map((r) => (r.id === id ? { ...r, ...patch } : r)) })) };
          },
        })),
      ];
    },
    invalidate: () => [stockKeys.all, PO_DETAILS],
  });
}

/** STK-01. */
export function useStock(query: StockQuery = {}, options: { enabled?: boolean } = {}) {
  return useCursorList<StockRow, Page<StockRow>>({
    queryKey: stockKeys.summary(query),
    fetchPage: (cursor, signal) => stockApi().stock({ ...query, cursor }, signal),
    enabled: options.enabled,
  });
}

/** Warehouse (location) names for the places shown on lots: `placeName(lot.location_id, lot.location_label, names.data)`. */
export function useLocationNames() {
  return useQuery({ queryKey: stockKeys.locationNames, queryFn: ({ signal }) => stockApi().locationNames(signal), staleTime: 60_000 });
}

export function useLots(query: LotQuery = {}, options: { enabled?: boolean } = {}) {
  return useCursorList<Lot, Page<Lot>>({
    queryKey: stockKeys.lots(query),
    fetchPage: (cursor, signal) => stockApi().lots({ ...query, cursor }, signal),
    enabled: options.enabled,
  });
}

/** STK-02. */
export function useLot(id: string | null | undefined) {
  return useQuery({ queryKey: stockKeys.lot(id ?? ""), queryFn: ({ signal }) => stockApi().lot(id!, signal), enabled: !!id });
}

// TRANSITIONAL: removed by the QC-02 follow-up
export function useLotCoa(id: string | null | undefined) {
  return useQuery({ queryKey: stockKeys.coa(id ?? ""), queryFn: ({ signal }) => stockApi().lotCoa(id!, signal), enabled: !!id });
}

/** STK-01 opening stock. The backend numbers the lot; the new lot is in the answer. */
export function useCreateLot() {
  return useOptimisticMutation<LotDetail, LotCreate>({
    mutationFn: (body, idempotencyKey) => stockApi().createLot(body, { idempotencyKey }),
    invalidate: () => [stockKeys.all],
  });
}

/** STK-02 edit and hold: dates, batch, bin, notes, and `status` (`on_hold` needs `hold_reason`). The lot is replaced by the server's answer. */
export function useUpdateLot(id: string) {
  return useOptimisticMutation<LotDetail, { body: LotUpdate; version: number }>({
    mutationFn: ({ body, version }) => stockApi().updateLot(id, body, version),
    onData: (data, _v, set) => set(stockKeys.lot(id), data),
    invalidate: () => [stockKeys.all],
  });
}

// TRANSITIONAL: removed by the QC-02 follow-up
export function useSaveLotCoa(id: string) {
  return useOptimisticMutation<LotCoa, { results?: CoaResult[]; coa_document_id?: string | null }>({
    mutationFn: (body) => stockApi().saveLotCoa(id, body),
    invalidate: () => [stockKeys.coa(id)],
  });
}

export function useDeallocateLot(lotId: string) {
  return useOptimisticMutation<LotDetail, { allocationId: string; reason?: string | null; version: number }>({
    mutationFn: ({ allocationId, reason, version }) => stockApi().deallocate(lotId, allocationId, reason ?? null, version),
    optimistic: ({ allocationId }) => [
      {
        key: stockKeys.lot(lotId),
        apply: (old) => {
          const l = old as LotDetail;
          return { ...l, allocations: l.allocations.filter((a) => a.id !== allocationId) };
        },
      },
    ],
    onData: (data, _v, set) => set(stockKeys.lot(lotId), data),
    invalidate: () => [stockKeys.all],
  });
}

/** "Suggest lots": the backend's first-expiry-first-out plan for a quantity. Nothing is reserved. */
export function useSuggestFefo() {
  return useMutation<FefoSuggestion, Error, FefoQuery>({ mutationFn: (query) => stockApi().suggestFefo(query) });
}

/** The checks of a lot (QC tab), newest first. */
export function useInspections(lotId?: string | null) {
  return useQuery({
    queryKey: stockKeys.inspections(lotId),
    queryFn: ({ signal }) => stockApi().inspections({ lot_id: lotId ?? undefined, limit: 50 }, signal),
    select: (p) => p.items,
  });
}

export function useInspection(id: string | null | undefined) {
  return useQuery({ queryKey: stockKeys.inspection(id ?? ""), queryFn: ({ signal }) => stockApi().inspection(id!, signal), enabled: !!id });
}

/** QC-01: record a check. The backend judges the results; lots are not changed by it. */
export function useCreateInspection() {
  return useOptimisticMutation<Inspection, InspectionCreate>({
    mutationFn: (body, idempotencyKey) => stockApi().createInspection(body, { idempotencyKey }),
    invalidate: () => [stockKeys.all],
  });
}

/** Results, complete, disposition: the record is replaced by the server's answer (new outcome and version). */
export function useUpdateInspection(id: string) {
  return useOptimisticMutation<Inspection, { body: InspectionUpdate; version: number }>({
    mutationFn: ({ body, version }) => stockApi().updateInspection(id, body, version),
    onData: (data, _v, set) => set(stockKeys.inspection(id), data),
    invalidate: () => [stockKeys.all],
  });
}
