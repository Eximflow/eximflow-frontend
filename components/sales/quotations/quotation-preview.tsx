"use client";

// QUO-04 Quotation preview — the quotation on letterhead; download, send from here, back to the editor.
import { useState } from "react";
import { useMe } from "@/lib/api/me";
import { formatDate } from "@/lib/format";
import { SALES_ROUTES } from "@/lib/api/sales";
import { directoryCountry } from "@/lib/api/sales/directory";
import { quotationActions } from "@/lib/api/quotations/logic";
import { useQuotation } from "@/lib/api/quotations";
import { SalesDocumentPreview } from "../document-preview";
import { useQuoteAddress } from "./use-quote-address";
import { SendQuotationDialog } from "./send-dialog";
import { useSalesAccess, useSalesT, useToday } from "../shared";

export function QuotationPreviewScreen({ id }: { id: string }) {
  const t = useSalesT();
  const today = useToday();
  const access = useSalesAccess();
  const me = useMe();
  const quotation = useQuotation(id);
  const [sending, setSending] = useState(false);
  const q = quotation.data;
  // Mark as sent changes status without issuing a file. Preview the selected
  // revision only when its detail has no stored document to preserve.
  const previewRevision = q && (q.document === null || (q.document === undefined && q.status === "draft"));
  const address = useQuoteAddress(q?.customer_id);
  const label = q ? (q.revision > 1 ? `${q.ref} r${q.revision}` : q.ref) : "";
  const actions = q ? quotationActions(q, { canWrite: access.canWrite, canDecideApprovals: access.canDecide, canRestore: access.canRestore, canSeeCosts: access.canSeeCosts, aiEnabled: false, today }) : null;
  const tenant = me.data?.tenant;
  const money = (v: string | null | undefined) => v ?? "—";

  return (
    <>
      <SalesDocumentPreview
        screen="QUO-04"
        title={t("titles.quotationPreview")}
        subtitle={q ? `${label}${q.customer_name ? ` · ${q.customer_name}` : ""}` : undefined}
        backHref={SALES_ROUTES.quotation(id)}
        loading={quotation.isPending || (quotation.isFetching && !q?.document?.generated_document_id)}
        error={quotation.error}
        onRetry={() => quotation.refetch()}
        request={previewRevision ? { type: "QUOTATION", quotation_id: id } : null}
        generatedDocumentId={q?.document?.generated_document_id ?? null}
        downloadName={`${label || "quotation"}.pdf`}
        send={q && actions && q.status === "draft" ? { label: t("actions.approveAndSend"), onClick: () => setSending(true), disabledReason: actions.send.allowed ? null : actions.send.reason, hidden: !access.canWrite } : undefined}
        paper={
          q
            ? {
                title: t("preview.quotationTitle"),
                number: label,
                date: formatDate(q.sent_at ?? q.updated_at, { day: "numeric", month: "short", year: "numeric" }),
                from: { name: tenant?.name ?? t("preview.yourCompany"), country: tenant?.country ?? undefined },
                to: { name: q.customer_name ?? t("common.prospect"), lines: address.lines, country: address.country ?? directoryCountry(q.customer_id) ?? undefined },
                meta: [
                  ...(q.incoterm ? [{ label: t("fields.incoterm"), value: `${q.incoterm} ${q.incoterm_place ?? ""}`.trim() }] : []),
                  ...(q.payment_terms ? [{ label: t("fields.paymentTerms"), value: q.payment_terms }] : []),
                  ...(q.valid_until ? [{ label: t("fields.validUntil"), value: formatDate(q.valid_until, { day: "numeric", month: "short", year: "numeric" }) }] : []),
                ],
                currency: q.currency,
                lines: q.lines.map((l) => ({ key: l.id, description: l.description, detail: l.packing ?? undefined, quantity: l.quantity, unit: l.unit, price: l.unit_price ?? "—", amount: l.line_total ?? "—" })),
                totals: [
                  { label: t("fields.subtotal"), amount: money(q.subtotal_amount) },
                  ...(q.discount_total && Number(q.discount_total) > 0 ? [{ label: t("fields.discount"), amount: `-${q.discount_total}` }] : []),
                  ...(q.freight_amount && Number(q.freight_amount) > 0 ? [{ label: t("fields.freight"), amount: q.freight_amount }] : []),
                  ...(q.insurance_total && Number(q.insurance_total) > 0 ? [{ label: t("fields.insurance"), amount: q.insurance_total }] : []),
                  { label: t("quotation.totalTerm", { incoterm: q.incoterm ?? "" }), amount: money(q.total_amount), strong: true },
                ],
                notes: q.notes ?? undefined,
                draft: q.status === "draft",
              }
            : null
        }
      />
      {q && sending && <SendQuotationDialog open onClose={() => setSending(false)} q={q} />}
    </>
  );
}
