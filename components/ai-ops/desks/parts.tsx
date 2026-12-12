"use client";

/** Desk pieces shared by the desks overview, a desk page and the case view (plan §6.5, AI-10, AI-11). */
import Link from "next/link";
import type { ReactNode } from "react";
import { useSetDeskMode, type DeskCase, type DeskKey, type DeskTurn, type FeatureMode, type OpenItem } from "@/lib/api/desks";
import { attribution, budgetState, itemTone, planProgress, turnHeadline, unmetDependencies } from "@/lib/api/desks/logic";
import { useErrorText } from "@/lib/i18n/errors";
import { compareDecimal } from "@/lib/api/autonomy/logic/decimal";
import { formatCountdown, formatRelative } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/cn";
import { AiMark } from "@/components/ai";
import { Segmented, Tooltip, useToast } from "@/components/ui";
import { IconCheck, IconClock, IconPause } from "@/components/ui/icons";
import { Chip, Meter, useAiT, useDeskName, usd } from "../shared";

export const ITEM_TONE_CHIP = { ok: "ok", warn: "warn", block: "block", neutral: "neutral" } as const;

export function ModeChip({ mode }: { mode: FeatureMode }) {
  const { tx } = useAiT();
  return (
    <Chip tone={mode === "on" ? "ok" : mode === "shadow" ? "ai" : "neutral"} icon={mode === "shadow" ? <AiMark size={10} /> : undefined}>
      {tx(`modes.${mode}`)}
    </Chip>
  );
}

/** Off · Shadow mode · On, for admins (settings:manage). */
export function ModeControl({ desk, mode, disabled }: { desk: DeskKey; mode: FeatureMode; disabled?: boolean }) {
  const { t, tx } = useAiT();
  const set = useSetDeskMode();
  const toast = useToast();
  const errorText = useErrorText();
  const deskName = useDeskName();
  return (
    <Segmented
      label={t("desks.modeFor", { desk: deskName(desk) })}
      value={mode}
      size="sm"
      onChange={(m) =>
        !disabled &&
        set.mutate(
          { desk, mode: m },
          {
            onSuccess: () => toast(t("desks.modeSet", { desk: deskName(desk), mode: tx(`modes.${m}`) }), { tone: "ok" }),
            onError: (e) => toast(errorText(e), { tone: "block" }),
          },
        )
      }
      items={(["off", "shadow", "on"] as const).map((m) => ({ key: m, label: tx(`modes.${m}`), disabled }))}
    />
  );
}

export function PlanMeter({ items }: { items: OpenItem[] }) {
  const { t } = useAiT();
  const p = planProgress(items);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <Meter value={p.percent} tone={p.blocked ? "warn" : "ok"} label={t("desks.progress", { done: p.done, total: p.total })} className="w-24 shrink-0" />
      <span className="whitespace-nowrap text-[12px] tabular-nums text-ink-4">{t("desks.progress", { done: p.done, total: p.total })}</span>
      {p.waiting > 0 && <span className="whitespace-nowrap text-[12px] font-medium text-warn-ink">{t("desks.waitingCount", { count: p.waiting })}</span>}
    </div>
  );
}

export function BudgetMeter({ c }: { c: Pick<DeskCase, "spent_usd_month" | "budget_usd_month"> }) {
  const { t } = useAiT();
  const b = budgetState(c);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <Meter value={b.percent ?? 0} tone={b.over ? "block" : b.nearly ? "warn" : "action"} label={t("desks.budget", { spent: usd(b.spent), budget: usd(b.budget) })} className="w-16 shrink-0" />
      <span className={cn("text-[12px] tabular-nums", b.over ? "font-medium text-block-ink" : b.nearly ? "text-warn-ink" : "text-ink-4")}>{t("desks.budget", { spent: usd(b.spent), budget: usd(b.budget) })}</span>
    </div>
  );
}

/** A case in "Working on": record, plan progress, next wake, budget, paused by. */
export function CaseRow({ c, showDesk }: { c: DeskCase; showDesk?: boolean }) {
  const { t, tx } = useAiT();
  const deskName = useDeskName();
  const now = useNow(60_000);
  return (
    <li>
      <Link href={`/ai/desks/cases/${c.id}`} className="grid gap-x-6 gap-y-2 px-4 py-3 text-inherit transition-colors hover:bg-subtle hover:text-inherit md:grid-cols-[minmax(0,1fr)_17.5rem] md:items-center" data-case={c.id}>
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={c.subject_ref ? "mono text-[12.5px] font-medium text-ink" : "text-[12.5px] text-ink-4"}>{c.subject_ref || t("desks.linkHidden")}</span>
            {showDesk && <span className="text-[12px] text-ink-4">{deskName(c.desk)}</span>}
            {c.status !== "active" && <Chip tone={c.status === "paused" ? "warn" : "neutral"} icon={c.status === "paused" ? <IconPause size={10} /> : undefined}>{tx(`desks.caseStatuses.${c.status}`)}</Chip>}
            {c.status === "paused" && c.paused_by_name ? (
              <span className="text-[12px] text-ink-4">{t("desks.paused", { name: c.paused_by_name })}</span>
            ) : c.next_wake_at ? (
              <span className="inline-flex items-center gap-1 whitespace-nowrap text-[12px] text-ink-4">
                <IconClock size={11} />
                {t("desks.nextWake", { when: formatRelative(c.next_wake_at, now) })}
              </span>
            ) : null}
          </span>
          <span className="mt-0.5 block truncate text-[13px] text-ink-2">{c.subject_label}</span>
        </span>
        <PlanMeter items={c.open_items} />
      </Link>
    </li>
  );
}

// --- #367 waiting on the bank
/** `waiting_on` values with their own label; any other value reads "Waiting on <the word, lowercase>". */
const WAITING_ON_KNOWN = new Set(["bank"]);
// --- end #367

/** One plan step: state, due, what it waits for, the next action, attribution once done. */
export function PlanItemRow({ item, all, now, deskLabel, children }: { item: OpenItem; all: OpenItem[]; now: number; deskLabel: string; children?: ReactNode }) {
  const { t, tx } = useAiT();
  const tone = itemTone(item, now);
  const waits = unmetDependencies(item, all);
  const att = attribution(item);
  const due = item.due_at && item.state !== "done" ? formatCountdown(item.due_at, now) : null;
  return (
    <li className="relative flex gap-3 py-3 ps-1" data-plan-item={item.id} data-state={item.state}>
      <span aria-hidden="true" className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border", item.state === "done" ? "border-ok bg-ok text-on-status" : tone === "block" ? "border-block bg-block-tint" : tone === "warn" ? "border-warn bg-warn-tint" : "border-line bg-panel")}>
        {item.state === "done" && <IconCheck size={11} />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={cn("text-[13.5px] font-medium leading-5", item.state === "done" ? "text-ink-3" : "text-ink")}>{item.title}</span>
          <Chip tone={ITEM_TONE_CHIP[tone]} className="h-5">
            {tx(`desks.itemStates.${item.state}`)}
          </Chip>
          {due && <span className={cn("text-[12px] tabular-nums", due.tone === "block" ? "font-medium text-block-ink" : due.tone === "warn" ? "text-warn-ink" : "text-ink-4")}>{due.missed ? t("desks.overdue", { time: due.text }) : t("desks.due", { time: due.text })}</span>}
        </div>
        {/* --- #367 waiting on the bank */}
        {item.waiting_on && item.state !== "done" && (
          <p className="m-0 mt-0.5 text-[12px] text-ink-3" data-waiting-on={item.waiting_on}>
            {WAITING_ON_KNOWN.has(item.waiting_on) ? tx(`desks.waitingOn.${item.waiting_on}`) : t("desks.waitingOnOther", { who: item.waiting_on.toLowerCase() })}
          </p>
        )}
        {/* --- end #367 */}
        {waits.length > 0 && <p className="m-0 mt-0.5 text-[12px] text-ink-4">{t("desks.waitsFor", { steps: waits.map((w) => w.title).join("; ") })}</p>}
        {item.state === "scheduled" && item.scheduled_for && <p className="m-0 mt-0.5 text-[12px] text-ink-4">{t("desks.scheduledFor", { when: formatRelative(item.scheduled_for, now) })}</p>}
        {item.next_action && item.state !== "done" && (
          <p className="m-0 mt-0.5 text-[12px] text-ink-3">
            <span className="text-ink-4">{t("desks.nextAction")} </span>
            {item.next_action.label}
          </p>
        )}
        {att && (
          <p className="m-0 mt-0.5 text-[12px] text-ink-3">
            {att.byDesk && att.approver ? t("approvals.proposedBy", { desk: deskLabel, name: att.approver }) : att.byDesk ? t("desks.doneByDesk", { desk: deskLabel }) : t("desks.doneBy", { name: att.approver ?? "" })}
          </p>
        )}
        {children}
      </div>
    </li>
  );
}

/** One turn: what started it, what it chose (or why nothing), whether a model was used, cost. */
export function TurnRow({ turn, showCase }: { turn: DeskTurn; showCase?: boolean }) {
  const { t, tx } = useAiT();
  const now = useNow(60_000);
  const h = turnHeadline(turn);
  const tone = h.kind === "failed" ? "block" : h.kind === "stale" ? "warn" : h.kind === "dry_run" ? "ai" : h.kind === "proposed" ? "info" : "neutral";
  return (
    <li className="flex gap-3 px-4 py-3" data-turn={turn.id}>
      <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-ink-5" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-4">
          <Chip tone={tone} className="h-5">
            {tx(`desks.turnKinds.${h.kind}`)}
          </Chip>
          {showCase && turn.subject_ref && <span className="mono whitespace-nowrap text-ink-3">{turn.subject_ref}</span>}
          <time dateTime={turn.started_at} className="ms-auto tabular-nums" suppressHydrationWarning>
            {formatRelative(turn.started_at, now)}
          </time>
        </div>
        <p className="m-0 mt-1 text-[13px] leading-5 text-ink">{h.label}</p>
        <p className="m-0 mt-0.5 text-[12px] text-ink-4">
          {h.kind !== "stale" && h.kind !== "failed" && h.kind !== "skipped" && <>{t("desks.trigger", { trigger: turn.trigger.label })} · </>}
          {turn.used_model ? t("desks.usedModel") : t("desks.noModel")}
          {compareDecimal(turn.cost_usd, "0") > 0 && <span className="tabular-nums"> · {usd(turn.cost_usd, 4)}</span>}
        </p>
        {turn.note && <p className="m-0 mt-1 rounded-md bg-subtle px-2.5 py-1.5 text-[12.5px] text-ink-3">{turn.note}</p>}
        {turn.ai_run_id && (
          <Link href={`/ai/activity/${turn.ai_run_id}`} className="hit mt-1 inline-block text-[12px]">
            {t("desks.openRun")}
          </Link>
        )}
      </div>
    </li>
  );
}

export function RefusalTip({ text, children }: { text: string | null; children: ReactNode }) {
  return text ? (
    <Tooltip content={text}>
      <span className="inline-flex">{children}</span>
    </Tooltip>
  ) : (
    <>{children}</>
  );
}
