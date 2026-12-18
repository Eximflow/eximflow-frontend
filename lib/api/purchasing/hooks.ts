"use client";

/** TanStack Query hooks for purchase orders (PO-01…PO-04) and supplier advances and payments (PO-05). */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getApiMode } from "@/lib/api/core/config";
import { callOp } from "@/lib/api/core/ops";
import { useCursorList } from "@/lib/api/core/pagination";
import { PICKER_PARTIES } from "@/lib/api/reference/fixtures";
import { productKeys } from "@/lib/api/products";
import { useOptimisticMutation } from "@/lib/api/products/optimistic";
import { purchasingApi, purchasingKeys } from "./index";
import { demandApi, demandKeys, type DemandComponent, type DemandPage, type DemandPurchaseOrderCreate, type DemandPurchaseOrderResult, type DemandQuery, type DemandRow, type SalesOrderProcurement } from "./demand";
import { STATUS_LABEL } from "./logic";
import type { PurchaseOrderBoardParams, PurchaseOrderListParams } from "./api";
import type {
  OutgoingPayment,
  OutgoingPaymentCreate,
  OutgoingPaymentUpdate,
  PurchaseOrderBoard,
  PurchaseOrderCreate,
  PurchaseOrderDetail,
  PurchaseOrderPage,
  PurchaseOrderRead,
  PurchaseOrderStatus,
  PurchaseOrderUpdate,
} from "./types";

const DETAILS = ["orders", "get_purchase_order"] as const;

export function usePurchaseOrders(query: PurchaseOrderListParams = {}, options: { enabled?: boolean } = {}) {
  return useCursorList<PurchaseOrderRead, PurchaseOrderPage>({
    queryKey: purchasingKeys.list(query),
    fetchPage: (cursor, signal) => purchasingApi().list({ ...query, cursor }, signal),
    enabled: options.enabled,
  });
}

/** PO-01 board by status or supplier. */
export function usePurchaseOrderBoard(query: PurchaseOrderBoardParams, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: purchasingKeys.board(query), queryFn: ({ signal }) => purchasingApi().board(query, signal), placeholderData: keepPreviousData, enabled: options.enabled });
}

export function usePurchaseOrder(id: string | null | undefined) {
  return useQuery({ queryKey: purchasingKeys.detail(id ?? ""), queryFn: ({ signal }) => purchasingApi().get(id!, signal), enabled: !!id, refetchOnWindowFocus: "always" });
}

export function useCreatePurchaseOrder() {
  return useOptimisticMutation<PurchaseOrderDetail, PurchaseOrderCreate>({
    mutationFn: (body, idempotencyKey) => purchasingApi().create(body, { idempotencyKey }),
    invalidate: () => [purchasingKeys.all, productKeys.all],
  });
}

/** Lines/terms on a draft (the GridEditor save) and supplier dates (PO-04). Optimistic on the header fields. */
export function useUpdatePurchaseOrder(id: string) {
  return useOptimisticMutation<PurchaseOrderDetail, { body: PurchaseOrderUpdate; version: number }>({
    mutationFn: ({ body, version }) => purchasingApi().update(id, body, version),
    optimistic: ({ body }) => [
      {
        key: purchasingKeys.detail(id),
        apply: (old) => {
          const o = old as PurchaseOrderDetail;
          const { lines: _lines, ...header } = body;
          void _lines;
          const clean = Object.fromEntries(Object.entries(header).filter(([, v]) => v !== undefined)) as Partial<PurchaseOrderDetail>;
          const acknowledged = !!body.acknowledged_on && o.status === "issued";
          return { ...o, ...clean, ...(acknowledged ? { status: "acknowledged", } : {}) };
        },
      },
    ],
    onData: (data, _v, set) => set(purchasingKeys.detail(id), data),
    invalidate: () => [purchasingKeys.all, DETAILS],
  });
}

/** PO-04 "Record acknowledgement": the supplier's confirmed date and cargo-ready date in one write. */
export function useAcknowledgePurchaseOrder(id: string) {
  const update = useUpdatePurchaseOrder(id);
  return {
    ...update,
    acknowledge: (v: { acknowledged_on: string; cargo_ready_date?: string | null; version: number }) =>
      update.mutateAsync({ body: { acknowledged_on: v.acknowledged_on, ...(v.cargo_ready_date !== undefined ? { cargo_ready_date: v.cargo_ready_date } : {}) }, version: v.version }),
  };
}

/** Status moves (issue, in production, ready, dispatched, close, cancel with a reason). Optimistic on detail and board. */
export function useTransitionPurchaseOrder(id: string, board?: PurchaseOrderBoardParams) {
  return useOptimisticMutation<PurchaseOrderDetail, { to: PurchaseOrderStatus; reason?: string | null; version: number | null }>({
    mutationFn: ({ to, reason, version }) => purchasingApi().transition(id, { to, reason: reason ?? null }, version),
    optimistic: ({ to, reason }) => [
      { key: purchasingKeys.detail(id), apply: (old) => ({ ...(old as PurchaseOrderDetail), status: to, status_reason: reason ?? (old as PurchaseOrderDetail).status_reason }) },
      ...(board?.group_by === "stage"
        ? [
            {
              key: purchasingKeys.board(board),
              apply: (old: unknown) => moveOnBoard(old as PurchaseOrderBoard, id, to),
            },
          ]
        : []),
    ],
    onData: (data, _v, set) => set(purchasingKeys.detail(id), data),
    invalidate: () => [purchasingKeys.all, DETAILS],
  });
}

/** Move a card between status columns (counts follow); totals refresh from the server afterwards. */
export function moveOnBoard(board: PurchaseOrderBoard, id: string, to: PurchaseOrderStatus): PurchaseOrderBoard {
  const card = board.groups.flatMap((g) => g.items).find((i) => i.id === id);
  if (!card) return board;
  const moved = { ...card, status: to };
  let groups = board.groups.map((g) => (g.items.some((i) => i.id === id) ? { ...g, count: g.count - 1, items: g.items.filter((i) => i.id !== id) } : g));
  if (groups.some((g) => g.key === to)) groups = groups.map((g) => (g.key === to ? { ...g, count: g.count + 1, items: [moved, ...g.items] } : g));
  else groups = [...groups, { key: to, label: STATUS_LABEL[to], count: 1, totals: [], items: [moved], next_cursor: null }];
  return { ...board, groups };
}

export function useArchivePurchaseOrder(id: string) {
  return useOptimisticMutation<void, { version: number }>({
    mutationFn: ({ version }) => purchasingApi().archive(id, version),
    optimistic: () => [{ key: purchasingKeys.detail(id), apply: (old) => ({ ...(old as PurchaseOrderDetail), archived_at: new Date().toISOString() }) }],
    invalidate: () => [purchasingKeys.all, DETAILS, productKeys.all],
  });
}

export function useRestorePurchaseOrder(id: string) {
  return useOptimisticMutation<PurchaseOrderDetail, void>({
    mutationFn: () => purchasingApi().restore(id),
    optimistic: () => [{ key: purchasingKeys.detail(id), apply: (old) => ({ ...(old as PurchaseOrderDetail), archived_at: null }) }],
    invalidate: () => [purchasingKeys.all, DETAILS, productKeys.all],
  });
}

/* ---------------- PO-05 supplier advances ---------------- */

export function useSupplierPayments(purchaseOrderId: string | null | undefined, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: purchasingKeys.payments(purchaseOrderId ?? ""),
    queryFn: ({ signal }) => purchasingApi().payments(purchaseOrderId!, signal),
    enabled: !!purchaseOrderId && options.enabled !== false,
    retry: false,
  });
}

/** "Save draft" (`record: false`) or "Record payment" (`record: true`) for this order. */
export function useCreateSupplierPayment(purchaseOrderId: string) {
  return useOptimisticMutation<OutgoingPayment, Omit<OutgoingPaymentCreate, "purchase_order_id">>({
    mutationFn: (body, idempotencyKey) => purchasingApi().createPayment({ ...body, purchase_order_id: purchaseOrderId }, { idempotencyKey }),
    invalidate: () => [purchasingKeys.payments(purchaseOrderId)],
  });
}

/** Edit a draft (If-Match). */
export function useUpdateSupplierPayment(purchaseOrderId: string) {
  return useOptimisticMutation<OutgoingPayment, { id: string; body: OutgoingPaymentUpdate; version: number }>({
    mutationFn: ({ id, body, version }) => purchasingApi().updatePayment(id, body, version),
    invalidate: () => [purchasingKeys.payments(purchaseOrderId)],
  });
}

/** Record a draft (`recorded`). */
export function useRecordSupplierPayment(purchaseOrderId: string) {
  return useOptimisticMutation<OutgoingPayment, { id: string; version: number }>({
    mutationFn: ({ id, version }) => purchasingApi().transitionPayment(id, { to: "recorded" }, version),
    optimistic: ({ id }) => [{ key: purchasingKeys.payments(purchaseOrderId), apply: (old) => (old as OutgoingPayment[]).map((p) => (p.id === id ? { ...p, status: "recorded", status_label: "Recorded" } : p)) }],
    invalidate: () => [purchasingKeys.payments(purchaseOrderId)],
  });
}

/** Cancel with a reason (`cancelled`). */
export function useCancelSupplierPayment(purchaseOrderId: string) {
  return useOptimisticMutation<OutgoingPayment, { id: string; reason: string; version: number }>({
    mutationFn: ({ id, reason, version }) => purchasingApi().transitionPayment(id, { to: "cancelled", reason }, version),
    optimistic: ({ id, reason }) => [{ key: purchasingKeys.payments(purchaseOrderId), apply: (old) => (old as OutgoingPayment[]).map((p) => (p.id === id ? { ...p, status: "cancelled", status_label: "Cancelled", cancel_reason: reason } : p)) }],
    invalidate: () => [purchasingKeys.payments(purchaseOrderId)],
  });
}

/* ---------------- PO-01 open demand (FE #242) ---------------- */

/** Open component demand, one page of components at a time (`next_cursor`). */
export function useOpenDemand(query: DemandQuery = {}, options: { enabled?: boolean } = {}) {
  return useCursorList<DemandComponent, DemandPage>({
    queryKey: demandKeys.list(query),
    fetchPage: (cursor, signal) => demandApi().page({ ...query, cursor }, signal),
    enabled: options.enabled,
  });
}

/** A sales order's component rows and procurement coverage (SO-07). */
export function useSalesOrderProcurement(salesOrderId: string | null | undefined) {
  return useQuery<SalesOrderProcurement>({
    queryKey: demandKeys.procurement(salesOrderId ?? ""),
    queryFn: ({ signal }) => demandApi().procurement(salesOrderId!, signal),
    enabled: !!salesOrderId,
    retry: false,
  });
}

/** Suggestions aren't stored: every write refetches demand, coverage, the PO lists and the sales order. */
const demandInvalidate = () => [demandKeys.all, demandKeys.procurementAll, purchasingKeys.all, demandKeys.salesOrders];

/** Raise one draft purchase order for the selected rows. The Idempotency-Key is kept until it succeeds. */
export function useRaiseDemandPo() {
  return useOptimisticMutation<DemandPurchaseOrderResult, DemandPurchaseOrderCreate>({
    mutationFn: (body, idempotencyKey) => demandApi().raisePo(body, { idempotencyKey }),
    invalidate: () => [...demandInvalidate(), productKeys.all],
  });
}

/** "Mark reviewed": clears the row's flag (no purchase order changes). */
export function useClearDemandReview() {
  return useOptimisticMutation<DemandRow, { id: string; note?: string | null }>({
    mutationFn: ({ id, note }) => demandApi().clearReview(id, note),
    invalidate: demandInvalidate,
  });
}

/** A component's preferred supplier: its name and default currency (null when the party can't be read). */
export function useSupplierInfo(partyId: string | null | undefined) {
  return useQuery({
    queryKey: ["purchasing", "supplier-info", partyId ?? ""],
    enabled: !!partyId,
    staleTime: 60_000,
    retry: false,
    queryFn: async ({ signal }): Promise<{ name: string; currency: string | null } | null> => {
      const p = getApiMode() === "mock" ? PICKER_PARTIES.find((x) => x.id === partyId) : await callOp("get_party", { path: { party_id: partyId! }, signal });
      return p ? { name: p.display_name ?? p.legal_name, currency: p.default_currency ?? null } : null;
    },
  });
}
