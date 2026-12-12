"use client";

import { useQuery } from "@tanstack/react-query";
import { useCursorList } from "@/lib/api/core/pagination";
import { useSetupMutation } from "@/lib/api/setup/query";
import { accountingApi } from "./index";
import type { AccountingMappingsUpdate, AccountingProvider, AccountingSyncItem, AccountingSyncLogPage, AccountingSyncState } from "./logic";

/** Every key starts with `["integrations", "accounting"]` so one invalidation covers the domain. */
export const accountingKeys = {
  all: ["integrations", "accounting"] as const,
  status: (p: AccountingProvider) => ["integrations", "accounting", p, "status"] as const,
  options: (p: AccountingProvider) => ["integrations", "accounting", p, "options"] as const,
  mappings: (p: AccountingProvider) => ["integrations", "accounting", p, "mappings"] as const,
  logAll: (p: AccountingProvider) => ["integrations", "accounting", p, "sync-log"] as const,
  log: (p: AccountingProvider, status: AccountingSyncState | null) => ["integrations", "accounting", p, "sync-log", { status: status ?? "all" }] as const,
};

/** Connection and counts; refreshes every 30 s. Pass `enabled: false` without `finance:read`. */
export function useAccountingStatus(provider: AccountingProvider, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: accountingKeys.status(provider), queryFn: () => accountingApi().status(provider), refetchInterval: 30_000, enabled });
}

export function useAccountingOptions(provider: AccountingProvider, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: accountingKeys.options(provider), queryFn: () => accountingApi().options(provider), enabled });
}

export function useAccountingMappings(provider: AccountingProvider, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: accountingKeys.mappings(provider), queryFn: () => accountingApi().mappings(provider), enabled });
}

export function useAccountingSyncLog(provider: AccountingProvider, status: AccountingSyncState | null = null, { enabled = true }: { enabled?: boolean } = {}) {
  return useCursorList<AccountingSyncItem, AccountingSyncLogPage>({
    queryKey: accountingKeys.log(provider, status),
    enabled,
    fetchPage: (cursor) => accountingApi().syncLog(provider, { status, cursor }),
  });
}

export function useConnectAccounting() {
  return useSetupMutation({ mutationFn: (provider: AccountingProvider) => accountingApi().connect(provider), invalidate: () => [accountingKeys.all] });
}

export function useDisconnectAccounting() {
  return useSetupMutation({ mutationFn: (provider: AccountingProvider) => accountingApi().disconnect(provider), invalidate: () => [accountingKeys.all] });
}

export function useSaveAccountingMappings() {
  return useSetupMutation({
    mutationFn: ({ provider, body, version }: { provider: AccountingProvider; body: AccountingMappingsUpdate; version: number }) => accountingApi().saveMappings(provider, body, version),
    invalidate: (v) => [accountingKeys.mappings(v.provider), accountingKeys.status(v.provider), accountingKeys.logAll(v.provider)],
  });
}

export function useRetryAccountingItem() {
  return useSetupMutation({
    mutationFn: ({ provider, id }: { provider: AccountingProvider; id: string }) => accountingApi().retry(provider, id),
    invalidate: (v) => [accountingKeys.logAll(v.provider), accountingKeys.status(v.provider)],
  });
}
