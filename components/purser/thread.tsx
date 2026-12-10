"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { isApiError, type ApiError } from "@/lib/api/core/errors";
import { isNotForRoleError, type SuggestedPrompt } from "@/lib/api/purser";
import { AiMark } from "@/components/ai";
import { Button, Skeleton } from "@/components/ui";
import { IconAlert, IconArrowRight, IconRefresh } from "@/components/ui/icons";
import { AnswerMessage, LiveAnswerView, StoppedNote, UserMessage } from "./message";
import type { PurserChat } from "./use-purser-chat";

/** Suggested prompts: cards on the page, a compact list in the panel, chips on phones. */
export function PromptList({ prompts, onPick, variant = "cards" }: { prompts: SuggestedPrompt[]; onPick: (text: string) => void; variant?: "cards" | "list" }) {
  const t = useT("purser");
  if (!prompts.length) return null;
  const text = (p: SuggestedPrompt) => t(`prompts.${p.key}` as "prompts.missVessel", p.values ?? {});
  return (
    <section aria-label={t("prompts.title")} className="w-full">
      <h2 className="m-0 mb-2 text-[12px] font-medium text-ink-4">{t("prompts.title")}</h2>
      <ul className={cn("m-0 list-none p-0", variant === "cards" ? "grid grid-cols-1 gap-2 sm:grid-cols-2" : "flex flex-col gap-1.5")}>
        {prompts.map((p, i) => (
          <li key={p.key} style={{ ["--i" as string]: i }} className="stagger">
            <button
              type="button"
              onClick={() => onPick(text(p))}
              className={cn(
                "group/prompt press flex w-full items-center gap-2 rounded-card border border-line bg-panel text-start text-ink-2 transition-colors hover:border-ink-6 hover:bg-subtle hover:text-ink max-md:min-h-11 pointer-coarse:min-h-11",
                variant === "cards" ? "min-h-[52px] px-3.5 py-3 text-[13.5px]" : "px-3 py-2.5 text-[13px]",
              )}
            >
              <span className="flex-1">{text(p)}</span>
              <IconArrowRight size={13} className="shrink-0 text-ink-5 transition-transform group-hover/prompt:translate-x-0.5 rtl:-scale-x-100" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ThreadSkeleton() {
  return (
    <div className="flex flex-col gap-8" aria-hidden="true">
      <div className="flex justify-end">
        <Skeleton className="h-10 w-[46%] rounded-[16px]" />
      </div>
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <Skeleton className="size-[18px]" />
          <Skeleton className="h-3 w-16" />
        </div>
        <div className="flex flex-col gap-2 ps-[26px]">
          <Skeleton className="h-3.5 w-[92%]" />
          <Skeleton className="h-3.5 w-[84%]" />
          <Skeleton className="h-3.5 w-[60%]" />
        </div>
      </div>
      <div className="flex justify-end">
        <Skeleton className="h-10 w-[32%] rounded-[16px]" />
      </div>
    </div>
  );
}

/** What went wrong with the last question, with the question kept for another try. */
export function AskError({ chat, onRestore }: { chat: PurserChat; onRestore?: () => void }) {
  const t = useT("purser");
  const errorText = useErrorText();
  const err = chat.error;
  // A refusal for the person's role is shown by the gate that replaces the composer (no retry).
  if (!err || isNotForRoleError(err)) return null;
  const code = isApiError(err) ? (err as ApiError).code : undefined;
  const archived = code === "conversation_archived";
  const skill = code === "skill_not_active";
  const message = archived ? t("errors.archived") : skill ? t("errors.skillNotActive") : isApiError(err, "ai_disabled") ? t("page.aiOff") : errorText(err);
  return (
    <div role="alert" className="flex flex-col gap-3 motion-safe:animate-up">
      {chat.failedQuestion && <UserMessage message={{ segments: [{ kind: "text", text: chat.failedQuestion }], createdAt: "" }} pending />}
      <div className="flex flex-wrap md:ms-[26px] items-center gap-3 rounded-card border border-block-line bg-block-tint px-3.5 py-2.5 text-[13px] text-block-ink">
        <IconAlert size={14} className="shrink-0" />
        <span className="min-w-0 flex-1">{message}</span>
        {archived && onRestore ? (
          <Button size="sm" variant="secondary" onClick={onRestore}>
            {t("page.restore")}
          </Button>
        ) : (
          !skill &&
          chat.failedQuestion && (
            <Button size="sm" variant="secondary" icon={<IconRefresh size={13} />} onClick={() => void chat.retry()}>
              {t("errors.tryAgain")}
            </Button>
          )
        )}
      </div>
    </div>
  );
}

/**
 * The conversation itself: stored messages, the answer streaming in, a failure, or (empty) the intro with
 * prompts. Keeps the newest content in view unless the person scrolled up to read.
 */
export function Thread({ chat, compact, empty, onRestore, showSources = true }: { chat: PurserChat; compact?: boolean; empty?: ReactNode; onRestore?: () => void; showSources?: boolean | "below-rail" }) {
  const end = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const liveLen = chat.live?.text.length ?? 0;
  const tools = chat.live?.tools.length ?? 0;
  const count = chat.messages.length;

  useEffect(() => {
    const el = end.current;
    const scroller = el?.closest("[data-purser-scroll]") as HTMLElement | null;
    if (!scroller) return;
    const onScroll = () => {
      pinned.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (pinned.current) end.current?.scrollIntoView({ block: "end" });
  }, [count, liveLen, tools, chat.streaming, chat.error]);

  useEffect(() => {
    pinned.current = true;
    end.current?.scrollIntoView({ block: "end" });
  }, [chat.conversation?.id]);

  const loading = chat.thread.isLoading;
  const isEmpty = !loading && count === 0 && !chat.streaming && !chat.error;

  return (
    <div className={cn("flex flex-col", compact ? "gap-6" : "gap-8")}>
      {loading && <ThreadSkeleton />}
      {isEmpty && empty}
      {chat.messages.map((m) => (m.role === "user" ? <UserMessage key={m.id} message={m} pending={m.id.startsWith("pending-")} /> : <AnswerMessage key={m.id} message={m} compact={compact} showSources={showSources} />))}
      {chat.streaming && !chat.stopping && <LiveAnswerView live={chat.live} compact={compact} />}
      {(chat.stopping || chat.stopped) && count > 0 && chat.messages.at(-1)?.role === "user" && <StoppedNote />}
      <AskError chat={chat} onRestore={onRestore} />
      <div ref={end} className="h-px" />
    </div>
  );
}

/** The intro of an empty conversation: what Purser is, the rule, and prompts (left out without `onPick`, e.g. when the role can't ask). */
export function PurserIntro({ prompts, onPick, compact }: { prompts: SuggestedPrompt[]; onPick?: (text: string) => void; compact?: boolean }) {
  const t = useT("purser");
  return (
    <div className={cn("flex flex-col gap-6", compact ? "pt-2" : "items-center pt-[calc(var(--dvh)*0.08)] text-center max-md:pt-6")}>
      <div className={cn("flex flex-col gap-3", !compact && "items-center")}>
        <span className={cn("flex items-center justify-center rounded-[14px] ring-ai", compact ? "size-10" : "size-14")}>
          <AiMark size={compact ? 20 : 26} />
        </span>
        <div>
          <h2 className={cn("m-0 font-semibold tracking-[-0.015em] text-ink", compact ? "text-[16px]" : "text-[22px] leading-[30px]")}>{t("page.introTitle")}</h2>
          <p className={cn("m-0 mt-1 text-ink-3", compact ? "text-[13px] leading-5" : "mx-auto max-w-[520px] text-[14px] leading-[22px]")}>{t("page.subtitle")}</p>
        </div>
      </div>
      <div className={cn("w-full text-start", !compact && "max-w-[640px]")}>
        {onPick && <PromptList prompts={prompts} onPick={onPick} variant={compact ? "list" : "cards"} />}
      </div>
      <p className={cn("m-0 text-[12px] leading-[18px] text-ink-4", !compact && "max-w-[520px]")}>{t("page.rule")}</p>
    </div>
  );
}
