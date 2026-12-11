"use client";

import { cn } from "@/lib/cn";
import type { Tone } from "@/lib/api/core/types";
import { HiddenForRole } from "@/components/patterns";
import { Tile } from "@/components/operations/shared";
import type { DashboardAlert, OwnerDashboard, ProceedsItem } from "@/lib/api/owner-dashboard/types";
import { MoneyFigureText, formatFigureAmount } from "./money-figure";
import { EmptyLine, Fact, RowLink, ToneDot, dayText, hasAmounts, toneInk } from "./shared";
import { useOwnerT } from "./use-owner-t";

const SEVERITY_TONE: Record<DashboardAlert["severity"], Tone> = { critical: "block", warning: "warn", info: "info" };

/** Open orders: value, invoiced and what is left to invoice, with the counts that need a look. */
export function OrderBookCard({ d, className }: { d: OwnerDashboard; className?: string }) {
  const t = useOwnerT();
  const b = d.order_book;
  const empty = b.open_orders === 0 && !hasAmounts(b.value);
  return (
    <Tile title={t("orderBook.title")} href="/sales/orders" hrefLabel={t("orderBook.view")} className={className} data-block="order-book">
      {empty ? (
        <EmptyLine>{t("orderBook.empty")}</EmptyLine>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="text-[13px] text-ink-3">
            {t("orderBook.open", { count: b.open_orders })}
            {b.delayed > 0 && <span className={cn("ms-2", toneInk.warn)}>{t("orderBook.delayed", { count: b.delayed })}</span>}
            {b.unpriced > 0 && <span className="ms-2">{t("orderBook.unpriced", { count: b.unpriced })}</span>}
          </div>
          <Fact label={t("orderBook.value")}>
            <MoneyFigureText figure={b.value} baseCurrency={d.base_currency} />
          </Fact>
          <Fact label={t("orderBook.invoiced")}>
            <MoneyFigureText figure={b.invoiced} baseCurrency={d.base_currency} empty={t("figure.none")} />
          </Fact>
          <Fact label={t("orderBook.balance")}>
            <MoneyFigureText figure={b.balance} baseCurrency={d.base_currency} empty={t("figure.none")} />
          </Fact>
        </div>
      )}
    </Tile>
  );
}

/** Cash in: received in the period (named by the API's `period_label`), expected, advances held, unmatched receipts. */
export function CashCard({ d, className }: { d: OwnerDashboard; className?: string }) {
  const t = useOwnerT();
  const c = d.cash;
  const empty = [c.received, c.expected_next_30_days, c.advances_held, c.unmatched_receipts].every((f) => !hasAmounts(f));
  return (
    <Tile title={t("cash.title")} aside={<span className="text-[12.5px] text-ink-4">{c.period_label}</span>} href="/payments/receipts" hrefLabel={t("cash.view")} className={className} data-block="cash">
      {empty ? (
        <EmptyLine>{t("cash.empty")}</EmptyLine>
      ) : (
        <div className="flex flex-col gap-3">
          <Fact label={t("cash.received")}>
            <MoneyFigureText figure={c.received} baseCurrency={d.base_currency} empty={t("figure.none")} />
          </Fact>
          <Fact label={t("cash.expected")}>
            <MoneyFigureText figure={c.expected_next_30_days} baseCurrency={d.base_currency} empty={t("figure.none")} />
          </Fact>
          <Fact label={t("cash.advances")}>
            <MoneyFigureText figure={c.advances_held} baseCurrency={d.base_currency} empty={t("figure.none")} />
          </Fact>
          <Fact label={t("cash.unmatched")}>
            <MoneyFigureText figure={c.unmatched_receipts} baseCurrency={d.base_currency} empty={t("figure.none")} />
          </Fact>
        </div>
      )}
    </Tile>
  );
}

/** Unpaid invoices past their due date, by how late (each bucket a card on a phone, a row beside the others on a desktop). */
export function OverdueCard({ d, className }: { d: OwnerDashboard; className?: string }) {
  const t = useOwnerT();
  const o = d.overdue;
  return (
    <Tile title={t("overdue.title")} href="/payments/ageing" hrefLabel={t("overdue.view")} className={className} data-block="overdue">
      {o.count === 0 ? (
        <EmptyLine>{t("overdue.empty")}</EmptyLine>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-[13px] text-ink-3">{t("overdue.count", { count: o.count })}</span>
            <MoneyFigureText figure={o.total} baseCurrency={d.base_currency} size="lg" />
          </div>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {o.buckets
              .filter((b) => b.count > 0)
              .map((b) => (
                <li key={b.bucket} data-bucket={b.bucket} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 rounded-control border border-hairline px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium">{b.label}</div>
                    <div className="text-[12.5px] text-ink-4">{t("overdue.invoices", { count: b.count })}</div>
                  </div>
                  <MoneyFigureText figure={b.figure} baseCurrency={d.base_currency} className="items-end max-md:items-start" />
                </li>
              ))}
          </ul>
        </div>
      )}
    </Tile>
  );
}

function daysText(t: ReturnType<typeof useOwnerT>, daysLeft: number): string {
  return daysLeft < 0 ? t("proceeds.overdue", { count: -daysLeft }) : t("proceeds.left", { count: daysLeft });
}

function ProceedsRow({ item, t }: { item: ProceedsItem; t: ReturnType<typeof useOwnerT> }) {
  const tone: Tone = item.days_left < 0 ? "block" : "warn";
  return (
    <li className="border-b border-hairline last:border-b-0">
      <RowLink href={item.href}>
        <span className="flex min-w-0 flex-col">
          <span className="mono text-[13px]">{item.invoice_ref ?? item.source_label}</span>{" "}
          <span className="break-words text-[12.5px] text-ink-4">{item.customer_name ? `${item.customer_name} · ${item.source_label}` : item.source_label}</span>
        </span>{" "}
        <span className="flex flex-col items-end gap-0.5 max-md:items-start">
          <span className="mono tabular text-[13px]">{item.amount === null ? <HiddenForRole permission="finance:read" /> : formatFigureAmount(item.amount, item.currency)}</span>{" "}
          <span className={cn("inline-flex items-center gap-1.5 text-[12.5px]", toneInk[tone])}>
            <ToneDot tone={tone} />
            {daysText(t, item.days_left)} · {dayText(item.deadline)}
          </span>
        </span>
      </RowLink>
    </li>
  );
}

/** Export proceeds that must come in by a deadline: the ones past it and the ones close to it. Absent when the workspace has no such rule. */
export function ProceedsCard({ d, className }: { d: OwnerDashboard; className?: string }) {
  const t = useOwnerT();
  const p = d.proceeds;
  if (!p.applies) return null;
  return (
    <Tile title={t("proceeds.title")} href="/payments/realisation" hrefLabel={t("proceeds.view")} className={className} data-block="proceeds">
      {p.items.length === 0 ? (
        <EmptyLine>{t("proceeds.empty", { days: p.window_days })}</EmptyLine>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
            {p.passed > 0 && <span className={toneInk.block}>{t("proceeds.passed", { count: p.passed })}</span>}
            {p.near > 0 && <span className={toneInk.warn}>{t("proceeds.near", { count: p.near })}</span>}
          </div>
          <ul className="m-0 flex list-none flex-col p-0">
            {p.items.map((item) => (
              <ProceedsRow key={`${item.source}-${item.invoice_id}-${item.realisation_id ?? ""}`} item={item} t={t} />
            ))}
          </ul>
        </div>
      )}
    </Tile>
  );
}

/** Shipments that are blocked or being watched, each a link to the shipment. */
export function AtRiskCard({ d, className }: { d: OwnerDashboard; className?: string }) {
  const t = useOwnerT();
  const r = d.shipments_at_risk;
  return (
    <Tile title={t("atRisk.title")} href="/shipments" hrefLabel={t("atRisk.view")} className={className} data-block="at-risk">
      {r.count === 0 ? (
        <EmptyLine>{t("atRisk.empty")}</EmptyLine>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
            {r.blocking > 0 && <span className={toneInk.block}>{t("atRisk.blocking", { count: r.blocking })}</span>}
            {r.watch > 0 && <span className={toneInk.warn}>{t("atRisk.watch", { count: r.watch })}</span>}
          </div>
          <ul className="m-0 flex list-none flex-col p-0">
            {r.items.map((s) => {
              const tone: Tone = s.risk_level === "blocking" ? "block" : "warn";
              return (
                <li key={s.id} className="border-b border-hairline last:border-b-0">
                  <RowLink href={`/shipments/${encodeURIComponent(s.id)}`}>
                    <span className="flex min-w-0 flex-col">
                      <span className="mono text-[13px]">{s.ref}</span>
                      {s.reason && <span className="break-words text-[12.5px] text-ink-4">{s.reason}</span>}
                    </span>
                    <span className={cn("inline-flex items-center gap-1.5 text-[12.5px]", toneInk[tone])}>
                      <ToneDot tone={tone} />
                      {s.risk_label}
                    </span>
                  </RowLink>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Tile>
  );
}

/** Decisions waiting on someone, and how long the oldest has waited. */
export function ApprovalsCard({ d, className }: { d: OwnerDashboard; className?: string }) {
  const t = useOwnerT();
  const a = d.approvals;
  return (
    <Tile title={t("approvals.title")} href="/approvals" hrefLabel={t("approvals.view")} className={className} data-block="approvals">
      {a.count === 0 ? (
        <EmptyLine>{t("approvals.empty")}</EmptyLine>
      ) : (
        <div className="flex flex-col gap-1">
          <span className="tabular text-[22px] font-semibold leading-7">{t("approvals.count", { count: a.count })}</span>
          {a.waiting_over_a_day > 0 && <span className={cn("text-[13px]", toneInk.warn)}>{t("approvals.overDay", { count: a.waiting_over_a_day })}</span>}
        </div>
      )}
    </Tile>
  );
}

/** The alerts the server raised: severity tone, title, how many, and where to go. */
export function AlertsCard({ d, className }: { d: OwnerDashboard; className?: string }) {
  const t = useOwnerT();
  return (
    <Tile title={t("alerts.title")} className={className} data-block="alerts">
      {d.alerts.length === 0 ? (
        <EmptyLine>{t("alerts.empty")}</EmptyLine>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {d.alerts.map((a, i) => {
            const tone = SEVERITY_TONE[a.severity];
            return (
              <li key={`${a.code}-${a.link.subject_id ?? i}`} className="border-b border-hairline last:border-b-0">
                <RowLink href={a.link.href}>
                  <span className="flex min-w-0 items-center gap-2">
                    <ToneDot tone={tone} />
                    <span className="sr-only">{`${a.severity_label}: `}</span>
                    <span className="break-words text-[13.5px]">{a.title}</span>
                  </span>
                  <span className={cn("tabular text-[13px] font-medium", toneInk[tone])}>{` ${a.count}`}</span>
                </RowLink>
              </li>
            );
          })}
        </ul>
      )}
    </Tile>
  );
}

/** The exchange rates the page used, and a warning for each currency that had none. */
export function RatesFooter({ d }: { d: OwnerDashboard }) {
  const t = useOwnerT();
  return (
    <footer data-block="rates" className="flex flex-col gap-1.5 rounded-card border border-hairline bg-panel px-4 py-3 text-[12.5px] text-ink-3 md:px-[18px]">
      <h2 className="m-0 text-[13px] font-medium text-ink-3">{t("rates.title")}</h2>
      {d.rates.length === 0 ? (
        <p className="m-0">{t("rates.none", { base: d.base_currency })}</p>
      ) : (
        <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0">
          {d.rates.map((r) => (
            <li key={`${r.currency}-${r.rate_date}-${r.basis}`} className="mono tabular">
              {t("rates.line", { currency: r.currency, rate: r.rate, date: dayText(r.rate_date), basis: r.basis_label })}
            </li>
          ))}
        </ul>
      )}
      {d.missing_rates.length > 0 && (
        <p role="note" className="m-0 text-warn-ink">
          {t("rates.missing", { currencies: d.missing_rates.join(", ") })}
        </p>
      )}
    </footer>
  );
}

