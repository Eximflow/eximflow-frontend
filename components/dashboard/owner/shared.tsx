"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import type { Tone } from "@/lib/api/core/types";
import type { MoneyFigure } from "@/lib/api/owner-dashboard/types";
import { toneDot, toneInk } from "@/lib/tone";

export { toneDot, toneInk };

/** A calendar day (YYYY-MM-DD) as "1 Apr 2026", the same everywhere on the screen. */
export const dayText = (day: string) => formatDate(`${day}T12:00:00Z`, { day: "numeric", month: "short", year: "numeric" }, "UTC");

/** True when a figure carries at least one currency line. */
export const hasAmounts = (f: MoneyFigure) => f.amounts.length > 0;

/** A quiet "nothing here" line inside a block. */
export function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="m-0 py-2 text-[13px] text-ink-4">{children}</p>;
}

/** Label above a value, stacking on a phone. */
export function Fact({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <div className="text-[12.5px] text-ink-4">{label}</div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A row that is a link: at least 44 px tall on a phone, fills the card width. */
export function RowLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn("hit flex min-h-11 min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5 text-ink hover:text-ink", className)}>
      {children}
    </Link>
  );
}

export function ToneDot({ tone }: { tone: Tone }) {
  return <span aria-hidden="true" className={cn("inline-block size-2 shrink-0 rounded-full", toneDot[tone])} />;
}
