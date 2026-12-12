"use client";

/**
 * Pieces every AI-layer screen shares (plan §6.1): the namespace translator, the AI-off state, measured rates with
 * their interval, the level control, people's names, desk names, panel sections and small tone helpers.
 */
import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { DEMO_IDENTITIES } from "@/lib/auth/demo";
import { useMe } from "@/lib/api/me";
import { useMembers } from "@/lib/api/reference";
import type { MeasuredRate, RateRead } from "@/lib/api/autonomy/types";
import { certainty } from "@/lib/api/autonomy/logic/stats";
import { ratioToPercent } from "@/lib/api/autonomy/logic/decimal";
import { LEVEL_LADDER, type AutonomyLevel, type DeskKey } from "@/lib/api/autonomy/catalogue";
import { formatMoney, formatNumber } from "@/lib/format";
import { cn } from "@/lib/cn";
import { useT, type T } from "@/lib/i18n";
import { AiMark } from "@/components/ai";
import { Tooltip } from "@/components/ui";
import { IconLock } from "@/components/ui/icons";

export type AiT = T<"ai">;
/** Dynamic keys (enum values) — every value has a key in `messages/en/ai.json` (checked by a unit test). */
export type LooseT = (key: string, values?: Record<string, string | number | Date | null | undefined>) => string;

export function useAiT(): { t: AiT; tx: LooseT; txOr: (key: string, fallback: string, values?: Record<string, string | number>) => string } {
  const t = useT("ai");
  return useMemo(() => {
    const tx = t as unknown as LooseT;
    const has = (k: string) => (t as unknown as { has: (k: string) => boolean }).has(k);
    return { t, tx, txOr: (key, fallback, values) => (has(key) ? tx(key, values) : fallback) };
  }, [t]);
}

/* ------------------------------------------------------------------ people */

/** Names by user id: workspace members, then the demo team (mock mode). */
export function usePeople(): (userId: string | null | undefined) => string | null {
  const members = useMembers();
  return useMemo(() => {
    const map = new Map<string, string>();
    for (const d of Object.values(DEMO_IDENTITIES)) map.set(d.userId, d.name);
    for (const m of (members.data as { user_id: string; full_name: string }[] | undefined) ?? []) map.set(m.user_id, m.full_name);
    return (id) => (id ? (map.get(id) ?? null) : null);
  }, [members.data]);
}

/** The signed-in person: role, permissions and their own approval limit when set. */
export function useActor() {
  const me = useMe();
  const members = useMembers();
  const data = me.data;
  const own = (members.data as { user_id: string; approval_limit_amount: string | null; approval_limit_currency: string | null }[] | undefined)?.find((m) => m.user_id === data?.user_id);
  return {
    ready: !!data,
    id: data?.user_id ?? null,
    name: data?.full_name ?? null,
    role: (data?.role ?? "viewer") as string,
    permissions: (data?.permissions ?? []) as readonly string[],
    limit: own?.approval_limit_amount && own.approval_limit_currency ? { amount: own.approval_limit_amount, currency: own.approval_limit_currency } : null,
  };
}

export const isOwnerOrAdmin = (role: string) => role === "owner" || role === "admin";

/* ------------------------------------------------------------------ desks */

export function useDeskName(): (desk: DeskKey | "other" | null | undefined) => string {
  const { tx } = useAiT();
  return (desk) => tx(`deskNames.${desk ?? "other"}`);
}

/* ------------------------------------------------------------------ numbers */

export const usd = (amount: string, decimals?: number) => formatMoney({ amount, currency: "USD" }, decimals !== undefined ? { decimals } : {});

/** A ratio as a whole percent: the backend's numbers (0.9731) or the mock-only decimal strings ("0.9731"). */
const percentOf = (ratio: number | string | null | undefined): number | null => (typeof ratio === "number" ? Math.round(ratio * 100) : ratioToPercent(ratio));

/**
 * "96% (93–98%, 357 items)", with "Early" under 30 items. Takes the backend's numeric `RateRead` (AI-12); the
 * mock-only readiness and desk rates still carry decimal strings (`MeasuredRate`), which it reads the same way.
 */
export function RateText({ rate, className, compact }: { rate: RateRead | MeasuredRate | null | undefined; className?: string; compact?: boolean }) {
  const { t } = useAiT();
  if (!rate || rate.value === null || rate.n === 0) return <span className={cn("text-ink-4", className)}>{t("common.noData")}</span>;
  const pct = percentOf(rate.value);
  const lo = percentOf(rate.lower);
  const hi = percentOf(rate.upper);
  const c = certainty({ n: rate.n, lower: rate.lower === null ? null : String(rate.lower), upper: rate.upper === null ? null : String(rate.upper) });
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-x-1.5 tabular-nums", className)}>
      <span className="font-semibold text-ink">{pct}%</span>
      {!compact && lo !== null && hi !== null && <span className="text-[12px] text-ink-4">{t("accuracy.range", { lower: lo, upper: hi, n: rate.n })}</span>}
      {c === "early" && (
        <Tooltip content={t("accuracy.early")}>
          <span tabIndex={0} className="rounded-chip bg-warn-tint px-1.5 text-[11px] font-medium text-warn-ink">
            {t("accuracy.earlyShort")}
          </span>
        </Tooltip>
      )}
    </span>
  );
}

/* ------------------------------------------------------------------ level control */

export interface LevelControlProps {
  value: AutonomyLevel;
  onChange: (level: AutonomyLevel) => void;
  /** Levels that can't be chosen, with why (shown as the tooltip). */
  refusals?: Partial<Record<AutonomyLevel, string | null>>;
  disabled?: boolean;
  label: string;
  size?: "sm" | "md";
  className?: string;
}

/** "Before it acts": Always ask · Ask if unsure · Act, then tell me. Raising past a gate shows why it can't. */
export function LevelControl({ value, onChange, refusals = {}, disabled, label, size = "sm", className }: LevelControlProps) {
  const { tx } = useAiT();
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex max-w-full rounded-control bg-line/70 p-[3px]", className)}>
      {LEVEL_LADDER.map((level) => {
        const on = level === value;
        const refusal = refusals[level] ?? null;
        const btn = (
          <button
            key={level}
            type="button"
            role="radio"
            aria-checked={on}
            aria-disabled={disabled || (!!refusal && !on) || undefined}
            onClick={() => !disabled && !on && !refusal && onChange(level)}
            className={cn(
              "press relative inline-flex items-center gap-1 whitespace-nowrap rounded-md font-medium transition-colors max-md:min-h-11 pointer-coarse:min-h-11",
              size === "sm" ? "h-6 px-2 text-[12px]" : "h-7 px-2.5 text-[12.5px]",
              on ? "bg-panel text-ink shadow-tab" : "text-ink-3 hover:text-ink",
              (disabled || refusal) && !on && "cursor-not-allowed opacity-50 hover:text-ink-3",
            )}
          >
            {level === "act_then_tell" && <AiMark size={10} />}
            {tx(`levels.${level}`)}
            {refusal && !on && <IconLock size={10} />}
          </button>
        );
        return refusal && !on ? (
          <Tooltip key={level} content={refusal}>
            <span className="inline-flex">{btn}</span>
          </Tooltip>
        ) : (
          btn
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ layout */

/** A panel section: title row (with count and actions) over its content. */
export function Panel({ title, count, actions, children, className, bodyClassName, id, description }: { title: ReactNode; count?: number | null; actions?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string; id?: string; description?: ReactNode }) {
  return (
    <section aria-labelledby={id ? `${id}-title` : undefined} className={cn("min-w-0 rounded-card border border-hairline bg-panel shadow-raise", className)}>
      <header className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b border-hairline px-4 py-2.5">
        <h2 id={id ? `${id}-title` : undefined} className="m-0 text-[13.5px] font-semibold text-ink">
          {title}
          {count !== undefined && count !== null && <span className="ms-1.5 font-normal tabular-nums text-ink-4">{count}</span>}
        </h2>
        {description && <p className="m-0 text-[12.5px] text-ink-4">{description}</p>}
        {actions && <div className="ms-auto flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <div className={cn("min-w-0", bodyClassName)}>{children}</div>
    </section>
  );
}

/** KPI tile row item. */
export function Kpi({ label, value, sub, tone, href, className }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "warn" | "block" | "ok"; href?: string; className?: string }) {
  const body = (
    <>
      <div className="text-[12px] font-medium text-ink-4">{label}</div>
      <div className={cn("mt-1 text-[22px] font-semibold leading-7 tabular-nums tracking-tight max-md:text-[18px] max-md:leading-6", tone === "warn" ? "text-warn-ink" : tone === "block" ? "text-block-ink" : tone === "ok" ? "text-ok-ink" : "text-ink")}>{value}</div>
      {sub && <div className="mt-0.5 text-[12px] text-ink-4">{sub}</div>}
    </>
  );
  const cls = cn("block min-w-0 rounded-card border border-hairline bg-panel px-4 py-3 shadow-raise max-md:px-3 max-md:py-2.5", className);
  return href ? (
    <Link href={href} className={cn(cls, "text-inherit transition-colors hover:border-line hover:text-inherit")}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Tone → classes for a small status chip (status words use the -ink tone for contrast). */
export function toneChip(tone: "ok" | "warn" | "block" | "neutral" | "ai" | "info"): string {
  switch (tone) {
    case "ok":
      return "border-ok-line bg-ok-tint text-ok-ink";
    case "warn":
      return "border-warn-line bg-warn-tint text-warn-ink";
    case "block":
      return "border-block-line bg-block-tint text-block-ink";
    case "info":
      return "border-action-line bg-action-tint text-ink-2";
    case "ai":
      return "border-transparent ring-ai text-ink-2";
    default:
      return "border-line bg-subtle text-ink-3";
  }
}

export function Chip({ tone = "neutral", children, className, icon }: { tone?: Parameters<typeof toneChip>[0]; children: ReactNode; className?: string; icon?: ReactNode }) {
  return (
    <span className={cn("inline-flex h-6 max-w-full items-center gap-1 whitespace-nowrap rounded-full border px-2 text-[11.5px] font-medium", toneChip(tone), className)}>
      {icon}
      <span className="truncate">{children}</span>
    </span>
  );
}

/** A thin progress bar (plan progress, budgets, gate samples). */
export function Meter({ value, tone = "ok", label, className }: { value: number; tone?: "ok" | "warn" | "block" | "action"; label: string; className?: string }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <span role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} className={cn("relative block h-1.5 overflow-hidden rounded-full bg-line", className ?? "w-full")}>
      <span className={cn("absolute inset-y-0 start-0 rounded-full transition-[width] duration-300 ease-out", tone === "ok" ? "bg-ok" : tone === "warn" ? "bg-warn" : tone === "block" ? "bg-block" : "bg-action")} style={{ width: `${pct}%` }} />
    </span>
  );
}

/** "840 ms", "4.2 s", "2 min 05 s" — run and step timings. */
export function useMs(): (ms: number | null | undefined) => string {
  const { t } = useAiT();
  return (ms) => {
    if (ms === null || ms === undefined) return "—";
    if (ms < 1000) return t("runs.duration.ms", { n: Math.round(ms) });
    if (ms < 60_000) return t("runs.duration.s", { n: formatNumber(ms / 1000, ms < 10_000 ? 1 : 0) });
    const m = Math.floor(ms / 60_000);
    const s = Math.round((ms % 60_000) / 1000);
    return t("runs.duration.min", { m, s: String(s).padStart(2, "0") });
  };
}

/** "0:28" — the undo countdown. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** A compact level chip for dense grids (the matrix): same meaning as AutonomyBadge, ink text for contrast at 11 px. */
export function LevelChip({ level, className }: { level: AutonomyLevel | "never"; className?: string }) {
  const { tx } = useAiT();
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-full border px-2 text-[11px] font-medium",
        level === "act_then_tell" ? "border-transparent text-ink-2 ring-ai" : level === "ask_if_unsure" ? "border-action-line bg-action-tint text-ink-2" : "border-line bg-panel text-ink-3",
        className,
      )}
    >
      {level === "act_then_tell" ? <AiMark size={10} /> : level === "never" ? <IconLock size={10} /> : <span aria-hidden="true" className={cn("size-1.5 rounded-full", level === "ask_if_unsure" ? "bg-action" : "bg-ink-5")} />}
      {level === "never" ? tx("autonomy.never") : tx(`levels.${level}`)}
    </span>
  );
}
