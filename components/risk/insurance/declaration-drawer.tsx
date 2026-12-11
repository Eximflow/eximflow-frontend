"use client";

// INS-01 Declaration detail: the calculation step by step and the next step for its state (declare to the
// insurer, record the certificate, cancel). Declaring records it as declared; EximFlow sends nothing to the insurer.
import { useState } from "react";
import { Button, ButtonLink, Callout, ConfirmDialog, Dialog, DialogBody, Drawer, KeyValueList, Pill, RefChip, Skeleton, TextInput, useToast } from "@/components/ui";
import { IconPrint } from "@/components/ui/icons";
import { ErrorPanel, usePhone, StatusText } from "@/components/patterns";
import { useT } from "@/lib/i18n";
import { formatDate, formatDateTime } from "@/lib/format";
import { isApiError } from "@/lib/api/core/errors";
import { useArchiveDeclaration, useDeclaration, useTransitionDeclaration, type DeclarationStatus, type InsurancePolicy } from "@/lib/api/risk";
import { declarationTransitionRefusal } from "@/lib/api/risk/logic";
import { ReasonDialog } from "../kit";
import { insuranceErrorCode, useInsuranceError } from "./errors";
import { Calculation } from "./declaration-form";

const TRANSITION_CODES = new Set(["reason_required", "already_departed"]);

export function declarationTone(s: DeclarationStatus) {
  return s === "certified" ? "ok" : s === "declared" ? "info" : "neutral";
}

export function DeclarationDrawer({ id, onClose, onEdit, policies, canWrite }: { id: string | null; onClose: () => void; onEdit: (id: string) => void; policies: InsurancePolicy[]; canWrite: boolean }) {
  const t = useT("risk");
  const toast = useToast();
  const ie = useInsuranceError();
  const phone = usePhone();
  const q = useDeclaration(id);
  const move = useTransitionDeclaration(id ?? "");
  const remove = useArchiveDeclaration();
  const [certifying, setCertifying] = useState(false);
  const [cert, setCert] = useState("");
  const [certError, setCertError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [stale, setStale] = useState(false);
  const d = q.data;
  const policy = policies.find((p) => p.id === d?.policy_id) ?? null;
  const refusalText = (code: string) => t(`insurance.issues.transition.${code as "not_allowed"}`);

  const declare = async () => {
    if (!d) return;
    try {
      await move.mutateAsync({ body: { to: "declared" }, version: d.version });
      toast(t("insurance.declaration.declaredToast", { ref: d.ref, insurer: policy?.insurer_name ?? "" }), { tone: "ok" });
    } catch (err) {
      if (ie.stale(err)) setStale(true);
      toast(isApiError(err) && err.code && !insuranceErrorCode(err) && TRANSITION_CODES.has(err.code) ? refusalText(err.code) : ie.text(err), { tone: "block" });
    }
  };
  const certify = async () => {
    if (!d) return;
    const r = declarationTransitionRefusal(d, { to: "certified", certificate_no: cert });
    if (r) return setCertError(refusalText(r));
    try {
      await move.mutateAsync({ body: { to: "certified", certificate_no: cert.trim() }, version: d.version });
      setCertifying(false);
      toast(t("insurance.declaration.certifiedToast", { no: cert.trim() }), { tone: "ok" });
    } catch (err) {
      if (ie.stale(err)) setStale(true);
      setCertError(ie.text(err));
    }
  };

  const cancelRefusal = d ? declarationTransitionRefusal(d, { to: "cancelled", reason: "x".repeat(12) }) : null;
  const actions = d && canWrite && !d.archived_at ? (
    <div className="flex w-full flex-wrap items-center justify-end gap-2">
      {d.status === "draft" && (
        <>
          <Button variant="ghost" onClick={() => setDeleting(true)} size={phone ? "lg" : "md"} className="me-auto text-block-ink">
            {t("insurance.declaration.delete")}
          </Button>
          <Button onClick={() => onEdit(d.id)} size={phone ? "lg" : "md"}>
            {t("insurance.declaration.edit")}
          </Button>
          <Button variant="primary" loading={move.isPending} onClick={declare} size={phone ? "lg" : "md"}>
            {t("insurance.actions.declare")}
          </Button>
        </>
      )}
      {d.status === "declared" && (
        <>
          <Button variant="danger" onClick={() => setCancelling(true)} size={phone ? "lg" : "md"}>
            {t("insurance.actions.cancel")}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              setCert("");
              setCertError(null);
              setCertifying(true);
            }}
            size={phone ? "lg" : "md"}
          >
            {t("insurance.actions.certify")}
          </Button>
        </>
      )}
      {d.status === "certified" && (
        <Button variant="danger" onClick={() => setCancelling(true)} disabled={!!cancelRefusal} title={cancelRefusal ? refusalText(cancelRefusal) : undefined} size={phone ? "lg" : "md"}>
          {t("insurance.actions.cancel")}
        </Button>
      )}
    </div>
  ) : undefined;

  return (
    <>
      <Drawer
        open={!!id}
        onClose={onClose}
        size="md"
        title={d ? `${d.ref} · ${d.shipment_ref}` : t("insurance.declaration.title")}
        description={d ? t("insurance.declaration.under", { no: d.policy_no }) : undefined}
        actions={
          d && d.status !== "draft" && d.status !== "cancelled" ? (
            // PRN-16 lives with the print module: linked by URL, never imported.
            <ButtonLink href={`/print/insurance-declaration/${encodeURIComponent(d.id)}`} size="sm" variant="ghost" icon={<IconPrint size={14} />} target="_blank">
              {t("insurance.declaration.print")}
            </ButtonLink>
          ) : undefined
        }
        footer={actions}
      >
        <div className="flex flex-col gap-4 p-5">
          {q.isLoading ? (
            <>
              <Skeleton className="h-24" rounded="card" />
              <Skeleton className="h-48" rounded="card" />
            </>
          ) : q.error || !d ? (
            <ErrorPanel error={q.error} onRetry={() => q.refetch()} />
          ) : (
            <>
              {stale && (
                <Callout tone="warn">
                  <span className="flex flex-wrap items-center gap-3">
                    {t("insurance.staleNote")}
                    <Button
                      size="sm"
                      onClick={async () => {
                        await ie.reload();
                        setStale(false);
                      }}
                    >
                      {t("insurance.reload")}
                    </Button>
                  </span>
                </Callout>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <StatusText tone={declarationTone(d.status)}>{t(`insurance.declarationStatus.${d.status}`)}</StatusText>
                {d.late && <Pill tone="warn">{t("insurance.late")}</Pill>}
                {d.over_limit_kind && <Pill tone="warn">{t(`insurance.overLimit.${d.over_limit_kind}`)}</Pill>}
                {d.certificate_no && <Pill tone="ok">{t("insurance.declaration.certNo", { no: d.certificate_no })}</Pill>}
              </div>
              {d.status === "draft" && <Callout tone="info">{t("insurance.declaration.draftHelp", { insurer: policy?.insurer_name ?? d.policy_no })}</Callout>}
              {d.status === "cancelled" && d.cancel_reason && <Callout tone="info" title={t("insurance.declarationStatus.cancelled")}>{d.cancel_reason}</Callout>}
              <KeyValueList
                items={[
                  { key: "shipment", label: t("claims.col.shipment"), value: <RefChip value={d.shipment_ref} href={`/shipments/${d.shipment_ref}`} size="sm" /> },
                  { key: "buyer", label: t("insurance.declaration.buyer"), value: d.buyer_name },
                  { key: "route", label: t("insurance.declaration.route"), value: `${d.origin} → ${d.destination}` },
                  { key: "mode", label: t("insurance.declaration.mode"), value: t(`insurance.mode.${d.mode}`) },
                  { key: "departure", label: t("insurance.declaration.departure"), value: formatDate(d.departure_date, { day: "numeric", month: "short", year: "numeric" }) },
                  { key: "incoterm", label: t("insurance.declaration.incoterm"), value: d.incoterm, mono: true },
                  { key: "goods", label: t("insurance.declaration.goods"), value: d.goods_description, wide: true },
                  ...(d.declared_at ? [{ key: "declared", label: t("insurance.declaration.declaredBy"), value: `${d.declared_by_name ?? ""} · ${formatDateTime(d.declared_at)}`, wide: true }] : []),
                ]}
              />
              <section aria-label={t("insurance.declaration.calcTitle")} className="rounded-card border border-hairline bg-subtle px-4 py-3">
                <h3 className="eyebrow m-0 mb-1 text-ink-4">{t("insurance.declaration.calcTitle")}</h3>
                <Calculation invoice={d.invoice_value} freight={d.freight} incoterm={d.incoterm} figures={{ cif_value: d.cif_value, uplift_pct: d.uplift_pct, insured_value: d.insured_value, rate_pct: d.rate_pct, premium: d.premium }} minPremium={policy?.marine?.min_premium ?? null} />
              </section>
            </>
          )}
        </div>
        {/* Nested dialogs live inside the drawer's content so Radix's modal layer doesn't block them. */}
        <Dialog
          open={certifying}
          onClose={() => setCertifying(false)}
          title={t("insurance.actions.certify")}
          description={t("insurance.declaration.certHelp")}
          footer={
            <>
              <Button variant="ghost" onClick={() => setCertifying(false)}>
                {t("kit.cancel")}
              </Button>
              <Button variant="primary" loading={move.isPending} onClick={certify}>
                {t("insurance.actions.certify")}
              </Button>
            </>
          }
        >
          <DialogBody>
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                void certify();
              }}
            >
              <TextInput label={t("insurance.declaration.certLabel")} value={cert} onChange={setCert} mono required autoFocus error={certError ?? undefined} />
            </form>
          </DialogBody>
        </Dialog>
        <ReasonDialog
          open={cancelling}
          onClose={() => setCancelling(false)}
          title={t("insurance.actions.cancel")}
          description={t("insurance.declaration.cancelHelp")}
          label={t("claims.reason.label")}
          tone="danger"
          confirmLabel={t("insurance.actions.cancel")}
          onConfirm={async (reason) => {
            if (!d) return;
            try {
              await move.mutateAsync({ body: { to: "cancelled", reason }, version: d.version });
            } catch (err) {
              if (ie.stale(err)) setStale(true);
              throw ie.present(err);
            }
            toast(t("insurance.declaration.cancelledToast", { ref: d.ref }), { tone: "warn" });
          }}
        />
        <ConfirmDialog
          open={deleting}
          onClose={() => setDeleting(false)}
          title={t("insurance.declaration.deleteTitle", { ref: d?.ref ?? "" })}
          confirmLabel={t("insurance.declaration.delete")}
          tone="danger"
          busy={remove.isPending}
          onConfirm={async () => {
            if (!d) return;
            try {
              await remove.mutateAsync({ id: d.id, version: d.version });
              setDeleting(false);
              onClose();
              toast(t("insurance.declaration.deletedToast", { ref: d.ref }));
            } catch (err) {
              if (ie.stale(err)) setStale(true);
              toast(ie.text(err), { tone: "block" });
            }
          }}
        >
          {t("insurance.declaration.deleteBody")}
        </ConfirmDialog>
      </Drawer>
    </>
  );
}
