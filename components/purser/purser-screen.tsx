// AI-01 Purser
"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { useAiFeature } from "@/lib/api/me";
import { isNotForRoleError, useArchiveConversation, usePurserAllowed, useSuggestedPrompts, type DraftView, type MessageView } from "@/lib/api/purser";
import { useSkills } from "@/lib/api/ai-admin";
import { Button, ButtonLink, Drawer, DropdownMenu, IconButton, Skeleton, useToast } from "@/components/ui";
import { IconArchive, IconChevronDown, IconMenu, IconMore, IconPlus, IconRestore, IconSearch, IconSpark } from "@/components/ui/icons";
import { usePhone } from "@/components/patterns";
import { PageHeader } from "@/components/shell/panel";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { useShortcut } from "@/components/shell/shortcuts";
import { PurserNotForRole } from "@/components/ai-assist/ai-settings/purser-not-for-role";
import { CitationChip } from "./citation-chip";
import { Composer, type ComposerHandle } from "./composer";
import { HistoryPanel } from "./history";
import { DraftCard, dedupe } from "./message";
import { PurserIntro, Thread } from "./thread";
import { usePurserChat } from "./use-purser-chat";

const HEIGHT = "h-[calc(var(--dvh)-120px-env(safe-area-inset-bottom))] shell:h-[calc(var(--dvh)-66px)]";

const RAIL_TYPES = ["shipment", "document", "party", "invoice", "quotation", "message_thread", "memory"] as const;
function typeLabel(t: ReturnType<typeof useT<"purser">>, type: string): string {
  return (RAIL_TYPES as readonly string[]).includes(type) ? t(`rail.types.${type as (typeof RAIL_TYPES)[number]}`) : t("rail.types.other");
}

/** Sources and drafts across the conversation, for the right rail (≥ 1440 px). */
function ConversationRail({ messages }: { messages: MessageView[] }) {
  const t = useT("purser");
  const answers = messages.filter((m) => m.role === "assistant");
  const citations = dedupe(answers.flatMap((m) => m.citations));
  const drafts: DraftView[] = answers.flatMap((m) => m.drafts).filter((d) => !d.failed);
  const byType = new Map<string, typeof citations>();
  for (const c of citations) byType.set(c.type, [...(byType.get(c.type) ?? []), c]);
  return (
    <aside aria-label={t("answer.sources")} className="shell-scroll hidden w-[300px] shrink-0 flex-col gap-6 overflow-y-auto border-s border-line-soft px-5 py-5 min-[1440px]:flex">
      <section>
        <h2 className="m-0 mb-3 text-[12px] font-medium text-ink-4">{t("answer.sources")}</h2>
        {citations.length === 0 ? (
          <p className="m-0 text-[12.5px] leading-5 text-ink-4">{t("rail.noSources")}</p>
        ) : (
          <div className="flex flex-col gap-4">
            {[...byType.entries()].map(([type, list]) => (
              <div key={type}>
                <h3 className="m-0 mb-1.5 text-[11.5px] font-medium text-ink-3">{typeLabel(t, type)}</h3>
                <div className="flex flex-wrap gap-1.5">
                  {list.map((c) => (
                    <CitationChip key={c.id} type={c.type} label={c.label} href={c.href} className="mx-0" />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      {drafts.length > 0 && (
        <section>
          <h2 className="m-0 mb-3 text-[12px] font-medium text-ink-4">{t("drafts.title")}</h2>
          <div className="flex flex-col gap-2">
            {drafts.map((d, i) => (
              <DraftCard key={`${d.tool}-${i}`} draft={d} stacked />
            ))}
          </div>
        </section>
      )}
      {messages.length > 0 && <p className="m-0 mt-auto text-[11.5px] leading-[17px] text-ink-4">{t("page.rule")}</p>}
    </aside>
  );
}

function SkillPicker({ value, onChange }: { value: string | null; onChange: (name: string | null) => void }) {
  const t = useT("purser");
  const skillsOn = useAiFeature("skills");
  const skills = useSkills();
  const active = (skills.data ?? []).filter((s) => s.active_version_id);
  if (!skillsOn.enabled || !active.length) return null;
  return (
    <DropdownMenu
      label={t("skillPicker.label")}
      align="start"
      trigger={
        <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-panel px-3 text-[12.5px] text-ink-3 hover:border-ink-6 hover:text-ink max-md:h-11 pointer-coarse:h-11">
          <IconSpark size={12} />
          {value ? t("skillPicker.using", { name: value }) : t("skillPicker.none")}
          <IconChevronDown size={12} />
        </button>
      }
      items={[
        { kind: "check", key: "none", label: t("skillPicker.noSkill"), checked: !value, onCheckedChange: () => onChange(null) },
        { kind: "separator", key: "sep" },
        ...active.map((s) => ({ kind: "check" as const, key: s.id, label: s.name, checked: value === s.name, onCheckedChange: () => onChange(s.name) })),
      ]}
    />
  );
}

function AiOffState() {
  const t = useT("purser");
  return (
    <div data-screen="AI-01" className="flex flex-1 flex-col">
      <PageHeader title={t("page.title")} />
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center">
        <span className="flex size-12 items-center justify-center rounded-[14px] border border-line text-ink-4">
          <IconSearch size={20} />
        </span>
        <div>
          <h2 className="m-0 text-[16px] font-semibold text-ink">{t("page.aiOffTitle")}</h2>
          <p className="m-0 mt-1 max-w-[440px] text-[13.5px] leading-[21px] text-ink-3">{t("page.aiOff")}</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <ButtonLink href="/search" variant="primary" icon={<IconSearch size={14} />}>
            {t("page.aiOffAction")}
          </ButtonLink>
          <ButtonLink href="/settings/ai" variant="secondary">
            {t("page.aiOffSettings")}
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}

export function PurserFallback() {
  return (
    <div className={cn("flex", HEIGHT)} aria-hidden="true">
      <div className="hidden w-[280px] shrink-0 flex-col gap-3 border-e border-line-soft p-3 wide:flex">
        <Skeleton className="h-9" />
        <Skeleton className="h-8" />
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-10" />
        ))}
      </div>
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-5 pt-10">
        <Skeleton className="ms-auto h-10 w-1/2 rounded-[16px]" />
        <Skeleton className="h-24" />
      </div>
    </div>
  );
}

export function PurserScreen() {
  const t = useT("purser");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const phone = usePhone();
  const toast = useToast();
  const ai = useAiFeature("purser");
  const access = usePurserAllowed();
  const c = params.get("c");
  const q = params.get("q");
  const conversationId = c && c !== "new" ? c : null;
  const [historyOpen, setHistoryOpen] = useState(false);
  const [skill, setSkill] = useState<string | null>(null);
  const composer = useRef<ComposerHandle>(null);
  const archive = useArchiveConversation();

  const onCreated = useCallback((id: string) => router.replace(`${pathname}?c=${encodeURIComponent(id)}`, { scroll: false }), [router, pathname]);
  const chat = usePurserChat(conversationId, { onCreated, skill });
  const prompts = useSuggestedPrompts("/purser", null, 4);
  const conversation = chat.conversation;
  const archived = conversation?.status === "archived";
  const skills = useSkills();
  const skillName = conversation?.skill_id ? (skills.data?.find((s) => s.id === conversation.skill_id)?.name ?? null) : null;

  useBreadcrumb(conversation?.title ?? null);

  // ⌘K "Ask Purser" sends ?q=: ask it once, in a new conversation.
  const askedQ = useRef<string | null>(null);
  useEffect(() => {
    if (!q || askedQ.current === q || !ai.enabled || !access.allowed) return;
    askedQ.current = q;
    void chat.ask(q);
  }, [q, ai.enabled, access.allowed, chat]);

  const newConversation = useCallback(() => {
    setHistoryOpen(false);
    router.push(`${pathname}?c=new`);
    requestAnimationFrame(() => composer.current?.focus());
  }, [router, pathname]);

  useShortcut(ai.enabled ? { id: "purser-new", keys: "n", group: "general", label: t("shortcuts.new"), run: newConversation } : null);
  useShortcut(ai.enabled ? { id: "purser-focus", keys: "/", group: "general", label: t("shortcuts.focus"), run: (e) => (e.preventDefault(), composer.current?.focus()) } : null);

  const setArchived = (next: boolean) => {
    if (!conversation) return;
    archive.mutate(
      { id: conversation.id, archived: next },
      {
        onSuccess: () => toast(next ? t("history.archivedToast") : t("history.restoredToast"), { undo: next ? () => archive.mutate({ id: conversation.id, archived: false }) : undefined }),
        onError: () => toast(t("errors.generic"), { tone: "block" }),
      },
    );
  };

  const notForRole = !access.allowed || isNotForRoleError(chat.error);
  const notFound = !!conversationId && chat.thread.isError;
  const pick = (text: string) => void chat.ask(text);
  const showHistoryOnly = phone && !c && !q;

  if (!ai.loading && !ai.enabled) return <AiOffState />;

  const history = <HistoryPanel activeId={conversationId} onNew={showHistoryOnly ? undefined : newConversation} onOpen={() => setHistoryOpen(false)} className="h-full" />;

  if (showHistoryOnly) {
    return (
      <div data-screen="AI-01" className={cn("flex flex-col", HEIGHT)}>
        <PageHeader
          title={t("page.title")}
          actions={
            <Button variant="primary" icon={<IconPlus size={14} />} onClick={newConversation}>
              {t("page.newConversation")}
            </Button>
          }
        />
        {history}
      </div>
    );
  }

  const title = conversation?.title || (conversationId ? "" : t("page.newConversation"));
  return (
    <div data-screen="AI-01" className={cn("flex min-h-0", HEIGHT)}>
      <aside aria-label={t("history.label")} className="hidden w-[280px] shrink-0 border-e border-line-soft wide:flex wide:flex-col">
        {history}
      </aside>
      <Drawer open={historyOpen} onClose={() => setHistoryOpen(false)} title={t("history.label")} size="sm">
        {history}
      </Drawer>

      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader
          crumbs={phone ? [{ label: t("page.title"), href: "/purser" }, { label: title || t("page.title") }] : undefined}
          title={
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate">{title || <Skeleton className="inline-block h-4 w-40 align-middle" />}</span>
            </span>
          }
          meta={skillName ? t("history.skill", { name: skillName }) : archived ? t("page.archived") : undefined}
          className="shrink-0"
          actions={
            <>
              <span className="wide:hidden max-md:hidden">
                <IconButton label={t("history.label")} icon={<IconMenu size={16} />} onClick={() => setHistoryOpen(true)} />
              </span>
              {conversation && (
                <DropdownMenu
                  label={t("history.actions")}
                  trigger={<IconButton label={t("history.actions")} icon={<IconMore size={16} />} />}
                  items={[
                    archived
                      ? { key: "restore", label: t("page.restore"), icon: <IconRestore size={14} />, onSelect: () => setArchived(false) }
                      : { key: "archive", label: t("page.archive"), icon: <IconArchive size={14} />, onSelect: () => setArchived(true) },
                  ]}
                />
              )}
              <Button variant="secondary" icon={<IconPlus size={14} />} onClick={newConversation} className="max-md:hidden wide:hidden">
                {t("page.newConversation")}
              </Button>
            </>
          }
        />
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <div data-purser-scroll className="shell-scroll min-h-0 flex-1 overflow-y-auto">
              <div className="mx-auto w-full max-w-[760px] px-4 pb-8 pt-6 md:px-8">
                {notFound ? (
                  <div className="flex flex-col items-center gap-3 py-16 text-center">
                    <p className="m-0 text-[15px] font-semibold">{t("page.notFoundTitle")}</p>
                    <p className="m-0 text-[13px] text-ink-4">{t("page.notFoundBody")}</p>
                    <Button variant="secondary" onClick={newConversation}>
                      {t("page.newConversation")}
                    </Button>
                  </div>
                ) : (
                  <Thread
                    chat={chat}
                    showSources="below-rail"
                    onRestore={() => setArchived(false)}
                    empty={
                      <div className="flex flex-col items-center gap-5">
                        <PurserIntro prompts={prompts} onPick={notForRole ? undefined : pick} />
                        {!conversationId && <SkillPicker value={skill} onChange={setSkill} />}
                      </div>
                    }
                  />
                )}
              </div>
            </div>
            {!notFound && (
              <div className="shrink-0 border-t border-line-soft glass-panel px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 md:px-8 max-md:pb-3">
                <div className="mx-auto w-full max-w-[760px]">
                  {archived ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-subtle px-4 py-3 text-[13px] text-ink-3">
                      <span>{t("page.archivedNote")}</span>
                      <Button size="sm" variant="secondary" icon={<IconRestore size={13} />} onClick={() => setArchived(false)}>
                        {t("page.restore")}
                      </Button>
                    </div>
                  ) : notForRole ? (
                    <PurserNotForRole />
                  ) : (
                    <Composer ref={composer} onAsk={(text) => chat.ask(text)} onStop={chat.stop} streaming={chat.streaming && !chat.stopping} autoFocus={!phone} />
                  )}
                </div>
              </div>
            )}
          </div>
          <ConversationRail messages={chat.messages} />
        </div>
      </div>
      <span className="sr-only" aria-live="polite">
        {chat.streaming ? t("answer.writing") : ""}
      </span>
    </div>
  );
}
