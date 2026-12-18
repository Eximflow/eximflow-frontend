"use client";

// RET-02 Return record: status, lines with values and total, and the resolution panel. Agree (a credit-note return
// books its credit note and needs finance:write), create the re-import shipment for goods that come back, move it
// in transit, received, closed, or cancel it with a reason.
import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { RecordPage, type RecordAction } from "@/components/patterns";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { Button, Callout, Dialog, DialogBody, MoneyText, Pill, Textarea, useToast } from "@/components/ui";
import { etagOf } from "@/lib/api/core/etag";
import { isApiError } from "@/lib/api/core/errors";
import {
  agreePermission,
  canCreateReimport,
  nextMoves,
  REPLACEMENT_HREF,
  returnTone,
  useAgreeReturn,
  useCreateReimportShipment,
  useReturn,
  useTransitionReturn,
  useUpdateReturn,
  type MoveTo,
  type TradeReturn,
} from "@/lib/api/returns";
import { formatDate } from "@/lib/format";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import { useReturnsT } from "./i18n";
import { InvoicePicker } from "./invoice-picker";

const shipmentHref = (r: Pick<TradeReturn, "shipment_ref" | "shipment_id">) => `/shipments/${encodeURIComponent(r.shipment_ref ?? r.shipment_id)}`;

export function ReturnScreen({ id }: { id: string }) {
  const t = useReturnsT();
  const errorText = useErrorText();
  const toast = useToast();
  const q = useReturn(id);
  const r = q.data;
  const canTrade = usePermission("trade:write");
  const canReadInvoice = usePermission("finance:read");
  const canFinance = usePermission("finance:write");
  const agree = useAgreeReturn();
  const reimport = useCreateReimportShipment();
  const move = useTransitionReturn();
  const [cancelling, setCancelling] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  useBreadcrumb(r ? r.ref : null);

  const guard = async (work: () => Promise<unknown>) => {
    setNotice(null);
    setConflict(false);
    try {
      await work();
      return true;
    } catch (e) {
      if (isApiError(e, "precondition_failed")) setConflict(true);
      else setNotice(errorText(e));
      return false;
    }
  };

  const hasAgreeRight = !!r && (agreePermission(r.resolution) === "finance:write" ? canFinance : canTrade);
  const agreeReason = !r || hasAgreeRight ? null : r.resolution === "credit_note" ? t("returns.agree.needsFinance") : t("returns.agree.needsTrade");

  const doAgree = () =>
    r &&
    guard(async () => {
      const done = await agree.mutateAsync({ path: { return_id: r.id }, ifMatch: etagOf(r) });
      toast(done.credit_note_number ? t("returns.record.creditNoteCreated", { number: done.credit_note_number }) : t("returns.record.agreed"), { tone: "ok" });
    });
  const doReimport = () =>
    r &&
    guard(async () => {
      const made = await reimport.mutateAsync({ path: { return_id: r.id }, ifMatch: etagOf(r) });
      toast(t("returns.record.reimportCreated", { ref: made.ref }), { tone: "ok" });
    });
  const doMove = (to: MoveTo, reason?: string) =>
    r &&
    guard(async () => {
      await move.mutateAsync({ path: { return_id: r.id }, body: { to, reason: reason ?? null }, ifMatch: etagOf(r) });
      toast(t(`returns.move.done.${to}`), { tone: "ok" });
    });

  // The next step is the primary action; the other moves follow, Cancel last.
  const actions: RecordAction[] = [];
  if (r) {
    if (r.status === "open") actions.push({ label: t("returns.agree.action"), onClick: doAgree, disabledReason: agreeReason });
    if (canTrade && canCreateReimport(r)) actions.push({ label: t("returns.reimport.action"), onClick: doReimport });
    if (canTrade) {
      const moves = nextMoves(r);
      for (const m of moves) {
        if (m === "cancelled") continue;
        actions.push({ label: t(`returns.move.${m}`), onClick: () => doMove(m) });
      }
      if (moves.includes("cancelled")) actions.push({ label: t("returns.move.cancelled"), tone: "danger", onClick: () => setCancelling(true) });
    }
  }
  const [primary, ...secondary] = actions;

  const busy = agree.isPending || reimport.isPending || move.isPending;

  return (
    <>
      <RecordPage
        screen="RET-02"
        noun={t("returns.one")}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        back={{ label: t("returns.title"), href: "/returns" }}
        header={{
          ref: r?.ref ?? "",
          title: r?.buyer_name ?? "",
          status: r ? <Pill tone={returnTone(r.status)}>{t(`returns.status.${r.status}`)}</Pill> : null,
          facts: r
            ? [
                { label: t("returns.cols.shipment"), value: <Link href={shipmentHref(r)} className="mono">{r.shipment_ref ?? r.shipment_id}</Link> },
                { label: t("returns.cols.resolution"), value: t(`returns.resolution.${r.resolution}`) },
                { label: t("returns.cols.value"), value: r.totals.value && r.totals.currency ? <MoneyText amount={r.totals.value} currency={r.totals.currency} /> : "—" },
                { label: t("returns.cols.created"), value: formatDate(r.created_at, { day: "numeric", month: "short", year: "numeric" }) },
              ]
            : [],
          primary: primary ? { ...primary, onClick: busy ? undefined : primary.onClick, disabledReason: primary.disabledReason ?? (busy ? t("returns.record.working") : null) } : null,
          secondary: secondary.map((a) => ({ ...a, disabledReason: a.disabledReason ?? (busy ? t("returns.record.working") : null) })),
        }}
        banners={
          conflict ? (
            <Callout
              tone="warn"
              title={t("returns.record.conflictTitle")}
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setConflict(false);
                    void q.refetch();
                  }}
                >
                  {t("returns.record.reload")}
                </Button>
              }
            >
              {t("returns.record.conflictBody")}
            </Callout>
          ) : notice && !cancelling ? (
            <Callout tone="block">{notice}</Callout>
          ) : null
        }
        tabs={
          r
            ? [
                { id: "resolution", label: t("returns.tabs.resolution"), content: <ResolutionPanel key={r.id + ":" + (r.invoice_id ?? "")} r={r} canWrite={canTrade && canReadInvoice} guard={guard} agreeReason={agreeReason} /> },
                { id: "lines", label: t("returns.tabs.lines"), count: r.lines.length, content: <LinesTable r={r} /> },
              ]
            : []
        }
      />
      {r && <CancelDialog open={cancelling} busy={move.isPending} error={notice ?? (conflict ? t("returns.record.conflictBody") : null)} onClose={() => setCancelling(false)} onConfirm={async (reason) => {
          // Only a move that went through closes the dialog; a refusal shows in the banner and the reason stays to retry.
          const done = await doMove("cancelled", reason);
          if (done) setCancelling(false);
          return !!done;
        }} />}
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:gap-6">
      <dt className="w-52 shrink-0 text-[12.5px] font-medium text-ink-4">{label}</dt>
      <dd className="m-0 min-w-0 text-[13.5px]">{children}</dd>
    </div>
  );
}

function ResolutionPanel({ r, canWrite, guard, agreeReason }: { r: TradeReturn; canWrite: boolean; guard: (w: () => Promise<unknown>) => Promise<boolean>; agreeReason: string | null }) {
  const t = useReturnsT();
  const update = useUpdateReturn();
  const toast = useToast();
  const [invoice, setInvoice] = useState(r.invoice_id ?? "");
  const agreed = r.status === "agreed" || r.status === "in_transit" || r.status === "received" || r.status === "closed";
  const saveInvoice = () =>
    guard(async () => {
      await update.mutateAsync({ path: { return_id: r.id }, body: { invoice_id: invoice || null }, ifMatch: etagOf(r) });
      toast(t("returns.invoice.saved"), { tone: "ok" });
    });
  return (
    <section aria-label={t("returns.tabs.resolution")} className="flex flex-col gap-4">
      <dl className="m-0 divide-y divide-line-soft rounded-card border border-line-soft bg-panel px-4">
        <Row label={t("returns.cols.resolution")}>{t(`returns.resolution.${r.resolution}`)}</Row>
        <Row label={t("returns.panel.physical")}>{r.physical_return ? t("returns.panel.physicalYes") : t("returns.panel.physicalNo")}</Row>
        {r.status_reason && <Row label={t("returns.panel.reason")}>{r.status_reason}</Row>}
        {r.resolution === "credit_note" && (
          <Row label={t("returns.panel.creditNote")}>
            {r.credit_note_number ? (
              <span>
                {r.invoice_id ? (
                  <Link href={`/payments/invoices/${encodeURIComponent(r.invoice_id)}`} className="mono font-medium">
                    {r.credit_note_number}
                  </Link>
                ) : (
                  <span className="mono font-medium">{r.credit_note_number}</span>
                )}
                {r.invoice_number && <span className="text-ink-4"> · {t("returns.panel.onInvoice", { number: r.invoice_number })}</span>}
              </span>
            ) : (
              <span className="text-ink-4">{t("returns.panel.noCreditNote")}</span>
            )}
          </Row>
        )}
        {r.physical_return && (
          <Row label={t("returns.panel.reimport")}>
            {r.reimport_shipment_ref ? (
              <Link href={`/shipments/${encodeURIComponent(r.reimport_shipment_ref)}`} className="mono font-medium">
                {r.reimport_shipment_ref}
              </Link>
            ) : (
              <span className="text-ink-4">{t("returns.panel.noReimport")}</span>
            )}
          </Row>
        )}
      </dl>

      {r.status === "open" && r.resolution === "credit_note" && canWrite && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-64 flex-1">
            <InvoicePicker shipmentId={r.shipment_id} value={invoice} onChange={setInvoice} />
          </div>
          <Button variant="secondary" onClick={saveInvoice} loading={update.isPending} disabled={invoice === (r.invoice_id ?? "")}>
            {t("returns.invoice.save")}
          </Button>
        </div>
      )}
      {r.status === "open" && agreeReason && <Callout tone="warn">{agreeReason}</Callout>}
      {r.resolution === "replacement" && agreed && r.status !== "closed" && (
        <Callout tone="info" title={t("returns.panel.replacementTitle")} action={<Link href={REPLACEMENT_HREF} className="text-[13px] font-medium text-ink underline">{t("returns.panel.replacementAction")}</Link>}>
          {t("returns.panel.replacementBody", { buyer: r.buyer_name ?? "" })}
        </Callout>
      )}
      {r.resolution === "repair" && agreed && r.status !== "closed" && <Callout tone="info">{t("returns.panel.repair")}</Callout>}
      {r.physical_return && r.status === "received" && <Callout tone="info">{t("returns.panel.stock")}</Callout>}
    </section>
  );
}

function LinesTable({ r }: { r: TradeReturn }) {
  const t = useReturnsT();
  return (
    <div className="overflow-x-auto rounded-card border border-line-soft bg-panel">
      <table className="w-full min-w-[34rem] border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-line-soft text-start text-[12px] text-ink-4">
            <th className="px-3 py-2 text-start font-medium">{t("returns.lines.product")}</th>
            <th className="px-3 py-2 text-end font-medium">{t("returns.lines.quantity")}</th>
            <th className="px-3 py-2 text-start font-medium">{t("returns.lines.reason")}</th>
            <th className="px-3 py-2 text-end font-medium">{t("returns.lines.value")}</th>
          </tr>
        </thead>
        <tbody>
          {r.lines.map((l) => (
            <tr key={l.id} className="border-b border-line-soft last:border-0 align-top">
              <td className="px-3 py-2">
                <div className="font-medium">{l.product_name ?? l.description}</div>
                {l.note && <div className="text-[12px] text-ink-4">{l.note}</div>}
              </td>
              <td className="px-3 py-2 text-end tabular-nums">{`${l.quantity} ${l.unit}`}</td>
              <td className="px-3 py-2">{t(`returns.reason.${l.reason}`)}</td>
              <td className="px-3 py-2 text-end">{l.value && l.currency ? <MoneyText amount={l.value} currency={l.currency} /> : "—"}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-line text-[13px] font-medium">
            <td className="px-3 py-2" colSpan={3}>
              {t("returns.lines.total")}
            </td>
            <td className="px-3 py-2 text-end">{r.totals.value && r.totals.currency ? <MoneyText amount={r.totals.value} currency={r.totals.currency} /> : "—"}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function CancelDialog({ open, busy, onClose, onConfirm, error: serverError }: { open: boolean; busy: boolean; onClose: () => void; onConfirm: (reason: string) => Promise<boolean>; error?: string | null }) {
  const t = useReturnsT();
  const formId = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={t("returns.cancel.title")}
      description={t("returns.cancel.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("returns.cancel.keep")}
          </Button>
          <Button variant="dangerSolid" type="submit" form={formId} loading={busy}>
            {t("returns.cancel.confirm")}
          </Button>
        </>
      }
    >
      <DialogBody>
        {serverError && <Callout tone="block">{serverError}</Callout>}
        <form
          id={formId}
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            if (!reason.trim()) {
              setError(t("returns.cancel.required"));
              return;
            }
            setError(null);
            if (await onConfirm(reason.trim())) setReason("");
          }}
        >
          <Textarea label={t("returns.cancel.reason")} required value={reason} onChange={setReason} error={error ?? undefined} maxLength={500} />
        </form>
      </DialogBody>
    </Dialog>
  );
}
