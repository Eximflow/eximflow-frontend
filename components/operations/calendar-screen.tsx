// CAL-01 Deadlines calendar
"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { usePermission } from "@/lib/permissions";
import { useNow } from "@/lib/use-now";
import { formatDate, formatInZones, formatTime, getFirstDayOfWeek, weekdayNames } from "@/lib/format";
import { getLocaleContext } from "@/lib/locale-context";
import { usePhone } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { useShortcut } from "@/components/shell/shortcuts";
import { Button, EmptyState, ErrorState, IconButton, Segmented, Tooltip } from "@/components/ui";
import { IconCheck, IconChevronLeft, IconChevronRight } from "@/components/ui/icons";
import { CALENDAR_TONE, addDaysTo, dayIn, eventsByDay, monthRange, recordHref, type CalendarEvent, type CalendarEventKind } from "@/lib/api/operations";
import { useCalendar } from "@/lib/api/operations/hooks";
import { dayLabel } from "./shared";

const KINDS: CalendarEventKind[] = ["cutoff", "etd", "eta", "lc_presentation", "lc_expiry", "guarantee_expiry", "bank_maturity", "payment_due", "realisation_due", "licence_expiry", "certificate_expiry", "task_due"];
const DOT = { block: "bg-block", warn: "bg-warn", ok: "bg-ok", info: "bg-action", neutral: "bg-ink-5" } as const;
const CHIP = {
  block: "border-s-block bg-block-tint/60",
  warn: "border-s-warn bg-warn-tint/60",
  ok: "border-s-ok bg-ok-tint/60",
  info: "border-s-action bg-action-tint/60",
  neutral: "border-s-ink-5 bg-canvas",
} as const;

function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export function CalendarScreen() {
  const t = useT("home");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const phone = usePhone();
  const now = useNow(60_000);
  const tz = (getLocaleContext().workspaceTimeZone ?? getLocaleContext().timeZone);
  const today = dayIn(now, tz);
  const month = /^\d{4}-\d{2}$/.test(params.get("month") ?? "") ? params.get("month")! : today.slice(0, 7);
  const finance = usePermission("finance:read");
  const visibleKinds = useMemo(() => KINDS.filter((k) => finance || k !== "bank_maturity"), [finance]);
  const kinds = useMemo(() => (params.get("kind") ?? "").split(",").filter((k): k is CalendarEventKind => (visibleKinds as string[]).includes(k)), [params, visibleKinds]);
  const view = (params.get("view") as "month" | "agenda" | null) ?? (phone ? "agenda" : "month");
  const picked = params.get("day");

  const firstDay = getFirstDayOfWeek();
  const range = monthRange(`${month}-01`, tz, firstDay);
  const cal = useCalendar({ from: range.from, to: range.to, kinds: kinds.length ? kinds : undefined });
  const events = (cal.data?.items ?? []).filter((e) => finance || e.kind !== "bank_maturity");
  const byDay = eventsByDay(events, tz);

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
  };
  const toggleKind = (k: CalendarEventKind) => {
    const on = kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k];
    set({ kind: on.join(",") || null });
  };

  useShortcut({ id: "calendar-prev", keys: "[", group: "lists", label: t("calendar.prev"), run: () => set({ month: shiftMonth(month, -1), day: null }) });
  useShortcut({ id: "calendar-next", keys: "]", group: "lists", label: t("calendar.next"), run: () => set({ month: shiftMonth(month, 1), day: null }) });
  useShortcut({ id: "calendar-today", keys: "t", group: "lists", label: t("calendar.today"), run: () => set({ month: null, day: today }) });

  const monthTitle = formatDate(`${month}-15T12:00:00Z`, { month: "long", year: "numeric" }, "UTC");
  // The viewer's week start (workspace locale, or their own choice in Settings › Profile).
  const weekdays = weekdayNames("short", firstDay);
  const total = events.length;
  const selected = picked && byDay.get(picked) ? picked : null;

  return (
    <div data-screen="CAL-01" className="flex min-w-0 flex-col">
      <PageHeader
        title={t("calendar.title")}
        meta={t("calendar.meta")}
        actions={
          <Segmented
            label={t("calendar.viewLabel")}
            value={view}
            onChange={(v) => set({ view: v })}
            items={[
              { key: "month", label: t("calendar.month") },
              { key: "agenda", label: t("calendar.agenda") },
            ]}
          />
        }
      />
      <PageBody>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            <IconButton label={t("calendar.prev")} icon={<IconChevronLeft size={16} className="rtl:-scale-x-100" />} onClick={() => set({ month: shiftMonth(month, -1), day: null })} shortcut="[" />
            <IconButton label={t("calendar.next")} icon={<IconChevronRight size={16} className="rtl:-scale-x-100" />} onClick={() => set({ month: shiftMonth(month, 1), day: null })} shortcut="]" />
            <h2 className="m-0 ms-1.5 text-heading tabular" aria-live="polite">
              {monthTitle}
            </h2>
            {month !== today.slice(0, 7) && (
              <Button variant="ghost" size="sm" className="ms-1" onClick={() => set({ month: null, day: today })}>
                {t("calendar.today")}
              </Button>
            )}
          </div>
          <p className="m-0 text-[12.5px] text-ink-4">{cal.isFetching && !cal.data ? " " : t("calendar.count", { count: total })}</p>
        </div>

        <div role="group" aria-label={t("calendar.kindsLabel")} className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
          {visibleKinds.map((k) => {
            const on = kinds.includes(k);
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() => toggleKind(k)}
                className={cn(
                  "press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[12.5px] transition-colors max-md:h-11 pointer-coarse:h-11",
                  on ? "border-ink bg-ink text-on-ink" : "border-line bg-panel text-ink-2 hover:border-ink-6",
                )}
              >
                <span className={cn("size-1.5 rounded-full", DOT[CALENDAR_TONE[k]])} aria-hidden="true" />
                {t(`calendar.kinds.${k}`)}
              </button>
            );
          })}
          {kinds.length > 0 && (
            <button type="button" onClick={() => set({ kind: null })} className="h-7 shrink-0 rounded-full px-2.5 text-[12.5px] text-action hover:text-action-hover max-md:h-11 pointer-coarse:h-11">
              {t("calendar.clearKinds")}
            </button>
          )}
        </div>

        {cal.isError ? (
          <ErrorState error={cal.error} onRetry={() => cal.refetch()} />
        ) : view === "agenda" ? (
          <Agenda days={range.days.filter((d) => d.startsWith(month))} byDay={byDay} loading={cal.isLoading} today={today} now={now} tz={tz} />
        ) : (
          <div className="grid gap-4 wide:grid-cols-[1fr_320px]">
            <div className="self-start overflow-hidden rounded-card border border-hairline bg-panel shadow-raise">
              <div aria-hidden="true" className="grid grid-cols-7 border-b border-line-soft bg-subtle">
                {weekdays.map((w) => (
                  <div key={w} className="px-2 py-2 text-[11.5px] font-medium text-ink-4">
                    {w}
                  </div>
                ))}
              </div>
              <div role="group" aria-label={monthTitle} className="grid grid-cols-7">
                {range.days.map((d) => {
                  const list = byDay.get(d) ?? [];
                  const outside = !d.startsWith(month);
                  const isToday = d === today;
                  const isPicked = d === selected;
                  const past = d < today;
                  return (
                    <div
                      key={d}
                      className={cn("group/day relative min-h-[104px] border-b border-e border-line-soft p-1.5 [&:nth-child(7n)]:border-e-0", outside && "bg-subtle/60", isPicked && "bg-action-tint/40")}
                    >
                      <button
                        type="button"
                        onClick={() => set({ day: isPicked ? null : d })}
                        aria-label={`${dayLabel(d, now, tz, t)} · ${t("calendar.count", { count: list.length })}`}
                        aria-pressed={isPicked}
                        className={cn(
                          "flex size-6 items-center justify-center rounded-full text-[12px] tabular",
                          isToday ? "bg-action font-semibold text-on-action" : outside ? "text-ink-4" : "text-ink-3 hover:bg-hover",
                        )}
                      >
                        {Number(d.slice(8))}
                      </button>
                      <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0">
                        {list.slice(0, 3).map((e) => (
                          <li key={e.id}>
                            <EventChip e={e} past={past} />
                          </li>
                        ))}
                      </ul>
                      {list.length > 3 && (
                        <button type="button" onClick={() => set({ day: d })} className="mt-0.5 px-1.5 text-[11.5px] font-medium text-ink-4 hover:text-action">
                          {t("calendar.more", { count: list.length - 3 })}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            <aside aria-label={t("calendar.dayPanel")} className="flex flex-col gap-2 wide:sticky wide:top-20 wide:self-start">
              {selected ? (
                <DayPanel day={selected} events={byDay.get(selected) ?? []} today={today} now={now} tz={tz} onClose={() => set({ day: null })} />
              ) : (
                <UpcomingPanel byDay={byDay} today={today} now={now} tz={tz} />
              )}
            </aside>
          </div>
        )}
      </PageBody>
    </div>
  );
}

function EventChip({ e, past }: { e: CalendarEvent; past: boolean }) {
  const href = recordHref(e.subject_type, e.subject_id);
  const tone = CALENDAR_TONE[e.kind];
  const body = (
    <span className={cn("flex min-h-6 min-w-0 items-center gap-1 rounded-[5px] border-s-2 px-1.5 text-[11.5px] leading-[14px]", CHIP[tone], e.done && "line-through")}>
      <span className={cn("min-w-0 truncate", past || e.done ? "text-ink-4" : "text-ink-2")}>{e.label}</span>
      {e.ref && <span className={cn("hidden min-w-0 shrink-[2] truncate text-[10.5px] text-ink-3 min-[1600px]:inline", e.subject_type !== "party" && "mono")}>{e.ref}</span>}
    </span>
  );
  return (
    <Tooltip content={`${e.label} · ${e.ref}${e.all_day ? "" : ` · ${formatTime(e.at)}`}`}>
      {href ? (
        <Link href={href} className="block text-ink hover:text-ink">
          {body}
        </Link>
      ) : (
        body
      )}
    </Tooltip>
  );
}

function EventRow({ e, past }: { e: CalendarEvent; past: boolean }) {
  const t = useT("home");
  const href = recordHref(e.subject_type, e.subject_id);
  const tone = CALENDAR_TONE[e.kind];
  const zones = !e.all_day && e.time_zone ? formatInZones(e.at, e.time_zone) : null;
  // Past and done rows step back with lighter text, not opacity (60% opacity fails WCAG AA contrast).
  const dim = past || e.done;
  return (
    <li className="flex items-start gap-3 px-3 py-2.5">
      <span className={cn("w-14 shrink-0 pt-0.5 text-[12px] tabular", dim ? "text-ink-4" : "text-ink-3")}>{e.all_day ? t("calendar.allDay") : formatTime(e.at)}</span>
      <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOT[tone], dim && "opacity-60")} aria-hidden="true" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn("flex items-center gap-1.5 text-[13px]", dim ? "text-ink-3" : "text-ink", e.done && "line-through")}>
          {e.done && <IconCheck size={12} className="text-ok" />}
          {e.label}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 text-[12px] text-ink-4">
          {href ? (
            <Link href={href} className={cn("text-[11.5px]", e.subject_type !== "party" && "mono")}>
              {e.ref}
            </Link>
          ) : (
            <span className={cn("text-[11.5px]", e.subject_type !== "party" && "mono")}>{e.ref}</span>
          )}
          {e.detail && <span className="truncate">{e.detail}</span>}
        </span>
        {zones && !zones.same && <span className="text-[11.5px] text-ink-4">{t("calendar.zones", { place: zones.place, viewer: zones.viewer })}</span>}
      </span>
    </li>
  );
}

function DayPanel({ day, events, today, now, tz, onClose }: { day: string; events: CalendarEvent[]; today: string; now: number; tz: string; onClose: () => void }) {
  const t = useT("home");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <section className="rounded-card border border-hairline bg-panel shadow-raise">
      <header className="flex items-center justify-between border-b border-line-soft px-3 py-2.5">
        <h3 className="m-0 text-[13.5px] font-semibold">{dayLabel(day, now, tz, t)}</h3>
        <Button variant="ghost" size="sm" onClick={onClose}>
          {t("calendar.closeDay")}
        </Button>
      </header>
      <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
        {events.map((e) => (
          <EventRow key={e.id} e={e} past={day < today} />
        ))}
      </ul>
    </section>
  );
}

function UpcomingPanel({ byDay, today, now, tz }: { byDay: Map<string, CalendarEvent[]>; today: string; now: number; tz: string }) {
  const t = useT("home");
  const next = [...byDay.entries()].filter(([d]) => d >= today && d <= addDaysTo(today, 7)).sort(([a], [b]) => a.localeCompare(b));
  return (
    <section className="rounded-card border border-hairline bg-panel shadow-raise">
      <header className="border-b border-line-soft px-3 py-2.5">
        <h3 className="m-0 text-[13.5px] font-semibold">{t("calendar.nextWeek")}</h3>
      </header>
      {next.length === 0 ? (
        <p className="m-0 px-3 py-4 text-[13px] text-ink-3">{t("calendar.nothingNextWeek")}</p>
      ) : (
        next.map(([d, list]) => (
          <div key={d} className="border-b border-line-soft last:border-b-0">
            <p className="eyebrow m-0 px-3 pt-2.5">{dayLabel(d, now, tz, t)}</p>
            <ul className="m-0 flex list-none flex-col p-0">
              {list.map((e) => (
                <EventRow key={e.id} e={e} past={false} />
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

function Agenda({ days, byDay, loading, today, now, tz }: { days: string[]; byDay: Map<string, CalendarEvent[]>; loading: boolean; today: string; now: number; tz: string }) {
  const t = useT("home");
  if (loading)
    return (
      <div className="flex flex-col gap-2" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="skeleton h-16 w-full rounded-card" />
        ))}
      </div>
    );
  const withEvents = days.filter((d) => (byDay.get(d) ?? []).length > 0);
  if (withEvents.length === 0)
    return (
      <div className="rounded-card border border-hairline bg-panel shadow-raise">
        <EmptyState drawing="check" title={t("calendar.empty")}>{t("calendar.emptyBody")}</EmptyState>
      </div>
    );
  return (
    <div className="flex flex-col gap-4">
      {withEvents.map((d) => (
        <section key={d} aria-labelledby={`ag-${d}`} className="flex flex-col gap-1">
          <h3 id={`ag-${d}`} className={cn("eyebrow m-0", d === today && "text-action")}>
            {dayLabel(d, now, tz, t)}
          </h3>
          <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-hairline bg-panel p-0 shadow-raise">
            {(byDay.get(d) ?? []).map((e) => (
              <EventRow key={e.id} e={e} past={d < today} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
