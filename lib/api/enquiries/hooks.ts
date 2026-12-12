"use client";

/**
 * TanStack Query hooks for enquiries. Keys come from `opKey`, so generic building blocks that call
 * `useOp("get_requirement", …)` share the same cache, and `["orders"]` refreshes everything sales.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { opKey } from "@/lib/api/core/ops";
import { useCursorList } from "@/lib/api/core/pagination";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { isApiError } from "@/lib/api/core/errors";
import { invalidateSales, moveInBoard, patchEverywhere, rollback, snapshot, SALES_DOMAIN } from "@/lib/api/sales/query";
import type {
  InteractionCreate,
  QuotationDraftRequest,
  Requirement,
  RequirementCreate,
  RequirementPage,
  RequirementRow,
  RequirementTransition,
  RequirementUpdate,
} from "@/lib/api/sales/types";
import type { EnquiryBoardQuery, EnquiryListQuery } from "./api";
import { enquiriesApi } from "./mock";

export const enquiryKeys = {
  list: (q: EnquiryListQuery) => [...opKey("list_requirements", { query: q }), "infinite"] as const,
  board: (q: EnquiryBoardQuery) => opKey("list_requirements", { query: q }),
  detail: (id: string) => opKey("get_requirement", { path: { requirement_id: id } }),
  analysis: (id: string) => opKey("requirement_analysis", { path: { requirement_id: id } }),
  followUps: (id: string) => ["interactions", "requirement", id] as const,
};

/** ENQ-01 list with cursor pages (`items`, `loadMore()`). */
export function useEnquiries(query: EnquiryListQuery = {}, opts: { enabled?: boolean } = {}) {
  return useCursorList<RequirementRow, RequirementPage>({
    queryKey: enquiryKeys.list(query),
    fetchPage: (cursor) => enquiriesApi.list({ ...query, cursor }),
    enabled: opts.enabled,
  });
}

/** ENQ-01 board by stage or customer. */
export function useEnquiryBoard(query: EnquiryBoardQuery, opts: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: enquiryKeys.board(query), queryFn: () => enquiriesApi.board(query), placeholderData: keepPreviousData, enabled: opts.enabled });
}

export function useEnquiry(id: string | null | undefined) {
  return useQuery({ queryKey: enquiryKeys.detail(id ?? ""), queryFn: () => enquiriesApi.get(id as string), enabled: !!id });
}

/** ENQ-06 the latest analysis; `data` is null when the enquiry hasn't been analysed (404). */
export function useEnquiryAnalysis(id: string | null | undefined, opts: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: enquiryKeys.analysis(id ?? ""),
    queryFn: async () => {
      try {
        return await enquiriesApi.analysis(id as string);
      } catch (err) {
        if (isApiError(err, "not_found")) return null;
        throw err;
      }
    },
    enabled: !!id && (opts.enabled ?? true),
  });
}

export function useEnquiryFollowUps(id: string | null | undefined) {
  return useQuery({ queryKey: enquiryKeys.followUps(id ?? ""), queryFn: () => enquiriesApi.followUps(id as string), enabled: !!id });
}

/** ENQ-02 create; one Idempotency-Key per logical create (retries apply once). */
export function useCreateEnquiry() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: RequirementCreate) => enquiriesApi.create(body, { idempotencyKey: idem.key() }),
    onSuccess: (created) => {
      idem.reset();
      qc.setQueryData(enquiryKeys.detail(created.id), created);
      return invalidateSales(qc);
    },
  });
}

/** Edit with If-Match; the record updates at once and rolls back if the server refuses (412 → conflict dialog). */
export function useUpdateEnquiry(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, version }: { body: RequirementUpdate; version: number }) => enquiriesApi.update(id, body, version),
    onMutate: async ({ body }) => {
      const snap = await snapshot(qc, SALES_DOMAIN);
      const header = Object.fromEntries(Object.entries(body).filter(([k, v]) => k !== "lines" && k !== "analysis" && v !== undefined)) as Partial<Requirement>;
      patchEverywhere<Requirement>(qc, SALES_DOMAIN, id, (r) => ({ ...r, ...header }));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (saved) => qc.setQueryData(enquiryKeys.detail(id), saved),
    onSettled: () => invalidateSales(qc),
  });
}

/**
 * ENQ-03 change the owner: an owner-only PATCH with If-Match, allowed in every status but archived. Not
 * optimistic (the name comes from the server), so the header never shows a new id with the old name.
 */
export function useChangeEnquiryOwner(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ ownerUserId, version }: { ownerUserId: string | null; version: number }) => enquiriesApi.update(id, { owner_user_id: ownerUserId }, version),
    onSuccess: (saved) => qc.setQueryData(enquiryKeys.detail(id), saved),
    onSettled: () => invalidateSales(qc),
  });
}

/** ENQ-04 mark lost / cancel / reopen; moves the card on the board at once. */
export function useTransitionEnquiry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body, version }: { id: string; body: RequirementTransition; version?: number }) => enquiriesApi.transition(id, body, version),
    onMutate: async ({ id, body }) => {
      const snap = await snapshot(qc, SALES_DOMAIN);
      for (const [key, data] of snap) {
        if (data && typeof data === "object" && "groups" in (data as object)) qc.setQueryData(key, moveInBoard(data as Parameters<typeof moveInBoard>[0], id, body.to));
      }
      patchEverywhere<RequirementRow>(qc, SALES_DOMAIN, id, (r) => ({ ...r, status: body.to }));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (saved) => qc.setQueryData(enquiryKeys.detail(saved.id), saved),
    onSettled: () => invalidateSales(qc),
  });
}

export function useArchiveEnquiry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) => enquiriesApi.archive(id, version),
    onSettled: () => invalidateSales(qc),
  });
}

export function useRestoreEnquiry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => enquiriesApi.restore(id),
    onSuccess: (saved) => qc.setQueryData(enquiryKeys.detail(saved.id), saved),
    onSettled: () => invalidateSales(qc),
  });
}

/** ENQ-06 run the analysis again (409 ai_feature_disabled when AI is off). */
export function useAnalyseEnquiry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => enquiriesApi.analyse(id),
    onSuccess: (a) => qc.setQueryData(enquiryKeys.analysis(a.requirement_id), a),
    onSettled: () => invalidateSales(qc),
  });
}

/** ENQ-03/06 "Quote": a draft quotation; open it with the returned id. */
export function useDraftQuotationFromEnquiry() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body?: QuotationDraftRequest }) => enquiriesApi.draftQuotation(id, body, { idempotencyKey: idem.key() }),
    onSuccess: (q) => {
      idem.reset();
      qc.setQueryData(opKey("get_quotation", { path: { quotation_id: q.id } }), q);
      return invalidateSales(qc);
    },
  });
}

/** ENQ-05 log a follow-up; the log shows it at once. */
export function useLogFollowUp() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: InteractionCreate) => enquiriesApi.logFollowUp(body, { idempotencyKey: idem.key() }),
    onSuccess: () => idem.reset(),
    onSettled: (_r, _e, body) => invalidateSales(qc, [["interactions", body.subject_type, body.subject_id]]),
  });
}
