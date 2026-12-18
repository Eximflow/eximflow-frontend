"use client";

/** TanStack Query hooks for the payments overview, ageing, settings and the P1 money resources. */
import { useInfiniteQuery, useQuery, type QueryClient } from "@tanstack/react-query";
import { opKey } from "@/lib/api/core/ops";
import { useCursorList } from "@/lib/api/core/pagination";
import { paymentsApi } from "./adapters";
import { patchQueries, useMoneyMutation } from "./query";
import type {
  AgeingQuery,
  ForwardCancel,
  ForwardContract,
  ForwardCreate,
  ForwardQuery,
  ForwardRolloverRequest,
  ForwardUtilise,
  Page,
  PaymentSettings,
  PaymentSettingsUpdate,
  VendorBill,
  VendorBillCreate,
  VendorBillQuery,
  VendorBillTransitionInput,
  VendorBillUpdate,
} from "./types";

export const paymentKeys = {
  summary: () => opKey("payments_summary"),
  ageing: (q: AgeingQuery) => opKey("payments_ageing", { query: q }),
  settings: () => opKey("get_payment_settings"),
  forwards: (q: ForwardQuery) => ["money", "fx-contracts", q] as const,
  forward: (id: string) => ["money", "fx-contracts", "detail", id] as const,
  vendorBills: (q: VendorBillQuery) => ["money", "vendor-bills", q] as const,
  vendorBill: (id: string) => ["money", "vendor-bills", "detail", id] as const,
  margin: (shipmentId: string) => ["money", "margin", shipmentId] as const,
  orderMargin: (salesOrderId: string) => ["money", "margin", "order", salesOrderId] as const,
};

/** PAY-01. */
export function usePaymentsSummary() {
  return useQuery({ queryKey: paymentKeys.summary(), queryFn: () => paymentsApi.summary() });
}

/** AGE-01 (group by buyer, base currency, rate source). */
export function useAgeing(query: AgeingQuery = {}) {
  return useInfiniteQuery({
    queryKey: paymentKeys.ageing(query),
    initialPageParam: query.cursor ?? null,
    queryFn: ({ pageParam }) => paymentsApi.ageing({ ...query, cursor: pageParam ?? undefined }),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    select: ({ pages }) => ({
      ...pages[0],
      groups: pages.flatMap((page) => page.groups),
      next_cursor: pages[pages.length - 1].next_cursor,
    }),
  });
}

export function usePaymentSettings() {
  return useQuery({ queryKey: paymentKeys.settings(), queryFn: () => paymentsApi.settings(), staleTime: 60_000 });
}

export function useUpdatePaymentSettings() {
  return useMoneyMutation<{ body: PaymentSettingsUpdate; version?: number }, PaymentSettings>({
    mutationFn: ({ body, version }) => paymentsApi.updateSettings(body, version),
    affects: ["settings"],
    optimistic: (qc, { body }) =>
      patchQueries<PaymentSettings>(qc, paymentKeys.settings(), (s) => ({ ...s, reminders_enabled: body.reminders_enabled, reminder_min_gap_days: body.reminder_min_gap_days })),
    onSuccess: (qc, s) => qc.setQueryData(paymentKeys.settings(), s),
  });
}

// ---------------------------------------------------------------- FX-02 forward contracts (/fx-contracts)

export function useForwardContracts(query: ForwardQuery = {}) {
  return useCursorList<ForwardContract, Page<ForwardContract>>({ queryKey: paymentKeys.forwards(query), fetchPage: (cursor) => paymentsApi.forwards({ ...query, cursor }) });
}

export function useForwardContract(id: string | null | undefined) {
  return useQuery({ queryKey: paymentKeys.forward(id ?? ""), queryFn: () => paymentsApi.forward(id as string), enabled: !!id });
}

export function useBookForward() {
  return useMoneyMutation<ForwardCreate, ForwardContract>({ mutationFn: (body, idempotencyKey) => paymentsApi.bookForward(body, { idempotencyKey }), affects: ["p1"], idempotent: true });
}

const forwardWrite = <B,>(fn: (id: string, body: B, version: number) => Promise<ForwardContract>) =>
  function useForwardWrite() {
    return useMoneyMutation<{ id: string; version: number; body: B }, ForwardContract>({
      mutationFn: ({ id, body, version }) => fn(id, body, version),
      affects: ["p1", "payment"],
      onSuccess: (qc, c) => qc.setQueryData(paymentKeys.forward(c.id), c),
    });
  };

export const useUtiliseForward = forwardWrite<ForwardUtilise>((id, body, v) => paymentsApi.utiliseForward(id, body, v));
export const useRolloverForward = forwardWrite<ForwardRolloverRequest>((id, body, v) => paymentsApi.rolloverForward(id, body, v));
export const useCancelForward = forwardWrite<ForwardCancel>((id, body, v) => paymentsApi.cancelForward(id, body, v));
export const useUndoForwardUtilisation = forwardWrite<{ utilisationId: string; reason: string }>((id, body, v) => paymentsApi.undoForwardUtilisation(id, body.utilisationId, body.reason, v));

// ---------------------------------------------------------------- CST-01/02 vendor bills (MOCK endpoints)

export function useVendorBills(query: VendorBillQuery = {}) {
  return useCursorList<VendorBill, Page<VendorBill>>({ queryKey: paymentKeys.vendorBills(query), fetchPage: (cursor) => paymentsApi.vendorBills({ ...query, cursor }) });
}

export function useVendorBill(id: string | null | undefined) {
  return useQuery({ queryKey: paymentKeys.vendorBill(id ?? ""), queryFn: () => paymentsApi.vendorBill(id as string), enabled: !!id });
}

// --- #79: a bill write also changes the supplier-bills list (`/vendor-bills`) and the shipments' costs.
const refreshBillReaders = (qc: QueryClient) => {
  void qc.invalidateQueries({ queryKey: ["vendor-bills"] });
  void qc.invalidateQueries({ queryKey: ["shipments"] });
};
// --- end #79

export function useCreateVendorBill() {
  return useMoneyMutation<VendorBillCreate, VendorBill>({ mutationFn: (body, idempotencyKey) => paymentsApi.createVendorBill(body, { idempotencyKey }), affects: ["p1"], idempotent: true, onSuccess: (qc) => refreshBillReaders(qc) });
}

export function useUpdateVendorBill() {
  return useMoneyMutation<{ id: string; version: number; body: VendorBillUpdate }, VendorBill>({
    mutationFn: ({ id, body, version }) => paymentsApi.updateVendorBill(id, body, version),
    affects: ["p1"],
    optimistic: (qc, { id, body }) => patchQueries<VendorBill>(qc, paymentKeys.vendorBill(id), (b) => ({ ...b, ...(body.notes !== undefined ? { notes: body.notes ?? null } : {}), ...(body.status ? { status: body.status } : {}) })),
    onSuccess: (qc, b) => {
      qc.setQueryData(paymentKeys.vendorBill(b.id), b);
      refreshBillReaders(qc);
    },
  });
}

export function useArchiveVendorBill() {
  return useMoneyMutation<{ id: string; version: number }, VendorBill>({ mutationFn: ({ id, version }) => paymentsApi.archiveVendorBill(id, version), affects: ["p1"], onSuccess: (qc) => refreshBillReaders(qc) });
}

// --- #79
/** Approve, cancel or reopen a bill (needs the bill's version for `If-Match`). */
export function useTransitionVendorBill() {
  return useMoneyMutation<{ id: string; version: number; body: VendorBillTransitionInput }, VendorBill>({
    mutationFn: ({ id, body, version }) => paymentsApi.transitionVendorBill(id, body, version),
    affects: ["p1"],
    onSuccess: (qc, b) => {
      qc.setQueryData(paymentKeys.vendorBill(b.id), b);
      refreshBillReaders(qc);
    },
  });
}
// --- end #79

// ---------------------------------------------------------------- MRG-01 margin (shipment and sales order)

export function useShipmentMargin(shipmentId: string | null | undefined, opts?: { enabled?: boolean }) {
  return useQuery({ queryKey: paymentKeys.margin(shipmentId ?? ""), queryFn: () => paymentsApi.shipmentMargin(shipmentId as string), enabled: !!shipmentId && opts?.enabled !== false });
}

export function useSalesOrderMargin(salesOrderId: string | null | undefined, opts?: { enabled?: boolean }) {
  return useQuery({ queryKey: paymentKeys.orderMargin(salesOrderId ?? ""), queryFn: () => paymentsApi.salesOrderMargin(salesOrderId as string), enabled: !!salesOrderId && opts?.enabled !== false });
}
