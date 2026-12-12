"use client";

// Shared pieces for the Home and work screens (HOM-01/02/03, CAL-01, notifications page).
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { Tone } from "@/lib/api/core";
import { formatDate, formatDateTime, formatRelative } from "@/lib/format";
import type { T } from "@/lib/i18n";
import { Tooltip } from "@/components/ui";
import { Kbd } from "@/components/ui/kbd";
import { IconArrowRight } from "@/components/ui/icons";
import type { Lane } from "@/components/ui/display";
import type { ShipmentTracks } from "@/lib/api/operations";

/** A home tile: hairline panel, a quiet header with an optional "see all" link, content below. */
export function Tile({ title, aside, href, hrefLabel, children, className, delay = 0, ...rest }: { title: ReactNode; aside?: ReactNode; href?: string | null; hrefLabel?: string; children: ReactNode; className?: string; delay?: number } & Omit<ComponentProps<"section">, "title">) {
  return (
    <section
      className={cn("flex min-w-0 animate-up flex-col rounded-card border border-hairline bg-panel shadow-raise", className)}
      style={{ animationDelay: `${delay * 40}ms` }}
      {...rest}
    >
      <header className="flex min-h-11 items-center justify-between gap-3 px-4 pt-3 md:px-[18px]">
        <h2 className="m-0 text-[13px] font-medium text-ink-3">{title}</h2>
        <div className="flex items-center gap-2">
          {aside}
          {href && (
            <Link href={href} className="group/see inline-flex items-center gap-1 rounded-chip text-[12.5px] font-medium text-action hover:text-action-hover max-md:min-h-11 pointer-coarse:min-h-11">
              {hrefLabel}
              <IconArrowRight size={12} className="transition-transform group-hover/see:translate-x-0.5 rtl:-scale-x-100" />
            </Link>
          )}
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col px-4 pb-4 pt-2 md:px-[18px]">{children}</div>
    </section>
  );
}

/** Final minimum heights of the Home tiles (#425): the loaded tile and its skeleton share them, so nothing shifts when data arrives. */
export const HOME_TILE_MIN_H = { hero: "min-h-tile-hero", risk: "min-h-tile-risk", lower: "min-h-tile-lower" } as const;

/** Skeleton shaped like a tile (header line + body block). */
export function TileSkeleton({ className, lines = 3 }: { className?: string; lines?: number }) {
  return (
    <div className={cn("flex flex-col gap-3 rounded-card border border-hairline bg-panel p-4 shadow-raise", className)} aria-hidden="true">
      <span className="skeleton h-3.5 w-28" />
      <span className="skeleton h-8 w-40" />
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="skeleton h-3 w-full" style={{ width: `${92 - i * 14}%` }} />
      ))}
    </div>
  );
}

/** Relative time with the absolute date-time in a tooltip ("3 h ago" · "2 Dec, 09:14 IST"). */
export function When({ at, now, className }: { at: string; now?: number; className?: string }) {
  return (
    <Tooltip content={formatDateTime(at, { zone: true })}>
      <time dateTime={at} className={cn("tabular whitespace-nowrap", className)} suppressHydrationWarning>
        {formatRelative(at, now)}
      </time>
    </Tooltip>
  );
}

export const TONE_TEXT: Record<Tone, string> = {
  block: "text-block-ink",
  warn: "text-warn-ink",
  ok: "text-ok-ink",
  info: "text-action",
  neutral: "text-ink-3",
};

const OPS_STEPS = ["planning", "booked", "cargo_ready", "gated_in", "sailed", "arrived", "delivered"] as const;
const DOC_STEPS = ["not_started", "in_progress", "approved", "released"] as const;
const MONEY_STEPS = ["not_invoiced", "invoiced", "partly_paid", "paid", "realised"] as const;
const REG_STEPS = ["not_started", "filed", "cleared", "post_shipment", "complete"] as const;

function lane(key: Lane["key"], steps: readonly string[], track: { state: string; label: string; complete: boolean }, tone: Tone): Lane {
  const i = Math.max(0, steps.indexOf(track.state));
  const done = track.complete ? steps.length : i;
  return { key, steps: steps.length, done, status: track.label, tone: track.complete ? "ok" : tone };
}

/** The four status lanes (Ops · Documents · Money · Regulatory) of an at-risk shipment, for `TrackLanes`. */
export function tracksToLanes(tr: ShipmentTracks, tone: Tone): Lane[] {
  const lanes = [lane("ops", OPS_STEPS, tr.ops, tone), lane("documents", DOC_STEPS, tr.documents, tone), lane("money", MONEY_STEPS, tr.money, tone)];
  if (tr.regulatory.state !== "not_applicable") lanes.push(lane("regulatory", REG_STEPS, tr.regulatory, tone));
  return lanes;
}

/** "Today", "Yesterday", "Tomorrow" or "Tuesday, 1 December" for a YYYY-MM-DD day in the workspace zone. */
export function dayLabel(day: string, now: number, tz: string, t: T<"home">): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now);
  const yesterday = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now - 86_400_000);
  const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now + 86_400_000);
  if (day === today) return t("days.today");
  if (day === yesterday) return t("days.yesterday");
  if (day === tomorrow) return t("days.tomorrow");
  return formatDate(`${day}T12:00:00Z`, { weekday: "long", day: "numeric", month: "long" }, "UTC");
}

/** A quiet row of keyboard shortcuts: key caps with a short verb each ("J K move · E archive"). */
export function KeyHints({ items, label, className }: { items: readonly (readonly [keys: string, verb: string])[]; label: string; className?: string }) {
  return (
    <ul aria-label={label} className={cn("m-0 flex list-none flex-wrap items-center gap-x-3 gap-y-1.5 p-0 text-[11.5px] text-ink-4", className)}>
      {items.map(([keys, verb]) => (
        <li key={keys} className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="inline-flex items-center gap-0.5">
            {keys.split(" ").map((k) => (
              <Kbd key={k}>{k}</Kbd>
            ))}
          </span>
          {verb}
        </li>
      ))}
    </ul>
  );
}
