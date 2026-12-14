"use client";

import Link from "next/link";
import { cn } from "@/lib/cn";
import { formatNumber } from "@/lib/format";
import { NotStated } from "@/components/patterns";
import { IconArrowRight } from "@/components/ui/icons";
import { Tile } from "@/components/operations/shared";
import type { AttentionBlock, DashboardPeriod, IncentivesPendingBlock, PipelineStage, TopBuyer, TurnoverBlock } from "@/lib/api/owner-dashboard/types";
import { MoneyFigureText } from "./money-figure";
import { EmptyLine, Fact, ToneDot, dayText, hasAmounts, toneInk } from "./shared";
import { useOwnerT } from "./use-owner-t";

/** Export turnover: this period and the fiscal year to date (the server's figures, one line per currency). */
export function TurnoverCard({ turnover, period, periodLabel, baseCurrency, className }: { turnover: TurnoverBlock; period: DashboardPeriod; periodLabel: string; baseCurrency: string; className?: string }) {
  const t = useOwnerT();
  return (
    <Tile title={t("turnover.title")} className={className} data-block="turnover">
      <div className="flex flex-col gap-4">
        <Fact label={periodLabel}>
          <MoneyFigureText figure={turnover.period} baseCurrency={baseCurrency} size="lg" empty={t(`turnover.empty.${period}`)} />
        </Fact>
        <Fact label={t("turnover.fiscalYear", { date: dayText(turnover.fiscal_year_from) })}>
          <MoneyFigureText figure={turnover.fiscal_year} baseCurrency={baseCurrency} empty={t("turnover.empty.fiscalYear")} />
        </Fact>
      </div>
    </Tile>
  );
}

/** The server's share ("35.16") in the person's number format, with the digits it sent; nothing is recomputed. */
function sharePct(pct: string): string {
  const digits = pct.includes(".") ? pct.split(".")[1].length : 0;
  return formatNumber(pct, digits);
}

/** The five biggest buyers of the fiscal year, each a link to the party; share is shown as the server states it. */
export function TopBuyersCard({ buyers, baseCurrency, className }: { buyers: TopBuyer[]; baseCurrency: string; className?: string }) {
  const t = useOwnerT();
  return (
    <Tile title={t("buyers.title")} className={className} data-block="top-buyers">
      {buyers.length === 0 ? (
        <EmptyLine>{t("buyers.empty")}</EmptyLine>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
          {buyers.map((b) => (
            <li key={b.party_id} className="py-1.5">
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                <Link href={b.href} className="hit inline-flex min-h-11 min-w-0 items-center text-[13.5px] font-medium">
                  <span className="break-words">{b.name}</span>
                </Link>
                <div className="flex min-w-0 flex-col items-end gap-0.5 max-md:items-start">
                  <MoneyFigureText figure={b.turnover} baseCurrency={baseCurrency} />
                  <span className="tabular text-[12.5px] text-ink-4">{b.share_pct === null ? <NotStated /> : t("buyers.share", { pct: sharePct(b.share_pct) })}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Tile>
  );
}

/** Incentives still to be paid, per scheme. Not rendered when the workspace has no incentive scheme (`applies: false`). */
export function IncentivesCard({ block, baseCurrency, className }: { block: IncentivesPendingBlock; baseCurrency: string; className?: string }) {
  const t = useOwnerT();
  if (!block.applies) return null;
  return (
    <Tile title={t("incentives.title")} href={block.href} hrefLabel={t("incentives.view")} className={className} data-block="incentives">
      {block.programmes.length === 0 && !hasAmounts(block.total) ? (
        <EmptyLine>{t("incentives.empty")}</EmptyLine>
      ) : (
        <div className="flex flex-col gap-3">
          <MoneyFigureText figure={block.total} baseCurrency={baseCurrency} size="lg" />
          <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
            {block.programmes.map((p) => (
              <li key={p.programme_code} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2">
                <div className="min-w-0">
                  <div className="text-[13.5px] font-medium">{p.programme_name}</div>
                  <div className="text-[12.5px] text-ink-4">{t("incentives.claims", { count: p.count })}</div>
                </div>
                <MoneyFigureText figure={p.pending} baseCurrency={baseCurrency} className="items-end max-md:items-start" />
              </li>
            ))}
          </ul>
        </div>
      )}
    </Tile>
  );
}

/** quoted → ordered → in production → ready to ship → on the water: five links with their counts. */
export function PipelineCard({ stages, className }: { stages: PipelineStage[]; className?: string }) {
  const t = useOwnerT();
  return (
    <Tile title={t("pipeline.title")} className={className} data-block="pipeline">
      <ol aria-label={t("pipeline.title")} className="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-5">
        {stages.map((s) => (
          <li key={s.stage}>
            <Link href={s.stage === "quoted" ? "/sales/quotations?f=status:in:sent" : s.href} aria-label={`${s.label}: ${s.count}`} className="press flex min-h-11 items-center justify-between gap-2 rounded-control border border-hairline px-3 py-2 hover:bg-subtle sm:flex-col sm:items-start sm:justify-center">
              <span className="text-[12.5px] text-ink-3">{s.label}</span>
              <span className="tabular text-[22px] font-semibold leading-7 text-ink">{s.count}</span>
            </Link>
          </li>
        ))}
      </ol>
    </Tile>
  );
}

/** How many things need attention, by severity, with the link to the alerts page. */
export function AttentionRow({ attention, className }: { attention: AttentionBlock; className?: string }) {
  const t = useOwnerT();
  const parts: { key: string; tone: "block" | "warn" | "info"; text: string }[] = [];
  if (attention.critical > 0) parts.push({ key: "critical", tone: "block", text: t("attention.critical", { count: attention.critical }) });
  if (attention.warning > 0) parts.push({ key: "warning", tone: "warn", text: t("attention.warning", { count: attention.warning }) });
  if (attention.info > 0) parts.push({ key: "info", tone: "info", text: t("attention.info", { count: attention.info }) });
  return (
    <section data-block="attention" aria-label={t("attention.title")} className={cn("flex min-w-0 animate-up flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-card border border-hairline bg-panel px-4 py-3 shadow-raise md:px-[18px]", className)}>
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="m-0 text-[13px] font-medium text-ink-3">{t("attention.title")}</h2>
        {attention.total === 0 ? (
          <p className="m-0 text-[14px] text-ink-3">{t("attention.none")}</p>
        ) : (
          <ul className="m-0 flex list-none flex-wrap items-center gap-x-4 gap-y-1 p-0 text-[14px] font-medium">
            {parts.map((p) => (
              <li key={p.key} className={cn("inline-flex items-center gap-1.5", toneInk[p.tone])}>
                <ToneDot tone={p.tone} />
                {p.text}
              </li>
            ))}
            {attention.assigned_to_me > 0 && <li className="text-ink-3">{t("attention.assigned", { count: attention.assigned_to_me })}</li>}
          </ul>
        )}
      </div>
      <Link href={attention.href} className="group/see inline-flex min-h-11 items-center gap-1 rounded-chip text-[13px] font-medium text-action hover:text-action-hover">
        {t("attention.view")}
        <IconArrowRight size={12} className="transition-transform group-hover/see:translate-x-0.5 rtl:-scale-x-100" />
      </Link>
    </section>
  );
}

