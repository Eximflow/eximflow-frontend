// AIA-01 Purser tab of the assist panel (⌘J)
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n";
import { useAiFeature } from "@/lib/api/me";
import { IconButton } from "@/components/ui";
import { IconExternal, IconPlus, IconSearch } from "@/components/ui/icons";
import { useAssistTab } from "@/components/shell/assist-panel";
import { useShell } from "@/components/shell/shell-context";
import { isNotForRoleError, usePurserAllowed, useSuggestedPrompts } from "@/lib/api/purser";
import { PurserNotForRole } from "./ai-settings/purser-not-for-role";
import { Composer, type ComposerHandle } from "@/components/purser/composer";
import { PurserIntro, Thread } from "@/components/purser/thread";
import { usePurserChat } from "@/components/purser/use-purser-chat";

/* The panel keeps its own conversation across pages (this tab, this session). */
const KEY = "ef_purser_panel";
let current: string | null = null;
let loaded = false;
const listeners = new Set<() => void>();

function read(): string | null {
  if (!loaded && typeof window !== "undefined") {
    loaded = true;
    try {
      current = window.sessionStorage.getItem(KEY);
    } catch {
      current = null;
    }
  }
  return current;
}

export function setPanelConversation(id: string | null): void {
  current = id;
  loaded = true;
  try {
    if (id) window.sessionStorage.setItem(KEY, id);
    else window.sessionStorage.removeItem(KEY);
  } catch {
    /* storage blocked: memory only */
  }
  listeners.forEach((l) => l());
}

function usePanelConversation(): string | null {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    read,
    () => null,
  );
}

const REF = /^[A-Z]{2,6}-[\w/-]+$/;

/** The record the page shows ("EXP-0418"), from the breadcrumb the record page names. */
function useRecordRef(): string | null {
  const { crumb } = useShell();
  const first = crumb?.split(" · ")[0]?.trim() ?? "";
  return REF.test(first) ? first : null;
}

export function PurserTab() {
  const t = useT("purser");
  const pathname = usePathname();
  const ai = useAiFeature("purser");
  const access = usePurserAllowed();
  const conversationId = usePanelConversation();
  const recordRef = useRecordRef();
  const prompts = useSuggestedPrompts(pathname, recordRef, 3);
  const composer = useRef<ComposerHandle>(null);
  const chat = usePurserChat(conversationId, { onCreated: setPanelConversation });
  const missing = !!conversationId && chat.thread.isError;
  const archived = chat.conversation?.status === "archived";
  const notForRole = !access.allowed || isNotForRoleError(chat.error);

  // A conversation that no longer exists (another device archived and cleared it, a new workspace) starts over.
  useEffect(() => {
    if (missing) setPanelConversation(null);
  }, [missing]);

  const fresh = useCallback(() => {
    setPanelConversation(null);
    requestAnimationFrame(() => composer.current?.focus());
  }, []);

  if (!ai.loading && !ai.enabled) {
    return (
      <div data-screen="AIA-01" className="flex flex-col items-center gap-3 px-6 py-14 text-center">
        <span className="flex size-10 items-center justify-center rounded-full border border-line text-ink-4">
          <IconSearch size={17} />
        </span>
        <p className="m-0 text-[13px] leading-5 text-ink-3">{t("page.aiOff")}</p>
        <Link href="/search" className="text-[13px] font-medium">
          {t("page.aiOffAction")}
        </Link>
      </div>
    );
  }

  return (
    <div data-screen="AIA-01" className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line-soft pe-1.5 ps-4 max-shell:h-14">
        <p className="m-0 min-w-0 flex-1 truncate text-[12.5px] font-medium text-ink-3">{chat.conversation?.title || t("page.newConversation")}</p>
        {conversationId && !missing && (
          <Link
            href={`/purser?c=${encodeURIComponent(conversationId)}`}
            className="inline-flex h-8 items-center gap-1 rounded-control px-2 text-[12px] font-medium text-ink-3 hover:bg-hover hover:text-ink max-shell:h-11 pointer-coarse:h-11"
          >
            {t("panel.openInPurser")}
            <IconExternal size={12} />
          </Link>
        )}
        <IconButton label={t("page.newConversation")} icon={<IconPlus size={15} />} size="sm" onClick={fresh} />
      </div>
      <div data-purser-scroll className="shell-scroll min-h-0 flex-1 overflow-y-auto px-4 py-5">
        {missing ? (
          <PurserIntro prompts={prompts} onPick={notForRole ? undefined : (text) => void chat.ask(text)} compact />
        ) : (
          <Thread chat={chat} compact showSources empty={<PurserIntro prompts={prompts} onPick={notForRole ? undefined : (text) => void chat.ask(text)} compact />} />
        )}
      </div>
      <div className="shrink-0 border-t border-line-soft bg-panel px-3 pb-[max(8px,env(safe-area-inset-bottom))] pt-3">
        {archived ? (
          <p className="m-0 px-1 pb-2 text-[12.5px] text-ink-4">{t("page.archivedNote")}</p>
        ) : notForRole ? (
          <PurserNotForRole compact />
        ) : (
          <Composer ref={composer} id="assist-purser-composer" compact onAsk={(text) => chat.ask(text)} onStop={chat.stop} streaming={chat.streaming && !chat.stopping} />
        )}
      </div>
    </div>
  );
}

/**
 * Registers the Purser tab in the shell's assist panel for every page in the app. Mounted once by the (app) layout.
 */
export function AiAssistMount() {
  const t = useT("purser");
  useAssistTab({ id: "purser", order: 10, ai: true, icon: "sparkle", label: t("page.title"), render: () => <PurserTab /> });
  return null;
}
