"use client";

import { cn } from "@/lib/cn";
import { MoneyFigureText } from "@/components/dashboard/owner/money-figure";
import type { GovernmentOwedGroup } from "@/lib/api/government-owed/types";
import { useGovernmentT } from "./use-government-t";

/**
 * The groups as filter chips, in the server's order: label, count, total and how long the oldest has waited. The
 * groups are pack data (programme names), never a list in code. Any number can be on; none on = all. On a phone the
 * row scrolls inside itself, never the page.
 */
export function GroupTabs({ groups, baseCurrency, selected, onToggle, onClear }: { groups: readonly GovernmentOwedGroup[]; baseCurrency: string; selected: readonly string[]; onToggle: (group: string) => void; onClear: () => void }) {
  const t = useGovernmentT();
  const chip = "press flex min-h-11 shrink-0 flex-col items-start gap-1 rounded-card border px-3 py-2 text-left transition-colors";
  return (
    <div role="group" aria-label={t("groupsLabel")} data-group-tabs="" className="-mx-4 flex max-w-[100vw] gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:max-w-none md:flex-wrap md:overflow-visible md:px-0">
      <button type="button" aria-pressed={selected.length === 0} onClick={onClear} className={cn(chip, "justify-center", selected.length === 0 ? "border-ink bg-ink text-on-ink" : "border-control bg-panel text-ink-3 hover:bg-subtle hover:text-ink")}>
        <span className="text-[13px] font-medium">{t("groupsAll")}</span>
      </button>
      {groups.map((g) => {
        const on = selected.includes(g.group);
        return (
          <button key={g.group} type="button" aria-pressed={on} data-group-tab={g.group} onClick={() => onToggle(g.group)} className={cn(chip, "min-w-[9.5rem]", on ? "border-ink bg-subtle text-ink" : "border-control bg-panel text-ink-3 hover:bg-subtle hover:text-ink")}>
            <span className="flex w-full items-center justify-between gap-2 text-[13px] font-medium">
              <span>{g.label}</span>
              <span className="mono tabular text-[12px] text-ink-4">{g.count}</span>
            </span>
            <MoneyFigureText figure={g.total} baseCurrency={baseCurrency} className="text-[12.5px]" />
            <span data-oldest="" className="text-[12px] text-ink-4">{t("oldestDays", { count: g.oldest_days })}</span>
          </button>
        );
      })}
    </div>
  );
}
