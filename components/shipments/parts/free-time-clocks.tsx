"use client";

// SHP-03h free time: one row per container clock (origin detention, destination demurrage, combined) with days left or
// days over, the free days, the per-diem and the cost so far, and a shipment total. Tone is meaning only: running with
// more than two days left is neutral, two or fewer is warn, over the free time is block; the words carry it for screen
// readers too. Amounts are masked without finance access ("Rate unknown" still tells whether a rate exists).
import { Fragment, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Dot, HiddenForRole } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { toneInk } from "@/lib/tone";
import type { Tone } from "@/lib/api/core/types";
import type { FreeTime, MoneyOut } from "@/lib/api/shipments/types";
import { looseT, useShipT } from "../i18n";

/** "USD 75.00": the code first, the amount in the viewer's number format. */
const money = (m: MoneyOut) => `${m.currency} ${formatMoney(m, { display: "none" })}`;

function clockTone(c: Pick<FreeTime, "days_left" | "days_over" | "running">): Tone {
  if (c.days_over > 0) return "block";
  if (!c.running) return "neutral";
  return c.days_left <= 2 ? "warn" : "neutral";
}

function ClockRow({ c, hideAmounts }: { c: FreeTime; hideAmounts: boolean }) {
  const t = useShipT();
  const l = looseT(t);
  const tone = clockTone(c);
  const over = c.days_over;
  const status = over > 0 ? t("freeTime.daysOver", { count: over }) : c.running ? t("freeTime.daysLeft", { count: Math.max(0, c.days_left) }) : t("freeTime.stopped");
  const toneWord = over > 0 ? t("freeTime.tone.block") : !c.running ? t("freeTime.tone.stopped") : tone === "warn" ? t("freeTime.tone.warn") : t("freeTime.tone.neutral");
  const perDiem: ReactNode = !c.per_diem ? t("freeTime.rateUnknown") : hideAmounts ? <HiddenForRole /> : t("freeTime.perDay", { money: money(c.per_diem) });
  const soFar: ReactNode = c.per_diem && c.cost_so_far && over > 0 ? (hideAmounts ? <HiddenForRole /> : t("freeTime.soFar", { money: money(c.cost_so_far) })) : null;
  const parts = [perDiem, soFar, c.free_days != null ? t("freeTime.freeDays", { count: c.free_days }) : null].filter((x) => x !== null);
  return (
    <li data-tone={tone} className="flex min-w-0 flex-col gap-0.5 py-2 text-[12.5px] sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
      <span className="flex min-w-0 flex-wrap items-baseline text-ink-3">
        <span className="font-medium text-ink-2">{l(`freeTime.kind.${c.kind}`, c.kind)}</span>
        {c.container_number && (
          <>
            <span aria-hidden="true">{" · "}</span>
            <span className="mono">{c.container_number}</span>
          </>
        )}
        <span aria-hidden="true">{" · "}</span>
        <span className={cn("inline-flex items-center gap-1.5 tabular-nums", toneInk[tone], tone !== "neutral" && "font-semibold")}>
          <Dot tone={tone} />
          {status}
          <span className="sr-only"> ({toneWord})</span>
        </span>
      </span>
      <span className="tabular-nums text-ink-4">
        <span aria-hidden="true" className="hidden sm:inline">{" · "}</span>
        {parts.map((p, i) => (
          <Fragment key={i}>
            {i > 0 && " · "}
            {p}
          </Fragment>
        ))}
      </span>
    </li>
  );
}

export function FreeTimeClocks({ clocks, total, hideAmounts = false }: { clocks: readonly FreeTime[]; total?: MoneyOut | null; hideAmounts?: boolean }) {
  const t = useShipT();
  if (clocks.length === 0) return null;
  return (
    <div className="mt-3 border-t border-hairline pt-3" data-testid="free-time-clocks">
      <h3 className="m-0 mb-1 text-[12px] font-semibold text-ink-3">{t("freeTime.title")}</h3>
      <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
        {clocks.map((c, i) => (
          <ClockRow key={`${c.kind}-${c.container_number ?? i}-${i}`} c={c} hideAmounts={hideAmounts} />
        ))}
      </ul>
      {total && (
        <p className="m-0 mt-2 flex flex-wrap items-center gap-x-1 border-t border-hairline pt-2 text-[12.5px] font-semibold text-ink">
          {t("freeTime.totalLabel")} {hideAmounts ? <HiddenForRole /> : money(total)}
        </p>
      )}
    </div>
  );
}
