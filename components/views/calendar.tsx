"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { Tone } from "@/lib/api/core/types";
import { addDays, addMonths, dayKey, daysOf, formatDay, monthGrid, monthStart, weekStart } from "@/lib/dates";
import { formatTime, weekdayNames } from "@/lib/format";
import { cn } from "@/lib/cn";
import { usePatternsT, type PatternsT } from "@/components/patterns/i18n";

export interface CalendarEvent {
  id: string;
  /** An ISO instant (shown at its tenant-time clock) or a plain YYYY-MM-DD day (all day). */
  at: string;
  title: string;
  /** Small mono line, e.g. a reference. */
  meta?: string;
  tone: Tone;
  href?: string;
  onOpen?: () => void;
}

const EVENT: Record<Tone, string> = {
  block: "border-block bg-block-tint",
  warn: "border-warn bg-warn-tint",
  info: "border-action bg-action-tint",
  ok: "border-ok bg-ok-tint",
  neutral: "border-ink-4 bg-canvas",
};
const EVENT_TEXT: Record<Tone, string> = { block: "text-block-ink", warn: "text-warn-ink", info: "text-action", ok: "text-ok-ink", neutral: "text-ink-3" };
const DOT: Record<Tone, string> = { block: "bg-block", warn: "bg-warn", info: "bg-action", ok: "bg-ok", neutral: "bg-ink-4" };

const isDay = (at: string) => /^\d{4}-\d{2}-\d{2}$/.test(at);
const dayOf = (e: CalendarEvent) => (isDay(e.at) ? e.at : dayKey(e.at));
const timeOf = (e: CalendarEvent, t: PatternsT) => (isDay(e.at) ? t("viewsUi.calendar.allDay") : formatTime(e.at));

function EventChip({ e, compact }: { e: CalendarEvent; compact?: boolean }) {
  const t = usePatternsT();
  const cls = cn("lift flex w-full flex-col gap-[3px] rounded-control border-s-[3px] px-[9px] py-[7px] text-start text-ink hover:text-ink", EVENT[e.tone], compact && "gap-0 py-1");
  const body = (
    <>
      {!compact && <span className={cn("mono text-[11px] font-semibold", EVENT_TEXT[e.tone])}>{timeOf(e, t)}</span>}
      <span className={cn("leading-[1.35]", compact ? "truncate text-[11.5px]" : "text-[12px]")}>{e.title}</span>
      {e.meta && !compact && <span className="mono text-[11px] text-ink-4">{e.meta}</span>}
    </>
  );
  return e.href ? (
    <Link href={e.href} className={cls} title={compact ? `${timeOf(e, t)} · ${e.title}` : undefined}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={e.onOpen} className={cls} title={compact ? `${timeOf(e, t)} · ${e.title}` : undefined}>
      {body}
    </button>
  );
}

/** Week / month calendar shared by every list page. Days are in the tenant's time zone. */
export function Calendar({ label, events, now, caption, defaultMode = "week", onRangeChange }: { label: string; events: CalendarEvent[]; now: number; caption?: string; defaultMode?: "week" | "month"; onRangeChange?: (range: { from: string; to: string }) => void }) {
  const t = usePatternsT();
  const DOW = weekdayNames("short");
  const today = dayKey(now);
  const [mode, setMode] = useState<"week" | "month">(defaultMode);
  const [anchor, setAnchor] = useState(today);
  const [picked, setPicked] = useState<string | null>(null);

  const byDay = useMemo(() => {
    const m = new Map<string, CalendarEvent[]>();
    for (const e of events) {
      const d = dayOf(e);
      m.set(d, [...(m.get(d) ?? []), e]);
    }
    for (const list of m.values()) list.sort((a, b) => (isDay(a.at) ? -1 : Date.parse(a.at)) - (isDay(b.at) ? -1 : Date.parse(b.at)));
    return m;
  }, [events]);

  const week = weekStart(anchor);
  const days = mode === "week" ? daysOf(week, 7) : monthGrid(anchor);
  const month = anchor.slice(0, 7);
  // Tell the page which days are on screen (the month's first to last day, or the week's) so it can fetch just those.
  const from = mode === "week" ? week : monthStart(anchor);
  const to = mode === "week" ? addDays(week, 6) : addDays(addMonths(monthStart(anchor), 1), -1);
  useEffect(() => onRangeChange?.({ from, to }), [onRangeChange, from, to]);
  const title =
    mode === "week" ? `${formatDay(week)} – ${formatDay(addDays(week, 6), { day: "numeric", month: "short", year: "numeric" })}` : formatDay(monthStart(anchor), { month: "long", year: "numeric" });
  const go = (d: number) => setAnchor((a) => (mode === "week" ? addDays(weekStart(a), d * 7) : addMonths(a, d)));
  const inView = days.includes(today) && (mode === "week" || today.slice(0, 7) === month);
  const btn = "press flex size-[30px] items-center justify-center rounded-control border border-control bg-panel text-ink-2 hover:bg-subtle touch:size-11";
  const pickedDay = picked && days.includes(picked) ? picked : null;

  return (
    <section aria-label={label} className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <button type="button" aria-label={mode === "week" ? t("viewsUi.calendar.prevWeek") : t("viewsUi.calendar.prevMonth")} onClick={() => go(-1)} className={btn}>
            <span aria-hidden="true" className="inline-block rtl:-scale-x-100">‹</span>
          </button>
          <h2 className="m-0 min-w-[150px] text-center text-[14px] font-semibold" aria-live="polite">
            {title}
          </h2>
          <button type="button" aria-label={mode === "week" ? t("viewsUi.calendar.nextWeek") : t("viewsUi.calendar.nextMonth")} onClick={() => go(1)} className={btn}>
            <span aria-hidden="true" className="inline-block rtl:-scale-x-100">›</span>
          </button>
          {!inView && (
            <button type="button" onClick={() => setAnchor(today)} className="ms-1 text-[12.5px] font-medium text-action hover:underline touch:min-h-11">
              {t("viewsUi.today")}
            </button>
          )}
        </div>
        <div className="flex items-center gap-3">
          {caption && <span className="text-[12.5px] text-ink-4 max-md:hidden">{caption}</span>}
          <div role="group" aria-label={t("viewsUi.calendar.range")} className="flex gap-0.5 rounded-control bg-canvas p-[3px]">
            {(["week", "month"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={cn("relative h-6 rounded-md px-2.5 text-[12px] capitalize touch:after:absolute touch:after:-inset-y-2.5 touch:after:inset-x-0", mode === m ? "bg-panel font-medium text-ink shadow-tab" : "text-ink-3 hover:text-ink")}
              >
                {t(`viewsUi.calendar.${m}`)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {mode === "week" ? (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-7">
          {days.map((d, i) => {
            const isToday = d === today;
            const list = byDay.get(d) ?? [];
            return (
              <div key={d} role="group" aria-label={t("viewsUi.calendar.dayLabel", { day: `${DOW[i]} ${formatDay(d)}`, today: isToday ? "yes" : "no", count: list.length })} className={cn("flex flex-col gap-2 rounded-card border p-2.5 md:min-h-[220px]", isToday ? "border-action-line bg-action-tint/40" : "border-hairline bg-panel")}>
                <div className="flex items-baseline justify-between">
                  <span className="text-[12px] text-ink-4">{DOW[i]}</span>
                  <span className={cn("mono text-[18px]", isToday ? "font-bold text-action" : "font-medium text-ink")}>{Number(d.slice(8, 10))}</span>
                </div>
                {list.map((e) => (
                  <EventChip key={e.id} e={e} />
                ))}
                {list.length === 0 && <span className="mt-1 text-[12px] text-ink-4">{t("viewsUi.calendar.nothingDue")}</span>}
              </div>
            );
          })}
        </div>
      ) : (
        <>
          <div className="overflow-hidden rounded-card border border-hairline bg-panel">
            <div className="grid grid-cols-7 border-b border-line-soft bg-subtle">
              {DOW.map((d) => (
                <span key={d} className="px-2 py-1.5 text-[11.5px] text-ink-4">
                  {d}
                </span>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {days.map((d) => {
                const list = byDay.get(d) ?? [];
                const out = d.slice(0, 7) !== month;
                const isToday = d === today;
                return (
                  <div key={d} className={cn("flex min-h-[64px] flex-col gap-1 border-b border-e border-line-soft p-1.5 md:min-h-[112px] [&:nth-child(7n)]:border-e-0", out && "bg-sunken", pickedDay === d && "bg-action-tint")}>
                    <button
                      type="button"
                      onClick={() => setPicked(d)}
                      aria-label={t("viewsUi.calendar.dayLabel", { day: formatDay(d, { weekday: "long", day: "numeric", month: "long" }), today: isToday ? "yes" : "no", count: list.length })}
                      className={cn("mono flex size-6 items-center justify-center self-end rounded-full text-[12px] max-md:size-8", isToday ? "bg-action font-semibold text-on-action" : out ? "text-ink-5" : "text-ink-2 hover:bg-canvas")}
                    >
                      {Number(d.slice(8, 10))}
                    </button>
                    <div className="flex flex-col gap-1 max-md:hidden">
                      {list.slice(0, 3).map((e) => (
                        <EventChip key={e.id} e={e} compact />
                      ))}
                      {list.length > 3 && (
                        <button type="button" onClick={() => setPicked(d)} className="text-start text-[11.5px] font-medium text-action hover:underline">
                          {t("viewsUi.calendar.more", { count: list.length - 3 })}
                        </button>
                      )}
                    </div>
                    {list.length > 0 && (
                      <span className="flex flex-wrap justify-center gap-0.5 md:hidden" aria-hidden="true">
                        {list.slice(0, 4).map((e) => (
                          <span key={e.id} className={cn("size-1.5 rounded-full", DOT[e.tone])} />
                        ))}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          {pickedDay && (
            <div role="region" aria-label={t("viewsUi.calendar.itemsOn", { day: formatDay(pickedDay) })} className="flex flex-col gap-2 rounded-card border border-hairline bg-panel p-3">
              <div className="flex items-center justify-between">
                <h3 className="m-0 text-[13px] font-semibold">{formatDay(pickedDay, { weekday: "long", day: "numeric", month: "long" })}</h3>
                <button type="button" onClick={() => setPicked(null)} className="text-[12.5px] text-ink-3 hover:text-ink touch:min-h-11">
                  {t("common.close")}
                </button>
              </div>
              {(byDay.get(pickedDay) ?? []).map((e) => (
                <EventChip key={e.id} e={e} />
              ))}
              {(byDay.get(pickedDay) ?? []).length === 0 && <span className="text-[12.5px] text-ink-4">{t("viewsUi.calendar.nothingDue")}</span>}
            </div>
          )}
        </>
      )}
    </section>
  );
}
