"use client";

import { cn } from "@/lib/cn";
import { DateText } from "@/components/patterns";
import { dayText } from "@/components/dashboard/owner/shared";
import type { GovernmentOwedLine } from "@/lib/api/government-owed/types";
import { dueText, RiskAmount, SubjectLink } from "../risk-row";
import { useMoneyT } from "../use-money-t";
import { useGovernmentT } from "./use-government-t";

/**
 * One item the government owes: its group, the record, the amount, how long it has waited (and since when), the
 * due text when there is a date, the status, the server's sentence and the next step. Read-only: nothing is sent or
 * changed from here.
 */
export function GovernmentOwedRow({ line, baseCurrency }: { line: GovernmentOwedLine; baseCurrency: string }) {
  const t = useGovernmentT();
  const money = useMoneyT();
  const due = dueText(money, line);
  const overdue = (line.days_left ?? 0) < 0;
  return (
    <li data-gov-row={line.key} data-group={line.group} className="flex min-w-0 flex-col gap-2 rounded-card border border-hairline bg-panel px-4 py-3 shadow-raise md:px-[18px]">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-col">
          <span className="text-[12.5px] font-medium text-ink-3">{line.group_label}</span>
          <SubjectLink line={line} />
        </div>
        <div className="flex min-w-0 flex-col items-end gap-0.5 max-md:items-start">
          <RiskAmount line={line} baseCurrency={baseCurrency} className="items-end max-md:items-start" />
          <span data-waiting="" title={dayText(line.waiting_since)} className="text-[12.5px] font-medium text-ink-2">
            {t("waiting", { count: line.days_waiting })}
          </span>
          <span data-since="" className="text-[12px] text-ink-4">
            {t("since", { date: "\u0000" }).split("\u0000").map((part, i) => (i === 0 ? part : [<DateText key="d" value={line.waiting_since} />, part]))}
          </span>
          {due && (
            <span data-due="" title={line.due_on ? dayText(line.due_on) : undefined} className={cn("text-[12.5px]", overdue ? "text-block-ink" : "text-ink-3")}>
              {due}
            </span>
          )}
        </div>
      </div>
      <p data-status="" className="m-0 text-[12.5px] text-ink-3">{t("status", { status: line.status_label })}</p>
      <p className="m-0 text-[13.5px] leading-5 text-ink-2">{line.explanation}</p>
      <p data-next="" className="m-0 text-[13px] text-ink">{t("next", { action: line.suggested_action.label })}</p>
    </li>
  );
}
