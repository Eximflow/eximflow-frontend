"use client";

/** AI-02 queue: grouped rows (desk or urgency) for the desktop list pane, and the recent-decisions undo tray. */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Approval } from "@/lib/api/approvals";
import { risksOf, urgencyOf, urgencyTone, undoState, type QueueGroup, type QueueGroupBy } from "@/lib/api/approvals/logic";
import { formatCountdown } from "@/lib/format";
import { cn } from "@/lib/cn";
import { useNow } from "@/lib/use-now";
import { Button, Flag, MoneyText } from "@/components/ui";
import { IconAlert, IconCheck, IconClose, IconUndo } from "@/components/ui/icons";
import { clock, useAiT, useDeskName } from "../shared";

const DOT: Record<"block" | "warn" | "neutral", string> = { block: "bg-block", warn: "bg-warn", neutral: "bg-ink-6" };

export function QueueRow({ a, selected, onSelect, now, aiOn, tabbable = true }: { a: Approval; selected: boolean; onSelect: () => void; now: number; aiOn: boolean; /** Roving tab stop: only one row of the queue is in the Tab order, ↑/↓ move between rows. */ tabbable?: boolean }) {
  const { tx, txOr, t } = useAiT();
  const risks = risksOf(a);
  const u = urgencyOf(a, now);
  const cd = a.expires_at ? formatCountdown(a.expires_at, now) : null;
  const expired = u === "expired";
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Scroll only the queue's own box (scrollIntoView would also move the page under the sticky header).
    const el = ref.current;
    const box = el?.closest<HTMLElement>("[data-queue-scroll]");
    if (!selected || !el || !box) return;
    const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    if (top < box.scrollTop + 32) box.scrollTop = Math.max(0, top - 32);
    else if (top + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top + el.offsetHeight - box.clientHeight;
  }, [selected]);
  return (
    <li>
      <button
        ref={ref}
        type="button"
        onClick={onSelect}
        tabIndex={tabbable ? 0 : -1}
        aria-current={selected ? "true" : undefined}
        data-approval-row={a.id}
        className={cn(
          "group relative flex w-full flex-col gap-1 border-b border-hairline px-4 py-3 text-start transition-colors focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-action",
          selected ? "bg-action-tint/60" : "hover:bg-subtle",
          expired && "opacity-60",
        )}
      >
        {selected && <span aria-hidden="true" className="absolute inset-y-0 start-0 w-[3px] bg-action" />}
        <span className="flex items-start gap-2">
          <span className="line-clamp-2 min-w-0 flex-1 text-[13.5px] font-medium leading-5 text-ink">{a.summary}</span>
          {a.money && (
            <span className="shrink-0 text-[12.5px]">
              <MoneyText amount={a.money.amount} currency={a.money.currency} />
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-4">
          {a.recipient_country && <Flag country={a.recipient_country} size={12} />}
          <span className="truncate">{a.recipient.party_name ?? a.target_system ?? a.automation_name}</span>
          {a.subject_ref && <span className="mono whitespace-nowrap text-[11.5px] text-ink-4">{a.subject_ref}</span>}
          {cd && (
            <span className={cn("ms-auto tabular-nums", cd.tone === "block" ? "font-medium text-block-ink" : cd.tone === "warn" ? "text-warn-ink" : "text-ink-4")}>
              {expired ? tx("urgency.expired") : cd.text}
            </span>
          )}
        </span>
        {(risks.length > 0 || (aiOn && a.route_reason === "low_confidence")) && (
          <span className="flex flex-wrap items-center gap-1">
            {risks.slice(0, 2).map((r) => (
              <span key={r.key} className={cn("inline-flex h-5 items-center gap-1 rounded-full px-1.5 text-[11px] font-medium", r.severity === "block" ? "bg-block-tint text-block-ink" : "bg-warn-tint text-warn-ink")}>
                <IconAlert size={10} />
                {txOr(`risks.${r.key}`, r.label)}
              </span>
            ))}
            {risks.length > 2 && <span className="text-[11px] text-ink-4">{t("approvals.moreRisks", { count: risks.length - 2 })}</span>}
          </span>
        )}
      </button>
    </li>
  );
}

export function QueueGroups({ groups, by, selectedId, onSelect, now, aiOn }: { groups: QueueGroup[]; by: QueueGroupBy; selectedId: string | null; onSelect: (id: string) => void; now: number; aiOn: boolean }) {
  const { tx } = useAiT();
  const deskName = useDeskName();
  const [focusId, setFocusId] = useState<string | null>(null);
  const [seenSelected, setSeenSelected] = useState(selectedId);
  // A new selection (J/K, a click, the next item after a decision) takes the tab stop, so Tab returns to it.
  if (seenSelected !== selectedId) {
    setSeenSelected(selectedId);
    setFocusId(selectedId);
  }
  const box = useRef<HTMLDivElement>(null);
  // The row that holds focus right now (cleared when focus moves to another element, not when the row is removed).
  const focused = useRef<string | null>(null);
  const ids = groups.flatMap((g) => g.items.map((a) => a.id));
  const idsKey = ids.join("|");
  // The focused row left the queue (A / R decided it): focus falls to <body>, so give it to the selected row
  // and the arrow keys keep working (WCAG 2.4.3).
  useEffect(() => {
    const list = idsKey ? idsKey.split("|") : [];
    const gone = focused.current;
    if (!gone || list.includes(gone)) return;
    const a = document.activeElement;
    if (a && a !== document.body) return;
    const target = (selectedId && list.includes(selectedId) ? selectedId : list[0]) ?? null;
    if (target) box.current?.querySelector<HTMLElement>(`[data-approval-row="${CSS.escape(target)}"]`)?.focus();
  }, [idsKey, selectedId]);
  const tabId = [focusId, selectedId].find((id) => id && ids.includes(id)) ?? ids[0];
  // ↑/↓ (and Home/End) move focus between rows; Enter or Space on a row opens it (the row is a button).
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-approval-row]"));
    const at = rows.indexOf(e.target as HTMLElement);
    if (at < 0) return;
    const to = e.key === "ArrowDown" ? at + 1 : e.key === "ArrowUp" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    rows[Math.max(0, Math.min(rows.length - 1, to))]?.focus();
  };
  return (
    <div
      ref={box}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        const id = (e.target as HTMLElement).getAttribute("data-approval-row");
        focused.current = id;
        if (id) setFocusId(id);
      }}
      onBlur={(e) => {
        if (e.relatedTarget) focused.current = null;
      }}
    >
      {groups.map((g) => (
        <section key={g.key} aria-label={by === "desk" ? deskName(g.key as never) : tx(`urgency.${g.key}`)}>
          <h3 className="sticky top-0 z-[1] m-0 flex h-8 items-center gap-2 border-b border-hairline bg-subtle/95 px-4 text-[11.5px] font-semibold uppercase tracking-[0.04em] text-ink-3 backdrop-blur">
            <span aria-hidden="true" className={cn("size-1.5 rounded-full", DOT[urgencyTone(g.urgency)])} />
            {by === "desk" ? deskName(g.key as never) : tx(`urgency.${g.key}`)}
            <span className="font-normal tabular-nums text-ink-4">{g.items.length}</span>
          </h3>
          <ul className="m-0 list-none p-0">
            {g.items.map((a) => (
              <QueueRow key={a.id} a={a} selected={a.id === selectedId} tabbable={a.id === tabId} onSelect={() => onSelect(a.id)} now={now} aiOn={aiOn} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function QueueSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex flex-col gap-2 border-b border-hairline px-4 py-3.5">
          <div className="skeleton h-4 w-[85%] rounded" />
          <div className="skeleton h-3 w-1/2 rounded" />
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ recent decisions */

export interface RecentDecision {
  approval: Approval;
  at: number;
  undone?: boolean;
}

/** "Sending in 0:28 · Undo", then "Sent for you". Internal decisions read "Done" at once. */
export function UndoTray({ items, onUndo, onDismiss, onOpen, inline }: { items: RecentDecision[]; onUndo: (a: Approval) => void; onDismiss: (id: string) => void; onOpen: (id: string) => void; inline?: boolean }) {
  const { t, tx } = useAiT();
  const now = useNow(items.length ? 250 : 60_000);
  const [hover, setHover] = useState(false);
  const live = items.filter((d) => hover || now - d.at < Math.max(8_000, undoState(d.approval, d.at).remainingMs + 6_000) || undoState(d.approval, now).open);
  useEffect(() => {
    const stale = items.filter((d) => !live.includes(d));
    if (stale.length) {
      const id = setTimeout(() => stale.forEach((d) => onDismiss(d.approval.id)), 0);
      return () => clearTimeout(id);
    }
  }, [items, live, onDismiss]);
  if (!live.length) return null;
  return (
    <div className={inline ? "flex flex-col gap-2 border-t border-hairline p-3" : "pointer-events-none fixed inset-x-0 bottom-[max(16px,env(safe-area-inset-bottom))] z-40 flex flex-col items-center gap-2 px-4 max-shell:bottom-[calc(76px+env(safe-area-inset-bottom))]"} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      {live.slice(-3).map((d) => {
        const a = d.approval;
        const u = undoState(a, now);
        const status =
          d.undone || u.phase === "undone"
            ? t("approvals.undo.undone")
            : a.status === "rejected"
              ? t("approvals.tray.rejected")
              : u.phase === "sending"
                ? t("approvals.undo.sending", { time: clock(u.remainingMs) })
                : u.phase === "sent"
                  ? t("approvals.undo.sent")
                  : t("approvals.tray.done");
        return (
          <div key={a.id} role="status" className="pointer-events-auto flex w-full max-w-[560px] animate-up items-center gap-3 rounded-card bg-ink px-4 py-2.5 text-[13px] text-on-ink shadow-overlay" data-undo-tray={a.id}>
            {a.status === "rejected" || d.undone ? <IconClose size={13} className="shrink-0 opacity-70" /> : <IconCheck size={13} className="shrink-0 text-ok" />}
            <button type="button" onClick={() => onOpen(a.id)} className="min-w-0 flex-1 truncate text-start text-on-ink hover:underline">
              <span className="font-medium">{status}</span>
              <span className="opacity-70"> · {a.recipient.party_name ?? tx(`actions.${a.action_type}`)}</span>
            </button>
            {u.open && !d.undone && (
              <Button size="sm" variant="secondary" onClick={() => onUndo(a)} icon={<IconUndo size={12} />} className="shrink-0" data-testid="undo">
                {t("approvals.undo.undo")}
              </Button>
            )}
            <button type="button" aria-label={t("approvals.tray.dismiss")} onClick={() => onDismiss(a.id)} className="flex size-7 shrink-0 items-center justify-center rounded-md text-on-ink/70 hover:bg-on-ink/10 hover:text-on-ink max-md:size-11 pointer-coarse:size-11">
              <IconClose size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
