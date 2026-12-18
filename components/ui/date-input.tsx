"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Popover as RP } from "radix-ui";
import { cn } from "@/lib/cn";
import { getLocaleContext } from "@/lib/locale-context";
import { getFirstDayOfWeek } from "@/lib/format";
import { useFieldControl, withField, type FieldProps } from "./field";
import { useUiT } from "./i18n";
import { IconCalendar, IconChevronLeft, IconChevronRight, IconClock, IconGlobe } from "./icons";
import { InputBox } from "./text-input";
import { Combobox, type Option } from "./combobox";
import m from "./motion.module.css";
import { surface } from "./styles";
import {
  addDays,
  addMonths,
  compareDates,
  formatISODate,
  monthGrid,
  parseDateInput,
  parseTimeInput,
  startOfMonth,
  todayIn,
  tzShortName,
  tzOffsetMinutes,
  wallMinuteOptions,
  utcToZoned,
  zonedToUtc,
  type ISODate,
} from "./lib/dates";

function useLocale() {
  const ctx = getLocaleContext();
  return { locale: ctx.formatLocale, tz: ctx.timeZone, firstDay: getFirstDayOfWeek() };
}

/* ---------------------------------------------------------------- Calendar */

export interface CalendarProps {
  /** Single selected date, or a range. */
  value?: ISODate | null;
  range?: { from: ISODate | null; to: ISODate | null };
  onSelect: (d: ISODate) => void;
  min?: ISODate;
  max?: ISODate;
  /** Dates to mark (deadlines), e.g. { "2026-12-04": "warn" }. */
  marks?: Record<ISODate, "warn" | "block" | "ok" | "info">;
  /** Initial visible month. */
  month?: ISODate;
  months?: 1 | 2;
  autoFocus?: boolean;
  className?: string;
}

/** Month grid with full keyboard support: arrows (±1 day / ±1 week), PageUp/PageDown (month), Home/End (week). */
export function Calendar({ value, range, onSelect, min, max, marks, month, months = 1, autoFocus, className }: CalendarProps) {
  const t = useUiT();
  const { locale, tz, firstDay } = useLocale();
  const today = todayIn(tz);
  const initial = value ?? range?.from ?? month ?? today;
  const [focus, setFocus] = useState<ISODate>(initial);
  const [view, setView] = useState<ISODate>(startOfMonth(initial));
  const [hover, setHover] = useState<ISODate | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const first = firstDay;
  const weekdays = useMemo(() => monthGrid(view, first).slice(0, 7).map((d) => formatISODate(d, locale, { weekday: "short" })), [view, first, locale]);
  const out = (d: ISODate) => (min && compareDates(d, min) < 0) || (max && compareDates(d, max) > 0);

  useEffect(() => {
    if (autoFocus) gridRef.current?.querySelector<HTMLElement>(`[data-date="${focus}"]`)?.focus();
    // run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const moveFocus = (d: ISODate) => {
    setFocus(d);
    const visibleEnd = addMonths(view, months);
    if (compareDates(d, view) < 0 || compareDates(d, visibleEnd) >= 0) setView(startOfMonth(d));
    requestAnimationFrame(() => gridRef.current?.querySelector<HTMLElement>(`[data-date="${d}"]`)?.focus());
  };
  const onKey = (e: KeyboardEvent) => {
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const map: Record<string, () => ISODate> = {
      ArrowLeft: () => addDays(focus, rtl ? 1 : -1),
      ArrowRight: () => addDays(focus, rtl ? -1 : 1),
      ArrowUp: () => addDays(focus, -7),
      ArrowDown: () => addDays(focus, 7),
      PageUp: () => (e.shiftKey ? addMonths(focus, -12) : addMonths(focus, -1)),
      PageDown: () => (e.shiftKey ? addMonths(focus, 12) : addMonths(focus, 1)),
      Home: () => addDays(focus, -((new Date(focus).getUTCDay() - (first % 7) + 7) % 7)),
      End: () => addDays(focus, 6 - ((new Date(focus).getUTCDay() - (first % 7) + 7) % 7)),
    };
    if (map[e.key]) {
      e.preventDefault();
      moveFocus(map[e.key]());
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!out(focus)) onSelect(focus);
    }
  };

  const inRange = (d: ISODate) => {
    if (!range?.from) return false;
    const end = range.to ?? hover;
    if (!end) return false;
    const [a, b] = compareDates(range.from, end) <= 0 ? [range.from, end] : [end, range.from];
    return compareDates(d, a) >= 0 && compareDates(d, b) <= 0;
  };

  return (
    <div className={cn("select-none", className)} onKeyDown={onKey}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <button type="button" aria-label={t("date.prevMonth")} onClick={() => setView(addMonths(view, -1))} className="flex size-8 items-center justify-center rounded-control text-ink-3 hover:bg-subtle hover:text-ink touch:size-11">
          <IconChevronLeft size={15} className="rtl:-scale-x-100" />
        </button>
        <div className="flex flex-1 justify-around text-[13.5px] font-semibold text-ink" aria-live="polite">
          {Array.from({ length: months }, (_, i) => (
            <span key={i}>{formatISODate(addMonths(view, i), locale, { month: "long", year: "numeric" })}</span>
          ))}
        </div>
        <button type="button" aria-label={t("date.nextMonth")} onClick={() => setView(addMonths(view, 1))} className="flex size-8 items-center justify-center rounded-control text-ink-3 hover:bg-subtle hover:text-ink touch:size-11">
          <IconChevronRight size={15} className="rtl:-scale-x-100" />
        </button>
      </div>
      <div ref={gridRef} className={cn("grid gap-4", months === 2 && "md:grid-cols-2")}>
        {Array.from({ length: months }, (_, mi) => {
          const mv = addMonths(view, mi);
          const days = monthGrid(mv, first);
          return (
            <div key={mi} role="grid" aria-label={formatISODate(mv, locale, { month: "long", year: "numeric" })} className={cn(mi > 0 && "max-md:hidden")}>
              <div role="row" className="grid grid-cols-7">
                {weekdays.map((w) => (
                  <span key={w} role="columnheader" className="flex h-7 items-center justify-center text-[11px] font-medium uppercase tracking-[0.04em] text-ink-5">
                    {w.slice(0, 2)}
                  </span>
                ))}
              </div>
              {Array.from({ length: 6 }, (_, r) => (
                <div role="row" key={r} className="grid grid-cols-7">
                  {days.slice(r * 7, r * 7 + 7).map((d) => {
                    const other = d.slice(0, 7) !== mv.slice(0, 7);
                    const sel = d === value || d === range?.from || d === range?.to;
                    const within = inRange(d);
                    const disabled = out(d);
                    const mark = marks?.[d];
                    return (
                      <span role="gridcell" key={d} aria-selected={sel || undefined} className={cn("relative flex h-9 items-center justify-center touch:h-11", within && !sel && "bg-action-tint", within && "first:rounded-s-md last:rounded-e-md")}>
                        <button
                          type="button"
                          data-date={d}
                          tabIndex={d === focus && !other ? 0 : -1}
                          disabled={!!disabled}
                          aria-label={formatISODate(d, locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                          aria-current={d === today ? "date" : undefined}
                          onClick={() => {
                            setFocus(d);
                            onSelect(d);
                          }}
                          onMouseEnter={() => setHover(d)}
                          className={cn(
                            "relative flex size-8 items-center justify-center rounded-md text-[13px] tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-action touch:size-11",
                            other ? "text-ink-5" : "text-ink-2",
                            sel ? "bg-action font-semibold text-on-action" : "hover:bg-subtle",
                            d === today && !sel && "font-semibold text-action",
                            disabled && "cursor-not-allowed text-ink-6 line-through hover:bg-transparent",
                          )}
                        >
                          {Number(d.slice(8))}
                          {mark && <span aria-hidden="true" className={cn("absolute bottom-1 size-1 rounded-full", sel ? "bg-on-action" : { warn: "bg-warn", block: "bg-block", ok: "bg-ok", info: "bg-action" }[mark])} />}
                        </button>
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- DateInput */

export interface DateInputProps extends FieldProps {
  value: ISODate | null;
  onChange: (value: ISODate | null) => void;
  onInvalidDate?: () => void;
  onDateEdit?: () => void;
  min?: ISODate;
  max?: ISODate;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  marks?: CalendarProps["marks"];
}

/**
 * Date as "YYYY-MM-DD". Type in the locale's format ("2/12/2026"), a month name ("2 Dec"), or "today", "+3",
 * or pick from the calendar (Alt+↓ or the button). Shows the date in the locale's long form.
 */
export function DateInput(props: DateInputProps) {
  const { value, onChange, min, max, placeholder, disabled, marks } = props;
  const t = useUiT();
  const { locale, tz } = useLocale();
  const f = useFieldControl(props);
  const [draft, setDraft] = useState<string | null>(null);
  // A native modal makes body portals inert. Keep calendar controls in the same top layer.
  const [host, setHost] = useState<HTMLDialogElement | null>(null);
  const anchorRef = useCallback((el: HTMLElement | null) => setHost(el?.closest("dialog") ?? null), []);
  const [open, setOpen] = useState(false);
  const [bad, setBad] = useState(false);
  const shown = draft ?? (value ? formatISODate(value, locale) : "");
  const commit = () => {
    if (draft === null) return;
    const parsed = draft.trim() ? parseDateInput(draft, locale, todayIn(tz)) : null;
    if (draft.trim() && !parsed) {
      setBad(true);
      props.onInvalidDate?.();
      if (props.onInvalidDate) return;
    }
    else {
      setBad(false);
      onChange(parsed);
    }
    setDraft(null);
  };
  const outOfRange = !!value && ((min && compareDates(value, min) < 0) || (max && compareDates(value, max) > 0));
  const error = props.error ?? (bad ? t("date.invalid") : outOfRange ? t("date.outOfRange") : undefined);
  const node = (
    <RP.Root open={open} onOpenChange={setOpen}>
      <RP.Anchor asChild>
        <div ref={anchorRef} className={cn(!props.label && props.className)}>
          <InputBox
            invalid={f.invalid || !!error}
            disabled={disabled}
            trailing={
              <RP.Trigger asChild>
                <button type="button" disabled={disabled} aria-label={t("date.openCalendar")} className="-me-1.5 flex size-7 items-center justify-center rounded-md text-ink-4 hover:bg-subtle hover:text-ink touch:size-11">
                  <IconCalendar size={15} />
                </button>
              </RP.Trigger>
            }
          >
            <input
              id={f.id}
              value={shown}
              disabled={disabled}
              placeholder={placeholder ?? t("date.placeholder")}
              aria-invalid={f.invalid || !!error || undefined}
              aria-describedby={f.describedBy}
              autoComplete="off"
              onChange={(e) => { props.onDateEdit?.(); setDraft(e.target.value); }}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commit();
                } else if (e.key === "ArrowDown" && e.altKey) {
                  e.preventDefault();
                  setOpen(true);
                }
              }}
              className="h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-[13.5px] tabular-nums text-ink outline-none placeholder:text-ink-5"
            />
          </InputBox>
        </div>
      </RP.Anchor>
      <RP.Portal container={host}>
        <RP.Content align="start" sideOffset={6} collisionPadding={8} className={cn(m.pop, surface, "z-[125] w-[288px] p-3 max-md:w-[calc(100vw-24px)]")} onOpenAutoFocus={(e) => e.preventDefault()}>
          <Calendar
            autoFocus
            value={value}
            min={min}
            max={max}
            marks={marks}
            onSelect={(d) => {
              onChange(d);
              setBad(false);
              setDraft(null);
              setOpen(false);
            }}
          />
          <div className="mt-2 flex items-center justify-between border-t border-hairline pt-2">
            <button type="button" onClick={() => { onChange(todayIn(tz)); setBad(false); setDraft(null); setOpen(false); }} className="rounded-md px-2 py-1 text-[12.5px] font-medium text-action hover:bg-action-tint">
              {t("date.today")}
            </button>
            {value && (
              <button type="button" onClick={() => { onChange(null); setBad(false); setDraft(null); setOpen(false); }} className="rounded-md px-2 py-1 text-[12.5px] text-ink-4 hover:bg-subtle hover:text-ink">
                {t("input.clear")}
              </button>
            )}
          </div>
        </RP.Content>
      </RP.Portal>
    </RP.Root>
  );
  return withField({ ...props, error }, f.id, node);
}

/* ----------------------------------------------------------- DateTimeInput */

let zoneOptions: { key: string; options: Option[] } | null = null;

/** Every IANA zone the platform knows, labelled at the selected instant. */
export function timeZoneOptions(locale = "en", instant?: string | null): Option[] {
  const at = instant ? new Date(instant) : new Date();
  const key = locale + ":" + Math.floor(at.getTime() / 60_000);
  if (zoneOptions?.key === key) return zoneOptions.options;
  const zones: string[] = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? ["UTC", "Asia/Kolkata", "Europe/Berlin", "America/New_York", "Asia/Dubai", "Asia/Singapore"];
  const options = zones.map((z) => ({ value: z, label: z.replace(/_/g, " "), hint: tzShortName(z, locale, at), keywords: z.split("/").pop() }));
  zoneOptions = { key, options };
  return options;
}

export interface DateTimeInputProps extends FieldProps {
  preserveSecondsOnDateEdit?: boolean;
  onDateReady?: (ready: boolean) => void;
  onTimeReady?: (ready: boolean) => void;
  /** UTC ISO timestamp or null. */
  value: string | null;
  onChange: (value: string | null) => void;
  /** The zone the person enters the time in (the place that matters, e.g. the port). Defaults to the viewer's. */
  timeZone?: string;
  /** Let the person change the zone. */
  onTimeZoneChange?: (tz: string) => void;
  disabled?: boolean;
  invalid?: boolean;
}

/**
 * Date + time in an explicit time zone, stored as UTC. When the zone differs from the viewer's, the viewer's
 * local equivalent shows underneath ("= 14:30 in your time, Tue 2 Dec").
 */
export function DateTimeInput(props: DateTimeInputProps) {
  const { value, onChange, timeZone, onTimeZoneChange, disabled } = props;
  const t = useUiT();
  const { locale, tz: viewerTz } = useLocale();
  const tz = timeZone ?? viewerTz;
  const f = useFieldControl(props);
  const wall = value ? utcToZoned(value, tz) : null;
  const [timeDraft, setTimeDraft] = useState<string | null>(null);
  const [badTime, setBadTime] = useState(false);
  const choices = useMemo(() => {
    if (!value) return [];
    const current = utcToZoned(value, tz);
    return wallMinuteOptions(current.date, current.time, tz);
  }, [tz, value]);
  const [gapDate, setGapDate] = useState<ISODate | null>(null);
  const set = (date: ISODate | null, time: string | null) => {
    if (!date) {
      setGapDate(null);
      setTimeDraft(null);
      setBadTime(false);
      props.onTimeReady?.(true);
      onChange(null);
      return true;
    }
    const chosen = time ?? (gapDate && timeDraft !== null ? parseTimeInput(timeDraft) : wall?.time ?? "12:00");
    if (!chosen) {
      setGapDate(date);
      props.onTimeReady?.(false);
      return false;
    }
    const previousOffset = value ? tzOffsetMinutes(new Date(value), tz) : null;
    const sameOffset = wallMinuteOptions(date, chosen, tz).find((o) => o.offset === previousOffset);
    const instant = sameOffset?.iso ?? zonedToUtc(date, chosen, tz);
    // A skipped local time during a clock change does not round-trip through UTC.
    const check = utcToZoned(instant, tz);
    if (props.onTimeReady && (check.date !== date || check.time !== chosen)) {
      setGapDate(date);
      setTimeDraft(chosen);
      setBadTime(true);
      props.onTimeReady(false);
      return false;
    }
    if (gapDate) {
      setGapDate(null);
      setTimeDraft(null);
      setBadTime(false);
      props.onTimeReady?.(true);
    }
    // Date-only edits keep the hidden seconds from a carrier timestamp.
    const seconds = props.preserveSecondsOnDateEdit && time === null && !gapDate && value
      ? value.match(/T[0-9]{2}:[0-9]{2}:([0-9]{2}(?:[.][0-9]+)?)/)?.[1]
      : undefined;
    onChange(seconds ? instant.replace(/:00[.]000Z$/, `:${seconds}Z`) : instant);
    return true;
  };
  const viewer = value && tz !== viewerTz ? utcToZoned(value, viewerTz) : null;
  const node = (
    <div className={cn("flex flex-col gap-1.5", !props.label && props.className)}>
      <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-2 max-md:grid-cols-[minmax(0,1fr)_104px]">
        <DateInput id={f.id} value={gapDate ?? wall?.date ?? null} onDateEdit={() => props.onDateReady?.(false)}
          onInvalidDate={props.onDateReady ? () => props.onDateReady?.(false) : undefined}
          onChange={(d) => { props.onDateReady?.(true); set(d, null); }} disabled={disabled} invalid={f.invalid} />
        <InputBox invalid={badTime} disabled={disabled} leading={<IconClock size={13} />}>
          <input
            aria-label={t("date.time")}
            value={timeDraft ?? wall?.time ?? ""}
            placeholder="--:--"
            disabled={disabled || (!wall && !gapDate)}
            inputMode="numeric"
            onChange={(e) => { props.onTimeReady?.(false); setTimeDraft(e.target.value); }}
            onBlur={() => {
              if (timeDraft === null) return;
              const tm = parseTimeInput(timeDraft);
              props.onTimeReady?.(!!tm);
              setBadTime(!tm && (!!props.onTimeReady || !!timeDraft.trim()));
              if (!tm && props.onTimeReady) return;
              if (tm && (gapDate || wall) && !set(gapDate ?? wall!.date, tm)) return;
              setTimeDraft(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
            className="h-full w-full min-w-0 border-0 bg-transparent p-0 text-[13.5px] tabular-nums text-ink outline-none placeholder:text-ink-5"
          />
        </InputBox>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-4">
        {choices.length > 1 && value && !gapDate && timeDraft === null && (
          <div role="group" aria-label={t("date.timeZone")} className="flex gap-1">
            {choices.map(({ iso, offset }) => {
              const active = tzOffsetMinutes(new Date(value), tz) === offset;
              const minutes = Math.abs(offset);
              return (
                <button type="button" key={iso} disabled={disabled} aria-pressed={active}
                  onClick={() => onChange(iso)}
                  className={cn("rounded-control border px-2 py-1 touch:min-h-11", active ? "border-action bg-action-soft text-ink" : "border-control bg-panel")}>
                  {"UTC"}{offset < 0 ? "−" : "+"}{String(Math.floor(minutes / 60)).padStart(2, "0")}:{String(minutes % 60).padStart(2, "0")}
                </button>
              );
            })}
          </div>
        )}
        {onTimeZoneChange ? (
          <div className="w-full max-w-[280px]">
            <Combobox value={tz} onChange={(z) => z && onTimeZoneChange(z)} options={timeZoneOptions(locale, value)} leading={<IconGlobe size={13} />} label={t("date.timeZone")} labelHidden clearable={false} listMinWidth={300} />
          </div>
        ) : (
          <span className="inline-flex items-center gap-1">
            <IconGlobe size={12} />
            {tz.replace(/_/g, " ")} · {tzShortName(tz, locale, value ? new Date(value) : undefined)}
          </span>
        )}
        {viewer && (
          <span className="tabular-nums">
            {t("date.yourTime", { time: viewer.time, date: formatISODate(viewer.date, locale, { weekday: "short", day: "numeric", month: "short" }) })}
          </span>
        )}
      </div>
    </div>
  );
  return withField({ ...props, error: props.error ?? (badTime ? t("date.invalidTime") : undefined) }, f.id, node);
}

/* --------------------------------------------------------------- DateRange */

export interface DateRangeValue {
  from: ISODate | null;
  to: ISODate | null;
}

export interface DateRangeProps extends FieldProps {
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  /** Quick ranges shown beside the calendar. */
  presets?: { key: string; label: string; range: (today: ISODate) => DateRangeValue }[];
  disabled?: boolean;
  placeholder?: string;
}

export const DEFAULT_RANGE_PRESETS = (t: (k: string) => string) => [
  { key: "7d", label: t("date.last7"), range: (d: ISODate) => ({ from: addDays(d, -6), to: d }) },
  { key: "30d", label: t("date.last30"), range: (d: ISODate) => ({ from: addDays(d, -29), to: d }) },
  { key: "mtd", label: t("date.thisMonth"), range: (d: ISODate) => ({ from: startOfMonth(d), to: d }) },
  { key: "lm", label: t("date.lastMonth"), range: (d: ISODate) => ({ from: startOfMonth(addMonths(d, -1)), to: addDays(startOfMonth(d), -1) }) },
  { key: "next14", label: t("date.next14"), range: (d: ISODate) => ({ from: d, to: addDays(d, 13) }) },
];

/** From–to dates in one popover: pick start then end (two months on wide screens), or a preset. */
export function DateRange(props: DateRangeProps) {
  const { value, onChange, presets, disabled, placeholder } = props;
  const t = useUiT();
  const { locale, tz } = useLocale();
  const f = useFieldControl(props);
  // A native modal makes body portals inert. Keep calendar controls in the same top layer.
  const [host, setHost] = useState<HTMLDialogElement | null>(null);
  const anchorRef = useCallback((el: HTMLElement | null) => setHost(el?.closest("dialog") ?? null), []);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<ISODate | null>(null);
  const list = presets ?? DEFAULT_RANGE_PRESETS(t);
  const fmt = (d: ISODate) => formatISODate(d, locale, { day: "numeric", month: "short", year: value.from?.slice(0, 4) === value.to?.slice(0, 4) ? undefined : "numeric" });
  const label = value.from && value.to ? `${fmt(value.from)} – ${formatISODate(value.to, locale)}` : value.from ? `${formatISODate(value.from, locale)} – …` : null;
  const node = (
    <RP.Root open={open} onOpenChange={(o) => { setOpen(o); setPending(null); }}>
      <RP.Trigger asChild>
        <button
          ref={anchorRef}
          id={f.id}
          type="button"
          disabled={disabled}
          aria-describedby={f.describedBy}
          className={cn("flex h-9 w-full items-center gap-2 rounded-control border border-control bg-panel px-3 text-start text-[13.5px] outline-none transition-colors hover:border-ink-6 focus-visible:border-action focus-visible:ring-3 focus-visible:ring-action/15 disabled:bg-subtle in-data-[density=compact]:h-8 touch:h-11", !props.label && props.className)}
        >
          <IconCalendar size={14} className="shrink-0 text-ink-4" />
          <span className={cn("min-w-0 flex-1 truncate tabular-nums", !label && "text-ink-4")}>{label ?? placeholder ?? t("date.anyDate")}</span>
        </button>
      </RP.Trigger>
      <RP.Portal container={host}>
        <RP.Content align="start" sideOffset={6} collisionPadding={8} className={cn(m.pop, surface, "z-[125] flex max-w-[calc(100vw-16px)] gap-3 p-3 max-md:flex-col")}>
          <ul className="m-0 flex list-none flex-col gap-0.5 border-e border-hairline p-0 pe-3 max-md:flex-row max-md:flex-wrap max-md:border-e-0 max-md:border-b max-md:pb-2 max-md:pe-0">
            {list.map((p) => (
              <li key={p.key}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(p.range(todayIn(tz)));
                    setOpen(false);
                  }}
                  className="w-full whitespace-nowrap rounded-md px-2.5 py-1.5 text-start text-[13px] text-ink-2 hover:bg-subtle touch:min-h-11"
                >
                  {p.label}
                </button>
              </li>
            ))}
            {(value.from || value.to) && (
              <li>
                <button type="button" onClick={() => { onChange({ from: null, to: null }); setOpen(false); }} className="w-full rounded-md px-2.5 py-1.5 text-start text-[13px] text-ink-4 hover:bg-subtle touch:min-h-11">
                  {t("input.clear")}
                </button>
              </li>
            )}
          </ul>
          <Calendar
            autoFocus
            months={2}
            range={pending ? { from: pending, to: null } : value}
            onSelect={(d) => {
              if (!pending) setPending(d);
              else {
                const [a, b] = compareDates(pending, d) <= 0 ? [pending, d] : [d, pending];
                onChange({ from: a, to: b });
                setPending(null);
                setOpen(false);
              }
            }}
            className="md:w-[560px]"
          />
        </RP.Content>
      </RP.Portal>
    </RP.Root>
  );
  return withField(props, f.id, node);
}
