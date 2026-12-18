"use client";

/**
 * TanStack Query hooks for the Inbox (INB-01..06). Keys follow F0's `opKey` convention, so `["inbox"]` invalidates
 * the whole domain (live updates: `inbox.*` events). Writes patch every cached list and the open thread at once
 * (optimistic), roll back if the server refuses, and refetch either way.
 */
import { useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { etagFor, opKey, type Subject } from "@/lib/api/core";
import { useCursorList } from "@/lib/api/core/pagination";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { mockSession } from "@/lib/api/operations/mock-kit";
import { inboxApi } from "./index";
import { applyLink, applyThreadUpdate, matchesFilter } from "./logic";
import type { AttachmentSave, InboxFilter, ReplyCreate, ThreadChannel, ThreadDetail, ThreadLinkBody, ThreadPage, ThreadSummary, ThreadUpdate } from "./types";

export interface ThreadListParams {
  filter?: InboxFilter;
  channel?: ThreadChannel | null;
}

export const inboxKeys = {
  all: ["inbox"] as const,
  lists: () => ["inbox", "list_threads"] as const,
  list: (p: ThreadListParams = {}) => [...opKey("list_threads", { query: { filter: p.filter ?? "all", channel: p.channel ?? undefined } }), "infinite"] as const,
  thread: (id: string) => opKey("get_thread", { path: { thread_id: id } }),
  analysis: (id: string) => opKey("thread_analysis", { path: { thread_id: id } }),
  body: (messageId: string) => opKey("message_body", { path: { message_id: messageId } }),
  linkTargets: (q: string) => ["inbox", "link-targets", q] as const,
};

/** The filter and channel a cached list query was made with (from its key). */
function paramsOfKey(key: QueryKey): ThreadListParams {
  const params = (key[2] as { query?: { filter?: InboxFilter; channel?: ThreadChannel } } | undefined)?.query;
  return { filter: params?.filter ?? "all", channel: params?.channel ?? null };
}

type Lists = InfiniteData<ThreadPage, string | null>;
type Snapshot = [QueryKey, unknown][];

/**
 * Apply `fn` to the thread in every cached list and the open detail. A thread that no longer matches a list's
 * filter (archived, read in "Unread", unassigned in "Mine") leaves that list. Returns what to restore on error.
 */
export function patchThreadEverywhere(qc: QueryClient, id: string, fn: <T extends ThreadSummary>(t: T) => T, meId = mockSession.meId): Snapshot {
  const snapshot: Snapshot = [...qc.getQueriesData({ queryKey: inboxKeys.lists() }), [inboxKeys.thread(id), qc.getQueryData(inboxKeys.thread(id))]];
  for (const [key, data] of qc.getQueriesData<Lists>({ queryKey: inboxKeys.lists() })) {
    if (!data?.pages) continue;
    const { filter, channel } = paramsOfKey(key);
    qc.setQueryData<Lists>(key, {
      ...data,
      pages: data.pages.map((p) => ({ ...p, items: p.items.map((t) => (t.id === id ? fn(t) : t)).filter((t) => t.id !== id || matchesFilter(t, filter, meId, channel)) })),
    });
  }
  const detail = qc.getQueryData<ThreadDetail>(inboxKeys.thread(id));
  if (detail) qc.setQueryData(inboxKeys.thread(id), fn(detail));
  return snapshot;
}

function restore(qc: QueryClient, snapshot: Snapshot | undefined) {
  snapshot?.forEach(([key, data]) => qc.setQueryData(key, data));
}

/* ------------------------------------------------------------------ reads */

/** INB-01: conversations for a filter and channel, newest first, loading more as the list scrolls. */
export function useInboxThreads(p: ThreadListParams = {}, limit = 50) {
  return useCursorList<ThreadSummary, ThreadPage>({
    queryKey: inboxKeys.list(p),
    fetchPage: (cursor, signal) => inboxApi.listThreads({ filter: p.filter ?? "all", channel: p.channel ?? undefined, cursor, limit }, signal),
  });
}

/** INB-02: one conversation with its messages. */
export function useThread(id: string | null) {
  return useQuery({ queryKey: inboxKeys.thread(id ?? ""), queryFn: ({ signal }) => inboxApi.getThread(id!, signal), enabled: !!id });
}

/** INB-06: the smart-inbox card. Pass `enabled: false` when the Smart inbox feature is off (the API answers 409). */
export function useThreadAnalysis(id: string | null, opts: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: inboxKeys.analysis(id ?? ""), queryFn: ({ signal }) => inboxApi.analysis(id!, signal), enabled: !!id && (opts.enabled ?? true), retry: false });
}

/** The full plain text of one message (the list carries a preview only). */
export function useMessageBody(messageId: string | null) {
  return useQuery({ queryKey: inboxKeys.body(messageId ?? ""), queryFn: ({ signal }) => inboxApi.messageBody(messageId!, signal), enabled: !!messageId, staleTime: Infinity });
}

export function useLinkTargets(q: string, enabled = true) {
  return useQuery({ queryKey: inboxKeys.linkTargets(q), queryFn: ({ signal }) => inboxApi.linkTargets(q, signal), enabled, placeholderData: (prev) => prev });
}

/* ------------------------------------------------------------------ writes */

export interface ThreadPatchVars {
  id: string;
  /** The version the person saw (If-Match). */
  version: number;
  patch: ThreadUpdate;
}

/** Assign, archive or mark read (`PATCH`, If-Match). 412 → ConflictError: reload the thread and try again. */
export function useUpdateThread() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version, patch }: ThreadPatchVars) => inboxApi.updateThread(id, patch, etagFor(version)),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: inboxKeys.all });
      const now = new Date().toISOString();
      return { snapshot: patchThreadEverywhere(qc, id, (t) => applyThreadUpdate(t, patch, now).next) };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.snapshot),
    onSuccess: (t) => {
      qc.setQueryData<ThreadDetail>(inboxKeys.thread(t.id), (old) => (old ? { ...old, ...t } : old));
    },
    onSettled: (_d, _e, v) => Promise.all([qc.invalidateQueries({ queryKey: inboxKeys.lists() }), qc.invalidateQueries({ queryKey: inboxKeys.thread(v.id) })]),
  });
}

/** Link to exactly one shipment or order, or mark as not needing a link (INB-03). */
export function useLinkThread() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body, version }: { id: string; body: ThreadLinkBody; version: number }) => inboxApi.linkThread(id, body, etagFor(version)),
    onMutate: async ({ id, body }) => {
      await qc.cancelQueries({ queryKey: inboxKeys.all });
      const now = new Date().toISOString();
      return { snapshot: patchThreadEverywhere(qc, id, (t) => applyLink(t, body, now)) };
    },
    onError: (_e, _v, ctx) => restore(qc, ctx?.snapshot),
    onSettled: (_d, _e, v) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: inboxKeys.lists() }),
        qc.invalidateQueries({ queryKey: inboxKeys.thread(v.id) }),
        qc.invalidateQueries({ queryKey: inboxKeys.analysis(v.id) }),
        qc.invalidateQueries({ queryKey: ["messages"] }),
      ]),
  });
}

/** INB-06: AI drafts a reply into Approvals. Nothing is sent from the Inbox. */
export function useDraftReply() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ id, instruction }: { id: string; instruction: string }) => inboxApi.draftReply(id, { instruction }, { idempotencyKey: idem.key() }),
    onSuccess: (_r, v) => {
      idem.reset();
      return Promise.all([qc.invalidateQueries({ queryKey: inboxKeys.analysis(v.id) }), qc.invalidateQueries({ queryKey: ["approvals"] }), qc.invalidateQueries({ queryKey: ["me"] })]);
    },
  });
}

/** INB-04: reply by hand. Goes through the outbox with an undo window; marks the conversation read. */
export function useReplyToThread() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ReplyCreate }) => inboxApi.reply(id, body, { idempotencyKey: idem.key() }),
    onSuccess: (_m, v) => {
      idem.reset();
      const subject: Subject = { type: "message_thread", id: v.id };
      return Promise.all([
        qc.invalidateQueries({ queryKey: inboxKeys.lists() }),
        qc.invalidateQueries({ queryKey: inboxKeys.thread(v.id) }),
        qc.invalidateQueries({ queryKey: opKey("list_communication_log", { query: { subject_type: subject.type, subject_id: subject.id } }) }),
        qc.invalidateQueries({ queryKey: ["approvals"] }),
      ]);
    },
  });
}

/** INB-02: file an attachment as a document on a record. */
export function useSaveAttachment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ messageId, attachmentId, body }: { threadId: string; messageId: string; attachmentId: string; body: AttachmentSave }) => inboxApi.saveAttachment(messageId, attachmentId, body),
    onSuccess: (_doc, v) => Promise.all([qc.invalidateQueries({ queryKey: inboxKeys.thread(v.threadId) }), qc.invalidateQueries({ queryKey: ["documents"] })]),
  });
}
