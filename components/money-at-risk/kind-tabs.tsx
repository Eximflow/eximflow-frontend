"use client";

import { cn } from "@/lib/cn";
import { MoneyFigureText } from "@/components/dashboard/owner/money-figure";
import type { MoneyAtRiskKind, MoneyAtRiskKindTotal } from "@/lib/api/money-at-risk";
import { useMoneyT } from "./use-money-t";

/**
 * The kinds as filter chips: label, count and the server's total per kind. Any number can be on; none on = all.
 * On a phone the row scrolls inside itself, never the page.
 */
export function KindTabs({ kinds, baseCurrency, selected, onToggle, onClear }: { kinds: MoneyAtRiskKindTotal[]; baseCurrency: string; selected: readonly MoneyAtRiskKind[]; onToggle: (kind: MoneyAtRiskKind) => void; onClear: () => void }) {
  const t = useMoneyT();
  const chip = "press flex min-h-11 shrink-0 flex-col items-start gap-1 rounded-card border px-3 py-2 text-left transition-colors";
  return (
    <div role="group" aria-label={t("kindsLabel")} data-kind-tabs="" className="-mx-4 flex max-w-[100vw] gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:max-w-none md:flex-wrap md:overflow-visible md:px-0">
      <button type="button" aria-pressed={selected.length === 0} onClick={onClear} className={cn(chip, "justify-center", selected.length === 0 ? "border-ink bg-ink text-on-ink" : "border-control bg-panel text-ink-3 hover:bg-subtle hover:text-ink")}>
        <span className="text-[13px] font-medium">{t("kindsAll")}</span>
      </button>
      {kinds.map((k) => {
        const on = selected.includes(k.kind);
        return (
          <button key={k.kind} type="button" aria-pressed={on} data-kind-tab={k.kind} onClick={() => onToggle(k.kind)} className={cn(chip, "min-w-[9.5rem]", on ? "border-ink bg-subtle text-ink" : "border-control bg-panel text-ink-3 hover:bg-subtle hover:text-ink")}>
            <span className="flex w-full items-center justify-between gap-2 text-[13px] font-medium">
              <span>{k.label}</span>
              <span className="mono tabular text-[12px] text-ink-4">{k.count}</span>
            </span>
            {k.in_grand_total ? (
              <MoneyFigureText figure={k.total} baseCurrency={baseCurrency} className="text-[12.5px]" />
            ) : (
              <span data-counted-above="" className="text-[12.5px] text-ink-3">{t("alreadyCounted")}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
