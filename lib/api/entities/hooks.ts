"use client";

import { useOp, useInfiniteOp, useOpMutation } from "@/lib/api/core/hooks";
import type { OpInit } from "@/lib/api/core/ops";
import { ALL } from "@/lib/api/setup/adapter";
import "./mock";

const MEMBER_SCOPE = ["workspace", "get_member_entities"] as const;

/** Every entity in one page (a group has a handful). */
export function useEntities(opts: { includeArchived?: boolean } = {}) {
  return useOp("list_entities", { query: { limit: ALL, include_archived: opts.includeArchived ? true : undefined } });
}

export function useEntity(entity_id: string | null | undefined) {
  return useOp("get_entity", { path: { entity_id: entity_id ?? "" } }, { enabled: !!entity_id });
}

export function useEntityNumbering(entity_id: string | null | undefined) {
  return useOp("list_entity_numbering_series", { path: { entity_id: entity_id ?? "" } }, { enabled: !!entity_id });
}

export function useGroupSummary(enabled = true) {
  return useOp("get_group_summary", undefined, { enabled });
}

export function useIntercompanyLinks(entity_id: string | undefined, enabled = true) {
  return useInfiniteOp("list_intercompany_links", { query: { entity_id } as OpInit<"list_intercompany_links">["query"] }, { enabled, limit: 25 });
}

export function useMemberEntities(member_id: string | null | undefined) {
  return useOp("get_member_entities", { path: { member_id: member_id ?? "" } }, { enabled: !!member_id });
}

export const useCreateEntity = () => useOpMutation("create_entity", { invalidate: ["entities"] });
export const useUpdateEntity = () => useOpMutation("update_entity", { invalidate: ["entities"] });
export const useDeleteEntity = () => useOpMutation("delete_entity", { invalidate: ["entities", MEMBER_SCOPE] });
export const usePutEntityNumbering = () => useOpMutation("put_entity_numbering_series", { invalidate: ["entities"] });
export const usePutMemberEntities = () => useOpMutation("put_member_entities", { invalidate: [MEMBER_SCOPE] });
