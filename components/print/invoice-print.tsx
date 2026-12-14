"use client";

import Link from "next/link";
import { ErrorPanel } from "@/components/patterns/states/states";
import { Button, Skeleton } from "@/components/ui";
import { useInvoice } from "@/lib/api/invoices/hooks";
import { useMe } from "@/lib/api/me/use-me";
import { formatDate, formatMoney } from "@/lib/format";
import { useT } from "@/lib/i18n";

/** A financial invoice has its own amount and reference, even when several
 * invoices share a shipment. Never substitute a shipment total or sample. */
export function InvoicePrint({ id, kind }: { id: string; kind: "commercial-invoice" | "proforma-invoice" }) {
  const invoice = useInvoice(id);
  const me = useMe();
  const t = useT("print");
  const m = useT("money");
  const inv = invoice.data;
  const back = <Link href={`/payments/invoices/${id}`} className="text-action hover:underline">{m("invoice.title")}</Link>;
  if (invoice.error) return <ErrorPanel error={invoice.error} onRetry={() => void invoice.refetch()} />;
  if (!inv || me.isPending) return <Skeleton className="mx-auto h-[60vh] w-full max-w-[210mm]" />;
  if (!inv.amounts_visible || inv.total_amount == null) {
    return <div role="alert" className="p-6">{t("ui.preview.forbiddenTitle")} · {back}</div>;
  }
  if (inv.status === "draft" || !inv.ref || kind !== `${inv.kind}-invoice`) {
    return <div role="alert" className="p-6">{t("ui.preview.notFoundTitle")} · {back}</div>;
  }
  return (
    <>
      <style>{"@page { size: A4; margin: 0; }"}</style>
      <header className="pr-chrome mx-auto flex max-w-[210mm] items-center justify-between gap-3 p-4">
        {back}
        <Button onClick={() => window.print()}>{t("ui.preview.print")}</Button>
      </header>
      <main data-testid="print-stack" className="pr-stack mx-auto w-full max-w-[210mm]">
        <article className="pr-sheet w-full bg-white p-[7%] [overflow-wrap:anywhere] print:p-[15mm]">
          <p className="pr-co-name">{me.data?.tenant.name}</p>
          <h1 className="pr-title mt-8">{t(`kinds.${kind}`)}</h1>
          <p className="mt-2 text-[14pt]">{inv.ref}</p>
          <dl className="mt-8 grid grid-cols-[2fr_3fr] gap-3 text-[10pt]">
            <dt>{m("invoice.customerRole")}</dt><dd>{inv.customer_name ?? m("common.notStated")}</dd>
            <dt>{m("invoice.issueDate")}</dt><dd>{formatDate(inv.issue_date)}</dd>
            <dt>{m("invoice.dueDate")}</dt><dd>{formatDate(inv.due_date)}</dd>
            {inv.buyer_reference && <><dt>{m("invoice.buyerReference")}</dt><dd>{inv.buyer_reference}</dd></>}
            <dt>{m("invoice.statusLabel")}</dt><dd>{inv.status_label}</dd>
          </dl>
          <div className="mt-8 flex flex-wrap justify-between gap-2 border-t pt-4 text-[13pt] font-semibold">
            <span>{m("invoice.total")}</span>
            <span>{formatMoney({ amount: inv.total_amount, currency: inv.currency }, { display: "code" })}</span>
          </div>
        </article>
      </main>
    </>
  );
}
