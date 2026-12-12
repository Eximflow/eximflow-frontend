"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { Tone } from "@/lib/api/core/types";
import { cn } from "@/lib/cn";
import { getLocaleContext } from "@/lib/locale-context";
import { moneyFormatLocale } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { toneDot, toneSoft } from "@/lib/tone";
import { Sparkline } from "./chart/sparkline";
import { HiddenForRole, NotStated } from "./field";
import { useUiT } from "./i18n";
import { IconAlert, IconArrowDown, IconArrowRight, IconArrowUp, IconCheck, IconCheckCircle, IconClose, IconCopy, IconInfo, IconOutside, IconXCircle } from "./icons";
import { formatDecimal } from "./lib/decimal";
import { convertQuantity, formatAmount, formatCompact, moneyLocale, siblingUnits, unitLabel, unitWordKey } from "./lib/money";
import { absoluteTime, countdownTone, relativeTime, shortDuration } from "./lib/time";
import { Avatar } from "./primitives";
import { touchTarget } from "./styles";
import { Tooltip } from "./overlay";
import { useToast } from "./toast";

/* -------------------------------------------------------------------- Flag */

/** Country flag (SVG set, country-flag-icons, MIT; served from /flags). Never emoji. */
export function Flag({ country, size = 16, className, title }: { country: string; size?: number; className?: string; title?: string }) {
  const code = country?.toUpperCase();
  if (!code || code.length !== 2) return <span aria-hidden="true" className={cn("inline-block shrink-0 rounded-[2px] bg-line", className)} style={{ width: size, height: (size * 2) / 3 }} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static SVG flags; next/image adds nothing here
    <img
      src={`/flags/${code}.svg`}
      alt={title ?? ""}
      aria-hidden={title ? undefined : true}
      width={size}
      height={Math.round((size * 2) / 3)}
      loading="lazy"
      decoding="async"
      className={cn("inline-block shrink-0 rounded-[2px] object-cover shadow-[0_0_0_0.5px_rgb(0_0_0/0.18)]", className)}
    />
  );
}

/** Localised country name ("DE" → "Germany"). */
export function countryName(code: string, locale = getLocaleContext().uiLocale): string {
  try {
    // Pseudo-locales (en-XA, ar-XB) are English underneath.
    return new Intl.DisplayNames([/-X[AB]$/.test(locale) ? "en" : locale.split("-")[0]], { type: "region" }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

/* --------------------------------------------------------------- PartyChip */

export interface PartyChipProps {
  name: string;
  country?: string | null;
  role?: string;
  /** Outside party (buyer, carrier…) — a small "outside" icon. */
  outside?: boolean;
  href?: string;
  size?: "sm" | "md";
  className?: string;
}

/** Party with its flag and role: "🇩🇪 Demo Rheinfeld Chemie · Customer". */
export function PartyChip({ name, country, role, outside, href, size = "md", className }: PartyChipProps) {
  const t = useUiT();
  const body = (
    <>
      {country && <Flag country={country} size={size === "sm" ? 14 : 16} title={countryName(country)} />}
      <span dir="auto" className="truncate font-medium text-ink">{name}</span>
      {outside && (
        <span title={t("party.outside")} className="text-ink-4">
          <IconOutside size={11} aria-label={t("party.outside")} />
        </span>
      )}
      {role && <span className="shrink-0 text-ink-4">· {role}</span>}
    </>
  );
  const cls = cn("inline-flex max-w-full min-w-0 items-center gap-1.5 align-middle", size === "sm" ? "text-[12.5px]" : "text-[13px]", className);
  return href ? (
    <Link href={href} className={cn(cls, touchTarget, "hit-y rounded-sm hover:[&>span:nth-child(2)]:underline")}>
      {body}
    </Link>
  ) : (
    <span className={cls}>{body}</span>
  );
}

/* ----------------------------------------------------------------- RefChip */

/** Mono reference chip: click copies; with `href` the reference opens and a copy button sits beside it. */
export function RefChip({ value, href, label, className, size = "md" }: { value: string; href?: string; label?: string; className?: string; size?: "sm" | "md" }) {
  const t = useUiT();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard?.writeText(value);
    } catch {
      /* clipboard blocked: still confirm, the value is visible */
    }
    setCopied(true);
    toast(t("ref.copied", { value }), { tone: "info", duration: 2000 });
    setTimeout(() => setCopied(false), 1200);
  };
  // hit-y: 44 px tall touch target without changing the chip; the copy half also widens on touch.
  const chip = cn("mono hit-y inline-flex items-center gap-1 whitespace-nowrap rounded-[6px] border border-line bg-subtle text-ink-2 transition-colors", size === "sm" ? "h-5 px-1.5 text-[11.5px] max-md:h-6" : "h-6 px-2 text-[12px]");
  if (!href)
    return (
      <Tooltip content={t("ref.copy")}>
        <button type="button" onClick={copy} aria-label={t("ref.copyLabel", { value: label ?? value })} className={cn(chip, touchTarget, "hover:border-ink-6 hover:bg-line/60", className)}>
          {value}
          {copied ? <IconCheck size={11} className="text-ok" /> : <IconCopy size={11} className="text-ink-5" />}
        </button>
      </Tooltip>
    );
  return (
    <span className={cn("group/ref inline-flex items-center", className)}>
      <Link href={href} className={cn(chip, touchTarget, "rounded-e-none text-action hover:border-ink-6 hover:text-action-hover")} aria-label={t("ref.openLabel", { value: label ?? value })}>
        {value}
      </Link>
      <Tooltip content={t("ref.copy")}>
        <button type="button" onClick={copy} aria-label={t("ref.copyLabel", { value: label ?? value })} className={cn(chip, touchTarget, "-ms-px min-w-6 justify-center rounded-s-none px-1 text-ink-5 hover:text-ink touch:min-w-8")}>
          {copied ? <IconCheck size={11} className="text-ok" /> : <IconCopy size={11} />}
        </button>
      </Tooltip>
    </span>
  );
}

/* --------------------------------------------------------------- MoneyText */

export interface MoneyTextProps {
  amount: string | null | undefined;
  currency: string;
  /** Base-currency equivalent shown on a second line or in the tooltip. */
  base?: { amount: string; currency: string; rate?: string; date?: string };
  /** Put the base equivalent on a second line (else tooltip). */
  baseInline?: boolean;
  accounting?: boolean;
  signed?: boolean;
  compact?: boolean;
  /** Withheld from this role (cost-hidden). */
  hidden?: boolean;
  className?: string;
  size?: "sm" | "md" | "lg" | "xl";
}

/** "12,450.00 USD": exact amount in tabular figures, ISO code muted after. Never rounded silently. */
export function MoneyText({ amount, currency, base, baseInline, accounting, signed, compact, hidden, className, size = "md" }: MoneyTextProps) {
  const t = useUiT();
  // Lakhs and crores for rupees only; other currencies group in thousands even in an Indian workspace.
  const locale = moneyFormatLocale(currency);
  if (hidden) return <HiddenForRole className={className} />;
  if (amount === null || amount === undefined || amount === "") return <NotStated className={className} />;
  const exact = formatAmount(amount, currency, { locale, accounting, signed });
  const body = compact ? formatCompact(amount, moneyLocale(locale, currency)) : exact;
  const sizes = { sm: "text-[12.5px]", md: "text-[13.5px]", lg: "text-[16px] font-semibold", xl: "text-[24px] font-semibold tracking-[-0.01em]" };
  const baseText = base ? t("money.baseEquivalent", { amount: formatAmount(base.amount, base.currency, { locale: moneyFormatLocale(base.currency) }), currency: base.currency, rate: base.rate ?? "", date: base.date ?? "" }) : null;
  const main = (
    <span dir="ltr" className={cn("inline-flex items-baseline gap-1 tabular-nums text-ink", sizes[size], className)}>
      <span>{body}</span>
      <span className={cn("font-normal text-ink-4", size === "xl" ? "text-[13px]" : "text-[0.82em]")}>{currency}</span>
    </span>
  );
  if (base && baseInline)
    return (
      <span className="inline-flex flex-col">
        {main}
        <span className="text-[12px] tabular-nums text-ink-4">{baseText}</span>
      </span>
    );
  if (base || compact)
    return (
      <Tooltip content={[compact ? `${exact} ${currency}` : null, baseText].filter(Boolean).join(" · ")}>
        <span tabIndex={0} className="rounded-sm outline-offset-2">
          {main}
        </span>
      </Tooltip>
    );
  return main;
}

/* ------------------------------------------------------------ QuantityText */

/** "18.400 MT", "80 drums"; conversions to related units on hover. */
export function QuantityText({ value, unit, digits, className, conversions = true }: { value: string | null | undefined; unit: string; digits?: number; className?: string; conversions?: boolean }) {
  const t = useUiT();
  const locale = getLocaleContext().formatLocale;
  if (value === null || value === undefined || value === "") return <NotStated className={className} />;
  const num = formatDecimal(value, locale, { minDigits: digits ?? 0, maxDigits: digits });
  const wordKey = unitWordKey(unit);
  const text = wordKey ? `${num} ${t(wordKey, { count: Number(value) })}` : `${num} ${unitLabel(unit)}`;
  const conv = conversions
    ? siblingUnits(unit)
        .filter((u) => ["KGM", "TNE", "LBR", "MTQ", "LTR", "FTQ", "MTR", "FOT", "MTK", "FTK", "GLL"].includes(u.code))
        .slice(0, 3)
        .map((u) => {
          const v = convertQuantity(value, unit, u.code, 3);
          return v ? `${formatDecimal(v, locale, { maxDigits: 3 })} ${unitLabel(u.code)}` : null;
        })
        .filter(Boolean)
    : [];
  const node = (
    <span dir="ltr" className={cn("whitespace-nowrap tabular-nums", className)}>
      {text}
    </span>
  );
  return conv.length ? (
    <Tooltip content={`= ${conv.join(" · ")}`}>
      <span tabIndex={0} className="rounded-sm">
        {node}
      </span>
    </Tooltip>
  ) : (
    node
  );
}

/* --------------------------------------------------------------- Countdown */

export interface CountdownProps {
  /** UTC ISO deadline. */
  to: string;
  /** Zone of the place that matters (port cut-off), shown with the viewer's zone on hover. */
  placeTimeZone?: string;
  placeLabel?: string;
  /** "clock" ticks hh:mm:ss under 24 h; "relative" reads "in 6 h". */
  variant?: "relative" | "clock";
  className?: string;
  showIcon?: boolean;
}

/** Deadline that ticks and changes tone: > 48 h ink, ≤ 48 h warn, ≤ 6 h or missed block. */
export function Countdown({ to, placeTimeZone, placeLabel, variant = "relative", className, showIcon = true }: CountdownProps) {
  const t = useUiT();
  const now = useNow(variant === "clock" ? 1000 : 30_000);
  const { formatLocale: locale, timeZone } = getLocaleContext();
  const left = new Date(to).getTime() - now;
  const tone = countdownTone(left);
  const missed = left < 0;
  const { d, h, m, s } = shortDuration(left);
  const pad = (n: number) => String(n).padStart(2, "0");
  const text = missed
    ? t("countdown.missed", { ago: relativeTime(to, now, locale) })
    : variant === "clock" && d === 0
      ? `${pad(h)}:${pad(m)}:${pad(s)}`
      : d > 0
        ? t("countdown.dh", { d, h })
        : h > 0
          ? t("countdown.hm", { h, m })
          : t("countdown.m", { m: Math.max(1, m) });
  const tip = [placeTimeZone ? `${placeLabel ?? placeTimeZone}: ${absoluteTime(to, placeTimeZone, locale, true)}` : null, `${t("countdown.yourTime")}: ${absoluteTime(to, timeZone, locale, true)}`].filter(Boolean).join("\n");
  return (
    <Tooltip content={<span className="whitespace-pre-line">{tip}</span>}>
      <time
        suppressHydrationWarning
        dateTime={to}
        tabIndex={0}
        aria-label={`${text}. ${tip}`}
        className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm text-[12.5px] font-medium tabular-nums", tone === "block" ? "text-block-ink" : tone === "warn" ? "text-warn-ink" : "text-ink-3", className)}
      >
        {showIcon && <span className={cn("size-1.5 rounded-full", tone === "block" ? "bg-block" : tone === "warn" ? "bg-warn" : "bg-ink-5", tone === "block" && !missed && "animate-live")} aria-hidden="true" />}
        <bdi>{text}</bdi>
      </time>
    </Tooltip>
  );
}

/* ---------------------------------------------------- PhasePill, TrackLanes */

export type Phase = "planning" | "pre_shipment" | "in_transit" | "post_shipment" | "closed" | "on_hold";
const PHASE_ORDER: Phase[] = ["planning", "pre_shipment", "in_transit", "post_shipment", "closed"];

/** Shipment phase leading the status tracks. Only "On hold" carries a status colour. */
export function PhasePill({ phase, className }: { phase: Phase; className?: string }) {
  const t = useUiT();
  const idx = PHASE_ORDER.indexOf(phase);
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-semibold", phase === "on_hold" ? "border-warn-line bg-warn-tint text-warn-ink" : phase === "closed" ? "border-line bg-subtle text-ink-4" : "border-line bg-panel text-ink-2", className)}>
      {phase !== "on_hold" && (
        <span aria-hidden="true" className="flex gap-0.5">
          {PHASE_ORDER.slice(0, 4).map((p, i) => (
            <span key={p} className={cn("h-1.5 w-1.5 rounded-full", i <= idx ? (phase === "closed" ? "bg-ink-5" : "bg-action") : "bg-line")} />
          ))}
        </span>
      )}
      {t(`phase.${phase}`)}
    </span>
  );
}

export interface Lane {
  key: "ops" | "documents" | "money" | "regulatory" | string;
  label?: string;
  steps: number;
  done: number;
  /** Tone of the lane's current step: block (stuck), warn (needs attention), ok (done). */
  tone?: Tone;
  /** Short status of the current step ("BL draft awaited"). */
  status?: string;
}

/** Four small labelled lanes (Ops · Documents · Money · Regulatory) with step pips. */
export function TrackLanes({ lanes, compact, className }: { lanes: Lane[]; compact?: boolean; className?: string }) {
  const t = useUiT();
  return (
    <div className={cn("grid gap-x-4 gap-y-1.5", compact ? "grid-cols-4" : "grid-cols-1 sm:grid-cols-2", className)}>
      {lanes.map((l) => {
        const name = l.label ?? t(`lanes.${l.key}`);
        return (
          <div key={l.key} className="flex min-w-0 items-center gap-2" role="img" aria-label={t("lanes.summary", { name, done: l.done, steps: l.steps, status: l.status ?? "" })}>
            {!compact && <span className="w-[76px] shrink-0 text-[11.5px] font-medium text-ink-4">{name}</span>}
            <span className="flex flex-1 gap-[3px]" aria-hidden="true">
              {Array.from({ length: l.steps }, (_, i) => {
                const current = i === l.done && l.done < l.steps;
                return <span key={i} className={cn("h-1.5 min-w-1.5 flex-1 rounded-full", i < l.done ? "bg-ok" : current && l.tone && l.tone !== "neutral" && l.tone !== "ok" ? toneDot[l.tone] : current ? "bg-ink-5" : "bg-line")} />;
              })}
            </span>
            {!compact && l.status && <span className={cn("hidden w-32 truncate text-[11.5px] md:inline", l.tone === "block" ? "text-block-ink" : l.tone === "warn" ? "text-warn-ink" : "text-ink-4")}>{l.status}</span>}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------ KeyValueList */

export interface KeyValue {
  key: string;
  label: ReactNode;
  value: ReactNode;
  mono?: boolean;
  /** Withheld from this role. */
  hidden?: boolean;
  /** Span both columns in the grid layout. */
  wide?: boolean;
}

/** Label/value pairs. Missing values read "Not stated"; withheld ones "Hidden for your role". */
export function KeyValueList({ items, layout = "grid", className }: { items: KeyValue[]; layout?: "grid" | "rows"; className?: string }) {
  return (
    <dl className={cn("m-0", layout === "grid" ? "grid grid-cols-1 gap-x-6 gap-y-3.5 sm:grid-cols-2" : "flex flex-col divide-y divide-hairline", className)}>
      {items.map((it) => (
        <div key={it.key} className={cn("min-w-0", layout === "rows" ? "flex items-baseline justify-between gap-4 py-2.5" : "flex flex-col gap-0.5", it.wide && layout === "grid" && "sm:col-span-2")}>
          <dt className="text-[12px] text-ink-4">{it.label}</dt>
          <dd className={cn("m-0 min-w-0 break-words text-[13.5px] text-ink", it.mono && "mono text-[13px]", layout === "rows" && "text-end")}>{it.hidden ? <HiddenForRole /> : it.value === null || it.value === undefined || it.value === "" ? <NotStated /> : it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ---------------------------------------------------------------- Timeline */

export interface TimelineEvent {
  id: string;
  at: string;
  title: ReactNode;
  body?: ReactNode;
  actor?: string;
  tone?: Tone;
  icon?: ReactNode;
  /** Done by AI: the gradient mark replaces the dot. */
  ai?: boolean;
}

/** Vertical event list with relative times (absolute on hover). Newest first unless `ascending`. */
export function Timeline({ events, className, ascending }: { events: TimelineEvent[]; className?: string; ascending?: boolean }) {
  const now = useNow(60_000);
  const { formatLocale: locale, timeZone } = getLocaleContext();
  const list = [...events].sort((a, b) => (ascending ? 1 : -1) * (new Date(a.at).getTime() - new Date(b.at).getTime()));
  return (
    <ol className={cn("relative m-0 list-none p-0", className)}>
      {list.map((e, i) => (
        <li key={e.id} className="relative flex gap-3 pb-5 last:pb-0">
          {i < list.length - 1 && <span aria-hidden="true" className="absolute start-[11px] top-6 bottom-0 w-px bg-line" />}
          <span className="relative z-[1] flex size-6 shrink-0 items-center justify-center rounded-full bg-panel">
            {e.ai ? (
              <span className="flex size-5 items-center justify-center rounded-full bg-ai-full text-paper">
                <svg width="10" height="10" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M8 1.5c.4 3 1.6 4.2 4.6 4.6-3 .4-4.2 1.6-4.6 4.6-.4-3-1.6-4.2-4.6-4.6 3-.4 4.2-1.6 4.6-4.6Z" fill="currentColor" transform="translate(0 2)" />
                </svg>
              </span>
            ) : e.icon ? (
              <span className={cn("flex size-6 items-center justify-center rounded-full border border-line", e.tone ? toneSoft[e.tone] : "bg-subtle text-ink-4")}>{e.icon}</span>
            ) : (
              <span className={cn("size-2.5 rounded-full ring-4 ring-panel", e.tone ? toneDot[e.tone] : "bg-ink-5")} />
            )}
          </span>
          <div className="min-w-0 flex-1 pt-0.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <div className="text-[13.5px] font-medium text-ink">{e.title}</div>
              <Tooltip content={absoluteTime(e.at, timeZone, locale, true)}>
                <time dir="auto" suppressHydrationWarning dateTime={e.at} tabIndex={0} className="shrink-0 rounded-sm text-[12px] tabular-nums text-ink-4">
                  {relativeTime(e.at, now, locale)}
                </time>
              </Tooltip>
            </div>
            {e.actor && <div className="text-[12.5px] text-ink-4">{e.actor}</div>}
            {e.body && <div className="mt-1 text-[13px] leading-5 text-ink-3">{e.body}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/* ---------------------------------------------------------------- DiffView */

export interface FieldChange {
  field: string;
  label: ReactNode;
  before: ReactNode;
  after: ReactNode;
  mono?: boolean;
}

/** Field old → new, for History and conflict (412) reviews. */
export function DiffView({ changes, className }: { changes: FieldChange[]; className?: string }) {
  const t = useUiT();
  const empty = (v: ReactNode) => v === null || v === undefined || v === "";
  return (
    <table className={cn("w-full border-collapse text-[13px]", className)}>
      <caption className="sr-only">{t("diff.caption")}</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">{t("diff.field")}</th>
          <th scope="col">{t("diff.before")}</th>
          <th scope="col">{t("diff.after")}</th>
        </tr>
      </thead>
      <tbody>
        {changes.map((c) => (
          <tr key={c.field} className="border-b border-hairline last:border-0 max-sm:flex max-sm:flex-col max-sm:gap-1 max-sm:py-2">
            <th scope="row" className="w-[28%] py-2 pe-3 text-start align-top text-[12.5px] font-normal text-ink-4 max-sm:w-auto max-sm:py-0">
              {c.label}
            </th>
            <td className={cn("py-2 pe-2 align-top max-sm:py-0", c.mono && "mono")}>
              {empty(c.before) ? <NotStated /> : <del className="rounded-[4px] bg-block-tint px-1 text-block-ink decoration-block/50">{c.before}</del>}
            </td>
            <td aria-hidden="true" className="w-5 py-2 align-top text-ink-5 max-sm:hidden">
              <IconArrowRight size={13} className="mt-0.5 rtl:-scale-x-100" />
            </td>
            <td className={cn("py-2 align-top max-sm:py-0", c.mono && "mono")}>{empty(c.after) ? <NotStated /> : <ins className="rounded-[4px] bg-ok-tint px-1 text-ok-ink no-underline">{c.after}</ins>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* -------------------------------------------------------------------- Stat */

export interface StatProps {
  label: string;
  value: ReactNode;
  /** Signed change vs a named period. `good` says whether this direction is good (colours by meaning). */
  delta?: { value: string; direction: "up" | "down" | "flat"; good?: boolean; period?: string };
  trend?: number[];
  trendFormat?: (v: number) => string;
  hint?: ReactNode;
  href?: string;
  loading?: boolean;
  className?: string;
}

/** Stat tile: label, value, delta and a 12-point sparkline. */
export function Stat({ label, value, delta, trend, trendFormat, hint, href, loading, className }: StatProps) {
  const inner = (
    <>
      <div className="text-[12.5px] font-medium text-ink-4">{label}</div>
      <div className="mt-1.5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          {loading ? <span className="block h-7 w-28 animate-pulse rounded-md bg-line/80" /> : <div className="truncate text-[24px] font-semibold leading-8 tracking-[-0.015em] tabular-nums text-ink">{value}</div>}
          {delta && !loading && (
            <div className={cn("mt-1 inline-flex items-center gap-1 text-[12px] font-medium tabular-nums", delta.direction === "flat" ? "text-ink-4" : delta.good ? "text-ok-ink" : "text-block-ink")}>
              {delta.direction === "up" ? <IconArrowUp size={11} /> : delta.direction === "down" ? <IconArrowDown size={11} /> : null}
              {delta.value}
              {delta.period && <span className="font-normal text-ink-4">{delta.period}</span>}
            </div>
          )}
        </div>
        {trend && !loading && <Sparkline data={trend} label={label} format={trendFormat} className="mb-1" />}
      </div>
      {hint && <div className="mt-2 text-[12px] text-ink-4">{hint}</div>}
    </>
  );
  const cls = cn("block rounded-card border border-hairline bg-panel p-4 shadow-raise", className);
  return href ? (
    <Link href={href} className={cn(cls, "lift text-inherit hover:text-inherit")}>
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

/* --------------------------------------------------------- Callout, Banner */

const CALLOUT_ICON: Record<"info" | "warn" | "block" | "ok", ReactNode> = {
  info: <IconInfo size={15} />,
  warn: <IconAlert size={15} />,
  block: <IconXCircle size={15} />,
  ok: <IconCheckCircle size={15} />,
};

const CALLOUT_TONE = {
  info: "border-action/20 bg-action-tint text-ink-2 [&_.ic]:text-action",
  warn: "border-warn-line bg-warn-tint text-ink-2 [&_.ic]:text-warn-ink",
  block: "border-block-line bg-block-tint text-ink-2 [&_.ic]:text-block-ink",
  ok: "border-ok-line bg-ok-tint text-ink-2 [&_.ic]:text-ok-ink",
} as const;

/** Inline message inside a panel: info, needs attention (warn), can't proceed (block), done (ok). */
export function Callout({ tone = "info", title, children, action, className }: { tone?: keyof typeof CALLOUT_TONE; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div role={tone === "block" ? "alert" : "note"} className={cn("flex items-start gap-3 rounded-card border px-3.5 py-3 text-[13px] leading-5", CALLOUT_TONE[tone], className)}>
      <span className="ic mt-0.5 shrink-0">{CALLOUT_ICON[tone]}</span>
      <div className="min-w-0 flex-1">
        {title && <div className="font-semibold text-ink">{title}</div>}
        {children && <div className={cn(title ? "mt-0.5" : undefined, "text-ink-3")}>{children}</div>}
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}

/** Page-level message under the header (offline, read-only, trial ends…). Dismissible unless blocking. */
export function Banner({ tone = "info", children, action, onDismiss, className }: { tone?: keyof typeof CALLOUT_TONE; children: ReactNode; action?: ReactNode; onDismiss?: () => void; className?: string }) {
  const t = useUiT();
  return (
    <div role={tone === "block" ? "alert" : "status"} className={cn("flex items-center gap-3 border-b px-4 py-2 text-[13px] md:px-6", CALLOUT_TONE[tone], "rounded-none border-x-0 border-t-0", className)}>
      <span className="ic shrink-0">{CALLOUT_ICON[tone]}</span>
      <div className="min-w-0 flex-1 text-ink-2">{children}</div>
      {action}
      {onDismiss && (
        <button type="button" aria-label={t("toast.dismiss")} onClick={onDismiss} className="-me-1.5 flex size-7 shrink-0 items-center justify-center rounded-md text-ink-4 hover:bg-black/5 hover:text-ink touch:size-11">
          <IconClose size={12} />
        </button>
      )}
    </div>
  );
}

/* ---------------------------------------------------------- PersonChip */

/** Person with an initials avatar ("PK Priya Kapoor"). */
export function PersonChip({ name, detail, outside, className }: { name: string; detail?: string; outside?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-2 text-[13px]", className)}>
      <Avatar name={name} size="sm" outside={outside} />
      <span className="min-w-0">
        <span className="block truncate text-ink">{name}</span>
        {detail && <span className="block truncate text-[12px] text-ink-4">{detail}</span>}
      </span>
    </span>
  );
}
