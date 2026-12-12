"use client";

import { useQueries, useQuery } from "@tanstack/react-query";
import { etagOf } from "@/lib/api/core/etag";
import { opKey } from "@/lib/api/core/ops";
import { ALL } from "@/lib/api/setup/adapter";
import { mapListData, removeFrom, useSetupMutation } from "@/lib/api/setup/query";
import type { BankAccountQuery } from "./api";
import { bankAccountsApi } from "./index";
import type { RefundAccountRule, RefundStatusUpdate } from "./refund";
import { withDefault, type BankAccount, type BankAccountCreate, type BankAccountUpdate } from "./logic";

export const bankAccountKeys = {
  all: ["bank-accounts"] as const,
  list: (query: BankAccountQuery = {}) => opKey("list_bank_accounts", { query: { limit: ALL, ...query } }),
  detail: (id: string) => opKey("get_bank_account", { path: { bank_account_id: id } }),
};

export function useBankAccounts(query: BankAccountQuery = {}, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: bankAccountKeys.list(query),
    queryFn: () => bankAccountsApi().list({ limit: ALL, ...query }),
    select: (page) => page.items,
    enabled: options.enabled,
  });
}

export function useBankAccount(id: string | null | undefined) {
  return useQuery({ queryKey: bankAccountKeys.detail(id ?? ""), queryFn: () => bankAccountsApi().get(id!), enabled: !!id });
}

export function useCreateBankAccount() {
  return useSetupMutation({
    mutationFn: (body: BankAccountCreate, { idempotencyKey }) => bankAccountsApi().create(body, { idempotencyKey }),
    invalidate: () => [bankAccountKeys.all],
  });
}

export function useUpdateBankAccount() {
  return useSetupMutation({
    mutationFn: ({ account, patch }: { account: BankAccount; patch: BankAccountUpdate }) => bankAccountsApi().update(account.id, patch, etagOf(account)),
    optimistic: [
      {
        key: bankAccountKeys.all,
        update: (old, { account, patch }) =>
          mapListData<BankAccount>(old, (items) => {
            const merged = items.map((a) => (a.id === account.id ? ({ ...a, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined && v !== null)) } as BankAccount) : a));
            return patch.is_default ? withDefault(merged, account.id) : merged;
          }),
      },
    ],
    invalidate: () => [bankAccountKeys.all],
  });
}

/** "Make default for USD": the others of that currency stop being default (optimistically). */
export function useSetDefaultBankAccount() {
  const update = useUpdateBankAccount();
  return { ...update, mutate: (account: BankAccount) => update.mutate({ account, patch: { is_default: true } }) };
}

export function useArchiveBankAccount() {
  return useSetupMutation({
    mutationFn: (account: BankAccount) => bankAccountsApi().archive(account.id, etagOf(account)),
    optimistic: [{ key: bankAccountKeys.all, update: (old, account) => removeFrom<BankAccount>(old, account.id) }],
    invalidate: () => [bankAccountKeys.all],
  });
}

// --- #366 refund account status (SET-04, INC-04)
export const refundRuleKeys = {
  list: (entityId?: string) => opKey("list_refund_account_rules", { query: entityId ? { entity_id: entityId } : undefined }),
};

/** The entity's refund-account rules; empty when its country has none (then the screens show nothing). */
export function useRefundAccountRules(options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: refundRuleKeys.list(), queryFn: () => bankAccountsApi().refundRules(), enabled: options.enabled, staleTime: 5 * 60_000 });
}

/**
 * Rules per entity: the backend's rule and its blocker are per entity, and the accounts list spans them all, so ask once for each
 * entity that has an account (the entity is in the query key; an account with no entity id belongs to the caller's default one).
 */
export function useRefundRulesFor(accounts: readonly BankAccount[] | undefined) {
  const ids = [...new Set((accounts ?? []).filter((a) => !a.archived_at).map((a) => a.entity_id ?? ""))].sort();
  const results = useQueries({
    queries: ids.map((id) => ({ queryKey: refundRuleKeys.list(id || undefined), queryFn: () => bankAccountsApi().refundRules(id || undefined), staleTime: 5 * 60_000 })),
  });
  const byEntity = new Map<string, RefundAccountRule[]>(ids.map((id, i) => [id, results[i].data ?? []]));
  return { rulesFor: (a: Pick<BankAccount, "entity_id">): RefundAccountRule[] => byEntity.get(a.entity_id ?? "") ?? [], pending: results.some((r) => r.isPending) };
}

/** Record what the person saw on the portal. Refetches the accounts, and the claims (a not-validated account blocks them). */
export function useSetRefundStatus() {
  return useSetupMutation({
    mutationFn: ({ account, body }: { account: BankAccount; body: RefundStatusUpdate }) => bankAccountsApi().setRefundStatus(account.id, body, etagOf(account)),
    invalidate: () => [bankAccountKeys.all, ["incentives"]],
  });
}
// --- end #366
