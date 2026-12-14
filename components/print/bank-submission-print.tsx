"use client";

import Link from "next/link";
import { isDocType } from "@/components/lc/labels";
import { ErrorPanel } from "@/components/patterns/states/states";
import { Button, Skeleton } from "@/components/ui";
import { coveringLetter } from "@/lib/api/bank-submissions/logic";
import { useBankSubmission } from "@/lib/api/bank-submissions/hooks";
import { useMe } from "@/lib/api/me/use-me";
import { formatMoney } from "@/lib/format";
import { useT } from "@/lib/i18n";

/** A presentation can include several shipments and its own selection of copies.
 * Never substitute a shipment template or a gallery sample for the saved bill. */
export function BankSubmissionPrint({ id }: { id: string }) {
  const query = useBankSubmission(id);
  const me = useMe();
  const t = useT("lc");
  const print = useT("print");
  if (query.error) return <ErrorPanel error={query.error} onRetry={() => void query.refetch()} />;
  if (me.error) return <ErrorPanel error={me.error} onRetry={() => void me.refetch()} />;
  const bill = query.data;
  if (!bill || !me.data) return <Skeleton className="mx-auto h-[60vh] w-full max-w-[210mm]" />;
  const letter = coveringLetter(bill);
  const tenor = bill.tenor_text || (bill.tenor_days ? t("create.days", { n: bill.tenor_days }) : t("bank.record.atSight"));
  const fields = [
    [t("bank.create.bank"), letter.bank],
    [t("bank.register.columns.bankRef"), letter.bankReference],
    [t("bank.create.counterpartyBank"), bill.counterparty_bank],
    [t("bank.create.drawee"), letter.drawee],
    [t("bank.create.account"), bill.credit_account_label],
    [t("bank.register.columns.shipments"), letter.shipments.join(", ")],
  ];
  return (
    <>
      <style>{"@page { size: A4; margin: 15mm; }"}</style>
      <header className="pr-chrome mx-auto flex max-w-[210mm] flex-wrap items-center justify-between gap-3 p-4">
        <Link className="text-action hover:underline" href={`/bank-submissions/${encodeURIComponent(id)}`}>{t("bank.record.title")}</Link>
        <Button onClick={() => window.print()}>{print("ui.preview.print")}</Button>
      </header>
      <main className="mx-auto w-full max-w-[210mm]" data-testid="print-stack">
        <article className="bg-white p-[7%] text-[10pt] leading-relaxed text-black [overflow-wrap:anywhere] print:p-0">
          <div className="flex flex-wrap justify-between gap-2 font-semibold">
            <span>{me.data.tenant.name}</span>
            <span>{t(`bank.status.${bill.status}`)}</span>
          </div>
          <h1 className="mt-6 border-t pt-4 text-[17pt] font-semibold">{t("bank.create.coveringLetter")}</h1>
          <p className="mt-3 font-semibold">{t(`bank.letter.heading.${letter.heading}`, { ref: letter.ref, amount: formatMoney(letter.amount, { display: "code" }), tenor })}</p>
          {letter.lcNumber && <p>{t("bank.letter.underLc", { number: letter.lcNumber })}</p>}
          <dl className="my-5">
            {fields.map(([label, value]) => value && (
              <div key={label} className="grid break-inside-avoid grid-cols-[2fr_3fr] gap-3">
                <dt>{label}</dt><dd>{value}</dd>
              </div>
            ))}
          </dl>
          <h2 className="mb-2 break-after-avoid font-semibold">{t("bank.letter.enclosures")}</h2>
          {letter.enclosures.length ? (
            <table className="w-full table-fixed text-start text-[9pt]">
              <thead>
                <tr className="border-b">
                  <th scope="col" className="w-1/2 text-start">{t("bank.record.document")}</th>
                  <th scope="col" className="text-end">{t("bank.create.originals")}</th>
                  <th scope="col" className="text-end">{t("bank.create.copies")}</th>
                </tr>
              </thead>
              <tbody>
                {letter.enclosures.map((row, i) => (
                  <tr key={bill.documents?.[i].document_id} className="break-inside-avoid border-b">
                    <td className="py-2">{isDocType(row.documentTypeCode) ? t(`docType.${row.documentTypeCode}`) : row.documentTypeCode}<br />{row.name}</td>
                    <td className="text-end">{row.originals ?? "—"}</td>
                    <td className="text-end">{row.copies ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p>{t("bank.record.noDocuments")}</p>}
          <ol className="mt-6 list-decimal ps-5">
            {letter.instructions.map((k) => <li key={k} className="break-inside-avoid">{t(`bank.instructions.${k}`)}</li>)}
          </ol>
        </article>
      </main>
    </>
  );
}
