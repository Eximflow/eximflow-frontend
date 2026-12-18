"use client";

/**
 * TanStack Query hooks for Approvals 2.0. Screens use only these.
 * Approve / reject / batch approve are optimistic: the item leaves every pending queue at once (tab counts too)
 * and comes back if the API refuses (the screen shows why: 409 decided or expired, 403 limit, 409 scanner block).
 */
import { useRef } from "react";
import { useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { isRetryable } from "@/lib/api/core/errors";
import { etagFor } from "@/lib/api/core/etag";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { useCursorList } from "@/lib/api/core/pagination";
import type { RejectReasonCode } from "@/lib/api/autonomy/catalogue";
import { approvalsApi } from "./adapter";
import { approvalsKeys } from "./keys";
import { countsWithout } from "./logic/queue";
import type { Approval, ApprovalFilters, ApprovalPage, ApproveRequest, BatchResult, RejectInput } from "./types";

const NAV_COUNTS = ["me", "nav-counts"] as const;

type Snapshot = [QueryKey, unknown][];

async function snapshot(qc: QueryClient): Promise<Snapshot> {
  await qc.cancelQueries({ queryKey: approvalsKeys.queues() });
  return qc.getQueriesData({ queryKey: approvalsKeys.queues() });
}

function rollback(qc: QueryClient, snap: Snapshot | undefined) {
  snap?.forEach(([k, d]) => qc.setQueryData(k, d));
}

/**
 * Take decided items out of every cached pending queue (and their counts); in "all" queues mark the status.
 * `patch` gives the item as it will read once decided.
 */
export function removeFromQueues(qc: QueryClient, ids: readonly string[], patch: (a: Approval) => Approval, now = Date.now()): void {
  const set = new Set(ids);
  for (const [key, data] of qc.getQueriesData<InfiniteData<ApprovalPage>>({ queryKey: approvalsKeys.queues() })) {
    if (!data?.pages) continue;
    const filters = ((key as unknown[])[2] ?? {}) as ApprovalFilters;
    const pendingOnly = (filters.status ?? "pending") === "pending";
    const removed = data.pages.flatMap((p) => p.items.filter((a) => set.has(a.id)));
    qc.setQueryData<InfiniteData<ApprovalPage>>(key, {
      ...data,
      pages: data.pages.map((p, i) => ({
        ...p,
        items: pendingOnly ? p.items.filter((a) => !set.has(a.id)) : p.items.map((a) => (set.has(a.id) ? patch(a) : a)),
        counts: i === 0 && pendingOnly ? removed.reduce((c, a) => countsWithout(c, a, now), p.counts) : p.counts,
      })),
    });
  }
}

const settle = (qc: QueryClient) =>
  Promise.all([qc.invalidateQueries({ queryKey: approvalsKeys.all }), qc.invalidateQueries({ queryKey: NAV_COUNTS }), qc.invalidateQueries({ queryKey: ["automations"] })]);

/* ------------------------------------------------------------------ reads */

/** AI-02: the queue (cursor pages) with counts for every tab on `first.counts`. */
export function useApprovalQueue(filters: ApprovalFilters = {}, options: { enabled?: boolean; limit?: number } = {}) {
  const f: ApprovalFilters = { status: filters.status ?? "pending", automation: filters.automation ?? null, tab: filters.tab ?? "all" };
  const list = useCursorList<Approval, ApprovalPage>({
    queryKey: approvalsKeys.queue(f),
    fetchPage: (cursor, signal) => approvalsApi.list(f, { cursor, limit: options.limit, signal }),
    enabled: options.enabled,
  });
  return { ...list, counts: list.first?.counts ?? null };
}

/** AI-03: one approval (deep links `/approvals?id=` also for decided ones). */
export function useApproval(id: string | null | undefined, trackDelivery = false) {
  return useQuery({
    queryKey: approvalsKeys.detail(id ?? ""),
    queryFn: ({ signal }) => approvalsApi.get(id!, { signal }),
    enabled: !!id,
    refetchInterval: (q) => {
      const state = q.state.data?.outbox_status;
      return trackDelivery && (state === "pending" || state === "dispatching") ? 1000 : false;
    },
  });
}

/** The workspace's approval limits, for the limit check before approving money. */
export function useApprovalLimits(enabled = true) {
  return useQuery({ queryKey: approvalsKeys.limits(), queryFn: ({ signal }) => approvalsApi.limits({ signal }), enabled, staleTime: 5 * 60_000 });
}

/* ------------------------------------------------------------------ decisions */

export interface ApproveVars {
  approval: Approval;
  body?: ApproveRequest;
}

/** Approve (with edits, "allow similar"). Sends If-Match with the version the person saw. */
export function useApprove() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ approval, body }: ApproveVars) => approvalsApi.approve(approval.id, body ?? { allow_similar: false }, { ifMatch: etagFor(approval.version), idempotencyKey: idem.key() }),
    onMutate: async ({ approval }) => {
      const snap = await snapshot(qc);
      removeFromQueues(qc, [approval.id], (a) => ({ ...a, status: "approved" }));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (a) => {
      idem.reset();
      qc.setQueryData(approvalsKeys.detail(a.id), a);
    },
    onSettled: () => settle(qc),
  });
}

/** Reject with a reason (and, from AG1.3, a reason code: critical codes lower the policy to "Always ask"). */
export function useReject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ approval, reason, reasonCode }: { approval: Approval; reason: string; reasonCode?: RejectReasonCode | null }) =>
      approvalsApi.reject(approval.id, { reason, reason_code: reasonCode ?? null } as RejectInput, { ifMatch: etagFor(approval.version) }),
    onMutate: async ({ approval, reason }) => {
      const snap = await snapshot(qc);
      removeFromQueues(qc, [approval.id], (a) => ({ ...a, status: "rejected", reject_reason: reason }));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSuccess: (a) => qc.setQueryData(approvalsKeys.detail(a.id), a),
    onSettled: () => settle(qc),
  });
}

/**
 * Batch approve (low-risk items only; filter with `partitionBatch` first). Each is approved on its own, so one
 * refusal doesn't stop the rest; the result lists what went through and what didn't.
 */
export function useBatchApprove(actorId?: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (items: readonly Approval[]): Promise<BatchResult[]> => {
      const out: BatchResult[] = [];
      for (const a of items) {
        try {
          out.push({ id: a.id, ok: true, approval: await approvalsApi.approve(a.id, { allow_similar: false }, { ifMatch: etagFor(a.version) }) });
        } catch (error) {
          // An interrupted response can hide a committed decision. Read it back without repeating the POST.
          if (isRetryable(error)) {
            const saved = await approvalsApi.get(a.id).catch(() => null);
            if (saved?.status === "approved" && actorId && saved.decided_by === actorId && saved.version === a.version + 1) {
              out.push({ id: a.id, ok: true, approval: saved });
              continue;
            }
            if (!saved) {
              out.push({ id: a.id, ok: false, error, unknown: true });
              continue;
            }
          }
          out.push({ id: a.id, ok: false, error });
        }
      }
      return out;
    },
    onMutate: async (items) => {
      const snap = await snapshot(qc);
      removeFromQueues(qc, items.map((a) => a.id), (a) => ({ ...a, status: "approved" }));
      return { snap };
    },
    onError: (_e, _v, ctx) => rollback(qc, ctx?.snap),
    onSettled: () => settle(qc),
  });
}

/** "Undo" inside the window: cancels the outbox item; the approval reads "Undone". */
export function useUndoApproval() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (outboxItemId: string) => approvalsApi.undo(outboxItemId),
    onSettled: () => settle(qc),
  });
}

/** "This was wrong" on something done automatically (AG1.3). */
export function useReportWrong() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  // One key per logical report: a retry of the same reason and note reuses it; a changed reason or note gets a new one.
  const last = useRef<string | null>(null);
  return useMutation({
    mutationFn: ({ outboxItemId, reasonCode, note }: { outboxItemId: string; reasonCode: RejectReasonCode; note?: string | null }) => {
      const sig = JSON.stringify([outboxItemId, reasonCode, note ?? null]);
      if (last.current !== sig) idem.reset();
      last.current = sig;
      return approvalsApi.reportWrong(outboxItemId, reasonCode, note, { idempotencyKey: idem.key() });
    },
    onSuccess: () => {
      idem.reset();
      last.current = null;
    },
    onSettled: () => settle(qc),
  });
}
