"use client";

/** Formatting and the date-range picker shared by OPS-01 Insights and OPS-02 Workspace insights. */
import { DateRange, Segmented } from "@/components/ui";
import { formatDate, formatMoney, formatNumber } from "@/lib/format";
import type { CreditState, InsightAlert } from "@/lib/api/ops/types";
import { useT } from "@/lib/i18n";
import type { Tone } from "@/lib/api/core/types";
import { toneDot, toneInk } from "@/lib/tone";
import { cn } from "@/lib/cn";
import { useState, type ReactNode } from "react";

/** The operator's own time zone (dates in the console are the operator's, not a workspace's). */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** "1,287.5": a credit amount with the precision it has (trailing zeros dropped). */
export function formatCredits(value: string | null): string {
  if (value === null) return "—";
  const trimmed = value.includes(".") ? value.replace(/0+$/, "").replace(/\.$/, "") : value;
  const frac = trimmed.split(".")[1]?.length ?? 0;
  return formatNumber(trimmed, frac);
}

/** "$14.21": internal cost, always US dollars. */
export function formatUsd(value: string): string {
  return formatMoney({ amount: value, currency: "USD" });
}

/** "4 Jan" in the operator's time zone (the year when it isn't this year). */
export function formatOpsDate(iso: string): string {
  const sameYear = new Date(iso).getFullYear() === new Date().getFullYear();
  return formatDate(iso, sameYear ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" }, browserTimeZone());
}

/** A UTC day from the API ("2026-12-01") as "1 Dec". */
export function formatUtcDay(day: string, year = false): string {
  return formatDate(`${day}T00:00:00Z`, year ? { day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" }, "UTC");
}

export const CREDIT_TONE: Record<CreditState, Tone> = { not_metered: "neutral", ok: "ok", low: "warn", exhausted: "block" };
export const ALERT_TONE: Record<InsightAlert, Tone> = { near_zero: "warn", exhausted: "block", inactive_7d: "neutral", stalled_onboarding: "warn" };

/** Dot + label in the tone's ink (the darker text step: small status text keeps 4.5:1 contrast on panels and canvas). */
export function ToneLabel({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[12.5px] font-medium", toneInk[tone])}>
      <span aria-hidden="true" className={cn("size-[7px] shrink-0 rounded-full", toneDot[tone])} />
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------ range */

export type RangePreset = "7" | "30" | "90" | "custom";
export interface RangeState {
  preset: RangePreset;
  from: string;
  to: string;
}

const DAY_MS = 86_400_000;
export function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}
export function addUtcDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

export function presetRange(preset: Exclude<RangePreset, "custom">): RangeState {
  const to = utcToday();
  return { preset, from: addUtcDays(to, -(Number(preset) - 1)), to };
}

/** The API serves at most 366 days per request. */
export const MAX_RANGE_DAYS = 366;

/** Days in a range, both ends included. */
export function rangeDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
}

/** A custom range the API accepts (from ≤ to, at most 366 days). */
export function isRangeAllowed(from: string, to: string): boolean {
  return from <= to && rangeDays(from, to) <= MAX_RANGE_DAYS;
}

/** A range from a URL's `from`/`to` (a detail page opened from the list keeps its range), else 30 days. */
export function rangeFromParams(from?: string | null, to?: string | null): RangeState {
  const valid = (d?: string | null): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (!valid(from) || !valid(to) || !isRangeAllowed(from, to)) return presetRange("30");
  for (const p of ["7", "30", "90"] as const) {
    const r = presetRange(p);
    if (r.from === from && r.to === to) return r;
  }
  return { preset: "custom", from, to };
}

export function RangePicker({ value, onChange }: { value: RangeState; onChange: (next: RangeState) => void }) {
  const t = useT("ops");
  const [tooLong, setTooLong] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Segmented<RangePreset>
        label={t("insights.range.label")}
        value={value.preset}
        onChange={(k) => {
          setTooLong(false);
          onChange(k === "custom" ? { ...value, preset: "custom" } : presetRange(k));
        }}
        items={[
          { key: "7", label: t("insights.range.d7") },
          { key: "30", label: t("insights.range.d30") },
          { key: "90", label: t("insights.range.d90") },
          { key: "custom", label: t("insights.range.custom") },
        ]}
      />
      {value.preset === "custom" && (
        <DateRange
          label={t("insights.range.customLabel")}
          labelHidden
          value={{ from: value.from, to: value.to }}
          onChange={(r) => {
            if (!r.from || !r.to) return;
            const ok = isRangeAllowed(r.from, r.to);
            setTooLong(!ok);
            if (ok) onChange({ preset: "custom", from: r.from, to: r.to });
          }}
        />
      )}
      <span className="text-[12.5px] text-ink-3">{t("insights.range.days", { from: formatUtcDay(value.from, true), to: formatUtcDay(value.to, true) })}</span>
      {tooLong && (
        <span role="alert" className="w-full text-[12.5px] text-block-ink">
          {t("insights.range.tooLong", { max: MAX_RANGE_DAYS })}
        </span>
      )}
    </div>
  );
}
