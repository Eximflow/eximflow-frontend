"use client";

// One conversation in the inbox list (INB-01).
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { formatDateTime, formatRelative } from "@/lib/format";
import { Avatar, Tooltip } from "@/components/ui";
import { IconAlert, IconChat, IconLink, IconLock, IconMail } from "@/components/ui/icons";
import type { ThreadRowView } from "@/lib/api/inbox";

export function ThreadRow({ row, active, focused, assignee, linkLabel, now, onOpen }: { row: ThreadRowView; active: boolean; focused: boolean; assignee: string | null; linkLabel: string | null; now: number; onOpen: () => void }) {
  const t = useT("inbox");
  const ChannelIcon = row.channel === "whatsapp" || row.channel === "whatsapp_member" ? IconChat : IconMail;
  return (
    <li data-thread-id={row.id} className="relative">
      <button
        type="button"
        onClick={onOpen}
        aria-current={active ? "true" : undefined}
        aria-label={[row.from, row.subject, row.unread ? t("row.unread") : null, row.held ? t("row.held") : null].filter(Boolean).join(" · ")}
        className={cn(
          "group/thr flex w-full flex-col gap-1 border-b border-line-soft px-4 py-3 text-start outline-none transition-colors hover:bg-subtle focus-visible:bg-subtle",
          active && "bg-action-tint/50 hover:bg-action-tint/60",
          focused && !active && "bg-subtle",
          (active || focused) && "before:absolute before:inset-y-2 before:start-0 before:w-0.5 before:rounded-full before:bg-action",
        )}
      >
        <span className="flex items-center gap-2">
          {row.unread && <span className="size-2 shrink-0 rounded-full bg-action" aria-hidden="true" />}
          <ChannelIcon size={13} className="shrink-0 text-ink-4" aria-hidden="true" />
          <span className={cn("min-w-0 flex-1 truncate text-[13.5px]", row.unread ? "font-semibold text-ink" : "text-ink-2")} dir="auto">
            {row.from}
          </span>
          {row.messageCount > 1 && (
            <span className="tabular inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full border border-line-soft px-1 text-[10.5px] font-medium text-ink-3" aria-label={t("row.messages", { count: row.messageCount })}>
              {row.messageCount}
            </span>
          )}
          {row.at && (
            <Tooltip content={formatDateTime(row.at, { zone: true })}>
              <time dateTime={row.at} className="tabular shrink-0 text-[11.5px] text-ink-4" suppressHydrationWarning>
                {formatRelative(row.at, now)}
              </time>
            </Tooltip>
          )}
        </span>
        {(row.subject || row.channel === "email") && (
          <span className={cn("truncate text-[13px]", row.unread ? "font-medium text-ink" : "text-ink-2")} dir="auto">
            {row.subject || t("row.noSubject")}
          </span>
        )}
        <span className="line-clamp-2 text-[12.5px] leading-[18px] text-ink-4" dir="auto">
          {row.preview}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
          {row.held ? (
            <span className="inline-flex h-5 items-center gap-1 rounded-full bg-block-tint px-2 text-[11px] font-semibold text-block-ink">
              <IconLock size={10} />
              {t("row.held")}
            </span>
          ) : row.risk ? (
            <span className={cn("inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-semibold", row.risk.tone === "block" ? "bg-block-tint text-block-ink" : "bg-warn-tint text-warn-ink")}>
              <IconAlert size={10} />
              {t(`risk.${row.risk.flag}`)}
            </span>
          ) : null}
          {row.link === "needs_linking" ? (
            <span className="inline-flex h-5 items-center rounded-full bg-warn-tint px-2 text-[11px] font-semibold text-warn-ink">{t("row.needsLinking")}</span>
          ) : row.link === "linked" && linkLabel ? (
            <span className="mono inline-flex h-5 items-center gap-1 rounded-[5px] border border-line bg-subtle px-1.5 text-[11px] text-ink-3">
              <IconLink size={10} />
              {linkLabel}
            </span>
          ) : null}
          {row.archived && <span className="inline-flex h-5 items-center rounded-full bg-canvas px-2 text-[11px] font-medium text-ink-4">{t("row.archived")}</span>}
          {assignee && (
            <Tooltip content={t("row.assignedTo", { name: assignee })}>
              <span className="ms-auto inline-flex">
                <Avatar name={assignee} size="xs" />
              </span>
            </Tooltip>
          )}
        </span>
      </button>
    </li>
  );
}

export function ThreadRowSkeleton() {
  return (
    <li className="flex flex-col gap-2 border-b border-line-soft px-4 py-3.5" aria-hidden="true">
      <span className="flex items-center gap-2">
        <span className="skeleton h-3.5 w-36" />
        <span className="skeleton ms-auto h-3 w-10" />
      </span>
      <span className="skeleton h-3.5 w-3/4" />
      <span className="skeleton h-3 w-full" />
    </li>
  );
}
