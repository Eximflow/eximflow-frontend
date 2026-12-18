// INB-01 Inbox (list + INB-02 thread pane; MSG-01 composer and INB-05 log open here by URL)
"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { KeyHints } from "@/components/operations/shared";
import { useT } from "@/lib/i18n";
import { useNow } from "@/lib/use-now";
import { usePermission } from "@/lib/permissions";
import { useErrorText } from "@/lib/i18n/errors";
import { ConflictError } from "@/lib/api/core";
import { useShortcut } from "@/components/shell/shortcuts";
import { Button, EmptyState, ErrorState, Segmented, TextInput, Tooltip, useToast } from "@/components/ui";
import { IconPlug, IconSearch, IconSettings } from "@/components/ui/icons";
import { OUR_DOMAINS, toRowView, type InboxFilter, type ThreadChannel, type ThreadSummary } from "@/lib/api/inbox";
import { useSalesOrder } from "@/lib/api/sales-orders/hooks";
import { useShipment } from "@/lib/api/shipments/hooks";
import { useThread, useInboxThreads, useLinkTargets, useUpdateThread } from "@/lib/api/inbox/hooks";
import { personName, useWorkspacePeople } from "@/lib/api/operations/hooks";
import type { SubjectType } from "@/lib/api/core";
import { Composer } from "@/components/messages/composer";
import { LogInteractionDialog } from "@/components/messages/log-interaction-dialog";
import { ThreadRow, ThreadRowSkeleton } from "./thread-row";
import { ThreadPane } from "./thread-pane";
import { AssignDialog } from "./assign-dialog";
import { LinkDialog } from "./link-dialog";
import { useHomeAttention } from "@/components/operations/attention";

const FILTERS: InboxFilter[] = ["all", "needs_linking", "risk", "mine", "unread", "archived"];

function parseSubject(v: string | null): { type: SubjectType; id: string } | null {
  if (!v || !v.includes(":")) return null;
  const i = v.indexOf(":");
  return { type: v.slice(0, i) as SubjectType, id: v.slice(i + 1) };
}

export function InboxScreen() {
  const t = useT("inbox");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const errorText = useErrorText();
  const now = useNow(30_000);
  const canWrite = usePermission("trade:write");
  const people = useWorkspacePeople();
  useHomeAttention();
  const filter = (FILTERS as string[]).includes(params.get("filter") ?? "") ? (params.get("filter") as InboxFilter) : "all";
  const channel = params.get("channel") === "email" || params.get("channel") === "whatsapp" ? (params.get("channel") as ThreadChannel) : null;
  const threadId = params.get("thread");
  const compose = parseSubject(params.get("compose"));
  const logFor = parseSubject(params.get("log"));
  const [q, setQ] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  const list = useInboxThreads({ filter, channel });
  const unread = useInboxThreads({ filter: "unread" });
  const needsLinking = useInboxThreads({ filter: "needs_linking" });
  const risk = useInboxThreads({ filter: "risk" });
  const targets = useLinkTargets("");
  // The recent choices only cover ten records per type. Resolve an older link on opening its thread.
  const opened = useThread(threadId).data;
  const orderId = opened?.order_id;
  const shipmentId = opened?.shipment_id;
  const missing = (id?: string | null) => id && targets.data && !targets.data.some((x) => x.id === id) ? id : null;
  const order = useSalesOrder(missing(orderId)).data;
  const shipment = useShipment(missing(shipmentId)).data;
  const linkLabel = useMemo(() => {
    const labels = new Map((targets.data ?? []).map((x) => [x.id, x.label] as const));
    if (order) labels.set(order.id, order.ref);
    if (shipment) labels.set(shipment.id, shipment.ref);
    return labels;
  }, [targets.data, order, shipment]);
  const update = useUpdateThread();
  const [focusId, setFocusId] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<ThreadSummary | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [replyFor, setReplyFor] = useState<string | null>(null);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return list.items.filter((x) => !needle || `${x.participants.join(" ")} ${x.subject ?? ""} ${x.last_message_preview ?? ""}`.toLowerCase().includes(needle));
  }, [list.items, q]);

  const set = useCallback(
    (patch: Record<string, string | null>, mode: "push" | "replace" = "replace") => {
      const next = new URLSearchParams(window.location.search);
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) next.delete(k);
        else next.set(k, v);
      }
      const qs = next.toString();
      const url = `${pathname}${qs ? `?${qs}` : ""}`;
      if (mode === "push") router.push(url, { scroll: false });
      else router.replace(url, { scroll: false });
    },
    [pathname, router],
  );

  const open = (id: string) => {
    setFocusId(id);
    set({ thread: id }, "push");
  };
  const current = rows.find((x) => x.id === (focusId ?? threadId)) ?? rows.find((x) => x.id === threadId) ?? null;

  const patch = (thr: ThreadSummary, body: { archived?: boolean; read?: boolean; assigned_to?: string | null }, done?: string, undoBody?: { archived?: boolean; read?: boolean }) =>
    update.mutate(
      { id: thr.id, version: thr.version ?? 1, patch: body },
      {
        onSuccess: (saved) => {
          if (done) toast(done, { tone: "ok", undo: undoBody ? () => update.mutate({ id: saved.id, version: saved.version ?? 1, patch: undoBody }) : undefined });
        },
        onError: (e) => toast(e instanceof ConflictError ? t("errors.conflict") : errorText(e), { tone: "block" }),
      },
    );
  const archive = (thr: ThreadSummary) => {
    const on = !(thr.archived ?? false);
    patch(thr, { archived: on }, on ? t("toast.archived") : t("toast.unarchived"), { archived: !on });
  };
  const toggleRead = (thr: ThreadSummary) => patch(thr, { read: thr.unread }, thr.unread ? t("toast.markedRead") : t("toast.markedUnread"));

  const move = (dir: 1 | -1) => {
    if (!rows.length) return;
    const i = rows.findIndex((x) => x.id === (focusId ?? threadId));
    const next = rows[Math.max(0, Math.min(rows.length - 1, i < 0 ? 0 : i + dir))];
    setFocusId(next.id);
    set({ thread: next.id });
    document.querySelector(`[data-thread-id="${next.id}"]`)?.scrollIntoView({ block: "nearest" });
  };
  const overlay = !!(compose || logFor || assigning || linking || replyFor);
  const keys = !overlay;
  useShortcut(keys ? { id: "inbox-next", keys: "j", group: "lists", label: t("keys.next"), run: () => move(1) } : null);
  useShortcut(keys ? { id: "inbox-prev", keys: "k", group: "lists", label: t("keys.prev"), run: () => move(-1) } : null);
  useShortcut(keys ? { id: "inbox-search", keys: "/", group: "lists", label: t("keys.search"), run: (e) => {
          e.preventDefault();
          searchRef.current?.focus();
        } } : null);
  useShortcut(keys && canWrite ? { id: "inbox-archive", keys: "e", group: "lists", label: t("keys.archive"), run: () => current && archive(current) } : null);
  useShortcut(keys && canWrite ? { id: "inbox-read", keys: "u", group: "lists", label: t("keys.read"), run: () => current && toggleRead(current) } : null);
  useShortcut(keys && canWrite ? { id: "inbox-assign", keys: "a", group: "lists", label: t("keys.assign"), run: () => current && setAssigning(current) } : null);
  useShortcut(keys && canWrite ? { id: "inbox-link", keys: "l", group: "lists", label: t("keys.link"), run: () => current && setLinking(current.id) } : null);
  useShortcut(keys && canWrite ? { id: "inbox-reply", keys: "r", group: "lists", label: t("keys.reply"), run: () => current && setReplyFor(current.id) } : null);

  const unreadCount = unread.items.length;
  const linkedCount = list.items.filter((x) => x.link_status === "linked").length;
  const counts: Partial<Record<InboxFilter, number>> = { unread: unreadCount, needs_linking: needsLinking.items.length, risk: risk.items.length };
  const empty = !list.query.isLoading && rows.length === 0;
  const noInbox = empty && filter === "all" && !channel && !q;

  return (
    <div data-screen="INB-01" className="flex min-w-0 flex-col lg:h-[calc(var(--dvh)-66px)] lg:overflow-hidden">
      <div className="flex min-h-0 flex-1">
        {/* list pane */}
        <section aria-labelledby="inbox-title" className={cn("flex min-h-0 w-full flex-col border-line-soft lg:w-[380px] lg:shrink-0 xl:w-[400px] 2xl:w-[420px] lg:border-e", threadId && "max-lg:hidden")}>
          <header className="flex flex-col gap-3 border-b border-line-soft px-4 pb-3 pt-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h1 id="inbox-title" className="m-0 text-[18px] font-semibold tracking-[-0.01em] md:text-[20px]">
                  {t("title")}
                </h1>
                <p className="m-0 mt-0.5 text-[12.5px] text-ink-4">{t("subline", { unread: unreadCount, filed: linkedCount })}</p>
              </div>
              <Tooltip content={t("templatesLink")}>
                <Link href="/settings/message-templates" className="inline-flex size-8 shrink-0 items-center justify-center rounded-control text-ink-3 hover:bg-subtle hover:text-ink max-md:size-11 pointer-coarse:size-11" aria-label={t("templatesLink")}>
                  <IconSettings size={15} />
                </Link>
              </Tooltip>
            </div>
            <FilterTabs value={filter} counts={counts} onChange={(f) => set({ filter: f === "all" ? null : f, thread: null })} />
            <div className="flex items-center gap-2">
              <TextInput ref={searchRef} label={t("search")} labelHidden value={q} onChange={setQ} placeholder={t("searchShort")} leading={<IconSearch size={14} />} clearable className="min-w-0 flex-1" />
              <Segmented
                size="sm"
                label={t("channels.label")}
                value={channel ?? "all"}
                onChange={(c) => set({ channel: c === "all" ? null : c, thread: null })}
                items={[
                  { key: "all", label: t("channels.all") },
                  { key: "email", label: t("channels.email") },

                ]}
                className="shrink-0"
              />
            </div>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {list.query.isError ? (
              <div className="p-4">
                <ErrorState error={list.query.error} onRetry={() => list.query.refetch()} />
              </div>
            ) : list.query.isLoading ? (
              <ul className="m-0 list-none p-0">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <ThreadRowSkeleton key={i} />
                ))}
              </ul>
            ) : noInbox ? (
              <EmptyState drawing="inbox" title={t("empty.noInbox")} action={<Button variant="primary" icon={<IconPlug size={14} />} onClick={() => router.push("/integrations")}>{t("empty.connect")}</Button>}>
                {t("empty.noInboxBody")}
              </EmptyState>
            ) : empty ? (
              <EmptyState compact drawing="inbox" title={q ? t("empty.search") : t(`empty.${filter}`)}>
                {q ? t("empty.searchBody") : t("empty.body")}
              </EmptyState>
            ) : (
              <ul aria-label={t("listLabel")} className="m-0 list-none p-0">
                {rows.map((thr) => {
                  const row = toRowView(thr, OUR_DOMAINS);
                  return (
                    <ThreadRow
                      key={thr.id}
                      row={row}
                      active={thr.id === threadId}
                      focused={thr.id === focusId}
                      assignee={personName(people.data, thr.assigned_to)}
                      linkLabel={thr.shipment_id ? (linkLabel.get(thr.shipment_id) ?? null) : thr.order_id ? (linkLabel.get(thr.order_id) ?? null) : null}
                      now={now}
                      onOpen={() => open(thr.id)}
                    />
                  );
                })}
              </ul>
            )}
            {list.hasMore && (
              <div className="flex justify-center p-3">
                <Button variant="ghost" loading={list.isLoadingMore} onClick={() => list.loadMore()}>
                  {t("loadMore")}
                </Button>
              </div>
            )}
          </div>
          <KeyHints
            label={t("keys.label")}
            className="hidden border-t border-line-soft px-4 py-2.5 lg:flex"
            items={
              canWrite
                ? [
                    ["J K", t("keys.short.move")],
                    ["E", t("keys.short.archive")],
                    ["U", t("keys.short.read")],
                    ["A", t("keys.short.assign")],
                    ["L", t("keys.short.link")],
                    ["R", t("keys.short.reply")],
                    ["/", t("keys.short.search")],
                  ]
                : [
                    ["J K", t("keys.short.move")],
                    ["/", t("keys.short.search")],
                  ]
            }
          />
        </section>

        {/* thread pane */}
        <div className={cn("min-h-0 min-w-0 flex-1", !threadId && "max-lg:hidden")}>
          {threadId ? (
            <ThreadPane
              key={threadId}
              id={threadId}
              linkLabel={linkLabel}
              onBack={() => set({ thread: null }, "push")}
              onArchive={archive}
              onToggleRead={toggleRead}
              onAssign={setAssigning}
              onLink={() => setLinking(threadId)}
              onReply={() => setReplyFor(threadId)}
              onLog={() => set({ log: `message_thread:${threadId}` }, "push")}
            />
          ) : (
            <div className="flex h-full items-center justify-center p-8">
              <EmptyState drawing="inbox" title={t("pick.title")}>
                {t("pick.body")}
              </EmptyState>
            </div>
          )}
        </div>
      </div>

      {assigning && <AssignDialog thread={assigning} onClose={() => setAssigning(null)} />}
      {linking && <LinkDialog threadId={linking} onClose={() => setLinking(null)} />}
      {replyFor && <Composer mode={{ kind: "reply", threadId: replyFor }} onClose={() => setReplyFor(null)} />}
      {compose && (
        <Composer
          mode={{ kind: "record", subject: compose, partyId: params.get("party"), channel: params.get("compose_channel") === "whatsapp" ? "whatsapp" : params.get("compose_channel") === "email" ? "email" : null }}
          onClose={() => {
            const back = params.get("return");
            if (back && back.startsWith("/")) router.push(back);
            else set({ compose: null, party: null, return: null, compose_channel: null });
          }}
        />
      )}
      {logFor && (
        <LogInteractionDialog
          subject={logFor}
          partyId={params.get("party")}
          onClose={() => {
            const back = params.get("return");
            if (back && back.startsWith("/")) router.push(back);
            else set({ log: null, party: null, return: null });
          }}
        />
      )}
    </div>
  );
}

/** The inbox filters as underlined tabs that scroll sideways on narrow panes (arrows move, Home/End jump). */
function FilterTabs({ value, counts, onChange }: { value: InboxFilter; counts: Partial<Record<InboxFilter, number>>; onChange: (f: InboxFilter) => void }) {
  const t = useT("inbox");
  const move = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const i = FILTERS.indexOf(value);
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? FILTERS.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const f = FILTERS[(next + FILTERS.length) % FILTERS.length];
    onChange(f);
    requestAnimationFrame(() => document.getElementById(`inbox-tab-${f}`)?.focus());
  };
  // Fade the edge that has more tabs past it, so a cut-off tab reads as "scroll for more".
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const x = Math.abs(el.scrollLeft);
    setEdges({ start: x > 2, end: x + el.clientWidth < el.scrollWidth - 2 });
  }, []);
  useEffect(() => {
    measure();
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);
  useEffect(() => {
    document.getElementById(`inbox-tab-${value}`)?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [value]);
  const mask = edges.start && edges.end ? "[mask-image:linear-gradient(to_right,transparent,black_24px,black_calc(100%-32px),transparent)]" : edges.end ? "[mask-image:linear-gradient(to_right,black_calc(100%-40px),transparent)]" : edges.start ? "[mask-image:linear-gradient(to_right,transparent,black_24px)]" : "";
  return (
    <div ref={ref} onScroll={measure} role="tablist" aria-label={t("filters.label")} onKeyDown={move} className={cn("no-scrollbar -mx-4 -mb-3 flex gap-3.5 overflow-x-auto scroll-px-4 px-4", mask)}>
      {FILTERS.map((f) => {
        const on = f === value;
        return (
          <button
            key={f}
            id={`inbox-tab-${f}`}
            role="tab"
            type="button"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(f)}
            className={cn(
              "relative flex h-9 min-w-8 touch:min-w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap text-[13px] transition-colors max-md:h-11 pointer-coarse:h-11",
              on ? "font-medium text-ink after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-ink" : "text-ink-4 hover:text-ink",
            )}
          >
            {t(`filters.${f}`)}
            {!!counts[f] && <span className={cn("tabular rounded-full px-1.5 text-[11px]", f === "risk" ? "bg-block-tint text-block-ink" : "bg-canvas text-ink-3")}>{counts[f]}</span>}
          </button>
        );
      })}
    </div>
  );
}
