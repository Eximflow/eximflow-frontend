"use client";

import Link from "next/link";
import { useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useArchiveConversation, useConversations, type ConversationRead } from "@/lib/api/purser";
import { DropdownMenu, Skeleton, Switch, useToast } from "@/components/ui";
import { IconArchive, IconMore, IconPlus, IconRestore, IconSearch, IconSpark } from "@/components/ui/icons";
import { ErrorPanel } from "@/components/patterns";

function Row({ c, active, onOpen, archived }: { c: ConversationRead; active: boolean; onOpen?: () => void; archived?: boolean }) {
  const t = useT("purser");
  const toast = useToast();
  const archive = useArchiveConversation();
  const set = (next: boolean) =>
    archive.mutate(
      { id: c.id, archived: next },
      {
        onSuccess: () => toast(next ? t("history.archivedToast") : t("history.restoredToast"), { undo: next ? () => archive.mutate({ id: c.id, archived: false }) : undefined }),
        onError: () => toast(t("errors.generic"), { tone: "block" }),
      },
    );
  return (
    <li className="group/row relative">
      <Link
        href={`/purser?c=${encodeURIComponent(c.id)}`}
        onClick={onOpen}
        data-history-item
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex min-h-[52px] flex-col justify-center gap-0.5 rounded-control py-2 pe-9 ps-3 transition-colors max-md:min-h-14",
          active ? "bg-hover text-ink" : "text-ink-2 hover:bg-hover/60 hover:text-ink",
        )}
      >
        <span className="line-clamp-1 text-[13.5px] font-medium">{c.title || t("history.untitled")}</span>
        <span className={cn("flex items-center gap-1.5 text-[11.5px]", active ? "text-ink-3" : "text-ink-4")}>
          {c.skill_id && (
            <span className="inline-flex items-center gap-1">
              <IconSpark size={10} />
              {t("history.withSkill")}
              <span aria-hidden="true">·</span>
            </span>
          )}
          <time dateTime={c.last_message_at ?? c.created_at} className="tabular-nums">
            {formatRelative(c.last_message_at ?? c.created_at)}
          </time>
        </span>
      </Link>
      <div className="absolute end-1 top-1/2 -translate-y-1/2 opacity-100 transition-opacity md:opacity-0 md:group-focus-within/row:opacity-100 md:group-hover/row:opacity-100">
        <DropdownMenu
          label={t("history.actions")}
          trigger={
            <button type="button" aria-label={t("history.actionsFor", { title: c.title || t("history.untitled") })} className="flex size-7 items-center justify-center rounded-control text-ink-4 hover:bg-panel hover:text-ink max-md:size-11 pointer-coarse:size-11">
              <IconMore size={15} />
            </button>
          }
          items={[
            archived
              ? { key: "restore", label: t("page.restore"), icon: <IconRestore size={14} />, onSelect: () => set(false) }
              : { key: "archive", label: t("page.archive"), icon: <IconArchive size={14} />, onSelect: () => set(true) },
          ]}
        />
      </div>
    </li>
  );
}

/** Arrow keys move between conversations in the list (roving through the links). */
function onListKey(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-history-item]")];
  if (!items.length) return;
  const i = items.indexOf(document.activeElement as HTMLElement);
  const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : e.key === "ArrowDown" ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1);
  e.preventDefault();
  items[next]?.focus();
}

/** Conversation history: search, new conversation, groups by recency; "Show archived" lists archived ones below (`include_archived`). */
export function HistoryPanel({ activeId, onNew, onOpen, className }: { activeId: string | null; onNew?: () => void; onOpen?: () => void; className?: string }) {
  const t = useT("purser");
  const [q, setQ] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const history = useConversations(q, { includeArchived: showArchived });
  const search = useRef<HTMLInputElement>(null);
  const loading = history.query.isLoading;
  const empty = !loading && !history.query.error && !history.active.length && !history.archived.length;

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div className="flex flex-col gap-2 p-3">
        {onNew && (
        <button
          type="button"
          onClick={onNew}
          className="press flex h-9 w-full items-center justify-center gap-2 rounded-control border border-line bg-panel text-[13px] font-medium text-ink shadow-raise hover:border-ink-6 hover:bg-subtle max-md:h-11 pointer-coarse:h-11"
        >
          <IconPlus size={14} />
          {t("page.newConversation")}
        </button>
        )}
        <div className="relative">
          <IconSearch size={14} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
          <label htmlFor="purser-history-search" className="sr-only">
            {t("page.searchHistory")}
          </label>
          <input
            ref={search}
            id="purser-history-search"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && q) {
                e.stopPropagation();
                setQ("");
              }
            }}
            placeholder={t("page.searchHistory")}
            className="h-8 w-full rounded-control border border-line bg-panel pe-2 ps-8 text-[13px] text-ink outline-none placeholder:text-ink-4 focus:border-action max-md:h-11 pointer-coarse:h-11 max-md:text-[16px]"
          />
        </div>
        <Switch size="sm" checked={showArchived} onChange={setShowArchived} label={t("history.showArchived")} className="px-1 text-[12.5px]" />
      </div>
      <nav aria-label={t("history.label")} onKeyDown={onListKey} className="shell-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {loading && (
          <div className="flex flex-col gap-3 px-2 pt-2" aria-hidden="true">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex flex-col gap-1.5">
                <Skeleton className="h-3.5" />
                <Skeleton className="h-2.5 w-16" />
              </div>
            ))}
          </div>
        )}
        {history.query.error ? <ErrorPanel error={history.query.error} onRetry={() => void history.query.refetch()} compact /> : null}
        {empty && (
          <p className="m-0 px-3 py-6 text-center text-[12.5px] leading-5 text-ink-4">
            {q.trim() ? t("page.noMatches", { q: q.trim() }) : t("page.emptyHistory")}
            {!showArchived && !q.trim() && <span className="mt-1 block">{t("history.archivedHint")}</span>}
          </p>
        )}
        {history.groups.map((g) => (
          <section key={g.group} className="mt-2 first:mt-0">
            <h2 className="m-0 px-3 pb-1 pt-2 text-[11.5px] font-medium text-ink-4">{t(`history.groups.${g.group}`)}</h2>
            <ul className="m-0 flex list-none flex-col gap-px p-0">
              {g.items.map((c) => (
                <Row key={c.id} c={c} active={c.id === activeId} onOpen={onOpen} />
              ))}
            </ul>
          </section>
        ))}
        {showArchived && history.archived.length > 0 && (
          <section className="mt-4 border-t border-line-soft pt-2" aria-label={t("page.archived")}>
            <h2 className="m-0 px-3 pb-1 pt-2 text-[11.5px] font-medium text-ink-4">
              {t("page.archived")}
            </h2>
            <ul className="m-0 flex list-none flex-col gap-px p-0 motion-safe:animate-fade">
              {history.archived.map((c) => (
                <Row key={c.id} c={c} active={c.id === activeId} onOpen={onOpen} archived />
              ))}
            </ul>
          </section>
        )}
        {history.hasMore && (
          <button type="button" onClick={() => history.loadMore()} className="mx-3 mt-2 text-[12.5px] font-medium text-action hover:text-action-hover">
            {t("history.loadMore")}
          </button>
        )}
      </nav>
    </div>
  );
}
