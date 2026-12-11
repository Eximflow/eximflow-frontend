"use client";

/**
 * Purser hooks for the page (AI-01) and the assist panel tab (⌘J).
 *
 *   const history = useConversations();                 history.items, history.loadMore()
 *   const thread  = useThread(conversationId);          thread.messages (view models), thread.live (streaming answer)
 *   const ask     = useAsk(conversationId);             ask.send("What could miss the vessel?"), ask.stop()
 *   const prompts = useSuggestedPrompts(pathname, ref); [{ key: "missVessel" }, …] → t(`prompts.${key}`)
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getApiMode } from "@/lib/api/core/config";
import { opKey } from "@/lib/api/core/ops";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { useCursorList } from "@/lib/api/core/pagination";
import { useMe } from "@/lib/api/me";
import { subscribeMockStream } from "@/lib/api/stream/mock";
import { useStreamEvent } from "@/lib/api/stream/provider";
import { registerStreamInvalidation } from "@/lib/api/stream/registry";
import type { StreamEvent } from "@/lib/api/stream/types";
import { purserApi } from "./api";
import { applyStreamEvent, emptyLiveAnswer, filterConversations, groupByRecency, mergeMessages, suggestedPrompts, toMessageView, validateQuestion } from "./logic";
import type { ConversationCreate, ConversationDetail, ConversationPage, ConversationRead, LiveAnswer, PurserMessageRead } from "./types";

export const purserKeys = {
  all: ["purser"] as const,
  /** No argument: the prefix that covers both lists (for invalidation). */
  conversations: (includeArchived?: boolean) => (includeArchived === undefined ? ([...opKey("list_conversations"), "infinite"] as const) : ([...opKey("list_conversations"), "infinite", { include_archived: includeArchived }] as const)),
  conversation: (conversation_id: string) => opKey("get_conversation", { path: { conversation_id } }),
  messages: (conversation_id: string) => [...opKey("list_messages", { path: { conversation_id } }), "infinite"] as const,
};

// A stored answer refreshes the conversation and the history (the subject type isn't a records domain).
registerStreamInvalidation("purser.message.completed", (e) => [purserKeys.conversations(), ...(e.subject_id ? [purserKeys.conversation(e.subject_id)] : [])]);

/* ---------------------------------------------------------------- history */

/**
 * The person's conversations, newest first; `q` filters loaded titles; `groups` for the sidebar. Archived ones
 * are left out until `includeArchived` is on ("Show archived": the backend's `include_archived`).
 */
export function useConversations(q = "", { includeArchived = false }: { includeArchived?: boolean } = {}) {
  const list = useCursorList<ConversationRead, ConversationPage>({
    queryKey: purserKeys.conversations(includeArchived),
    fetchPage: (cursor) => purserApi.conversations({ cursor, limit: 30, include_archived: includeArchived }),
  });
  const active = useMemo(() => filterConversations(list.items.filter((c) => c.status === "active"), q), [list.items, q]);
  const archived = useMemo(() => filterConversations(list.items.filter((c) => c.status === "archived"), q), [list.items, q]);
  const groups = useMemo(() => groupByRecency(active), [active]);
  return { ...list, active, archived, groups };
}

export function useConversation(conversationId: string | null) {
  return useQuery({ queryKey: purserKeys.conversation(conversationId ?? ""), queryFn: () => purserApi.conversation(conversationId!), enabled: !!conversationId });
}

/** Older messages page by page (long conversations); the detail already carries the recent ones. */
export function useMessages(conversationId: string | null) {
  return useCursorList<PurserMessageRead>({
    queryKey: purserKeys.messages(conversationId ?? ""),
    fetchPage: (cursor) => purserApi.messages(conversationId!, { cursor, limit: 50 }),
    enabled: !!conversationId,
  });
}

export function useCreateConversation() {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: ConversationCreate = {}) => purserApi.create(body, idem.key()),
    onSuccess: (c) => {
      idem.reset();
      qc.setQueryData<ConversationDetail>(purserKeys.conversation(c.id), { ...c, messages: [] });
      return qc.invalidateQueries({ queryKey: purserKeys.conversations() });
    },
  });
}

/** Archive or restore (optimistic: the conversation moves between the lists at once). */
export function useArchiveConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) => (archived ? purserApi.archive(id) : purserApi.restore(id)),
    onMutate: async ({ id, archived }) => {
      const key = purserKeys.conversation(id);
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<ConversationDetail>(key);
      if (before) qc.setQueryData<ConversationDetail>(key, { ...before, status: archived ? "archived" : "active" });
      return { before, key };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(ctx.key, ctx.before);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: purserKeys.all }),
  });
}

/* ---------------------------------------------------------------- asking */

const PENDING_PREFIX = "pending-";

/**
 * Ask in a conversation. The question shows at once (optimistic), the answer streams in from `/stream`
 * (`live`), and the stored answer replaces both when the POST returns. `stop()` stops showing the stream; the
 * server still finishes and stores the answer (there's no cancel endpoint), which appears when it lands.
 */
export function useAsk(conversationId: string | null) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  const [live, setLive] = useState<LiveAnswer | null>(null);
  const [stopped, setStopped] = useState(false);
  const listening = useRef<string | null>(null);

  const onEvent = useCallback((e: StreamEvent) => {
    if (!listening.current || !e.type.startsWith("purser.") || e.subject_id !== listening.current) return;
    setLive((s) => (s ? applyStreamEvent(s, e) : s));
  }, []);

  // http: frames arrive through the app's single /stream connection. mock: straight from the mock bus (the
  // provider forwards them too; the reducer is idempotent, so a frame seen twice changes nothing).
  useStreamEvent("purser.", onEvent);
  useEffect(() => (getApiMode() === "mock" ? subscribeMockStream(onEvent) : undefined), [onEvent]);

  const mutation = useMutation({
    mutationFn: ({ id, content, answerLanguage }: { id: string; content: string; answerLanguage?: string | null }) => purserApi.ask(id, content, { idempotencyKey: idem.key(), answerLanguage }),
    onMutate: async ({ id, content }) => {
      const key = purserKeys.conversation(id);
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<ConversationDetail>(key);
      if (before) {
        const seq = (before.messages.at(-1)?.seq ?? 0) + 1;
        const pending: PurserMessageRead = {
          id: `${PENDING_PREFIX}${seq}`,
          conversation_id: id,
          seq,
          role: "user",
          content,
          status: "complete",
          stop_reason: null,
          tool_calls: [],
          citations: [],
          read_untrusted: false,
          approval_ids: [],
          memory_ids: [],
          created_at: new Date().toISOString(),
        };
        qc.setQueryData<ConversationDetail>(key, { ...before, messages: [...before.messages, pending] });
      }
      listening.current = id;
      setStopped(false);
      setLive(emptyLiveAnswer(id));
      return { before, key };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(ctx.key, ctx.before);
      listening.current = null;
      setLive(null);
    },
    onSuccess: async (_answer, { id }) => {
      idem.reset();
      listening.current = null;
      setLive(null);
      await Promise.all([qc.invalidateQueries({ queryKey: purserKeys.conversation(id) }), qc.invalidateQueries({ queryKey: purserKeys.conversations() })]);
    },
  });

  const sendTo = useCallback(
    (id: string, content: string, answerLanguage?: string | null) => {
      if (validateQuestion(content)) return false;
      mutation.mutate({ id, content: content.trim(), answerLanguage });
      return true;
    },
    [mutation],
  );

  const send = useCallback((content: string, answerLanguage?: string | null) => (conversationId ? sendTo(conversationId, content, answerLanguage) : false), [conversationId, sendTo]);

  const stop = useCallback(() => {
    listening.current = null;
    setStopped(true);
    setLive(null);
  }, []);

  return { send, sendTo, stop, live, stopped, pending: mutation.isPending, error: mutation.error, reset: mutation.reset, asking: mutation.isPending ? (mutation.variables ?? null) : null, lastAsked: mutation.variables?.content ?? null, lastAnswerLanguage: mutation.variables?.answerLanguage ?? null };
}

/** The thread as view models: stored messages (detail) merged with the optimistic question. */
export function useThread(conversationId: string | null) {
  const detail = useConversation(conversationId);
  const messages = useMemo(() => mergeMessages(detail.data?.messages ?? []).map(toMessageView), [detail.data?.messages]);
  return { ...detail, conversation: detail.data ?? null, messages };
}

/**
 * Start a conversation with a first question in one go (the assist panel and "Ask Purser" in ⌘K):
 * create, then ask. Returns the new id so the caller can navigate.
 */
export function useStartConversation() {
  const qc = useQueryClient();
  const create = useCreateConversation();
  return useMutation({
    mutationFn: async ({ question, skill }: { question: string; skill?: string | null }) => {
      const c = await create.mutateAsync({ skill: skill ?? null });
      void purserApi.ask(c.id, question.trim()).finally(() => qc.invalidateQueries({ queryKey: purserKeys.all }));
      return c;
    },
  });
}

/* ---------------------------------------------------------------- prompts */

/** Suggested prompts for the current page, filtered by what the person's role can use. */
export function useSuggestedPrompts(pathname: string, recordRef?: string | null, limit = 3) {
  const { data: me } = useMe();
  const permissions = me?.permissions;
  return useMemo(() => suggestedPrompts({ pathname, permissions: permissions ?? [], recordRef }, limit), [pathname, permissions, recordRef, limit]);
}
