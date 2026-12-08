"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCursorList } from "@/lib/api/core/pagination";
import { useSetupMutation } from "@/lib/api/setup/query";
import type { BridgeKey, BridgeKeyCreated, BridgeKeyPage, MappingsUpdate, SyncItem, SyncKind, SyncLogPage, SyncStatus } from "./api";
import { tallyApi } from "./index";

/** Every key starts with `["integrations", "tally"]`: the live-update rule for `tally.*` events invalidates it. */
export const tallyKeys = {
  all: ["integrations", "tally"] as const,
  status: () => ["integrations", "tally", "status"] as const,
  mappings: () => ["integrations", "tally", "mappings"] as const,
  logAll: () => ["integrations", "tally", "sync-log"] as const,
  log: (f: SyncLogFilters) => ["integrations", "tally", "sync-log", { status: f.status ?? "all", kind: f.kind ?? "all" }] as const,
  keys: () => ["integrations", "tally", "bridge-keys"] as const,
};

export interface SyncLogFilters {
  status?: SyncStatus | null;
  kind?: SyncKind | null;
}

/** Connection and counts; refreshes every 30 s so "Last seen" stays honest. Pass `enabled: false` without `finance:read`. */
export function useTallyStatus({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: tallyKeys.status(), queryFn: () => tallyApi().status(), refetchInterval: 30_000, enabled });
}

export function useTallyMappings({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: tallyKeys.mappings(), queryFn: () => tallyApi().mappings(), enabled });
}

export function useTallySyncLog(filters: SyncLogFilters = {}) {
  return useCursorList<SyncItem, SyncLogPage>({
    queryKey: tallyKeys.log(filters),
    fetchPage: (cursor) => tallyApi().syncLog({ status: filters.status ?? undefined, kind: filters.kind ?? undefined, cursor }),
  });
}

/** Bridge keys; only fetched for members with `integrations:manage` (`canManageKeys`). */
export function useTallyBridgeKeys(canManageKeys: boolean) {
  return useCursorList<BridgeKey, BridgeKeyPage>({ queryKey: tallyKeys.keys(), enabled: canManageKeys, fetchPage: (cursor) => tallyApi().bridgeKeys({ cursor }) });
}

export function useSaveTallyMappings() {
  return useSetupMutation({
    mutationFn: ({ body, version }: { body: MappingsUpdate; version: number }) => tallyApi().saveMappings(body, version),
    invalidate: () => [tallyKeys.mappings(), tallyKeys.status()],
  });
}

export function useRefreshTallyMasters() {
  return useSetupMutation({ mutationFn: () => tallyApi().refreshMasters(), invalidate: () => [tallyKeys.logAll(), tallyKeys.status()] });
}

/** Retry an item, or (`confirmInTally`) record that it's already in Tally. */
export function useRetryTallyItem() {
  return useSetupMutation({
    mutationFn: ({ id, confirmInTally }: { id: string; confirmInTally?: boolean }) => tallyApi().retry(id, confirmInTally ? { confirmInTally } : undefined),
    invalidate: () => [tallyKeys.logAll(), tallyKeys.status()],
  });
}

/*
 * Create and rotate return the secret `token` to the caller only: it is never written to the query cache
 * (no setQueryData, no key), and the screen resets the mutation when its dialog closes.
 */
function useSecretMutation<V>(fn: (v: V) => Promise<BridgeKeyCreated>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // Dropped from the mutation cache as soon as the screen resets it (dialog closed).
    gcTime: 0,
    onSettled: async () => {
      await Promise.all([tallyKeys.keys(), tallyKeys.status()].map((queryKey) => client.invalidateQueries({ queryKey })));
    },
  });
}

export function useCreateBridgeKey() {
  return useSecretMutation((label: string) => tallyApi().createBridgeKey(label));
}

export function useRotateBridgeKey() {
  return useSecretMutation(({ id, overlapHours = 24 }: { id: string; overlapHours?: number }) => tallyApi().rotateBridgeKey(id, { overlap_hours: overlapHours }));
}

export function useRevokeBridgeKey() {
  return useSetupMutation({ mutationFn: (id: string) => tallyApi().revokeBridgeKey(id), invalidate: () => [tallyKeys.keys(), tallyKeys.status()] });
}
