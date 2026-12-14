"use client";

// One task in a list (TSK-01 rows, HOM-01 "My tasks due"): complete box, title, record, due, checklist, owner.
import Link from "next/link";
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { formatDate, formatDateTime, formatRelative } from "@/lib/format";
import { Avatar, Tooltip } from "@/components/ui";
import { AiMark } from "@/components/ai";
import { IconCheck, IconClipboard, IconClock } from "@/components/ui/icons";
import { PRIORITY_TONE, isClosed, isOverdue, recordHref, type Task } from "@/lib/api/operations";
import { personName, type WorkspacePerson } from "@/lib/api/operations/hooks";

const DOT: Record<string, string> = { block: "bg-block", warn: "bg-warn", neutral: "bg-transparent", ok: "bg-ok", info: "bg-action" };

/** Due text and its tone: overdue (block), within 48 h (warn), later (muted). */
export function dueTone(t: Pick<Task, "status" | "due_at">, now: number): "block" | "warn" | "neutral" {
  if (!t.due_at || isClosed(t.status)) return "neutral";
  if (isOverdue(t, now)) return "block";
  return Date.parse(t.due_at) - now <= 48 * 3_600_000 ? "warn" : "neutral";
}

export function CompleteBox({ task, disabled, onToggle, size = "md" }: { task: Pick<Task, "title" | "status">; disabled?: boolean; onToggle: () => void; size?: "sm" | "md" }) {
  const t = useT("tasks");
  const done = task.status === "done";
  const cancelled = task.status === "cancelled";
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={done ? t("row.reopen", { title: task.title }) : t("row.complete", { title: task.title })}
      disabled={disabled || cancelled}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className={cn(
        "press group/box hit flex shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors disabled:cursor-default",
        size === "sm" ? "size-4" : "size-[18px]",
        done ? "border-ok bg-ok text-on-status" : "border-ink-5 bg-panel text-transparent hover:border-ok hover:text-ok",
        disabled && !done && "border-ink-6 hover:border-ink-6 hover:text-transparent",
      )}
    >
      <IconCheck size={size === "sm" ? 10 : 11} strokeWidth={3} />
    </button>
  );
}

export interface TaskRowProps {
  task: Task;
  people: readonly WorkspacePerson[] | undefined;
  now: number;
  readOnly?: boolean;
  active?: boolean;
  selected?: boolean;
  /** Show the selection box (TSK-01 bulk). */
  selectable?: boolean;
  /** Some rows are selected: keep every box visible. */
  selectionActive?: boolean;
  onSelect?: (on: boolean, shift: boolean) => void;
  onToggle: () => void;
  onOpen: () => void;
  /** Hide the record chip (when grouped by record). */
  hideRecord?: boolean;
  compact?: boolean;
  /** Swipe right to complete on touch (HOM-02, TSK-01 phone). */
  swipe?: boolean;
  trailing?: ReactNode;
}

export function TaskRow({ task, people, now, readOnly, active, selected, selectable, selectionActive, onSelect, onToggle, onOpen, hideRecord, compact, swipe, trailing }: TaskRowProps) {
  const t = useT("tasks");
  const tone = dueTone(task, now);
  const owner = personName(people, task.assignee_user_id);
  const href = task.subject ? recordHref(task.subject.type, task.subject.id) : recordHref(task.subject_type, task.subject_id);
  const closed = isClosed(task.status);
  const prio = PRIORITY_TONE[task.priority];

  const row = (
    <div
      data-task-id={task.id}
      data-active={active || undefined}
      tabIndex={-1}
      onClick={onOpen}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key === "Enter" && e.target === e.currentTarget) onOpen();
      }}
      className={cn(
        "group/task relative flex cursor-pointer items-center gap-3 border-b border-line-soft bg-panel px-3 outline-none transition-colors last:border-b-0 hover:bg-subtle",
        compact ? "min-h-11 py-2" : "min-h-[52px] py-2.5 max-md:min-h-16",
        (active || selected) && "bg-action-tint/50 hover:bg-action-tint/60",
        active && "before:absolute before:inset-y-1.5 before:start-0 before:w-0.5 before:rounded-full before:bg-action",
      )}
    >
      {selectable && !readOnly && (
        // On touch there is no hover: the box shows, and the label around it is the 44 px target.
        <label onClick={(e) => e.stopPropagation()} className={cn("flex cursor-pointer items-center justify-center transition-opacity max-md:hidden pointer-coarse:-mx-3 pointer-coarse:size-11 pointer-coarse:opacity-100", !selected && !selectionActive && "opacity-0 focus-within:opacity-100 group-hover/task:opacity-100")}>
          <input
            type="checkbox"
            checked={!!selected}
            aria-label={t("row.select", { title: task.title })}
            onClick={(e) => {
              e.stopPropagation();
              onSelect?.(!selected, e.shiftKey);
            }}
            onChange={() => undefined}
            className="size-3.5 cursor-pointer accent-[var(--color-action)]"
          />
        </label>
      )}
      <span className="flex touch:mx-1">
        <CompleteBox task={task} disabled={readOnly} onToggle={onToggle} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={cn("flex min-w-0 items-center gap-1.5 text-[13.5px] leading-5", closed ? "text-ink-4 line-through decoration-ink-6" : "text-ink")}>
          {task.source === "ai" && (
            <Tooltip content={t("source.ai")}>
              <span className="inline-flex">
                <AiMark size={13} title={t("source.ai")} />
              </span>
            </Tooltip>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen();
            }}
            className="min-w-0 truncate rounded-[3px] touch:min-h-11 touch:min-w-11 text-start outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            {task.title}
          </button>
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] text-ink-4">
          {!hideRecord && task.subject && (
            href ? (
              <Link href={href} onClick={(e) => e.stopPropagation()} className="mono inline-flex max-w-[180px] items-center truncate rounded-[5px] text-[11.5px] text-ink-3 hover:text-action max-md:min-h-6 pointer-coarse:min-h-6">
                {task.subject.label}
              </Link>
            ) : (
              <span className="mono truncate text-[11.5px]">{task.subject.label}</span>
            )
          )}
          {task.due_at && (
            <Tooltip content={formatDateTime(task.due_at, { zone: true })}>
              <span className={cn("inline-flex items-center gap-1 tabular", tone === "block" ? "font-medium text-block-ink" : tone === "warn" ? "text-warn-ink" : "")} suppressHydrationWarning>
                <IconClock size={11} />
                {tone === "block" ? t("row.overdue", { when: formatRelative(task.due_at, now) }) : formatRelative(task.due_at, now)}
              </span>
            </Tooltip>
          )}
          {task.checklist_total > 0 && (
            <span className="inline-flex items-center gap-1 tabular" aria-label={t("row.checklistLabel", { done: task.checklist_done, total: task.checklist_total })}>
              <IconClipboard size={11} />
              {task.checklist_done}/{task.checklist_total}
            </span>
          )}
          {task.status !== "open" && task.status !== "done" && <span className={cn(task.status === "blocked" ? "text-block-ink" : "text-ink-3")}>{t(`status.${task.status}`)}</span>}
          {task.archived_at && <span className="text-ink-4">{t("row.archived")}</span>}
        </span>
      </span>
      {!compact && (
        // Wide screens: due date and priority get their own aligned columns instead of hiding in the meta line.
        <>
          <span className="hidden w-[132px] shrink-0 text-end text-[12px] tabular text-ink-3 xl:block" suppressHydrationWarning>
            {task.due_at ? formatDate(task.due_at, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : <span className="text-ink-5">{t("row.noDue")}</span>}
          </span>
          <span className="hidden w-[76px] shrink-0 items-center gap-1.5 text-[12px] text-ink-3 xl:inline-flex">
            {!closed && prio !== "neutral" && <span className={cn("size-1.5 shrink-0 rounded-full", DOT[prio])} aria-hidden="true" />}
            <span className={cn("truncate", prio === "neutral" && "text-ink-4")}>{t(`priority.${task.priority}`)}</span>
          </span>
        </>
      )}
      {prio !== "neutral" && !closed && (
        <span className={cn("flex items-center", !compact && "xl:hidden")}>
          <span className={cn("size-1.5 rounded-full", DOT[prio])} role="img" aria-label={t(`priority.${task.priority}`)} title={t(`priority.${task.priority}`)} />
        </span>
      )}
      {trailing}
      {!compact && (
        <span className="hidden w-[112px] shrink-0 truncate text-end text-[12px] text-ink-3 2xl:block">{owner ?? (task.assignee_type === "ai" ? t("row.aiOwner") : t("row.unassigned"))}</span>
      )}
      <span className="flex w-6 justify-end">
        {owner ? (
          <Tooltip content={owner}>
            <span className="inline-flex">
              <Avatar name={owner} size="xs" />
            </span>
          </Tooltip>
        ) : task.assignee_type === "ai" ? (
          <AiMark size={16} title={t("row.aiOwner")} />
        ) : (
          <span className="size-5 rounded-full border border-dashed border-ink-6" title={t("row.unassigned")} aria-label={t("row.unassigned")} />
        )}
      </span>
    </div>
  );

  if (!swipe || readOnly || closed) return row;
  return <SwipeToComplete onComplete={onToggle} label={t("row.swipeHint")}>{row}</SwipeToComplete>;
}

/** Touch: drag a row right past the threshold to complete it (mouse and keyboard use the box). */
function SwipeToComplete({ children, onComplete, label }: { children: ReactNode; onComplete: () => void; label: string }) {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; id: number; locked: boolean | null } | null>(null);
  const THRESHOLD = 96;
  const down = (e: PointerEvent) => {
    if (e.pointerType !== "touch") return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, locked: null };
  };
  const move = (e: PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const x = e.clientX - s.x;
    const y = e.clientY - s.y;
    if (s.locked === null && (Math.abs(x) > 8 || Math.abs(y) > 8)) s.locked = Math.abs(x) > Math.abs(y) && x > 0;
    if (s.locked) setDx(Math.max(0, Math.min(x, 160)));
  };
  const up = () => {
    const done = dx >= THRESHOLD;
    start.current = null;
    setDx(0);
    if (done) onComplete();
  };
  return (
    <div className="relative overflow-hidden" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} style={{ touchAction: "pan-y" }}>
      <div aria-hidden="true" className={cn("absolute inset-0 flex items-center gap-2 bg-ok-tint ps-4 text-[12.5px] font-medium text-ok-ink transition-opacity", dx > 0 ? "opacity-100" : "opacity-0")}>
        <IconCheck size={14} strokeWidth={2.5} />
        {label}
      </div>
      <div className={cn("relative", dx === 0 && "transition-transform duration-200 ease-[var(--ease-out-expo)]")} style={{ transform: `translateX(${dx}px)` }}>
        {children}
      </div>
    </div>
  );
}
