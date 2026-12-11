"use client";

import Link from "next/link";
import { cn } from "@/lib/cn";
import { dueState, type AlertItem } from "@/lib/api/alerts";
import { formatFigureAmount } from "@/components/dashboard/owner/money-figure";
import { HiddenForRole } from "@/components/patterns";
import { StatusLabel } from "@/components/ui";
import type { AlertsT } from "./use-alerts-t";

/** Critical = block, warning = warn, info = neutral. */
export const SEVERITY_TONE = { critical: "block", warning: "warn", info: "neutral" } as const;

/** "9 days overdue" / "Due today" / "In 5 days"; nothing when the alert has no due date. */
export function dueText(t: AlertsT, item: Pick<AlertItem, "days_left" | "due_on">): string | null {
  const d = dueState(item);
  if (!d) return null;
  return d.state === "today" ? t("due.today") : t(d.state === "overdue" ? "due.overdue" : "due.upcoming", { count: d.days });
}

export function SeverityLabel({ item }: { item: Pick<AlertItem, "severity" | "severity_label"> }) {
  return (
    <StatusLabel tone={SEVERITY_TONE[item.severity]} className="shrink-0 !text-ink-2">
      <span data-severity-label="">{item.severity_label}</span>
    </StatusLabel>
  );
}

/** The amount in its own currency; "Hidden for your role" when the server withheld it; nothing without an amount. */
export function AlertAmount({ item, className }: { item: Pick<AlertItem, "amount">; className?: string }) {
  if (!item.amount) return null;
  if (item.amount.amount === null || item.amount.amount === undefined) return <HiddenForRole className={className} />;
  return (
    <span data-amount="" className={cn("mono tabular text-[14px] font-medium text-ink", className)}>
      {formatFigureAmount(item.amount.amount, item.amount.currency)}
    </span>
  );
}

/** The record's reference as a link (at least 44 px tall on a phone). */
export function SubjectLink({ item, t, className }: { item: Pick<AlertItem, "subject">; t: AlertsT; className?: string }) {
  return (
    <Link href={item.subject.href} className={cn("hit inline-flex min-w-0 items-center text-[13px] font-medium touch:min-h-11", className)}>
      <span className="mono break-words">{item.subject.ref ?? t("record")}</span>
    </Link>
  );
}
