// Notifications page (/notifications): the full history behind the bell (SH-05 drawer is F0 shell's).
"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { useNow } from "@/lib/use-now";
import { getLocaleContext } from "@/lib/locale-context";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { Button, ButtonLink, EmptyState, ErrorState, Segmented, useToast } from "@/components/ui";
import { IconAlert, IconAt, IconCalendar, IconCash, IconCheckCircle, IconClipboard, IconClock, IconDownload, IconSettings, IconShip } from "@/components/ui/icons";
import { NOTIFICATION_TONE, notificationHref, notificationsByDay, type Notification, type NotificationKind } from "@/lib/api/operations";
import { useMarkAllNotificationsRead, useMarkNotificationRead, useNotificationsPage } from "@/lib/api/operations/hooks";
import { useShortcut } from "@/components/shell/shortcuts";
import { When, dayLabel } from "./shared";

/** Partial: kinds the backend added later (AI allowance, expiry reminders, failed integrations) use the alert icon. */
const ICON: Partial<Record<NotificationKind, typeof IconClock>> = {
  task_assigned: IconClipboard,
  task_reminder: IconClock,
  mention: IconAt,
  approval_waiting: IconCheckCircle,
  cutoff_near: IconCalendar,
  payment_overdue: IconCash,
  shipment_alert: IconShip,
  export_ready: IconDownload,
};

const TONE_CHIP = { block: "bg-block-tint text-block-ink", warn: "bg-warn-tint text-warn-ink", ok: "bg-ok-tint text-ok-ink", info: "bg-action-tint text-action", neutral: "bg-canvas text-ink-3" } as const;

export function NotificationsScreen() {
  const t = useT("home");
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const unreadOnly = params.get("tab") === "unread";
  const list = useNotificationsPage(unreadOnly);
  const all = useNotificationsPage(false);
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const now = useNow(30_000);
  const tz = (getLocaleContext().workspaceTimeZone ?? getLocaleContext().timeZone);
  const unread = (unreadOnly ? list.first?.unread_count : all.first?.unread_count) ?? 0;
  const days = useMemo(() => notificationsByDay(list.items, tz), [list.items, tz]);
  const [focus, setFocus] = useState(0);
  const flat = days.flatMap((d) => d.items);

  const setTab = (tab: "all" | "unread") => router.replace(tab === "unread" ? "/notifications?tab=unread" : "/notifications", { scroll: false });
  const readAll = () =>
    markAll.mutate(undefined, {
      onSuccess: () => toast(t("notifications.allRead"), { tone: "ok" }),
      onError: () => toast(t("notifications.failed"), { tone: "block" }),
    });
  const open = (n: Notification) => {
    if (!n.read_at) markRead.mutate(n.id);
    const href = notificationHref(n);
    if (href) router.push(href);
  };

  useShortcut({ id: "notifications-read-all", keys: "shift+r", group: "lists", label: t("notifications.markAll"), run: readAll });
  useShortcut({
    id: "notifications-next",
    keys: "j",
    group: "lists",
    label: t("shortcuts.next"),
    run: () => {
      const i = Math.min(flat.length - 1, focus + 1);
      setFocus(i);
      document.querySelector<HTMLElement>(`[data-notification-index="${i}"]`)?.focus();
    },
  });
  useShortcut({
    id: "notifications-prev",
    keys: "k",
    group: "lists",
    label: t("shortcuts.prev"),
    run: () => {
      const i = Math.max(0, focus - 1);
      setFocus(i);
      document.querySelector<HTMLElement>(`[data-notification-index="${i}"]`)?.focus();
    },
  });

  return (
    <div data-screen="SH-05" className="flex min-w-0 flex-col">
      <PageHeader
        title={t("notifications.title")}
        meta={unread > 0 ? t("notifications.unreadMeta", { count: unread }) : t("notifications.caughtUp")}
        actions={
          <>
            <ButtonLink href="/settings/profile#notifications" variant="ghost" icon={<IconSettings size={14} />} className="max-md:hidden">
              {t("notifications.preferences")}
            </ButtonLink>
            <Button variant="secondary" onClick={readAll} disabled={unread === 0} loading={markAll.isPending}>
              {t("notifications.markAll")}
            </Button>
          </>
        }
      />
      <PageBody width="narrow" className="max-w-[880px]">
        <Segmented
          label={t("notifications.tabsLabel")}
          value={unreadOnly ? "unread" : "all"}
          onChange={setTab}
          items={[
            { key: "all", label: t("notifications.tabs.all") },
            { key: "unread", label: t("notifications.tabs.unread"), count: unread },
          ]}
          className="self-start"
        />
        {list.query.isLoading ? (
          <div className="flex flex-col gap-2 rounded-card border border-hairline bg-panel p-2 shadow-raise" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex items-center gap-3 px-2 py-2.5">
                <span className="skeleton size-8 rounded-full" />
                <span className="flex flex-1 flex-col gap-1.5">
                  <span className="skeleton h-3.5 w-1/2" />
                  <span className="skeleton h-3 w-3/4" />
                </span>
              </div>
            ))}
          </div>
        ) : list.query.isError ? (
          <ErrorState error={list.query.error} onRetry={() => list.query.refetch()} />
        ) : flat.length === 0 ? (
          <div className="rounded-card border border-hairline bg-panel shadow-raise">
            <EmptyState drawing="check" title={unreadOnly ? t("notifications.emptyUnread") : t("notifications.empty")}>
              {t("notifications.emptyBody")}
            </EmptyState>
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            {days.map((d) => (
              <section key={d.day} aria-labelledby={`n-${d.day}`} className="flex flex-col gap-1">
                <h2 id={`n-${d.day}`} className="eyebrow m-0 py-1">
                  {dayLabel(d.day, now, tz, t)}
                </h2>
                <ul className="m-0 flex list-none flex-col overflow-hidden rounded-card border border-hairline bg-panel p-0 shadow-raise">
                  {d.items.map((n) => {
                    const i = flat.indexOf(n);
                    const Icon = ICON[n.kind] ?? IconAlert;
                    const tone = NOTIFICATION_TONE[n.kind];
                    const href = notificationHref(n);
                    const unreadRow = !n.read_at;
                    return (
                      <li key={n.id} className={cn("group/n relative flex items-start gap-3 border-b border-line-soft px-4 py-3 transition-colors last:border-b-0 hover:bg-subtle has-[:focus-visible]:bg-subtle", unreadRow && "bg-action-tint/25")}>
                        <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full", tone && TONE_CHIP[tone])} aria-hidden="true">
                          <Icon size={15} />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="flex items-baseline justify-between gap-3">
                            {/* The title is the row's one action; its hit area covers the whole row. */}
                            <button
                              type="button"
                              data-notification-index={i}
                              onFocus={() => setFocus(i)}
                              onClick={() => open(n)}
                              aria-label={`${n.title}${unreadRow ? ` · ${t("notifications.unread")}` : ""}${href ? ` · ${t("notifications.open")}` : ""}`}
                              className={cn("min-w-0 text-start text-[13.5px] leading-5 outline-none after:absolute after:inset-0 focus-visible:after:shadow-[inset_2px_0_0_var(--color-action)]", unreadRow ? "font-semibold text-ink" : "text-ink-2")}
                            >
                              {n.title}
                            </button>
                            <When at={n.created_at} now={now} className="relative shrink-0 text-[11.5px] text-ink-4" />
                          </span>
                          {n.body && <span className="text-[12.5px] leading-[18px] text-ink-3">{n.body}</span>}
                          <span className="text-[11.5px] text-ink-4">{n.kind_label}</span>
                        </span>
                        {unreadRow && (
                          <button
                            type="button"
                            onClick={() => markRead.mutate(n.id)}
                            aria-label={t("notifications.markRead", { title: n.title })}
                            className="relative z-[1] -me-1.5 flex size-6 shrink-0 items-center justify-center rounded-full hover:bg-action-tint max-md:size-11 pointer-coarse:size-11"
                          >
                            <span className="size-2.5 rounded-full bg-action" />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {list.hasMore && (
              <div className="flex justify-center">
                <Button variant="secondary" loading={list.isLoadingMore} onClick={() => list.loadMore()}>
                  {t("notifications.loadMore")}
                </Button>
              </div>
            )}
          </div>
        )}
      </PageBody>
    </div>
  );
}
