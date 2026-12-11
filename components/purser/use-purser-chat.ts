"use client";

import { useCallback, useEffect, useState } from "react";
import { isApiError } from "@/lib/api/core/errors";
import { useAsk, useCreateConversation, useThread } from "@/lib/api/purser";
import { getAnswerLanguage, setAnswerLanguage } from "@/lib/api/purser/languages";
import { rejectAnswerLanguage } from "./answer-language";

/**
 * One Purser conversation as a screen drives it: the thread, asking (in this conversation or a new one, created on
 * the first question), the streamed answer, stopping, and the last failure with what was asked (to try again).
 */
export function usePurserChat(conversationId: string | null, opts: { onCreated?: (id: string) => void; skill?: string | null } = {}) {
  const thread = useThread(conversationId);
  const ask = useAsk(conversationId);
  const create = useCreateConversation();
  const [failed, setFailed] = useState<{ question: string; error: unknown } | null>(null);
  const { onCreated, skill } = opts;

  const askQuestion = useCallback(
    async (text: string): Promise<boolean> => {
      setFailed(null);
      ask.reset();
      let id = conversationId;
      if (!id) {
        try {
          const c = await create.mutateAsync({ skill: skill ?? null });
          id = c.id;
          onCreated?.(id);
        } catch (error) {
          setFailed({ question: text, error });
          return false;
        }
      }
      return ask.sendTo(id, text, getAnswerLanguage());
    },
    [ask, conversationId, create, onCreated, skill],
  );

  // A refused answer language is handled in the composer (question back in the box, pick reset), not as a failure panel.
  const languageRefused = isApiError(ask.error) && ask.error.code === "answer_language_unsupported";
  const { reset: resetAsk, lastAsked } = ask;
  useEffect(() => {
    if (!languageRefused) return;
    setAnswerLanguage(null);
    if (lastAsked) rejectAnswerLanguage(lastAsked);
    resetAsk();
  }, [languageRefused, lastAsked, resetAsk]);

  const error = failed?.error ?? (languageRefused ? null : ask.error) ?? null;
  const failedQuestion = failed?.question ?? (ask.error && !languageRefused ? ask.lastAsked : null);
  const streaming = ask.pending && ask.asking?.id === conversationId;
  const retry = useCallback(() => (failedQuestion ? askQuestion(failedQuestion) : Promise.resolve(false)), [askQuestion, failedQuestion]);
  const dismissError = useCallback(() => {
    setFailed(null);
    ask.reset();
  }, [ask]);

  return {
    thread,
    conversation: thread.conversation,
    messages: thread.messages,
    live: streaming ? ask.live : null,
    streaming,
    stopped: ask.stopped && !ask.pending,
    stopping: ask.stopped && ask.pending,
    stop: ask.stop,
    ask: askQuestion,
    creating: create.isPending,
    error,
    failedQuestion,
    retry,
    dismissError,
  };
}

export type PurserChat = ReturnType<typeof usePurserChat>;
