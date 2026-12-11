"use client";

/** TanStack Query hooks for bank guarantees (GTE-01, GTE-02). `["bank-guarantees"]` refreshes them all. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { opKey } from "@/lib/api/core/ops";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { useCursorList } from "@/lib/api/core/pagination";
import { guaranteesApi } from "./adapter";
import type { BankGuarantee, BankGuaranteeCreate, BankGuaranteePage, BankGuaranteeQuery, BankGuaranteeUpdate, GuaranteeEventCreate, GuaranteeTransitionBody } from "./types";

export const GUARANTEE_DOMAIN = ["bank-guarantees"] as const;

export const guaranteeKeys = {
  all: GUARANTEE_DOMAIN,
  list: (q: BankGuaranteeQuery = {}) => [...opKey("list_bank_guarantees", { query: q }), "infinite"] as const,
  detail: (id: string) => opKey("get_bank_guarantee", { path: { guarantee_id: id } }),
};

export function useBankGuarantees(query: BankGuaranteeQuery = {}, opts: { enabled?: boolean } = {}) {
  return useCursorList<BankGuarantee, BankGuaranteePage>({
    queryKey: guaranteeKeys.list(query),
    fetchPage: (cursor) => guaranteesApi.list({ ...query, cursor }),
    enabled: opts.enabled,
  });
}

export function useBankGuarantee(id: string | null | undefined) {
  return useQuery({ queryKey: guaranteeKeys.detail(id ?? ""), queryFn: () => guaranteesApi.get(id as string), enabled: !!id });
}

/** A new guarantee (a draft). */
export function useCreateBankGuarantee() {
  const client = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: BankGuaranteeCreate) => guaranteesApi.create(body, { idempotencyKey: idem.key() }),
    onSuccess: async (g) => {
      idem.reset();
      client.setQueryData(guaranteeKeys.detail(g.id), g);
      await client.invalidateQueries({ queryKey: GUARANTEE_DOMAIN });
    },
  });
}

export function useUpdateBankGuarantee(id: string) {
  const client = useQueryClient();
  return useMutation<BankGuarantee, Error, { body: BankGuaranteeUpdate; version: number }>({
    mutationFn: ({ body, version }) => guaranteesApi.update(id, body, version),
    onSuccess: (g) => client.setQueryData(guaranteeKeys.detail(id), g),
    onSettled: () => client.invalidateQueries({ queryKey: GUARANTEE_DOMAIN }),
  });
}

/** Reduction, claim, extension or release, with If-Match; the record and the register refresh. */
export function useAddGuaranteeEvent(id: string) {
  const client = useQueryClient();
  return useMutation<BankGuarantee, Error, { body: GuaranteeEventCreate; version: number }>({
    mutationFn: ({ body, version }) => guaranteesApi.addEvent(id, body, version),
    onSuccess: (g) => client.setQueryData(guaranteeKeys.detail(id), g),
    onSettled: () => client.invalidateQueries({ queryKey: GUARANTEE_DOMAIN }),
  });
}

/** Activate, release or cancel (with a reason). */
export function useTransitionBankGuarantee(id: string) {
  const client = useQueryClient();
  return useMutation<BankGuarantee, Error, { body: GuaranteeTransitionBody; version: number }>({
    mutationFn: ({ body, version }) => guaranteesApi.transition(id, body, version),
    onSuccess: (g) => client.setQueryData(guaranteeKeys.detail(id), g),
    onSettled: () => client.invalidateQueries({ queryKey: GUARANTEE_DOMAIN }),
  });
}
