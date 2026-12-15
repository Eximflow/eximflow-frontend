"use client";

/** TanStack Query hooks for quotations (QUO-01…QUO-09). Keys from `opKey`; `["orders"]` refreshes all sales. */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { callOp, opKey, type OpResult } from "@/lib/api/core/ops";
import { getApiMode } from "@/lib/api/core/config";
import { takeSalesOutboxItem } from "@/lib/api/sales/outbox";
import { mockResponse } from "@/lib/api/core/mock";
import { useCursorList } from "@/lib/api/core/pagination";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { requestAiDraft } from "@/lib/api/sales/ai-drafts";
import { invalidateSales, moveInBoard, patchEverywhere, rollback, snapshot, SALES_DOMAIN } from "@/lib/api/sales/query";
import type {
  CostingRequest,
  CostSheetPut,
  MarginApprovalRequest,
  Quotation,
  QuotationAccept,
  QuotationCreate,
  QuotationPage,
  QuotationReject,
  QuotationResponseCreate,
  QuotationReviseRequest,
  QuotationRow,
  QuotationUpdate,
} from "@/lib/api/sales/types";
import type { PriceLookupQuery, QuotationBoardQuery, QuotationListQuery, SendMessageInput } from "./api";
import { forgetQueuedContacts, quotationsApi } from "./mock";

export const quotationKeys = {
  list: (q: QuotationListQuery) => [...opKey("list_quotations", { query: q }), "infinite"] as const,
  board: (q: QuotationBoardQuery) => opKey("list_quotations", { query: q }),
  detail: (id: string) => opKey("get_quotation", { path: { quotation_id: id } }),
  versions: (id: string) => opKey("list_quotation_versions", { path: { quotation_id: id } }),
  costSheet: (id: string) => opKey("get_cost_sheet", { path: { quotation_id: id } }),
  incentiveRates: (id: string) => opKey("list_quotation_incentive_rates", { path: { quotation_id: id } }),
  costing: (body: CostingRequest) => opKey("calculate_costing", { query: body as unknown as Record<string, unknown> }),
  price: (q: PriceLookupQuery) => opKey("lookup_price", { query: q }),
};

export function useQuotations(query: QuotationListQuery = {}, opts: { enabled?: boolean } = {}) {
  return useCursorList<QuotationRow, QuotationPage>({
    queryKey: quotationKeys.list(query),
    fetchPage: (cursor) => quotationsApi.list({ ...query, cursor }),
    enabled: opts.enabled,
  });
}

export function useQuotationBoard(query: QuotationBoardQuery, opts: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: quotationKeys.board(query), queryFn: () => quotationsApi.board(query), placeholderData: keepPreviousData, enabled: opts.enabled });
}

export function useQuotation(id: string | null | undefined) {
  return useQuery({ queryKey: quotationKeys.detail(id ?? ""), queryFn: () => quotationsApi.get(id as string), enabled: !!id });
}

/** QUO-05/06 the revision chain. */
export function useQuotationVersions(id: string | null | undefined) {
  return useQuery({ queryKey: quotationKeys.versions(id ?? ""), queryFn: () => quotationsApi.versions(id as string), enabled: !!id });
}

/** QUO-03 the saved (or prefilled) cost sheet. */
export function useCostSheet(id: string | null | undefined, opts: { enabled?: boolean; currency?: string } = {}) {
  return useQuery({ queryKey: quotationKeys.costSheet(id ?? ""), queryFn: () => quotationsApi.costSheet(id as string), refetchOnMount: (query) => opts.currency && query.state.data?.currency !== opts.currency ? "always" : true, enabled: !!id && (opts.enabled ?? true) });
}

/** QUO-03 the pack's rate per programme and line (ADR 0138); a read-only preview. */
export function useQuotationIncentiveRates(id: string | null | undefined, opts: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: quotationKeys.incentiveRates(id ?? ""), queryFn: () => quotationsApi.incentiveRates(id as string), enabled: !!id && (opts.enabled ?? true), staleTime: 60_000, retry: false });
}

/** QUO-03 live ladder while editing (stateless; keeps the last result while the next one loads). */
export function useCostingPreview(body: CostingRequest | null) {
  return useQuery({
    queryKey: quotationKeys.costing(body ?? ({} as CostingRequest)),
    queryFn: () => quotationsApi.calculate(body as CostingRequest),
    enabled: !!body && body.lines.length > 0,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 60_000,
  });
}

/** QUO-02 price lookup for a line (product + buyer + quantity + Incoterm). */
export function usePriceLookup(query: PriceLookupQuery | null) {
  return useQuery({ queryKey: quotationKeys.price(query ?? ({} as PriceLookupQuery)), queryFn: () => quotationsApi.lookupPrice(query as PriceLookupQuery), enabled: !!query?.product, staleTime: 5 * 60_000 });
}

export function useCreateQuotation() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: QuotationCreate) => quotationsApi.create(body, { idempotencyKey: idem.key() }),
    onSuccess: (q) => {
      idem.reset();
      qc.setQueryData(quotationKeys.detail(q.id), q);
      return invalidateSales(qc);
    },
  });
}

/** Save the editor (If-Match). Header fields show at once; totals settle from the server's answer. */
export function useUpdateQuotation(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, version }: { body: QuotationUpdate; version: number }) => quotationsApi.update(id, body, version),
    onMutate: async ({ body }) => {
      const snap = await snapshot(qc, SALES_DOMAIN);
      const header = Object.fromEntries(Object.entries(body).filter(([k, v]) => k !== "lines" && v !== undefined)) as Partial<Quotation>;
      patchEverywhere<Quotation>(qc, SALES_DOMAIN, id, (q) => ({ ...q, ...header }));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (saved) => qc.setQueryData(quotationKeys.detail(id), saved),
    onSettled: () => invalidateSales(qc),
  });
}

function useStatusMutation<V extends { id: string }>(fn: (v: V) => Promise<Quotation>, optimisticTo?: (v: V) => Quotation["status"] | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onMutate: async (v: V) => {
      const to = optimisticTo?.(v);
      if (!to) return { snap: undefined };
      const snap = await snapshot(qc, SALES_DOMAIN);
      for (const [key, data] of snap) {
        if (data && typeof data === "object" && "groups" in (data as object)) qc.setQueryData(key, moveInBoard(data as Parameters<typeof moveInBoard>[0], v.id, to));
      }
      patchEverywhere<QuotationRow>(qc, SALES_DOMAIN, v.id, (r) => ({ ...r, status: to }));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (saved) => qc.setQueryData(quotationKeys.detail(saved.id), saved),
    onSettled: () => invalidateSales(qc, [["interactions"]]),
  });
}

/** QUO-01 mark expired (board drop) — sending goes through `useSendQuotation`. */
export function useExpireQuotation() {
  return useStatusMutation(({ id, version }: { id: string; version?: number }) => quotationsApi.transition(id, { to: "expired" }, version), () => "expired");
}

export function useRejectQuotation() {
  return useStatusMutation(({ id, body, version }: { id: string; body: QuotationReject; version?: number }) => quotationsApi.reject(id, body, version), () => "rejected");
}

/**
 * QUO-02 "Approve & send": the person's send is the approval. Resolves with the outbound message,
 * scheduled with an undo window ("Sending in 0:42 · Undo"); nothing is sent automatically.
 */
export function useSendQuotation() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ id, version, message }: { id: string; version: number; message: SendMessageInput | null }) => quotationsApi.send(id, version, message, { idempotencyKey: idem.key(), onMessageCalledBack: idem.reset }),
    onSuccess: (r) => {
      idem.reset();
      qc.setQueryData(quotationKeys.detail(r.quotation.id), r.quotation);
    },
    onSettled: () => invalidateSales(qc, [["interactions"], ["approvals"], ["messages"]]),
  });
}

/** QUO-05 revise (optionally from a counter-offer): returns the new draft revision. */
export function useReviseQuotation() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ id, body, version }: { id: string; body: QuotationReviseRequest | null; version?: number }) => quotationsApi.revise(id, body, version, { idempotencyKey: idem.key() }),
    onSuccess: (q) => {
      idem.reset();
      qc.setQueryData(quotationKeys.detail(q.id), q);
    },
    onSettled: () => invalidateSales(qc),
  });
}

/** QUO-09 convert to sales order: returns the accepted quotation and the new order. */
export function useAcceptQuotation() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ id, body, version }: { id: string; body: QuotationAccept | null; version?: number }) => quotationsApi.accept(id, body, version, { idempotencyKey: idem.key() }),
    onSuccess: (r) => {
      idem.reset();
      qc.setQueryData(opKey("get_sales_order", { path: { sales_order_id: r.sales_order.id } }), r.sales_order);
    },
    onSettled: () => invalidateSales(qc),
  });
}

export function useArchiveQuotation() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ id, version }: { id: string; version: number }) => quotationsApi.archive(id, version), onSettled: () => invalidateSales(qc) });
}

export function useRestoreQuotation() {
  return useStatusMutation(({ id }: { id: string }) => quotationsApi.restore(id));
}

/** QUO-07 request / approve / reject a margin below the floor. */
export function useDecideMargin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body, version }: { id: string; body: MarginApprovalRequest; version?: number }) => quotationsApi.decideMargin(id, body, version),
    onSuccess: (q) => qc.setQueryData(quotationKeys.detail(q.id), q),
    onSettled: () => invalidateSales(qc, [["approvals"]]),
  });
}

/** QUO-08 record the buyer's answer per line. */
export function useRecordResponse() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: QuotationResponseCreate }) => quotationsApi.recordResponse(id, body, { idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: (_r, _e, v) => invalidateSales(qc, [quotationKeys.detail(v.id)]),
  });
}

/** QUO-03 save the sheet; with `apply_to_quotation` the draft's prices change too. */
export function useSaveCostSheet(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, sheetVersion }: { body: CostSheetPut; sheetVersion: number }) => quotationsApi.saveCostSheet(id, body, sheetVersion),
    onSuccess: (sheet) => qc.setQueryData(quotationKeys.costSheet(id), sheet),
    onSettled: () => invalidateSales(qc),
  });
}

/** "Draft with AI" on the quotation editor: ghost values to review; nothing is saved. */
export function useDraftQuotationWithAi() {
  return useMutation({ mutationFn: (id: string) => requestAiDraft({ kind: "quotation", subject: { type: "quotation", id } }) });
}

/**
 * "Undo" on a just-sent quotation message (the outbox holds it until `undo_until`): `POST /outbox/{id}/undo`.
 * The quotation stays marked sent; only the message is called back. Mock: items sales' own send mocks created are
 * answered here; anything else goes to whichever domain registered the `undo` mock.
 */
export function useUndoSend() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (outboxItemId: string) => {
      // Mock: sales answers undo for the items its own send mocks created (see lib/api/sales/outbox.ts).
      if (getApiMode() === "mock" && takeSalesOutboxItem(outboxItemId)) {
        forgetQueuedContacts(outboxItemId);
        return mockResponse({ approval_status: "cancelled", outbox_item: { id: outboxItemId, status: "cancelled" } } as unknown as OpResult<"undo">);
      }
      return callOp("undo", { path: { outbox_item_id: outboxItemId } });
    },
    onSettled: () => invalidateSales(qc, [["interactions"], ["outbox"], ["messages"]]),
  });
}
