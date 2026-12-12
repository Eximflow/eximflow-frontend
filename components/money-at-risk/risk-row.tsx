"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { formatFigureAmount } from "@/components/dashboard/owner/money-figure";
import { dayText } from "@/components/dashboard/owner/shared";
import { countdownHref, dueState, showsBase, type MoneyAtRiskLine } from "@/lib/api/money-at-risk";
import { useMoneyT, type MoneyT } from "./use-money-t";

/** "9 days overdue" / "Due today" / "In 12 days"; nothing when the item has no due date. */
export function dueText(t: MoneyT, line: Pick<MoneyAtRiskLine, "days_left">): string | null {
  const d = dueState(line);
  if (!d) return null;
  return d.state === "today" ? t("due.today") : t(`due.${d.state === "overdue" ? "overdue" : "upcoming"}`, { count: d.days });
}

/** The item's amount in its own currency, then "≈ base" in another currency, or "Not converted" without a rate. */
export function RiskAmount({ line, baseCurrency, className }: { line: Pick<MoneyAtRiskLine, "currency" | "amount" | "base_amount">; baseCurrency: string; className?: string }) {
  const t = useMoneyT();
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", className)} data-amount="">
      <span className="mono tabular break-words text-[14px] font-medium text-ink">{formatFigureAmount(line.amount, line.currency)}</span>
      {showsBase(line, baseCurrency) && <span data-base="" className="mono tabular text-[12.5px] text-ink-3">{`≈ ${formatFigureAmount(line.base_amount as string, baseCurrency)}`}</span>}
      {line.currency !== baseCurrency && line.base_amount == null && (
        <span data-not-converted="" className="text-[12.5px] text-warn-ink">
          {t("notConverted")}
        </span>
      )}
    </div>
  );
}

/** The record the item is about: its reference as a link (at least 44 px tall on a phone). */
export function SubjectLink({ line, className }: { line: Pick<MoneyAtRiskLine, "subject">; className?: string }) {
  const t = useMoneyT();
  return (
    <Link href={line.subject.href} className={cn("hit inline-flex min-w-0 items-center text-[13.5px] touch:min-h-11 font-medium", className)}>
      <span className="mono break-words">{line.subject.ref ?? t("record")}</span>
    </Link>
  );
}

/**
 * One item at risk: kind, record, amount, days, the server's sentence and next step, when it was first flagged.
 * Slots for what a sibling adds, so it only appends: `aside` goes right after the sentence (#248's AI sentence),
 * `actions` sits beside the next step (#248's "Draft next step"). Nothing is sent from here.
 */
export function RiskRow({ line, baseCurrency, actions, aside }: { line: MoneyAtRiskLine; baseCurrency: string; actions?: ReactNode; aside?: ReactNode }) {
  const t = useMoneyT();
  const due = dueText(t, line);
  const overdue = (line.days_left ?? 0) < 0;
  return (
    <li data-risk-row={line.key} data-kind={line.kind} className="flex min-w-0 flex-col gap-2 rounded-card border border-hairline bg-panel px-4 py-3 shadow-raise md:px-[18px]">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-col">
          <span className="text-[12.5px] font-medium text-ink-3">{line.kind_label}</span>
          <SubjectLink line={line} />
        </div>
        <div className="flex min-w-0 flex-col items-end gap-0.5 max-md:items-start">
          <RiskAmount line={line} baseCurrency={baseCurrency} className="items-end max-md:items-start" />
          {due && (
            <span data-due="" title={line.due_on ? dayText(line.due_on) : undefined} className={cn("text-[12.5px]", overdue ? "text-block-ink" : "text-ink-3")}>
              {due}
            </span>
          )}
        </div>
      </div>
      <p className="m-0 text-[13.5px] leading-5 text-ink-2">{line.explanation}</p>
      {aside}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p data-next="" className="m-0 flex flex-wrap items-center gap-x-3 text-[13px] text-ink">
          {t("next", { action: line.suggested_action.label })}
          {line.suggested_action.code === "chase_buyer_before_limit" && (
            <Link data-countdown-link="" href={countdownHref(line.subject.id)} className="hit inline-flex items-center font-medium touch:min-h-11">
              {t("openCountdown")}
            </Link>
          )}
        </p>
        {actions}
      </div>
      <p className="m-0 text-[12.5px] text-ink-4">{t("firstFlagged", { date: dayText(line.first_seen_on) })}</p>
    </li>
  );
}
