"use client";

import { useT } from "@/lib/i18n";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { ALERT_KINDS, dueState, type AlertItem } from "@/lib/api/alerts";
import { formatFigureAmount } from "@/components/dashboard/owner/money-figure";
import { HiddenForRole } from "@/components/patterns";
import { StatusLabel } from "@/components/ui";
import { useAlertsT, type AlertsT } from "./use-alerts-t";

/** Critical = block, warning = warn, info = neutral. */
export const SEVERITY_TONE = { critical: "block", warning: "warn", info: "neutral" } as const;

/** "9 days overdue" / "Due today" / "In 5 days"; nothing when the alert has no due date. */
export function dueText(t: AlertsT, item: Pick<AlertItem, "days_left" | "due_on">): string | null {
  const d = dueState(item);
  if (!d) return null;
  return d.state === "today" ? t("due.today") : t(d.state === "overdue" ? "due.overdue" : "due.upcoming", { count: d.days });
}

/** The severity in the person's language (the server's label is English only; it is the fallback for a value we do not know). */
export function SeverityLabel({ item }: { item: Pick<AlertItem, "severity" | "severity_label"> }) {
  const t = useAlertsT();
  const known = item.severity in SEVERITY_TONE;
  return (
    <StatusLabel tone={SEVERITY_TONE[item.severity]} className="shrink-0 !text-ink-2">
      <span data-severity-label="">{known ? t(`severity.${item.severity}`) : item.severity_label}</span>
    </StatusLabel>
  );
}

/** The kind in the person's language; a kind this build does not know shows the server's label. */
export function KindLabel({ item, className }: { item: Pick<AlertItem, "kind" | "kind_label">; className?: string }) {
  const t = useAlertsT();
  return <span className={className}>{(ALERT_KINDS as readonly string[]).includes(item.kind) ? t(`kinds.${item.kind}`) : item.kind_label}</span>;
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
  const common = useT("common");
  if (!item.subject.href) return <span className="text-[13px] text-ink-3">{item.subject.ref} · {common("errors.not_found")}</span>;
  return (
    <Link href={item.subject.href} className={cn("hit inline-flex min-w-0 items-center text-[13px] font-medium touch:min-h-11", className)}>
      <span className="mono break-words">{item.subject.ref ?? t("record")}</span>
    </Link>
  );
}
