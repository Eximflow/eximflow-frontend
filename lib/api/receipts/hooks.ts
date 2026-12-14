"use client";

/** TanStack Query hooks for receipts and allocation (RCP-01…03). */
import { useQuery } from "@tanstack/react-query";
import { opKey } from "@/lib/api/core/ops";
import { useCursorList } from "@/lib/api/core/pagination";
import * as D from "@/lib/api/payments/decimal";
import { PAYMENT_STATUS_LABELS } from "@/lib/api/payments/copy";
import { patchQueries, useMoneyMutation } from "@/lib/api/payments/query";
import type { AllocateRequest, AllocateResult, Payment, PaymentCreate, PaymentDetail, PaymentPage, ReceiptQuery, StatementImportResult } from "./api";
import type { SalesOrderRow } from "@/lib/api/sales/types";
import { applyAdvance, previewApplication, type Advance, type ApplicationPlan } from "./application";
import { holdAdvance } from "./advance";
import { receiptsApi } from "./mock";

const p = (payment_id: string) => ({ path: { payment_id } });

export const receiptKeys = {
  all: ["payments"] as const,
  list: (q: ReceiptQuery) => [...opKey("list_payments", { query: q }), "infinite"] as const,
  detail: (id: string) => opKey("get_payment", p(id)),
  suggestions: (id: string) => opKey("payment_suggestions", p(id)),
  advice: (messageId: string) => opKey("suggest_payment", { path: { message_id: messageId } }),
};

export function useReceiptList(query: ReceiptQuery = {}, opts: { enabled?: boolean } = {}) {
  return useCursorList<Payment, PaymentPage>({ queryKey: receiptKeys.list(query), fetchPage: (cursor) => receiptsApi.list({ ...query, cursor }), enabled: opts.enabled });
}

export function useReceipt(id: string | null | undefined) {
  return useQuery({ queryKey: receiptKeys.detail(id ?? ""), queryFn: () => receiptsApi.get(id as string), enabled: !!id });
}

/** RCP-03 left pane. Nothing is applied until the person confirms. */
export function usePaymentSuggestions(id: string | null | undefined) {
  return useQuery({ queryKey: receiptKeys.suggestions(id ?? ""), queryFn: () => receiptsApi.suggestions(id as string), enabled: !!id, staleTime: 0 });
}

/** RCP-02 AI twin: a bank advice email read into a suggested payment (only when the feature is on). */
export function usePaymentAdvice(messageId: string | null | undefined, enabled = true) {
  return useQuery({ queryKey: receiptKeys.advice(messageId ?? ""), queryFn: () => receiptsApi.suggestFromMessage(messageId as string), enabled: !!messageId && enabled, staleTime: Infinity });
}

export function useRecordReceipt() {
  return useMoneyMutation<PaymentCreate, PaymentDetail>({
    mutationFn: (body, idempotencyKey) => receiptsApi.record(body, { idempotencyKey }),
    affects: ["payment"],
    idempotent: true,
    onSuccess: (qc, pay) => qc.setQueryData(receiptKeys.detail(pay.id), pay),
  });
}

/** Apply allocation lines. The payment's "left" drops at once; refused lines roll it back. */
export function useAllocatePayment() {
  return useMoneyMutation<{ id: string; version?: number; body: AllocateRequest }, AllocateResult>({
    mutationFn: ({ id, body, version }, idempotencyKey) => receiptsApi.allocate(id, body, version, { idempotencyKey }),
    affects: ["payment"],
    idempotent: true,
    optimistic: (qc, { id, body }) =>
      patchQueries<PaymentDetail>(qc, receiptKeys.detail(id), (pay) => {
        const typed = D.sum(body.lines.map((l) => String(l.amount)));
        const allocated = D.roundMoney(D.add(pay.allocated_amount, typed), pay.currency);
        const left = D.roundMoney(D.sub(pay.amount, allocated), pay.currency);
        const status = D.isPositive(left) ? ("partially_allocated" as const) : ("allocated" as const);
        return { ...pay, allocated_amount: allocated, unallocated_amount: left, status, status_label: PAYMENT_STATUS_LABELS[status] };
      }),
    onSuccess: (qc, result) => qc.setQueryData(receiptKeys.detail(result.payment.id), result.payment),
  });
}

export function useUndoAllocation() {
  return useMoneyMutation<{ id: string; allocationId: string; version: number; reason?: string | null }, PaymentDetail>({
    mutationFn: ({ id, allocationId, version, reason }) => receiptsApi.undoAllocation(id, allocationId, version, reason),
    affects: ["payment"],
    optimistic: (qc, { id, allocationId }) => patchQueries<PaymentDetail>(qc, receiptKeys.detail(id), (pay) => ({ ...pay, allocations: pay.allocations.filter((a) => a.id !== allocationId) })),
    onSuccess: (qc, pay) => qc.setQueryData(receiptKeys.detail(pay.id), pay),
  });
}

export function useImportStatement() {
  return useMoneyMutation<{ file: File | Blob; currency?: string | null }, StatementImportResult>({
    mutationFn: ({ file, currency }, idempotencyKey) => receiptsApi.importStatement(file, currency, { idempotencyKey }),
    affects: ["payment"],
    idempotent: true,
  });
}

export function useHoldAdvance() {
  return useMoneyMutation<{ payment: PaymentDetail; order: SalesOrderRow }, PaymentDetail | null>({
    mutationFn: ({ payment, order }) => holdAdvance(payment, order),
    affects: ["payment"],
    onSuccess: (qc, pay) => {
      if (pay) qc.setQueryData(receiptKeys.detail(pay.id), pay);
      void qc.invalidateQueries({ queryKey: ["orders"] });
      void qc.invalidateQueries({ queryKey: ["advances"] });
    },
  });
}

export function useAdvancePreview(advance: Advance, enabled: boolean) {
  return useQuery({
    queryKey: ["advances", advance.id, advance.version, "preview"],
    queryFn: () => previewApplication(advance),
    enabled, staleTime: 0, refetchOnWindowFocus: false,
  });
}

export function useApplyAdvance() {
  return useMoneyMutation<{ advance: Advance; plan: ApplicationPlan }, Awaited<ReturnType<typeof applyAdvance>>>({
    mutationFn: ({ advance, plan }) => applyAdvance(advance, plan),
    affects: ["payment"],
    onSuccess: (qc) => {
      void qc.invalidateQueries({ queryKey: ["orders"] });
      void qc.invalidateQueries({ queryKey: ["advances"] });
    },
  });
}
