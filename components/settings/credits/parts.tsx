"use client";

import { useCallback } from "react";
import type { CreditEntry, CreditsOverview, CreditStatus } from "@/lib/api/credits/types";
import { formatChange, formatCredits, pluralCount, resetDate, shareOf, STATE_TONE } from "@/lib/api/credits/logic";
import { useCreditLedger } from "@/lib/api/credits/hooks";
import { useOp } from "@/lib/api/core/hooks";
import { formatDate, formatDecimal, formatPercent } from "@/lib/format";
import { Button, Callout } from "@/components/ui";
import { IconChevronDown } from "@/components/ui/icons";
import { Meter, Panel, PanelHead, QueryGate, StatusLabel, DATE_Y, useSettingsT } from "../kit";

/** "1,240 credits", "1 credit", "0.5 credits": the plural rule looks at the number as shown. */
export function useAmount() {
  const { t } = useSettingsT();
  return useCallback((value: string | number | null | undefined) => t("credits.amount", { count: pluralCount(value), value: formatCredits(value) }), [t]);
}

export function BalancePanel({ status, onRequest }: { status: CreditStatus | CreditsOverview; onRequest: () => void }) {
  const { t, tx } = useSettingsT();
  const amount = useAmount();
  // The same query as `useMe` (one cache entry): `/me.early_access` marks the free early-access period.
  const me = useOp("me", undefined, { staleTime: 5 * 60_000 });
  const state = status.state;
  const reset = resetDate(status.cycle_started_at);
  const stateText =
    state === "exhausted" ? t(status.pauses_at_zero === false ? "credits.state.exhaustedContinues" : "credits.state.exhausted") : state === "not_metered" ? t("credits.state.notMetered") : tx(`credits.state.${state}`);
  return (
    <Panel as="section" aria-labelledby="credits-balance-h" className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="credits-balance-h" className="eyebrow m-0 text-ink-4">
          {t("credits.balance.title")}
        </h2>
        {me.data?.early_access && <span className="rounded-full bg-subtle px-2 py-0.5 text-[11.5px] font-medium text-ink-3">{t("credits.earlyAccess")}</span>}
      </div>
      {state === "not_metered" ? (
        <Callout tone="info">{stateText}</Callout>
      ) : (
        <>
          <p className="m-0 text-[28px] font-semibold leading-8 tracking-[-0.015em] text-ink tabular-nums">{t("credits.balance.left", { amount: amount(status.balance) })}</p>
          <p className="m-0 text-[13px] text-ink-3">{t("credits.balance.cycle", { amount: amount(status.cycle_credited), date: reset ?? "" })}</p>
          <div>
            <StatusLabel tone={STATE_TONE[state]}>{stateText}</StatusLabel>
          </div>
          <div className="mt-1">
            {status.open_request ? (
              <p className="m-0 text-[13px] text-ink-2">{t("credits.request.waiting", { reference: status.open_request.reference })}</p>
            ) : (
              <Button variant="primary" className="max-md:min-h-11" onClick={onRequest}>
                {t("credits.request.button")}
              </Button>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}

export function UsagePanel({ o }: { o: CreditsOverview }) {
  const { t } = useSettingsT();
  const amount = useAmount();
  const empty = o.by_feature.length === 0 && o.by_meter.length === 0;
  const unfunded = Number(o.unfunded_this_cycle) > 0;
  return (
    <Panel as="section" aria-labelledby="credits-usage-h" className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="credits-usage-h" className="m-0 text-[14px] font-semibold text-ink">
          {t("credits.usage.title")}
        </h2>
        {!empty && <span className="text-[12.5px] text-ink-4">{t("credits.usage.used", { amount: amount(o.used_this_cycle) })}</span>}
      </div>
      {empty ? (
        <p className="m-0 text-[13px] text-ink-4">{t("credits.usage.empty")}</p>
      ) : (
        <>
          {unfunded && <p className="m-0 text-[12.5px] text-warn-ink">{t("credits.usage.unfunded", { amount: amount(o.unfunded_this_cycle) })}</p>}
          <div className="flex flex-col gap-3">
            <h3 className="eyebrow m-0 text-ink-4">{t("credits.usage.byFeature")}</h3>
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {o.by_feature.map((f) => {
                const share = shareOf(f.credits, o.used_this_cycle);
                return (
                  <li key={f.feature} className="flex flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-3 text-[13px]">
                      <span className="min-w-0 truncate font-medium text-ink">{f.name}</span>
                      <span className="shrink-0 tabular-nums text-ink-2">
                        {amount(f.credits)} · {t("credits.usage.share", { percent: formatPercent(share) })}
                      </span>
                    </div>
                    <Meter value={Math.round(share * 100)} max={100} label={f.name} />
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="eyebrow m-0 text-ink-4">{t("credits.usage.byMeter")}</h3>
            <table aria-label={t("credits.usage.byMeter")} className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="text-start text-[12px] text-ink-4">
                  <th scope="col" className="py-1.5 pe-2 text-start font-medium">{t("credits.usage.colMeter")}</th>
                  <th scope="col" className="px-2 py-1.5 text-end font-medium">{t("credits.usage.colUsed")}</th>
                  <th scope="col" className="py-1.5 ps-2 text-end font-medium">{t("credits.usage.colCredits")}</th>
                </tr>
              </thead>
              <tbody>
                {o.by_meter.map((m) => (
                  <tr key={m.meter} className="border-t border-line-soft">
                    <th scope="row" className="py-2 pe-2 text-start font-normal text-ink">{m.name}</th>
                    <td className="px-2 py-2 text-end tabular-nums text-ink-2">{`${formatDecimal(m.quantity, Number(m.quantity) % 1 === 0 ? 0 : 2)} ${m.unit_label}`}</td>
                    <td className="py-2 ps-2 text-end tabular-nums text-ink">{formatCredits(m.credits)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  );
}

export function RatesPanel({ o }: { o: CreditsOverview }) {
  const { t, tx } = useSettingsT();
  const amount = useAmount();
  return (
    <Panel as="section" className="overflow-hidden">
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[14px] font-semibold text-ink [&::-webkit-details-marker]:hidden">
          {t("credits.rates.title")}
          <IconChevronDown size={14} className="transition-transform group-open:rotate-180" />
        </summary>
        <div className="border-t border-line-soft px-4 py-3">
          <p className="m-0 mb-2 text-[12.5px] text-ink-4">{t("credits.rates.body")}</p>
          <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
            {o.rates.map((r) => (
              <li key={r.meter} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2 text-[13px]">
                <span className="text-ink">{r.name}</span>
                <span className="tabular-nums text-ink-2">{tx(`credits.rates.perUnit.${r.unit}`, { amount: amount(r.credits_per_unit) })}</span>
              </li>
            ))}
          </ul>
        </div>
      </details>
    </Panel>
  );
}

function whatOf(e: CreditEntry): string {
  const qty = e.quantity ? `${formatDecimal(e.quantity, Number(e.quantity) % 1 === 0 ? 0 : 2)}${e.unit_label ? ` ${e.unit_label}` : ""}` : null;
  return [e.kind_label, e.feature_name ?? e.meter_name, qty, e.reason].filter(Boolean).join(" · ");
}

export function LedgerPanel({ enabled }: { enabled: boolean }) {
  const { t } = useSettingsT();
  const amount = useAmount();
  const q = useCreditLedger({ enabled });
  return (
    <Panel as="section" aria-labelledby="credits-history-h" className="overflow-hidden">
      <PanelHead title={<span id="credits-history-h">{t("credits.history.title")}</span>} />
      <QueryGate query={q.query} skeleton={<div className="skeleton m-4 h-32 rounded-control" />}>
        {() =>
          q.items.length === 0 ? (
            <p className="m-0 px-4 py-6 text-[13px] text-ink-4">{t("credits.history.empty")}</p>
          ) : (
            <table role="table" aria-label={t("credits.history.label")} className="w-full border-collapse text-[13px] max-sm:block">
              <thead role="rowgroup" className="max-sm:sr-only">
                <tr role="row" className="text-[12px] text-ink-4">
                  <th role="columnheader" scope="col" className="px-4 py-2 text-start font-medium">{t("credits.history.colDate")}</th>
                  <th role="columnheader" scope="col" className="px-2 py-2 text-start font-medium">{t("credits.history.colWhat")}</th>
                  <th role="columnheader" scope="col" className="px-2 py-2 text-end font-medium">{t("credits.history.colChange")}</th>
                  <th role="columnheader" scope="col" className="px-4 py-2 text-end font-medium">{t("credits.history.colBalance")}</th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="max-sm:block">
                {q.items.map((e) => (
                  <tr key={e.id} role="row" className="border-t border-line-soft max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-x-3 max-sm:gap-y-0.5 max-sm:px-4 max-sm:py-3">
                    <td role="cell" className="whitespace-nowrap px-4 py-2.5 text-ink-3 max-sm:order-3 max-sm:p-0 max-sm:text-[12px]">{formatDate(e.created_at, DATE_Y)}</td>
                    <td role="cell" className="min-w-0 px-2 py-2.5 text-ink max-sm:order-1 max-sm:p-0">
                      {whatOf(e)}
                      {Number(e.unfunded) > 0 && <span className="block text-[12px] text-warn-ink">{t("credits.usage.unfunded", { amount: amount(e.unfunded) })}</span>}
                    </td>
                    <td role="cell" className={`whitespace-nowrap px-2 py-2.5 text-end font-medium tabular-nums max-sm:order-2 max-sm:p-0 ${Number(e.amount) < 0 ? "text-ink" : "text-ok-ink"}`}>{formatChange(e.amount)}</td>
                    <td role="cell" className="whitespace-nowrap px-4 py-2.5 text-end tabular-nums text-ink-3 max-sm:order-4 max-sm:p-0 max-sm:text-[12px]">
                      <span className="sm:hidden">{t("credits.history.colBalance")} </span>
                      {formatCredits(e.balance_after)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        }
      </QueryGate>
      {q.hasMore && (
        <div className="border-t border-line-soft p-3 text-center">
          <Button size="sm" variant="ghost" className="max-md:min-h-11" loading={q.isLoadingMore} onClick={() => void q.loadMore()}>
            {t("credits.history.loadMore")}
          </Button>
        </div>
      )}
    </Panel>
  );
}
