"use client";

// PO-02 Bills tab: the supplier bills filed against this purchase order. Each row opens CST-02.
import Link from "next/link";
import { ButtonLink, Skeleton } from "@/components/ui";
import { DateText, ErrorPanel, StatusText } from "@/components/patterns";
import { isApiError } from "@/lib/api/core/errors";
import { useSupplierBills, amountsVisible, type MatchStatus, type SupplierBillStatus } from "@/lib/api/supplier-bills";
import { Section, useLooseT } from "@/components/products/shared";
import { useT } from "@/lib/i18n";
import { Amount } from "./common";

const MATCH_TONE: Record<MatchStatus, "ok" | "warn" | "block" | "neutral"> = { matched: "ok", within_tolerance: "warn", mismatch: "block", not_applicable: "neutral" };
const STATUS_TONE: Record<SupplierBillStatus, "ok" | "warn" | "info" | "neutral"> = { draft: "neutral", approved: "info", partially_paid: "warn", paid: "ok", cancelled: "neutral" };

/** `hidden`: the viewer's role can't see costs (the PO itself came back with `costs_visible: false`). */
export function PoBillsTab({ po, hidden, canAdd }: { po: { id: string; ref: string }; hidden: boolean; canAdd: boolean }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const bills = useSupplierBills({ purchase_order_id: po.id }, { enabled: !hidden });
  const denied = isApiError(bills.query.error, "costs_hidden");
  const open = (id: string) => `/payments/costs?segment=supplier&id=${encodeURIComponent(id)}`;

  return (
    <Section
      title={t("bills.title")}
      description={t("bills.intro", { ref: po.ref })}
      actions={
        canAdd && !hidden ? (
          <ButtonLink href={`/payments/costs?segment=supplier&new=1&po=${encodeURIComponent(po.id)}`} variant="primary" size="sm">
            {t("bills.new")}
          </ButtonLink>
        ) : undefined
      }
    >
      {hidden || denied ? (
        <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("guards.costsHidden")}</p>
      ) : bills.query.isLoading ? (
        <div className="p-4">
          <Skeleton className="h-16 w-full" />
        </div>
      ) : bills.query.error ? (
        <ErrorPanel error={bills.query.error} onRetry={() => bills.query.refetch()} compact />
      ) : bills.items.length === 0 ? (
        <div className="flex flex-col gap-1 px-4 py-6 md:px-5">
          <div className="text-[13.5px] font-medium">{t("bills.emptyTitle")}</div>
          <p className="m-0 max-w-prose text-[13px] text-ink-4">{t("bills.emptyBody")}</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="table-stack w-full min-w-[640px] border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-line-soft text-[12px] text-ink-4">
                <th className="px-4 py-2 text-start font-medium md:ps-5">{t("bills.ref")}</th>
                <th className="px-2 py-2 text-start font-medium">{t("bills.billNo")}</th>
                <th className="px-2 py-2 text-start font-medium">{t("bills.due")}</th>
                <th className="px-2 py-2 text-end font-medium">{t("bills.total")}</th>
                <th className="px-2 py-2 text-end font-medium">{t("bills.settled")}</th>
                <th className="px-2 py-2 text-start font-medium">{t("bills.match")}</th>
                <th className="px-4 py-2 text-start font-medium">{t("bills.status")}</th>
              </tr>
            </thead>
            <tbody>
              {bills.items.map((b) => {
                const visible = amountsVisible(b);
                return (
                  <tr key={b.id} className="h-row border-b border-line-soft last:border-0">
                    <td data-stack="title" className="px-4 py-2 md:ps-5">
                      <Link href={open(b.id)} aria-label={t("bills.openBill", { ref: b.ref })} className="mono hit-y font-medium text-action hover:underline">
                        {b.ref}
                      </Link>
                    </td>
                    <td data-label={t("bills.billNo")} className="mono px-2 py-2">
                      {b.supplier_bill_number}
                    </td>
                    <td data-label={t("bills.due")} className="px-2 py-2">
                      <DateText value={b.due_date} />
                    </td>
                    <td data-label={t("bills.total")} className="px-2 py-2 text-end">
                      <Amount amount={b.total_amount} currency={b.currency} hidden={!visible} />
                    </td>
                    <td data-label={t("bills.settled")} className="px-2 py-2 text-end">
                      <Amount amount={b.settled_amount} currency={b.currency} hidden={!visible} />
                    </td>
                    <td data-label={t("bills.match")} className="px-2 py-2">
                      <StatusText tone={MATCH_TONE[b.match_status]}>{b.match_status_label || lt(`bills.matchStatus.${b.match_status}`)}</StatusText>
                    </td>
                    <td data-label={t("bills.status")} className="px-4 py-2">
                      <StatusText tone={STATUS_TONE[b.status]}>{lt(`bills.statuses.${b.status}`)}</StatusText>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
