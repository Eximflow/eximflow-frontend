"use client";

import { useQuery } from "@tanstack/react-query";
import { etagOf } from "@/lib/api/core/etag";
import { removeFrom, useSetupMutation } from "@/lib/api/setup/query";
import type { MasterEntry, MasterEntryInput, MasterEntryPatch, MasterListKind } from "./api";
import { masterListsApi } from "./index";

export const masterListKeys = {
  all: ["master-lists"] as const,
  kind: (kind: MasterListKind) => ["master-lists", kind] as const,
  list: (kind: MasterListKind, q: { include_archived?: boolean } = {}) => ["master-lists", kind, "list", q] as const,
};

export function useMasterList(kind: MasterListKind, query: { include_archived?: boolean } = {}) {
  return useQuery({ queryKey: masterListKeys.list(kind, query), queryFn: () => masterListsApi().list(kind, query), select: (p) => p.items });
}

export function useCreateMasterEntry(kind: MasterListKind) {
  return useSetupMutation({ mutationFn: (body: MasterEntryInput, { idempotencyKey }) => masterListsApi().create(kind, body, { idempotencyKey }), invalidate: () => [masterListKeys.kind(kind)] });
}

export function useUpdateMasterEntry(kind: MasterListKind) {
  return useSetupMutation({ mutationFn: ({ entry, patch }: { entry: MasterEntry; patch: MasterEntryPatch }) => masterListsApi().update(kind, entry.id, patch, etagOf(entry)), invalidate: () => [masterListKeys.kind(kind)] });
}

export function useArchiveMasterEntry(kind: MasterListKind) {
  return useSetupMutation({
    mutationFn: (e: MasterEntry) => masterListsApi().archive(kind, e.id, etagOf(e)),
    optimistic: [{ key: masterListKeys.list(kind, {}), update: (old, e) => removeFrom<MasterEntry>(old, e.id) }],
    invalidate: () => [masterListKeys.kind(kind)],
  });
}

export function useRestoreMasterEntry(kind: MasterListKind) {
  return useSetupMutation({ mutationFn: (e: MasterEntry) => masterListsApi().restore(kind, e.id), invalidate: () => [masterListKeys.kind(kind)] });
}
