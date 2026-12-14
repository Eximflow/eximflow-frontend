/**
 * Server-safe display primitives (no hooks, no "use client"): usable from server components and loading.tsx.
 * Interactive display pieces live in display.tsx.
 */
import type { ComponentProps, KeyboardEvent, ReactNode } from "react";
import type { Tone } from "@/lib/api/core/types";
import { cn } from "@/lib/cn";
import { touchTarget } from "./styles";
import { toneDot, toneSoft, toneText } from "@/lib/tone";
import { IconOutside } from "./icons";
import { tUi } from "./t";

export { AiMark, AiLabel, Confidence } from "@/components/ai/mark";
export { Kbd, ShortcutHint } from "./kbd";

/** Bordered card on the panel surface. */
export function Card({ className, ...rest }: ComponentProps<"section">) {
  return <section className={cn("rounded-card border border-hairline bg-panel shadow-raise", className)} {...rest} />;
}

/** Coloured dot + label, e.g. stage "At sea". */
export function StatusLabel({ tone, children, className, live }: { tone: Tone; children: ReactNode; className?: string; live?: boolean }) {
  return (
    <span data-tone={tone} className={cn("inline-flex items-center gap-1.5 text-[12.5px] font-medium", toneText[tone], className)}>
      <span className={cn("size-[7px] shrink-0 rounded-full", toneDot[tone], live && "animate-live")} />
      {children}
    </span>
  );
}

/** 6–8 px status dot (colour carries meaning; never colour a whole row). */
export function Dot({ tone, className, label }: { tone: Tone; className?: string; label?: string }) {
  return <span role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={cn("inline-block size-2 shrink-0 rounded-full", toneDot[tone], className)} />;
}

/** Soft pill, e.g. severity "Blocking". */
export function Pill({ tone = "neutral", children, className, icon }: { tone?: Tone; children: ReactNode; className?: string; icon?: ReactNode }) {
  return (
    <span className={cn("inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11.5px] font-semibold leading-none", toneSoft[tone], className)}>
      {icon}
      {children}
    </span>
  );
}

/** Count or short status on a nav item or tab, e.g. "12". */
export function Badge({ children, tone = "neutral", className, label }: { children: ReactNode; tone?: Tone | "solid"; className?: string; label?: string }) {
  return (
    <span
      aria-label={label}
      className={cn(
        "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums leading-none",
        tone === "solid" ? "bg-action text-on-action" : tone === "neutral" ? "bg-line text-ink-3" : toneSoft[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Neutral tag, e.g. cargo class "DG 3". */
export function Tag({ children, className, mono }: { children: ReactNode; className?: string; mono?: boolean }) {
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-[6px] border border-hairline bg-subtle px-1.5 py-px text-[11.5px] text-ink-3", mono && "mono", className)}>{children}</span>;
}

const AVATAR_SIZE = { xs: "size-5 text-[9px]", sm: "size-6 text-[10.5px]", md: "size-8 text-[12px]", lg: "size-10 text-[14px]" } as const;
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : (parts[0]?.[1] ?? ""))).toUpperCase();
}

/** Initials avatar. Pass `name` (initials and tint derived) or legacy `initials`. */
export function Avatar({ initials, name, size = "sm", className, outside }: { initials?: string; name?: string; size?: keyof typeof AVATAR_SIZE; className?: string; outside?: boolean }) {
  const text = initials ?? (name ? initialsOf(name) : "?");
  return (
    <span
      role={name ? "img" : undefined}
      aria-label={name}
      aria-hidden={name ? undefined : true}
      className={cn("relative flex shrink-0 select-none items-center justify-center rounded-full font-semibold ring-2 ring-panel", AVATAR_SIZE[size], "bg-line text-ink-2", className)}
    >
      {text}
      {outside && (
        <span className="absolute -bottom-1 -end-1 flex size-3.5 items-center justify-center rounded-full bg-panel text-ink-3 ring-1 ring-line" title={tUi("party.outside")}>
          <IconOutside size={9} strokeWidth={2.4} />
        </span>
      )}
    </span>
  );
}

/** Overlapping avatars with "+3". */
export function AvatarGroup({ names, max = 4, size = "sm", className }: { names: string[]; max?: number; size?: keyof typeof AVATAR_SIZE; className?: string }) {
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  return (
    <span className={cn("flex items-center -space-x-1.5 rtl:space-x-reverse", className)} role="group" aria-label={names.join(", ")}>
      {shown.map((n) => (
        <Avatar key={n} name={n} size={size} />
      ))}
      {rest > 0 && <span className={cn("relative flex items-center justify-center rounded-full bg-line font-semibold text-ink-3 ring-2 ring-panel", AVATAR_SIZE[size])}>+{rest}</span>}
    </span>
  );
}

/** POL → POD with voyage progress. */
export function RouteBar({ pol, pod, progress }: { pol: string; pod: string; progress: number }) {
  const pct = `${Math.round(progress * 100)}%`;
  const moving = progress > 0 && progress < 1;
  return (
    <span className="flex items-center gap-2" aria-label={tUi("route.label", { pol, pod, pct: Math.round(progress * 100) })}>
      <span className="mono text-[12px] text-ink-3">{pol}</span>
      <span className="relative h-0.5 flex-1 rounded-sm bg-line">
        <span className="absolute inset-y-0 start-0 rounded-sm bg-action" style={{ width: pct }} />
        <span className={cn("absolute top-1/2 -ms-1 size-[9px] -translate-y-1/2 rounded-full border-2 bg-panel", moving ? "animate-sail border-action" : "border-ink-6")} style={{ insetInlineStart: pct }} />
      </span>
      <span className="mono text-[12px] text-ink-3">{pod}</span>
    </span>
  );
}

const PIP = ["bg-line", "bg-warn", "bg-ok", "bg-block"];
const PIP_KEYS = ["docs.notStarted", "docs.awaited", "docs.verified", "docs.mismatch"];

/** Document readiness pips: 0 not started · 1 awaited · 2 verified · 3 mismatch. */
export function DocPips({ pips, label, names }: { pips: (0 | 1 | 2 | 3)[]; label?: string; names?: string[] }) {
  const summary = pips.map((p, i) => `${names?.[i] ?? i + 1}: ${tUi(PIP_KEYS[p])}`).join(", ");
  return (
    <span className="flex items-center gap-1.5" role="img" aria-label={summary}>
      <span className="flex gap-0.5" aria-hidden="true">
        {pips.map((p, i) => (
          <span key={i} title={names?.[i]} className={cn("h-3.5 w-[5px] rounded-sm", PIP[p])} />
        ))}
      </span>
      {label && <span className="mono text-[12px] text-ink-3">{label}</span>}
    </span>
  );
}

function moveFocus(e: KeyboardEvent<HTMLElement>) {
  const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
  if (!keys.includes(e.key)) return;
  const tabs = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]:not(:disabled)"));
  const i = tabs.indexOf(document.activeElement as HTMLButtonElement);
  const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
  const step = (e.key === "ArrowRight") !== rtl ? 1 : -1;
  const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + step + tabs.length) % tabs.length;
  e.preventDefault();
  tabs[next]?.focus();
  tabs[next]?.click();
}

/** Segmented control (a tablist): arrows move and select, Home/End jump. */
export function Segmented<K extends string>({
  items,
  value,
  onChange,
  label,
  className,
  size = "md",
}: {
  items: { key: K; label: ReactNode; count?: number; icon?: ReactNode; disabled?: boolean }[];
  value: K;
  onChange: (k: K) => void;
  label: string;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <div role="tablist" aria-label={label} onKeyDown={moveFocus} className={cn("inline-flex max-w-full flex-wrap gap-0.5 rounded-control bg-line/70 p-[3px]", className)}>
      {items.map((it) => {
        const on = it.key === value;
        return (
          <button
            key={it.key}
            role="tab"
            type="button"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            disabled={it.disabled}
            onClick={() => onChange(it.key)}
            className={cn(
              "press inline-flex items-center gap-1.5 rounded-md font-medium transition-colors disabled:opacity-40",
              touchTarget,
              size === "sm" ? "h-6 px-2 text-[12px]" : "h-7 px-2.5 text-[12.5px]",
              "touch:min-h-11 touch:min-w-11 touch:justify-center",
              on ? "bg-panel text-ink shadow-tab" : "text-ink-3 hover:text-ink",
            )}
          >
            {it.icon}
            {it.label}
            {it.count !== undefined && <span className={cn("tabular-nums", on ? "text-ink-4" : "text-ink-5")}>{it.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Placeholder that matches the layout it stands in for. */
export function Skeleton({ className, rounded = "md" }: { className?: string; rounded?: "md" | "full" | "card" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "block animate-pulse bg-line/80",
        rounded === "full" ? "rounded-full" : rounded === "card" ? "rounded-card" : "rounded-md",
        className,
      )}
    />
  );
}

/** Text lines skeleton: `<SkeletonText lines={3} />`. */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <span className={cn("flex flex-col gap-2", className)} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn("h-3", i === lines - 1 ? "w-3/5" : "w-full")} />
      ))}
    </span>
  );
}

const DRAWINGS = {
  inbox: "M8 30h14l3 5h14l3-5h14M8 30l6-16h36l6 16v14H8z",
  search: "M28 12a14 14 0 1 1 0 28 14 14 0 0 1 0-28zM38 38l12 12",
  ship: "M8 40h48l-6 10H14zM16 40V26h32v14M24 26v-8h16v8M32 10v8",
  doc: "M18 8h20l10 10v38H18zM38 8v10h10M24 30h18M24 38h18M24 46h10",
  box: "M32 8l22 12v24L32 56 10 44V20zM32 32l22-12M32 32 10 20M32 32v24",
  check: "M32 8a24 24 0 1 1 0 48 24 24 0 0 1 0-48zM22 32l7 7 13-14",
  people: "M24 26a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM8 52c0-9 7-15 16-15s16 6 16 15M42 28a7 7 0 1 0 0-14M46 37c6 2 10 7 10 15",
  chart: "M10 54h44M16 46V30M28 46V20M40 46V34M52 46V14",
  lock: "M18 30h28v22H18zM24 30v-8a8 8 0 0 1 16 0v8",
} as const;

export type EmptyDrawing = keyof typeof DRAWINGS;

/** A small line drawing in ink-5 for empty states (no illustrations or stock art). */
export function LineDrawing({ name, className }: { name: EmptyDrawing; className?: string }) {
  return (
    <svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cn("text-ink-5", className)}>
      <path d={DRAWINGS[name]} />
    </svg>
  );
}

/** One sentence plus the next action. */
export function EmptyState({ title, children, className, drawing, action, compact }: { title: string; children?: ReactNode; className?: string; drawing?: EmptyDrawing; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={cn("flex flex-col items-center gap-2 px-6 text-center", compact ? "py-8" : "py-12", className)}>
      {drawing && <LineDrawing name={drawing} className={cn("mb-2", compact && "size-12")} />}
      <div className="text-[14px] font-medium text-ink">{title}</div>
      {children && <div className="max-w-sm text-[13px] leading-5 text-ink-4">{children}</div>}
      {action && <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

/** What happened and what to do, with a retry. */
export function ErrorState({ error, onRetry, title }: { error: unknown; onRetry?: () => void; title?: string }) {
  const msg = error instanceof Error ? error.message : tUi("error.generic");
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <svg width="40" height="40" viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true" className="text-ink-5">
        <path d="M32 8 6 54h52zM32 26v12M32 46h.01" />
      </svg>
      <div className="text-[14px] font-medium text-ink">{title ?? tUi("error.title")}</div>
      <div className="max-w-sm text-[13px] text-ink-4">{msg}</div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="press h-8 rounded-control border border-control bg-panel px-3 text-[13px] text-ink-2 shadow-raise hover:bg-subtle touch:h-11">
          {tUi("error.retry")}
        </button>
      )}
    </div>
  );
}

/** Progress ring, e.g. "84% of documents ready". Tone follows meaning (default action). */
export function Ring({ pct, label, size = 76, tone = "info", stroke = 3.2, children }: { pct: number; label: string; size?: number; tone?: Tone; stroke?: number; children?: ReactNode }) {
  const v = Math.max(0, Math.min(100, pct));
  const color = { info: "var(--color-action)", ok: "var(--color-ok)", warn: "var(--color-warn)", block: "var(--color-block)", neutral: "var(--color-ink-4)" }[tone];
  return (
    <span className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 36 36" role="img" aria-label={label}>
        <circle cx="18" cy="18" r="15.9" fill="none" stroke="var(--color-line)" strokeWidth={stroke} />
        <circle cx="18" cy="18" r="15.9" fill="none" stroke={color} strokeWidth={stroke} strokeDasharray={`${v} 100`} pathLength={100} strokeLinecap="round" transform="rotate(-90 18 18)" style={{ transition: "stroke-dasharray 600ms var(--ease-out-expo)" }} />
      </svg>
      <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center font-semibold tabular-nums text-ink" style={{ fontSize: Math.max(10, size * 0.22) }}>
        {children ?? `${Math.round(v)}%`}
      </span>
    </span>
  );
}
