"use client";

// PTY-03h Money — what this party owes (by currency, overdue first), their invoices and the receipts from them.
// Owned by the money module; composed here. "Hidden for your role" without finance access.
import { Skeleton } from "@/components/ui";
import { HiddenForRole, MoneyText } from "@/components/patterns";
import { usePermission } from "@/lib/permissions";
import { usePartySummary, type PartyDetail } from "@/lib/api/parties";
import { compareDecimal } from "@/lib/api/parties/logic";
import { LinkedRecords } from "./linked-records";
import { Section, usePartiesT } from "./shared";

export function PartyMoney({ party: p }: { party: PartyDetail }) {
  const t = usePartiesT();
  const canSee = usePermission("finance:read");
  const summary = usePartySummary(p.id);
  const s = summary.data;
  if (!canSee || (s && !s.receivables_visible))
    return (
      <Section title={t("tabs.money")}>
        <div className="px-4 py-5 md:px-5">
          <HiddenForRole permission="finance:read" />
          <p className="m-0 mt-2 text-[13px] text-ink-4">{t("money.hidden")}</p>
        </div>
      </Section>
    );
  const customer = p.roles.some((r) => r === "customer" || r === "consignee");
  return (
    <div className="flex flex-col gap-5">
      <Section title={t("money.receivables")} description={t("money.receivablesHelp")}>
        {summary.isLoading ? (
          <div className="p-4">
            <Skeleton className="h-16" />
          </div>
        ) : !s?.receivables.length ? (
          <p className="m-0 px-4 py-4 text-[13px] text-ink-4 md:px-5">{t("overview.nothingOwed")}</p>
        ) : (
          <table className="w-full border-collapse text-[13px]">
            <caption className="sr-only">{t("money.receivables")}</caption>
            <thead>
              <tr className="text-[11.5px] uppercase tracking-[0.05em] text-ink-4">
                <th scope="col" className="px-4 py-2 text-start font-medium md:px-5 max-sm:hidden">
                  {t("money.currency")}
                </th>
                <th scope="col" className="px-4 py-2 text-end font-medium max-sm:text-start">
                  {t("money.open")}
                </th>
                <th scope="col" className="px-4 py-2 text-end font-medium">
                  {t("money.overdue")}
                </th>
                <th scope="col" className="px-4 py-2 text-end font-medium md:px-5 max-sm:hidden">
                  {t("money.invoices")}
                </th>
              </tr>
            </thead>
            <tbody>
              {s.receivables.map((r) => (
                <tr key={r.currency} className="border-t border-line-soft">
                  <th scope="row" className="mono px-4 py-2.5 text-start font-medium md:px-5 max-sm:hidden">
                    {r.currency}
                  </th>
                  <td className="px-4 py-2.5 text-end max-sm:text-start">
                    <MoneyText value={{ amount: r.amount, currency: r.currency }} />
                  </td>
                  <td className={`px-4 py-2.5 text-end ${compareDecimal(r.overdue_amount, "0") > 0 ? "text-block-ink" : "text-ink-4"}`}>
                    <MoneyText value={{ amount: r.overdue_amount, currency: r.currency }} className={compareDecimal(r.overdue_amount, "0") > 0 ? "text-block-ink" : undefined} />
                  </td>
                  <td className="tabular px-4 py-2.5 text-end text-ink-3 md:px-5 max-sm:hidden">{r.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
      {customer && (
        <LinkedRecords
          title={t("money.invoiceList")}
          op="list_invoices"
          init={{ query: { customer_id: p.id, limit: 6 } }}
          listHref={`/payments/invoices?customer_id=${p.id}`}
          hrefOf={(r) => `/payments/invoices/${r.id}`}
          emptyText={t("money.noInvoices")}
        />
      )}
      <LinkedRecords
        title={t("money.receipts")}
        op="list_payments"
        init={{ query: { payer_party_id: p.id, limit: 6 } }}
        listHref={`/payments/receipts?payer_party_id=${p.id}`}
        hrefOf={(r) => `/payments/receipts?id=${r.id}`}
        emptyText={t("money.noReceipts")}
      />
    </div>
  );
}
