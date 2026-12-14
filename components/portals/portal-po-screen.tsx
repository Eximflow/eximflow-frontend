"use client";

import { supportsServiceRead } from "@/lib/api/core/service-availability";

// POR-06 Supplier portal: one purchase order — accept with a date or decline with a reason; then upload the CoA
// and other documents and report cargo ready. Writes send the PO's version (412 → "This order changed; reload").
import { useState } from "react";
import Link from "next/link";
import { Button, Callout, DateInput, Dialog, DialogBody, KeyValueList, MoneyText, NumberInput, Skeleton, Textarea, formatBytes, useToast } from "@/components/ui";
import { IconArrowLeft, IconCheckCircle, IconUpload, IconXCircle } from "@/components/ui/icons";
import { ErrorPanel, StatusText } from "@/components/patterns";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { formatDate, formatRelative } from "@/lib/format";
import { isApiError, isConflictError } from "@/lib/api/core/errors";
import { useAcknowledgePurchaseOrder, usePortalPurchaseOrder, useReportCargoReady, useUploadPurchaseOrderDocument, type PortalPurchaseOrder } from "@/lib/api/portals";
import { acknowledgeIssues, cargoReadyIssues, isLatePromise, poTone, uploadTone, type PoIssueCode } from "@/lib/api/portals/logic";
import { GoneState, Panel } from "./kit";
import { UploadDialog } from "./portal-dialogs";
import { PortalFrame } from "./portal-frame";

const dateShort = (d: string) => formatDate(d, { day: "numeric", month: "short", year: "numeric" });
const todayIso = () => new Date().toISOString().slice(0, 10);

function AcceptDialog({ open, onClose, po, onConfirm }: { open: boolean; onClose: () => void; po: PortalPurchaseOrder; onConfirm: (date: string, note: string | null) => Promise<unknown> }) {
  const t = useT("portals");
  const errorText = useErrorText();
  const [date, setDate] = useState<string | null>(po.required_by >= todayIso() ? po.required_by : todayIso());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const late = !!date && isLatePromise(po.required_by, date);
  const submit = async () => {
    const issues = acknowledgeIssues(po, { decision: "accept", promised_date: date ?? "" });
    if (issues.length) return setError(t(`portal.issues.po.${issues[0].code}`));
    setBusy(true);
    setError(null);
    try {
      await onConfirm(date!, note.trim() || null);
      onClose();
    } catch (err) {
      setError(isConflictError(err) ? t("portal.po.changed") : errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("portal.po.acceptTitle", { ref: po.ref })}
      description={t("portal.po.acceptBody", { date: dateShort(po.required_by) })}
      dismissible={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            {t("portal.actions.accept")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <DateInput label={t("portal.po.promisedDate")} value={date} onChange={setDate} min={todayIso()} required error={error ?? undefined} hint={late ? <span className="font-medium text-warn-ink">{t("portal.promisedLate")}</span> : undefined} />
          <Textarea label={t("portal.po.note")} value={note} onChange={setNote} rows={2} optional />
        </form>
      </DialogBody>
    </Dialog>
  );
}

function DeclineDialog({ open, onClose, po, onConfirm }: { open: boolean; onClose: () => void; po: PortalPurchaseOrder; onConfirm: (reason: string) => Promise<unknown> }) {
  const t = useT("portals");
  const errorText = useErrorText();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const issues = acknowledgeIssues(po, { decision: "decline", reason });
    if (issues.length) return setError(t(`portal.issues.po.${issues[0].code}`));
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (err) {
      setError(isConflictError(err) ? t("portal.po.changed") : errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("portal.po.declineTitle", { ref: po.ref })}
      description={t("portal.po.declineBody")}
      dismissible={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button variant="dangerSolid" loading={busy} onClick={submit}>
            {t("portal.actions.decline")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Textarea label={t("portal.po.reason")} value={reason} onChange={setReason} rows={3} required autoFocus error={error ?? undefined} />
        </form>
      </DialogBody>
    </Dialog>
  );
}

function CargoReadyDialog({ open, onClose, po, onConfirm }: { open: boolean; onClose: () => void; po: PortalPurchaseOrder; onConfirm: (v: { ready_on: string; packages: number | null; gross_weight_kg: string | null; note: string | null }) => Promise<unknown> }) {
  const t = useT("portals");
  const errorText = useErrorText();
  const [date, setDate] = useState<string | null>(todayIso());
  const [packages, setPackages] = useState(po.packages ? String(po.packages) : "");
  const [weight, setWeight] = useState(po.gross_weight_kg ?? "");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const input = { ready_on: date ?? "", packages: packages ? Number(packages) : null, gross_weight_kg: weight || null, note: note.trim() || null };
    const issues = cargoReadyIssues(po, input);
    if (issues.length) return setErrors(Object.fromEntries(issues.map((i) => [i.field, t(`portal.issues.po.${i.code as PoIssueCode}`)])));
    setBusy(true);
    setErrors({});
    try {
      await onConfirm(input);
      onClose();
    } catch (err) {
      setErrors({ ready_on: isConflictError(err) ? t("portal.po.changed") : isApiError(err) && err.code === "coa_required" ? t("portal.issues.po.coa_required") : errorText(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("portal.po.readyTitle", { ref: po.ref })}
      description={t("portal.po.readyBody")}
      dismissible={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            {t("portal.actions.cargoReady")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <DateInput label={t("portal.po.readyOn")} value={date} onChange={setDate} required error={errors.ready_on} />
          <div className="grid gap-4 sm:grid-cols-2">
            <NumberInput label={t("portal.po.packages")} value={packages} onChange={setPackages} min="1" scale={0} optional error={errors.packages} />
            <NumberInput label={t("portal.po.grossWeight")} value={weight} onChange={setWeight} min="0" scale={3} suffix="kg" optional error={errors.gross_weight_kg} />
          </div>
          <Textarea label={t("portal.po.note")} value={note} onChange={setNote} rows={2} optional />
        </form>
      </DialogBody>
    </Dialog>
  );
}

export function PortalPoScreen({ id }: { id: string }) {
  const t = useT("portals");
  const toast = useToast();
  const settings = useT("settings");
  const available = supportsServiceRead("/portal/purchase-orders/{purchase_order_id}");
  const q = usePortalPurchaseOrder(available ? id : null);
  const ack = useAcknowledgePurchaseOrder(id);
  const ready = useReportCargoReady(id);
  const upload = useUploadPurchaseOrderDocument(id);
  const [dialog, setDialog] = useState<"accept" | "decline" | "ready" | "upload" | null>(null);
  const po = q.data;
  return (
    <PortalFrame active="purchase_orders">
      {(session) => {
        if (!available) return <p role="status">{settings("integrations.notAvailable")}</p>;
        if (q.isLoading)
          return (
            <div className="flex flex-col gap-4" aria-busy="true">
              <h1 className="sr-only">{t("portal.po.loading")}</h1>
              <Skeleton className="h-36" rounded="card" />
              <Skeleton className="h-60" rounded="card" />
            </div>
          );
        if (q.error && isApiError(q.error, "not_found")) return <GoneState inline title={t("portal.po.notFoundTitle")} body={t("portal.shipment.notFound")} />;
        if (q.error || !po)
          return (
            <>
              <h1 className="sr-only">{t("portal.title")}</h1>
              <ErrorPanel error={q.error} onRetry={() => q.refetch()} />
            </>
          );
        const readyIssues = cargoReadyIssues(po, { ready_on: todayIso() }).filter((i) => i.code === "coa_required");
        return (
          <div data-screen="POR-06" className="flex flex-col gap-4">
            <Link href="/portal?tab=purchase_orders" className="inline-flex w-fit items-center gap-1.5 text-[13px] text-ink-3 hover:text-ink touch:min-h-11">
              <IconArrowLeft size={14} className="rtl:-scale-x-100" />
              {t("portal.po.back")}
            </Link>
            <section aria-labelledby="ppo-h" className="flex flex-col gap-4 rounded-panel border border-hairline bg-panel p-5 shadow-raise">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <h1 id="ppo-h" className="m-0 flex flex-wrap items-center gap-2 text-[22px] font-semibold tracking-[-0.015em] text-ink">
                    <span className="mono">{po.ref}</span>
                    <StatusText tone={poTone(po.status)}>{t(`portal.poStatus.${po.status}`)}</StatusText>
                  </h1>
                  <span className="text-[13.5px] text-ink-3">{t("portal.po.from", { company: session.workspace.name })}</span>
                </div>
                <div className="flex flex-wrap gap-2 max-md:w-full max-md:[&>*]:flex-1">
                  {po.status === "sent" && (
                    <>
                      <Button variant="danger" icon={<IconXCircle size={14} />} onClick={() => setDialog("decline")} size="lg" className="md:h-9">
                        {t("portal.actions.decline")}
                      </Button>
                      <Button variant="primary" icon={<IconCheckCircle size={14} />} onClick={() => setDialog("accept")} size="lg" className="md:h-9">
                        {t("portal.actions.accept")}
                      </Button>
                    </>
                  )}
                  {(po.status === "acknowledged" || po.status === "cargo_ready") && (
                    <>
                      <Button icon={<IconUpload size={14} />} onClick={() => setDialog("upload")} size="lg" className="md:h-9">
                        {t("portal.actions.upload")}
                      </Button>
                      {po.status === "acknowledged" && (
                        <Button variant="primary" onClick={() => setDialog("ready")} disabled={readyIssues.length > 0} title={readyIssues.length ? t("portal.issues.po.coa_required") : undefined} size="lg" className="md:h-9">
                          {t("portal.actions.cargoReady")}
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>
              {po.status === "acknowledged" && readyIssues.length > 0 && <Callout tone="info">{t("portal.issues.po.coa_required")}</Callout>}
              {po.status === "declined" && po.decline_reason && <Callout tone="block" title={t("portal.poStatus.declined")}>{po.decline_reason}</Callout>}
              <KeyValueList
                className="max-sm:grid-cols-2"
                items={[
                  { key: "ordered", label: t("portal.po.orderDate"), value: dateShort(po.order_date) },
                  { key: "required", label: t("portal.po.requiredByLabel"), value: dateShort(po.required_by) },
                  { key: "promised", label: t("portal.po.promisedDate"), value: po.promised_date ? <span className={po.promised_late ? "font-medium text-warn-ink" : undefined}>{dateShort(po.promised_date)}{po.promised_late ? ` · ${t("portal.promisedLate")}` : ""}</span> : null },
                  { key: "delivery", label: t("portal.po.delivery"), value: `${po.incoterm} · ${po.delivery_place}` },
                  ...(po.cargo_ready_on ? [{ key: "ready", label: t("portal.po.readyOn"), value: dateShort(po.cargo_ready_on) }] : []),
                  ...(po.packages ? [{ key: "pk", label: t("portal.po.packages"), value: String(po.packages) }] : []),
                  ...(po.gross_weight_kg ? [{ key: "gw", label: t("portal.po.grossWeight"), value: `${po.gross_weight_kg} kg` }] : []),
                ]}
              />
            </section>
            <Panel title={t("portal.po.lines")}>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-hairline text-[12px] text-ink-4">
                      <th className="py-2 pe-3 text-start font-medium">{t("portal.po.product")}</th>
                      <th className="py-2 pe-3 text-end font-medium">{t("portal.po.quantity")}</th>
                      <th className="py-2 pe-3 text-end font-medium">{t("portal.po.unitPrice")}</th>
                      <th className="py-2 text-end font-medium">{t("portal.po.amount")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {po.lines.map((l, i) => (
                      <tr key={i} className="border-b border-hairline">
                        <td className="py-2.5 pe-3 text-ink">{l.product}</td>
                        <td className="py-2.5 pe-3 text-end tabular">
                          {l.quantity.value} {l.quantity.unit}
                        </td>
                        <td className="py-2.5 pe-3 text-end">
                          <MoneyText amount={l.unit_price.amount} currency={l.unit_price.currency} />
                        </td>
                        <td className="py-2.5 text-end">
                          <MoneyText amount={l.amount.amount} currency={l.amount.currency} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3} className="pt-3 text-end text-[13px] font-medium text-ink-2">
                        {t("portal.po.total")}
                      </td>
                      <td className="pt-3 text-end text-[14px] font-semibold">
                        <MoneyText amount={po.total.amount} currency={po.total.currency} />
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </Panel>
            <Panel title={t("portal.shipment.yourUploads")}>
              {po.uploads.length === 0 ? (
                <p className="m-0 py-1 text-[13px] text-ink-4">{po.coa_required ? t("portal.po.coaNeeded") : t("portal.shipment.noUploads")}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
                  {po.uploads.map((u) => (
                    <li key={u.id} className="flex flex-col gap-1 py-2.5">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13.5px] font-medium text-ink">{u.file_name}</span>
                        <StatusText tone={uploadTone(u.status)}>{t(`portal.uploadStatus.${u.status}`)}</StatusText>
                      </span>
                      <span className="text-[12px] text-ink-4">
                        {t(`portal.uploadKind.${u.kind}`)} · {formatBytes(u.size_bytes)} · {formatRelative(u.uploaded_at)}
                      </span>
                      {u.review_note && <span className="rounded-control bg-block-tint px-2.5 py-1.5 text-[12.5px] text-ink-2">{u.review_note}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <AcceptDialog
              key={`accept-${dialog === "accept"}`}
              open={dialog === "accept"}
              onClose={() => setDialog(null)}
              po={po}
              onConfirm={async (date, note) => {
                await ack.mutateAsync({ body: { decision: "accept", promised_date: date, note }, version: po.version });
                toast(isLatePromise(po.required_by, date) ? t("portal.po.acceptedLate") : t("portal.po.accepted"), { tone: isLatePromise(po.required_by, date) ? "warn" : "ok" });
              }}
            />
            <DeclineDialog
              key={`decline-${dialog === "decline"}`}
              open={dialog === "decline"}
              onClose={() => setDialog(null)}
              po={po}
              onConfirm={async (reason) => {
                await ack.mutateAsync({ body: { decision: "decline", reason }, version: po.version });
                toast(t("portal.po.declined"), { tone: "warn" });
              }}
            />
            <CargoReadyDialog
              key={`ready-${dialog === "ready"}`}
              open={dialog === "ready"}
              onClose={() => setDialog(null)}
              po={po}
              onConfirm={async (v) => {
                await ready.mutateAsync({ body: v, version: po.version });
                toast(t("portal.po.readyReported"), { tone: "ok" });
              }}
            />
            <UploadDialog
              open={dialog === "upload"}
              onClose={() => setDialog(null)}
              kind={session.user.kind}
              kinds={session.capabilities.upload_kinds}
              defaultKind={po.coa_required && !po.coa_uploaded ? "coa" : undefined}
              recordRef={po.ref}
              onSubmit={async (input) => {
                await upload.mutateAsync(input);
                toast(t("portal.upload.sent", { name: input.file.name }), { tone: "ok" });
              }}
            />
          </div>
        );
      }}
    </PortalFrame>
  );
}
