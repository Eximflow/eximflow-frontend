"use client";

// SH-05 Notifications: deadlines, assignments, mentions, status changes; mark read; links to records.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { formatDateTime, formatRelative } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { errorMessage } from "@/lib/api/core";
import { useMarkAllNotificationsRead, useMarkNotificationRead, useNotifications, type NotificationKind, type NotificationRead } from "@/lib/api/notifications";
import { Drawer } from "./drawer";
import { ShellIcon, type ShellIconName } from "./nav-icons";
import { useShell } from "./shell-context";
import { subjectHref } from "./subject-links";
import { useT } from "./i18n";

type KindStyle = { icon: ShellIconName; tone: string };
const REMINDER: KindStyle = { icon: "clock", tone: "text-ink-3 bg-subtle" };
/** Partial: kinds the backend added later (AI allowance, expiry reminders, failed integrations) use the reminder style. */
const KIND: Partial<Record<NotificationKind, KindStyle>> = {
  task_assigned: { icon: "tasks", tone: "text-ink-3 bg-subtle" },
  task_reminder: REMINDER,
  mention: { icon: "chat", tone: "text-action bg-action-tint" },
  approval_waiting: { icon: "approvals", tone: "text-white bg-gradient-to-br from-ai-cyan to-ai-blue" },
  cutoff_near: { icon: "clock", tone: "text-warn-ink bg-warn-tint" },
  payment_overdue: { icon: "cash", tone: "text-block-ink bg-block-tint" },
  shipment_alert: { icon: "ship", tone: "text-warn-ink bg-warn-tint" },
  export_ready: { icon: "download", tone: "text-ok-ink bg-ok-tint" },
};

function dayKey(iso: string, now: number): "today" | "yesterday" | "earlier" {
  const d = new Date(iso);
  const n = new Date(now);
  const start = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  if (d.getTime() >= start) return "today";
  if (d.getTime() >= start - 86_400_000) return "yesterday";
  return "earlier";
}

function Item({ n, now, onOpen }: { n: NotificationRead; now: number; onOpen: (n: NotificationRead) => void }) {
  const t = useT("shell");
  const markRead = useMarkNotificationRead();
  const kind = KIND[n.kind] ?? REMINDER;
  const unread = !n.read_at;
  const href = subjectHref(n.subject_type, n.subject_id);
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={() => onOpen(n)}
        className={cn(
          "flex w-full items-start gap-3 px-4 py-3 text-start transition-colors hover:bg-hover focus-visible:bg-hover md:px-5",
          unread && "bg-action-tint/35",
        )}
        aria-label={`${unread ? t("notifications.unread") + ": " : ""}${n.title}`}
      >
        <span className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-[8px]", kind.tone)}>
          <ShellIcon name={kind.icon} size={14} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="text-[11.5px] font-medium text-ink-4">{n.kind_label}</span>
            <time dateTime={n.created_at} title={formatDateTime(n.created_at, { zone: true })} className="ms-auto shrink-0 text-[11.5px] tabular-nums text-ink-4">
              {formatRelative(n.created_at, now)}
            </time>
          </span>
          <span className={cn("mt-0.5 block text-[13.5px] leading-[19px]", unread ? "font-medium text-ink" : "text-ink-2")}>{n.title}</span>
          {n.body && <span className="mt-0.5 line-clamp-2 block text-[12.5px] leading-[18px] text-ink-3">{n.body}</span>}
          {href && <span className="mt-1 inline-flex items-center gap-1 text-[12px] font-medium text-action">{t("notifications.open")}</span>}
        </span>
        {unread && <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-action" />}
      </button>
      {unread && (
        <button
          type="button"
          onClick={() => markRead.mutate({ path: { notification_id: n.id } })}
          className="absolute end-3 top-9 hidden h-7 items-center rounded-[7px] border border-line bg-panel px-2 text-[11.5px] font-medium text-ink-3 shadow-raise hover:text-ink group-hover:flex group-focus-within:flex md:end-4"
        >
          {t("notifications.markRead")}
        </button>
      )}
    </li>
  );
}

export function NotificationsDrawer() {
  const t = useT("shell");
  const shell = useShell();
  const router = useRouter();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const open = shell.surface === "notifications";
  const q = useNotifications({ unread: filter === "unread", enabled: open });
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const now = useNow(30_000);
  const items = q.data?.items ?? [];
  const unread = q.data?.unread_count ?? 0;

  const openItem = (n: NotificationRead) => {
    if (!n.read_at) markRead.mutate({ path: { notification_id: n.id } });
    const href = subjectHref(n.subject_type, n.subject_id);
    if (href) {
      shell.close();
      router.push(href);
    }
  };

  const groups = (["today", "yesterday", "earlier"] as const).map((k) => ({ k, items: items.filter((n) => dayKey(n.created_at, now) === k) })).filter((g) => g.items.length);

  return (
    <Drawer
      open={open}
      onClose={shell.close}
      title={t("notifications.title")}
      headerExtra={
        <>
        {unread > 0 && <span className="me-1 rounded-full bg-action px-1.5 text-[11px] font-semibold leading-[18px] text-on-action tabular-nums">{t("notifications.unreadCount", { count: unread })}</span>}
        <button
          type="button"
          onClick={() => markAll.mutate({})}
          disabled={!unread || markAll.isPending}
          className="h-8 rounded-control px-2.5 text-[12.5px] font-medium text-action hover:bg-action-tint disabled:text-ink-5 disabled:hover:bg-transparent touch:h-11"
        >
          {t("notifications.markAll")}
        </button>
        </>
      }
      footer={
        <Link href="/settings/profile#notifications" onClick={shell.close} className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-medium text-ink-3 hover:text-ink">
          <ShellIcon name="settings" size={14} />
          {t("notifications.settings")}
        </Link>
      }
    >
      <div className="sticky top-0 z-10 flex gap-1 border-b border-line bg-panel/90 px-4 py-2 backdrop-blur md:px-5" role="tablist" aria-label={t("notifications.filter")}>
        {(["all", "unread"] as const).map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={filter === f}
            onClick={() => setFilter(f)}
            className={cn("hit h-7 rounded-[7px] px-2.5 text-[12.5px] font-medium transition-colors touch:h-9 touch:px-3.5", filter === f ? "bg-ink text-on-ink" : "text-ink-3 hover:bg-hover hover:text-ink")}
          >
            {t(`notifications.${f}`)}
          </button>
        ))}
      </div>
      {q.isPending ? (
        <ul className="m-0 list-none p-0" aria-busy="true" aria-label={t("notifications.loading")}>
          {[0, 1, 2, 3, 4].map((i) => (
            <li key={i} className="flex gap-3 px-5 py-3.5">
              <span className="size-7 shrink-0 animate-pulse rounded-[8px] bg-subtle" />
              <span className="flex flex-1 flex-col gap-1.5">
                <span className="h-3 w-24 animate-pulse rounded bg-subtle" />
                <span className="h-3.5 w-4/5 animate-pulse rounded bg-subtle" />
                <span className="h-3 w-3/5 animate-pulse rounded bg-subtle" />
              </span>
            </li>
          ))}
        </ul>
      ) : q.isError ? (
        <div role="alert" className="flex flex-col items-center gap-3 px-6 py-14 text-center">
          <p className="m-0 text-[13.5px] text-ink-2">{t("notifications.error")}</p>
          <p className="m-0 text-[12.5px] text-ink-4">{errorMessage(q.error)}</p>
          <button type="button" onClick={() => q.refetch()} className="press hit h-8 rounded-control border border-control bg-panel px-3 text-[13px] font-medium text-ink-2 hover:bg-subtle">
            {t("common.retry")}
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
          <span className="flex size-10 items-center justify-center rounded-full border border-line text-ink-5">
            <ShellIcon name="bell" size={18} />
          </span>
          <p className="m-0 text-[14px] font-medium text-ink">{filter === "unread" ? t("notifications.emptyUnread") : t("notifications.empty")}</p>
          <p className="m-0 max-w-[260px] text-[12.5px] text-ink-4">{t("notifications.emptyHint")}</p>
        </div>
      ) : (
        groups.map((g) => (
          <section key={g.k} aria-label={t(`notifications.day.${g.k}`)}>
            <h3 className="m-0 px-4 pb-1 pt-3.5 text-[11.5px] font-medium text-ink-4 md:px-5">{t(`notifications.day.${g.k}`)}</h3>
            <ul className="m-0 list-none divide-y divide-line-soft p-0">
              {g.items.map((n) => (
                <Item key={n.id} n={n} now={now} onOpen={openItem} />
              ))}
            </ul>
          </section>
        ))
      )}
    </Drawer>
  );
}
