"use client";

import dynamic from "next/dynamic";

// DOC-14 Certificate of origin: the list on a shipment's documents tab. Each row says what it certifies, on which form,
// where it stands and its number; "Add certificate of origin" and each row open the DOC-14 drawer.
import { useState } from "react";
import { Button, EmptyState, Pill } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { usePermission } from "@/lib/permissions";
import { Section, SectionState } from "@/components/shipments/tabs/section";
import { STATUS_TONE, useOriginCertificates, useOriginForms, type OriginCertificate, type OriginTransitionTarget } from "@/lib/api/origin-certificates";
import { useDocT } from "./shared";

const GenerateDialog = dynamic(() => import("./generate-dialog").then((m) => m.GenerateDialog));
const OriginCertificateDrawer = dynamic(() => import("./origin-certificate-drawer").then((m) => m.OriginCertificateDrawer));

export function OriginCertificatesSection({ shipmentId, canWrite: shipmentWritable }: { shipmentId: string; canWrite: boolean }) {
  const t = useDocT();
  // The documents route's own permission gates every write here, on top of the shipment being writable.
  const canWrite = usePermission("documents:write") && shipmentWritable;
  const list = useOriginCertificates(shipmentId);
  const forms = useOriginForms(shipmentId);
  // Draft buttons open the generate dialog (COO for a preferential certificate, CI for a statement on origin); nothing is made until the person confirms there.
  const [draft, setDraft] = useState<"COO" | "CI" | null>(null);
  const selfCertified = (c: OriginCertificate) => !!forms.data?.find((f) => f.code === c.form_code)?.self_certified;
  const [open, setOpen] = useState(false);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [step, setStep] = useState<OriginTransitionTarget | null>(null);
  const items = list.data ?? [];
  const current = items.find((c) => c.id === currentId) ?? null;

  const show = (c: OriginCertificate | null, s: OriginTransitionTarget | null = null) => {
    setCurrentId(c?.id ?? null);
    setStep(s);
    setOpen(true);
  };

  return (
    <Section
      id="origin-certificates"
      title={t("origin.title")}
      count={list.data ? items.length : undefined}
      actions={
        canWrite && (
          <Button size="sm" variant="secondary" onClick={() => show(null)}>
            {t("origin.add")}
          </Button>
        )
      }
    >
      <SectionState loading={list.isLoading} error={list.error} onRetry={() => list.refetch()} rows={2} />
      {list.isSuccess && items.length === 0 && <EmptyState compact drawing="doc" title={t("origin.empty")}>
          {t("origin.emptyHint")}
        </EmptyState>}
      <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
        {items.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5" data-testid="origin-row">
            <div className="min-w-0 flex-1 basis-56">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-ink">
                <span className="font-medium">{t(`origin.kind.${c.kind}`)}</span>
                <span aria-hidden="true" className="text-ink-3">·</span>
                <span className="min-w-0 truncate">{c.form_name}</span>
                <Pill tone={STATUS_TONE[c.status]}>{t(`origin.status.${c.status}`)}</Pill>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-ink-3">
                {c.certificate_no && <span className="mono">{t("origin.row.number", { number: c.certificate_no })}</span>}
                {c.status === "issued" && c.issued_on && <span>{t("origin.row.issuedOn", { date: formatDate(c.issued_on) })}</span>}
                {c.status === "applied" && c.applied_on && <span>{t("origin.row.appliedOn", { date: formatDate(c.applied_on) })}</span>}
                {c.application_ref && c.status !== "issued" && <span className="mono">{t("origin.row.ref", { ref: c.application_ref })}</span>}
                {selfCertified(c) && <span>{t("origin.preferential.printsOnInvoice")}</span>}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {/* The certificate layout is drafted while the certificate is a draft (before it is applied for); a statement prints on the invoice whenever it stands. */}
              {canWrite && forms.isSuccess && c.kind === "preferential" && (selfCertified(c) ? c.status !== "cancelled" && c.status !== "rejected" : c.status === "draft") && (
                <Button size="sm" variant="secondary" onClick={() => setDraft(selfCertified(c) ? "CI" : "COO")}>
                  {selfCertified(c) ? t("origin.preferential.draftInvoice") : t("origin.preferential.draftCertificate")}
                </Button>
              )}
              {canWrite && c.status === "applied" ? (
                <Button size="sm" variant="secondary" onClick={() => show(c, "issued")}>
                  {t("origin.actions.recordIssued")}
                </Button>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => show(c)}>
                  {canWrite && c.status === "draft" ? t("origin.actions.edit") : t("origin.actions.view")}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {draft && <GenerateDialog open onClose={() => setDraft(null)} initial={{ type: draft, kind: "shipment", recordId: shipmentId }} />}
      {open && <OriginCertificateDrawer open onClose={() => setOpen(false)} shipmentId={shipmentId} certificate={current} canWrite={canWrite} initialStep={step} />}
    </Section>
  );
}
