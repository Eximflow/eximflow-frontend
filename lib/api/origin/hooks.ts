"use client";

/** TanStack Query hooks for origin worksheets (ORG-01). */
import { useQuery } from "@tanstack/react-query";
import { useOptimisticMutation } from "@/lib/api/products/optimistic";
import { useCanSeeArchived } from "@/lib/permissions";
import { originApi, originKeys } from "./index";
import type { OriginAgreement, OriginWorksheet, OriginWorksheetCreate, OriginWorksheetUpdate } from "./types";

/** The agreements a worksheet can be checked against (reference data). */
export function useOriginAgreements() {
  return useQuery<OriginAgreement[]>({ queryKey: originKeys.agreements, queryFn: ({ signal }) => originApi().agreements(signal), staleTime: 10 * 60_000 });
}

/** A product's worksheets, newest first, archived versions included (the tab shows the history). */
export function useOriginWorksheets(productId: string | null | undefined) {
  const canSeeArchived = useCanSeeArchived();
  const q = { ...(canSeeArchived ? { include_archived: true } : {}), limit: 100 };
  return useQuery({ queryKey: originKeys.list(productId ?? "", q), queryFn: ({ signal }) => originApi().list(productId!, q, signal), enabled: !!productId });
}

export function useOriginWorksheet(id: string | null | undefined) {
  return useQuery({ queryKey: originKeys.detail(id ?? ""), queryFn: ({ signal }) => originApi().get(id!, signal), enabled: !!id });
}

export function useCreateOriginWorksheet(productId: string) {
  return useOptimisticMutation<OriginWorksheet, OriginWorksheetCreate>({
    mutationFn: (body, idempotencyKey) => originApi().create(productId, body, { idempotencyKey }),
    onData: (data, _v, set) => set(originKeys.detail(data.id), data),
    invalidate: () => [originKeys.lists],
  });
}

/**
 * A save from the focus page: the answer is the recomputed worksheet (or, on a confirmed one, its new revision
 * under another id). Not optimistic: the result panel only changes with the server's answer.
 */
export function useUpdateOriginWorksheet(id: string) {
  return useOptimisticMutation<OriginWorksheet, { body: OriginWorksheetUpdate; version: number }>({
    mutationFn: ({ body, version }) => originApi().update(id, body, version),
    onData: (data, _v, set) => set(originKeys.detail(data.id), data),
    invalidate: () => [originKeys.lists],
  });
}

export function useConfirmOriginWorksheet(id: string) {
  return useOptimisticMutation<OriginWorksheet, { version: number }>({
    mutationFn: ({ version }) => originApi().confirm(id, version),
    onData: (data, _v, set) => set(originKeys.detail(data.id), data),
    invalidate: () => [originKeys.lists],
  });
}
