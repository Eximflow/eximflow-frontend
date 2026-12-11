"use client";

// SO-02f Payments — the advance, the buyer's LC and the invoices raised against the order, with what's received and outstanding.
import Link from "next/link";
import { cn } from "@/lib/cn";
import { usePermission } from "@/lib/permissions";
import type { Tone } from "@/lib/api/core/types";
import { DateText, ErrorPanel, StatusText } from "@/components/patterns";
import { Skeleton } from "@/components/ui";
import { MarginSummary } from "@/components/money/margin/margin-screen";
import { useMoneyT } from "@/components/money/shared";
import type { SalesOrder } from "@/lib/api/sales";
import { orderPaymentsSummary, useOrderPayments, type OrderInvoice, type OrderLc } from "@/lib/api/sales-orders";
import { Amount, Facts, ScrollX, Section, useSalesT, useSalesTx } from "../shared";

const INVOICE_TONE: Record<string, Tone> = { draft: "neutral", open: "info", partially_paid: "warn", paid: "ok", credited: "neutral", cancelled: "neutral" };
const LC_TONE: Record<string, Tone> = { draft_received: "info", received: "info", under_review: "warn", amendment_requested: "warn", accepted: "ok", utilized: "ok", expired: "block", closed: "neutral", cancelled: "neutral" };

export function PaymentsTab({ so }: { so: SalesOrder }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const tm = useMoneyT();
  const q = useOrderPayments(so.id);
  const canOpenInvoices = usePermission("finance:read");
  const byLc = so.payment_method === "lc_sight" || so.payment_method === "lc_usance";

  if (q.isLoading) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-[92px] w-full" rounded="card" />
        <Skeleton className="h-[180px] w-full" rounded="card" />
      </div>
    );
  }
  if (q.error || !q.data) return <ErrorPanel error={q.error} onRetry={() => void q.refetch()} />;

  const p = q.data;
  const sum = orderPaymentsSummary(so, p);
  const hidden = p.invoices.some((i) => !i.amounts_visible);
  const money = (v: string) => (hidden ? <span className="text-[13px] text-ink-4">{t("payments.hiddenAmounts")}</span> : <Amount amount={v} currency={so.currency} />);

  return (
    <div className="flex flex-col gap-4" data-testid="so-payments">
      <Section title={t("tabs.payments")}>
        <Facts
          columns={4}
          items={[
            { label: t("payments.invoiced"), value: money(sum.invoiced) },
            { label: t("payments.toInvoice"), value: money(sum.toInvoice) },
            { label: t("payments.received"), value: money(sum.received) },
            {
              label: t("payments.outstanding"),
              value: (
                <span className="flex flex-col">
                  {money(sum.outstanding)}
                  {!hidden && Number(sum.overdue) > 0 && (
                    <span className="flex items-center gap-1 text-[12px] font-medium text-block-ink">
                      <Amount amount={sum.overdue} currency={so.currency} size="sm" className="text-block-ink" />
                      {t("payments.overdue")}
                    </span>
                  )}
                </span>
              ),
            },
          ]}
        />
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line-soft pt-3 text-[13px]">
          <span className="text-ink-4">{t("payments.advance")}</span>
          {sum.advance ? (
            <span className="flex flex-wrap items-center gap-2">
              <Amount amount={sum.advance.amount} currency={so.currency} size="sm" />
              {so.advance_pct ? <span className="text-ink-4">({Number(so.advance_pct)}%)</span> : null}
              <StatusText tone={sum.advance.received ? "ok" : "warn"}>{sum.advance.received ? t("payments.advanceReceived") : t("payments.advanceDue")}</StatusText>
            </span>
          ) : (
            <span className="text-ink-3">{t("payments.noAdvance")}</span>
          )}
          <span className="ms-auto text-ink-3">{so.payment_method ? tx(`paymentMethod.${so.payment_method}`) : null}</span>
        </div>
      </Section>

      {(byLc || p.letters_of_credit.length > 0) && (
        <Section
          title={t("payments.lcTitle")}
          description={t("payments.lcDescription")}
          actions={
            <Link href="/letters-of-credit" className="text-[12.5px] font-medium text-action hover:underline relative max-md:after:absolute max-md:after:-inset-x-1 max-md:after:top-1/2 max-md:after:h-11 max-md:after:-translate-y-1/2 max-md:after:content-[''] pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:top-1/2 pointer-coarse:after:h-11 pointer-coarse:after:-translate-y-1/2 pointer-coarse:after:content-['']">
              {t("payments.allLcs")}
            </Link>
          }
        >
          {p.letters_of_credit.length ? (
            <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
              {p.letters_of_credit.map((lc) => (
                <LcRow key={lc.id} lc={lc} />
              ))}
            </ul>
          ) : (
            <p className="m-0 rounded-control bg-warn-tint px-3 py-2 text-[13px] text-warn-ink">{t("payments.lcWaiting")}</p>
          )}
        </Section>
      )}

      <Section
        title={t("payments.invoicesTitle")}
        description={t("payments.invoicesDescription")}
        actions={
          canOpenInvoices ? (
            <Link href={`/payments/invoices?customer_id=${so.customer_id}`} className="text-[12.5px] font-medium text-action hover:underline relative max-md:after:absolute max-md:after:-inset-x-1 max-md:after:top-1/2 max-md:after:h-11 max-md:after:-translate-y-1/2 max-md:after:content-[''] pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:top-1/2 pointer-coarse:after:h-11 pointer-coarse:after:-translate-y-1/2 pointer-coarse:after:content-['']">
              {t("payments.allInvoices")}
            </Link>
          ) : undefined
        }
      >
        {p.invoices.length ? (
          <>
            <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0 md:hidden">
              {p.invoices.map((i) => (
                <li key={i.id} className="flex flex-col gap-1 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <InvoiceRef i={i} canOpen={canOpenInvoices} />
                    <StatusText tone={INVOICE_TONE[i.status] ?? "neutral"}>{tx(`payments.status.${i.status}`)}</StatusText>
                  </div>
                  <div className="flex items-center justify-between gap-3 text-[12.5px] text-ink-3">
                    <span>
                      {tx(`payments.kind.${i.kind}`)} · <DateText value={i.issue_date} />
                    </span>
                    {i.amounts_visible ? <Amount amount={i.total_amount} currency={i.currency} size="sm" /> : <span className="text-ink-4">{t("payments.hiddenAmounts")}</span>}
                  </div>
                  <Due i={i} />
                </li>
              ))}
            </ul>
            <ScrollX label={t("payments.invoicesTitle")} className="max-md:hidden">
              <table className="w-full min-w-[640px] border-collapse text-[13px]">
                <thead>
                  <tr className="text-[12px] text-ink-4">
                    <th className="py-2 pe-3 text-start font-medium">{t("cols.ref")}</th>
                    <th className="px-3 py-2 text-start font-medium">{t("payments.issued")}</th>
                    <th className="px-3 py-2 text-start font-medium">{t("payments.due")}</th>
                    <th className="px-3 py-2 text-end font-medium">{t("fields.total")}</th>
                    <th className="px-3 py-2 text-end font-medium">{t("payments.outstanding")}</th>
                    <th className="py-2 ps-3 text-start font-medium">{t("cols.status")}</th>
                  </tr>
                </thead>
                <tbody>
                  {p.invoices.map((i) => (
                    <tr key={i.id} className="border-t border-line-soft">
                      <td className="py-2.5 pe-3">
                        <span className="flex flex-col">
                          <InvoiceRef i={i} canOpen={canOpenInvoices} />
                          <span className="text-[12px] text-ink-4">{tx(`payments.kind.${i.kind}`)}</span>
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-ink-3">
                        <DateText value={i.issue_date} />
                      </td>
                      <td className="px-3 py-2.5">
                        <Due i={i} />
                      </td>
                      <td className="px-3 py-2.5 text-end">{i.amounts_visible ? <Amount amount={i.total_amount} currency={i.currency} size="sm" /> : <span className="text-ink-4">—</span>}</td>
                      <td className="px-3 py-2.5 text-end">{i.amounts_visible ? <Amount amount={i.outstanding_amount} currency={i.currency} size="sm" /> : <span className="text-ink-4">—</span>}</td>
                      <td className="py-2.5 ps-3">
                        <StatusText tone={INVOICE_TONE[i.status] ?? "neutral"}>{tx(`payments.status.${i.status}`)}</StatusText>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollX>
          </>
        ) : (
          <p className="m-0 text-[13px] text-ink-4">{t("payments.noInvoices")}</p>
        )}
      </Section>

      <Section title={tm("margin.summary.title")}>
        <MarginSummary subject="sales_order" id={so.id} bare />
      </Section>
    </div>
  );
}

function InvoiceRef({ i, canOpen }: { i: OrderInvoice; canOpen: boolean }) {
  return canOpen && i.kind === "commercial" ? (
    <Link href={`/payments/invoices/${i.id}`} className="mono text-[12.5px] font-medium text-ink hover:text-action relative max-md:after:absolute max-md:after:-inset-x-1 max-md:after:top-1/2 max-md:after:h-11 max-md:after:-translate-y-1/2 max-md:after:content-[''] pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:top-1/2 pointer-coarse:after:h-11 pointer-coarse:after:-translate-y-1/2 pointer-coarse:after:content-['']">
      {i.ref}
    </Link>
  ) : (
    <span className="mono text-[12.5px] font-medium text-ink">{i.ref}</span>
  );
}

function Due({ i }: { i: OrderInvoice }) {
  const t = useSalesT();
  if (!i.due_date) return <span className="text-ink-4">—</span>;
  const overdue = (i.days_overdue ?? 0) > 0 && i.status !== "paid";
  return (
    <span className={cn("flex flex-wrap items-center gap-x-2 text-[12.5px]", overdue ? "text-block-ink" : "text-ink-3")}>
      <DateText value={i.due_date} />
      {overdue && <span className="font-medium">{t("payments.overdueDays", { days: i.days_overdue ?? 0 })}</span>}
    </span>
  );
}

function LcRow({ lc }: { lc: OrderLc }) {
  const t = useSalesT();
  const tx = useSalesTx();
  return (
    <li className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2">
          <Link href={`/letters-of-credit/${lc.id}`} className="mono text-[13px] font-medium text-ink hover:text-action">
            {lc.lc_number}
          </Link>
          {lc.issuing_bank && <span className="text-[12.5px] text-ink-3">{lc.issuing_bank}</span>}
        </span>
        <StatusText tone={LC_TONE[lc.status] ?? "neutral"}>{tx(`payments.lcStatus.${lc.status}`)}</StatusText>
      </div>
      <Facts
        columns={4}
        items={[
          { label: t("payments.lcAmount"), value: <Amount amount={lc.amount} currency={lc.currency} /> },
          { label: t("payments.lcBalance"), value: lc.balance ? <Amount amount={lc.balance} currency={lc.currency} /> : <span className="text-ink-4">—</span> },
          { label: t("payments.lcLatestShipment"), value: lc.latest_shipment_date ? <DateText value={lc.latest_shipment_date} /> : <span className="text-ink-4">—</span> },
          { label: t("payments.lcExpiry"), value: <DateText value={lc.expiry_date} /> },
        ]}
      />
    </li>
  );
}
