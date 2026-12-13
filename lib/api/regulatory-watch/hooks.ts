"use client";

/** Regulatory watch hooks: proposals by pack and status, one proposal with its diff, approve/reject (optimistic). */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { etagOf } from "@/lib/api/core/etag";
import { useCursorList } from "@/lib/api/core/pagination";
import { registerStreamInvalidation } from "@/lib/api/stream/registry";
import { regulatoryWatchApi } from "./api";
import { diffValue, statusAfterApproval } from "./logic";
import type { ApproveBody, PackChangeProposal, ProposalPage, ProposalQuery } from "./types";

export const regWatchKeys = {
  all: ["regulatory-watch"] as const,
  list: (q: ProposalQuery) => ["regulatory-watch", "list", { pack: q.pack ?? null, status: q.status ?? null }] as const,
  detail: (id: string) => ["regulatory-watch", "detail", id] as const,
  sources: (pack?: string | null) => ["regulatory-watch", "sources", pack ?? null] as const,
};

registerStreamInvalidation("pack_update.", () => [regWatchKeys.all, ["country-packs"]]);

export function usePackProposals(q: ProposalQuery = {}, enabled = true) {
  const list = useCursorList<PackChangeProposal, ProposalPage>({ enabled, queryKey: regWatchKeys.list(q), fetchPage: (cursor) => regulatoryWatchApi.list({ ...q, cursor, limit: q.limit ?? 30 }) });
  return { ...list, counts: list.first?.counts ?? null };
}

export function usePackProposal(id: string | null, cached?: PackChangeProposal) {
  const q = useQuery({ queryKey: regWatchKeys.detail(id ?? ""), queryFn: () => regulatoryWatchApi.get(id!), enabled: !!id && !cached, placeholderData: cached });
  const diff = useMemo(() => (q.data ? diffValue(q.data) : null), [q.data]);
  return { ...q, diff };
}

export function useRegSources(pack?: string | null, enabled = true) {
  return useQuery({ enabled, queryKey: regWatchKeys.sources(pack), queryFn: () => regulatoryWatchApi.sources(pack) });
}

function useDecision<V>(id: string, run: (v: V, current: PackChangeProposal | undefined) => Promise<PackChangeProposal>, optimistic: (p: PackChangeProposal, v: V) => PackChangeProposal) {
  const qc = useQueryClient();
  const key = regWatchKeys.detail(id);
  return useMutation({
    mutationFn: (v: V) => run(v, qc.getQueryData<PackChangeProposal>(key)),
    onMutate: async (v: V) => {
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<PackChangeProposal>(key);
      if (before) qc.setQueryData(key, optimistic(before, v));
      return { before };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(key, ctx.before);
    },
    onSuccess: (p) => qc.setQueryData(key, p),
    onSettled: () => qc.invalidateQueries({ queryKey: regWatchKeys.all }),
  });
}

/** Approve to apply (the version you saw goes as If-Match). */
export function useApprovePackUpdate(id: string) {
  return useDecision<ApproveBody>(
    id,
    (body, current) => regulatoryWatchApi.approve(id, body, current ? etagOf(current) : undefined),
    (p, body) => ({ ...p, status: statusAfterApproval(p), decision_note: body.override_note ?? null }),
  );
}

export function useRejectPackUpdate(id: string) {
  return useDecision<string>(
    id,
    (reason, current) => regulatoryWatchApi.reject(id, reason, current ? etagOf(current) : undefined),
    (p, reason) => ({ ...p, status: "rejected", decision_note: reason }),
  );
}
