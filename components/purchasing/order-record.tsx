"use client";

// PO-02 Purchase order record (opens PO-04, PO-05, GRN-01; links PO-03)
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArchiveDialog, DateText, FieldList, FilesPanel, HistoryDrawer, HistoryList, InlineField, NotStated, RecordPage, StatusText, useRecordWrite, type RecordAction } from "@/components/patterns";
import { DraftWithAiButton } from "@/components/ai";
import { Banner, Button, ButtonLink, Callout, ConfirmDialog, DateInput, Dialog, IconDoc, IconHistory, IconPrint, Pill, RefChip, TextInput, Textarea, useToast, unitLabel } from "@/components/ui";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { versionOf } from "@/lib/api/core/etag";
import { isApiError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import { advancesTotal, chargeRules, nextActions, purchaseOrderGuards, purchasingApi, SALES_ORDERS, toPurchaseOrderRow, type OutgoingPayment, type PurchaseOrderDetail, type PurchaseOrderStatus, type PurchaseOrderUpdate } from "@/lib/api/purchasing";
import { useArchivePurchaseOrder, useDecideSupplierPayment, useMarkSupplierPaymentPaid, usePurchaseOrder, useRestorePurchaseOrder, useSupplierPayments, useTransitionPurchaseOrder, useCancelSupplierPayment } from "@/lib/api/purchasing/hooks";
import { receiptProgress } from "@/lib/api/stock";
import { useGoodsReceipts, useReverseGoodsReceipt } from "@/lib/api/stock/hooks";
import { ReceiptDialog } from "@/components/stock/receipt-dialog";
import { Section, useApiErrorText, useLooseT, usePermSet, useToday } from "@/components/products/shared";
import { Amount, CargoReady, PoStatus } from "./common";
import { PoBillsTab } from "./po-bills-tab";
import { PoLines, useMissingText } from "./po-lines";
import { AcknowledgeDialog, AdvanceDialog, IssueDialog } from "./po-dialogs";
import "@/components/products/ai-fixtures";

const INCOTERMS = ["EXW", "FCA", "FAS", "FOB", "CFR", "CIF", "CPT", "CIP", "DAP", "DPU", "DDP"];

export function PurchaseOrderScreen({ id }: { id: string }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const toast = useToast();
  const today = useToday();
  const router = useRouter();
  const errorText = useApiErrorText("purchasing");
  const missingText = useMissingText();
  const { perms } = usePermSet();
  const po = usePurchaseOrder(id);
  const d = po.data;
  const transition = useTransitionPurchaseOrder(id);
  const archive = useArchivePurchaseOrder(id);
  const restore = useRestorePurchaseOrder(id);
  const payments = useSupplierPayments(id, { enabled: !!d && d.costs_visible });
  const receipts = useGoodsReceipts({ purchase_order_id: id }, { enabled: !!d });
  const [dialog, setDialog] = useState<null | "ack" | "advance" | "issue" | "cancel" | "receive" | "history" | { move: PurchaseOrderStatus }>(null);
  useBreadcrumb(d ? `${d.ref} · ${d.supplier_name ?? ""}` : null);

  const write = useRecordWrite<PurchaseOrderDetail>({
    record: d,
    noun: t("record.noun"),
    fields: [
      { key: "incoterm", label: t("terms.incoterm") },
      { key: "incoterm_place", label: t("terms.place") },
      { key: "payment_terms", label: t("terms.paymentTerms") },
      { key: "cargo_ready_date", label: t("terms.cargoReady") },
      { key: "freight_amount", label: t("terms.freight") },
      { key: "insurance_amount", label: t("terms.insurance") },
      { key: "notes", label: t("terms.notes") },
    ],
    save: (patch, ifMatch) => purchasingApi().update(id, patch as PurchaseOrderUpdate, versionOf(ifMatch) ?? d?.version ?? 0),
    reload: () => purchasingApi().get(id),
    onSaved: () => void po.refetch(),
  });

  if (!d) return <RecordPage screen="PO-02" noun={t("record.noun")} loading={po.isLoading} error={po.error} onRetry={() => void po.refetch()} back={{ label: t("list.title"), href: "/purchasing/orders" }} header={{ ref: "", title: "" }} tabs={[]} />;

  const g = purchaseOrderGuards(d, perms);
  const write_ = perms.has("trade:write") && !d.archived_at;
  const row = toPurchaseOrderRow(d, today);
  const next = nextActions(d.status);
  const linkedSo = SALES_ORDERS.find((s) => s.id === d.sales_order_id);

  const doMove = async (to: PurchaseOrderStatus, reason?: string) => {
    try {
      await transition.mutateAsync({ to, reason: reason ?? null, version: d.version });
      toast(t("record.movedTo", { status: lt(`status.${to}`) }), { tone: "ok" });
      setDialog(null);
    } catch (err) {
      toast(errorText(err), { tone: "block" });
      throw err;
    }
  };

  const primary: RecordAction | null =
    !write_ || !next.primary
      ? null
      : next.primary === "acknowledge"
        ? { label: lt("actions.acknowledge"), onClick: () => setDialog("ack"), shortcut: "A" }
        : next.primary === "issued"
          ? { label: lt("actions.issued"), onClick: () => setDialog("issue") }
          : { label: lt(`actions.${next.primary}`), onClick: () => setDialog({ move: next.primary as PurchaseOrderStatus }) };

  const secondary: RecordAction[] = [
    { label: t("record.receive"), onClick: () => setDialog("receive"), hidden: !write_ || !["issued", "acknowledged", "in_production", "ready", "dispatched"].includes(d.status) },
    { label: t("record.preview"), icon: <IconPrint size={14} />, href: `/purchasing/orders/${id}/preview` },
    { label: lt("actions.cancelled"), tone: "danger", onClick: () => setDialog("cancel"), hidden: !g.canCancel },
  ];
  const more = [
    ...(write_ ? next.others.filter((s) => s !== "cancelled").map((s) => ({ id: `move-${s}`, label: lt(`actions.${s}`), onSelect: () => setDialog({ move: s }) })) : []),
    { id: "history", label: t("record.history"), icon: <IconHistory size={14} />, onSelect: () => setDialog("history"), separator: write_ && next.others.length > 1 },
  ];

  const rules = chargeRules(d.incoterm);
  const datesRo = !g.canEditDates;
  const termsRo = !g.canEditLines;
  const save = async (patch: PurchaseOrderUpdate) => {
    try {
      const saved = await write.save(patch as Partial<PurchaseOrderDetail>);
      return saved;
    } catch (err) {
      throw new Error(errorText(err));
    }
  };

  const paymentList = payments.data ?? [];
  const costsHidden = !d.costs_visible || (isApiError(payments.error) && payments.error.kind === "costs_hidden");

  return (
    <>
      <RecordPage
        screen="PO-02"
        noun={t("record.noun")}
        back={{ label: t("list.title"), href: "/purchasing/orders" }}
        header={{
          ref: d.ref,
          title: d.lines.length ? (d.lines.length > 1 ? t("record.titleMore", { first: d.lines[0].description, count: d.lines.length - 1 }) : d.lines[0].description) : (d.supplier_name ?? t("record.nounTitle")),
          party: { name: d.supplier_name ?? "", role: t("record.supplier"), href: `/parties/${d.supplier_id}` },
          status: (
            <span className="inline-flex flex-wrap items-center gap-2">
              <PoStatus status={d.status} />
              {d.status_reason && <span className="text-[12.5px] text-ink-3">{t("record.reason", { reason: d.status_reason })}</span>}
              {linkedSo && <RefChip value={linkedSo.ref} href={`/sales/orders/${linkedSo.id}`} size="sm" label={t("record.linkedSo")} />}
            </span>
          ),
          facts: [
            { label: t("record.orderDate"), value: <DateText value={d.order_date} /> },
            { label: t("record.cargoReady"), value: <CargoReady date={d.cargo_ready_date} days={row.cargoReadyInDays} /> },
            { label: t("record.acknowledged"), value: d.acknowledged_on ? <DateText value={d.acknowledged_on} /> : <span className="text-ink-4">{t("record.notYet")}</span> },
            { label: t("record.total"), value: d.pricing_status === "incomplete" && d.costs_visible ? <span className="text-warn-ink">{t("record.incomplete")}</span> : <Amount amount={d.total_amount} currency={d.currency} hidden={!d.costs_visible} strong /> },
          ],
          primary,
          secondary,
          more,
        }}
        archive={
          g.canArchive
            ? {
                noun: t("record.noun"),
                reasons: [t("record.reasonDuplicate"), t("record.reasonMistake")],
                onConfirm: () => archive.mutateAsync({ version: d.version }),
                onDone: () => router.push("/purchasing/orders"),
              }
            : undefined
        }
        archived={d.archived_at ? { at: d.archived_at, canRestore: g.canRestore, onRestore: () => restore.mutateAsync() } : null}
        banners={
          <>
            {d.status === "cancelled" && <Banner tone="block">{t("record.cancelledBanner", { reason: d.status_reason ?? t("record.noReason") })}</Banner>}
            {d.status === "closed" && <Banner tone="info">{t("guards.closed")}</Banner>}
            {d.costs_visible && d.pricing_status === "incomplete" && d.status !== "cancelled" && <Banner tone="warn">{t("record.pricingBanner", { missing: missingText(d.pricing_missing) })}</Banner>}
            {g.readOnlyReason === "no_permission" && <Banner tone="info">{t("guards.no_permission")}</Banner>}
          </>
        }
        tabs={[
          {
            id: "lines",
            label: t("tabs.lines"),
            count: d.lines.length,
            content: (
              <div className="flex flex-col gap-5">
                {(linkedSo || (d.status === "draft" && write_)) && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="m-0 text-[12.5px] text-ink-3">{linkedSo ? t("lines.linkedTo", { ref: linkedSo.ref, buyer: linkedSo.buyer }) : null}</p>
                    {d.status === "draft" && write_ && (
                    <DraftWithAiButton
                      formKind="purchase_order_from_sales_order"
                      feature="document_drafting"
                      size="sm"
                      label={t("record.draftFromSo")}
                      subject={d.sales_order_id ? { type: "sales_order", id: d.sales_order_id } : { type: "purchase_order", id }}
                      current={{ cargo_ready_date: d.cargo_ready_date ?? "", payment_terms: d.payment_terms ?? "", notes: d.notes ?? "" }}
                      onApply={async (v) => {
                        const patch: PurchaseOrderUpdate = {};
                        if (v.cargo_ready_date) patch.cargo_ready_date = v.cargo_ready_date;
                        if (v.payment_terms) patch.payment_terms = v.payment_terms;
                        if (v.notes) patch.notes = v.notes;
                        if (Object.keys(patch).length) await save(patch).catch((e: Error) => toast(e.message, { tone: "block" }));
                      }}
                    />
                    )}
                  </div>
                )}
                <PoLines po={d} readOnly={!g.canEditLines} costsVisible={d.costs_visible} />
                <div className="grid gap-5 wide:grid-cols-2">
                  <Section title={t("terms.title")} id="po-terms" description={termsRo ? t("terms.lockedHint") : t("terms.hint")}>
                    <div className="px-4 py-1 md:px-5">
                      <FieldList>
                        <InlineField label={t("terms.incoterm")} value={d.incoterm ?? ""} display={d.incoterm ?? <NotStated />} field={{ type: "select", options: [{ value: "", label: t("terms.noIncoterm") }, ...INCOTERMS.map((x) => ({ value: x, label: x }))] }} readOnly={termsRo} onSave={(v) => save({ incoterm: (v || null) as PurchaseOrderUpdate["incoterm"] })} />
                        <InlineField label={t("terms.place")} value={d.incoterm_place ?? ""} display={d.incoterm_place || <NotStated />} field={{ type: "text", maxLength: 120 }} readOnly={termsRo} onSave={(v) => save({ incoterm_place: v || null })} />
                        <InlineField label={t("terms.paymentTerms")} value={d.payment_terms ?? ""} display={d.payment_terms || <NotStated />} field={{ type: "text", maxLength: 300 }} readOnly={termsRo} onSave={(v) => save({ payment_terms: v || null })} />
                        {rules.freight !== "forbidden" && (
                          <InlineField label={`${t("terms.freight")}${rules.freight === "required" ? " *" : ""}`} value={d.freight_amount ?? ""} display={d.freight_amount ? <Amount amount={d.freight_amount} currency={d.currency} /> : <NotStated />} field={{ type: "decimal", scale: d.minor_units, unit: d.currency }} hidden={!d.costs_visible} readOnly={termsRo} onSave={(v) => save({ freight_amount: v || null })} />
                        )}
                        {rules.insurance !== "forbidden" && (
                          <>
                            <InlineField label={`${t("terms.insurance")}${rules.insurance === "required" ? " *" : ""}`} value={d.insurance_amount ?? ""} display={d.insurance_amount ? <Amount amount={d.insurance_amount} currency={d.currency} /> : <NotStated />} field={{ type: "decimal", scale: d.minor_units, unit: d.currency, help: t("terms.insuranceHint") }} hidden={!d.costs_visible} readOnly={termsRo} onSave={(v) => save({ insurance_amount: v || null, ...(v ? { insurance_rate_pct: null } : {}) })} />
                            <InlineField label={t("terms.insuranceRate")} value={d.insurance_rate_pct ?? ""} display={d.insurance_rate_pct ? `${d.insurance_rate_pct}% · ${t("terms.cover", { pct: d.insurance_cover_pct })}` : <NotStated />} field={{ type: "decimal", scale: 4, unit: "%" }} hidden={!d.costs_visible} readOnly={termsRo} onSave={(v) => save({ insurance_rate_pct: v || null, ...(v ? { insurance_amount: null } : {}) })} />
                          </>
                        )}
                        <InlineField label={t("terms.discountPct")} value={d.discount_pct ?? ""} display={d.discount_pct ? `${d.discount_pct}%` : <NotStated />} field={{ type: "decimal", scale: 2, unit: "%" }} hidden={!d.costs_visible} readOnly={termsRo} onSave={(v) => save({ discount_pct: v || null, ...(v ? { discount_amount: null } : {}) })} />
                        <InlineField label={t("terms.discountAmount")} value={d.discount_amount ?? ""} display={d.discount_amount ? <Amount amount={d.discount_amount} currency={d.currency} /> : <NotStated />} field={{ type: "decimal", scale: d.minor_units, unit: d.currency }} hidden={!d.costs_visible} readOnly={termsRo} onSave={(v) => save({ discount_amount: v || null, ...(v ? { discount_pct: null } : {}) })} />
                      </FieldList>
                    </div>
                  </Section>
                  <Section title={t("terms.datesTitle")} id="po-dates" description={t("terms.datesHint")}>
                    <div className="px-4 py-1 md:px-5">
                      <FieldList>
                        <InlineField label={t("record.orderDate")} value={d.order_date} display={<DateText value={d.order_date} />} field={{ type: "date", required: true }} readOnly={termsRo} onSave={(v) => save({ order_date: v })} />
                        <InlineField label={t("terms.cargoReady")} value={d.cargo_ready_date ?? ""} display={<CargoReady date={d.cargo_ready_date} days={row.cargoReadyInDays} />} field={{ type: "date" }} readOnly={datesRo} onSave={(v) => save({ cargo_ready_date: v || null })} />
                        <InlineField label={t("record.acknowledged")} value={d.acknowledged_on ?? ""} display={d.acknowledged_on ? <DateText value={d.acknowledged_on} /> : <span className="text-ink-4">{t("record.notYet")}</span>} />
                        <InlineField label={t("terms.currency")} value={d.currency} display={<span className="mono">{d.currency}</span>} />
                        <InlineField label={t("terms.notes")} value={d.notes ?? ""} display={d.notes || <NotStated />} field={{ type: "textarea", maxLength: 2000 }} readOnly={datesRo} onSave={(v) => save({ notes: v || null })} />
                      </FieldList>
                    </div>
                  </Section>
                </div>
              </div>
            ),
          },
          { id: "receipts", label: t("tabs.receipts"), count: receipts.items.length || null, content: <ReceiptsTab po={d} receipts={receipts.items} loading={receipts.query.isLoading} canReceive={write_ && ["issued", "acknowledged", "in_production", "ready", "dispatched"].includes(d.status)} onReceive={() => setDialog("receive")} /> },
          { id: "advances", label: t("tabs.advances"), count: paymentList.length || null, content: <AdvancesTab po={d} payments={paymentList} loading={payments.isLoading} hidden={costsHidden} canRecord={g.canRecordAdvance} onRecord={() => setDialog("advance")} /> },
          { id: "bills", label: t("tabs.bills"), content: <PoBillsTab po={d} hidden={costsHidden} canAdd={perms.has("finance:write") && d.status !== "draft" && d.status !== "cancelled"} /> },
          {
            id: "documents",
            label: t("tabs.documents"),
            content: (
              <div className="flex flex-col gap-5">
                <Section
                  title={t("docs.title")}
                  description={t("docs.description")}
                  actions={
                    <ButtonLink href={`/purchasing/orders/${id}/preview`} variant="secondary" size="sm" icon={<IconDoc size={14} />}>
                      {d.document ? t("docs.openPreview") : t("docs.generate")}
                    </ButtonLink>
                  }
                >
                  {d.document ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-4 md:px-5">
                      <span className="flex items-center gap-2 text-[13.5px] text-ink">
                        <IconDoc size={16} className="text-ink-4" />
                        <span className="mono">{d.document.doc_number}</span>
                        <Pill>{t("docs.version", { v: d.document.document_version })}</Pill>
                        <StatusText tone={d.document.status === "issued" ? "ok" : "neutral"}>{d.document.status}</StatusText>
                      </span>
                      <DateText value={d.document.created_at} mode="relative" />
                    </div>
                  ) : (
                    <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("docs.none")}</p>
                  )}
                </Section>
                <FilesPanel subject={{ type: "purchase_order", id }} readOnly={!write_} />
              </div>
            ),
          },
          { id: "history", label: t("tabs.history"), content: <HistoryList subject={{ type: "purchase_order", id }} /> },
        ]}
      />
      {write.dialog}
      {dialog === "ack" && <AcknowledgeDialog po={d} onClose={() => setDialog(null)} />}
      {dialog === "issue" && <IssueDialog po={d} busy={transition.isPending} onClose={() => setDialog(null)} onConfirm={() => void doMove("issued").catch(() => undefined)} />}
      {dialog === "advance" && <AdvanceDialog po={d} payments={paymentList} onClose={() => setDialog(null)} />}
      {dialog === "receive" && <ReceiptDialog purchaseOrderId={id} onClose={() => setDialog(null)} />}
      <HistoryDrawer open={dialog === "history"} onClose={() => setDialog(null)} subject={{ type: "purchase_order", id }} title={t("record.historyOf", { ref: d.ref })} />
      {dialog === "cancel" && (
        <ArchiveDialog
          open
          mode="cancel"
          reasonRequired
          onClose={() => setDialog(null)}
          label={d.ref}
          noun={t("record.noun")}
          reasons={[t("record.reasonBuyerCancelled"), t("record.reasonSupplierCantSupply"), t("record.reasonDuplicate")]}
          linked={linkedSo ? [{ label: linkedSo.ref, href: `/sales/orders/${linkedSo.id}` }] : undefined}
          onConfirm={(reason) => doMove("cancelled", reason)}
        />
      )}
      {dialog && typeof dialog === "object" && (
        <ConfirmDialog open onClose={() => setDialog(null)} title={t("record.moveTitle", { ref: d.ref, status: lt(`status.${dialog.move}`) })} confirmLabel={lt(`actions.${dialog.move}`)} busy={transition.isPending} onConfirm={() => doMove(dialog.move).catch(() => undefined)}>
          <p className="m-0 text-[13.5px] text-ink-2">{lt(`record.moveBody.${dialog.move}`)}</p>
        </ConfirmDialog>
      )}
    </>
  );
}

function ReceiptsTab({ po, receipts, loading, canReceive, onReceive }: { po: PurchaseOrderDetail; receipts: import("@/lib/api/stock").GoodsReceipt[]; loading: boolean; canReceive: boolean; onReceive: () => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const progress = receiptProgress(po.lines, receipts);
  const [reversing, setReversing] = useState<import("@/lib/api/stock").GoodsReceipt | null>(null);
  return (
    <div className="flex flex-col gap-5">
      <Section
        title={t("receipts.progress")}
        actions={
          canReceive ? (
            <Button size="sm" variant="primary" onClick={onReceive}>
              {t("record.receive")}
            </Button>
          ) : undefined
        }
      >
        <div className="overflow-x-auto">
          <table className="table-stack w-full min-w-[640px] border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-line-soft text-[12px] text-ink-4">
                <th className="px-4 py-2 text-start font-medium md:ps-5">{t("lines.description")}</th>
                <th className="px-2 py-2 text-end font-medium">{t("receipts.ordered")}</th>
                <th className="px-2 py-2 text-end font-medium">{t("receipts.received")}</th>
                <th className="px-2 py-2 text-end font-medium">{t("receipts.accepted")}</th>
                <th className="px-2 py-2 text-end font-medium">{t("receipts.rejected")}</th>
                <th className="px-2 py-2 text-end font-medium">{t("receipts.outstanding")}</th>
                <th className="px-4 py-2 text-start font-medium">{t("receipts.state")}</th>
              </tr>
            </thead>
            <tbody>
              {po.lines.map((l, i) => {
                const p = progress[i];
                return (
                  <tr key={l.id} className="h-row border-b border-line-soft last:border-0">
                    <td data-stack="title" className="px-4 py-2 md:ps-5">
                      <span className="mono me-2 text-[12px] text-ink-4">#{l.line_no}</span>
                      {l.description}
                    </td>
                    {(["ordered", "received", "accepted", "rejected", "outstanding"] as const).map((k) => (
                      <td key={k} data-label={t(`receipts.${k}`)} className="mono tabular px-2 py-2 text-end">
                        {p[k]} <span className="text-ink-4">{unitLabel(l.unit)}</span>
                      </td>
                    ))}
                    <td data-label={t("receipts.state")} className="px-4 py-2">
                      <StatusText tone={p.state === "complete" ? "ok" : p.state === "partial" ? "warn" : p.state === "over" ? "info" : "neutral"}>{lt(`receipt.${p.state}`)}</StatusText>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title={t("receipts.title")}>
        {loading ? (
          <div className="m-4 h-16 rounded-control skeleton" />
        ) : receipts.length === 0 ? (
          <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("receipts.none")}</p>
        ) : (
          <ul className="m-0 list-none divide-y divide-line-soft p-0">
            {receipts.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-5">
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex items-center gap-2">
                    <span className="mono text-[13px] font-medium text-ink">{r.ref}</span>
                    <StatusText tone={r.status === "posted" ? "ok" : "neutral"}>{lt(`receipt.${r.status}`)}</StatusText>
                  </span>
                  <span className="text-[12.5px] text-ink-4">
                    <DateText value={r.received_on} /> · {r.warehouse_name} · {t("receipts.lineCount", { count: r.lines.length })}
                    {r.reversal_reason ? ` · ${r.reversal_reason}` : ""}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  {r.lines
                    .filter((l) => l.lot_id)
                    .map((l) => (
                      <Link key={l.id} href={`/stock/lots/${l.lot_id}`} className="mono rounded-chip border border-hairline bg-subtle px-1.5 py-0.5 text-[11.5px] text-ink-2 hover:border-line hover:text-ink">
                        {l.lot_no}
                      </Link>
                    ))}
                  {r.status === "posted" && canReceive && (
                    <Button size="sm" variant="ghost" onClick={() => setReversing(r)}>
                      {t("receipts.reverse")}
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {reversing && <ReverseDialog receipt={reversing} onClose={() => setReversing(null)} />}
    </div>
  );
}

function ReverseDialog({ receipt, onClose }: { receipt: import("@/lib/api/stock").GoodsReceipt; onClose: () => void }) {
  const t = useT("purchasing");
  const errorText = useApiErrorText("purchasing");
  const toast = useToast();
  const reverse = useReverseGoodsReceipt(receipt.id);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("receipts.reverseTitle", { ref: receipt.ref })}
      description={t("receipts.reverseHint")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="dangerSolid"
            disabled={!reason.trim()}
            loading={reverse.isPending}
            onClick={async () => {
              setError(null);
              try {
                await reverse.mutateAsync({ reason: reason.trim(), version: receipt.version });
                toast(t("receipts.reversed", { ref: receipt.ref }), { tone: "ok" });
                onClose();
              } catch (err) {
                setError(errorText(err));
              }
            }}
          >
            {t("receipts.reverseConfirm")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4">
        <Textarea label={t("receipts.reason")} required value={reason} onChange={setReason} maxLength={500} autoFocus />
        {error && <Callout tone="block">{error}</Callout>}
      </div>
    </Dialog>
  );
}

function AdvancesTab({ po, payments, loading, hidden, canRecord, onRecord }: { po: PurchaseOrderDetail; payments: OutgoingPayment[]; loading: boolean; hidden: boolean; canRecord: boolean; onRecord: () => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const { perms } = usePermSet();
  const toast = useToast();
  const errorText = useApiErrorText("purchasing");
  const decide = useDecideSupplierPayment(po.id);
  const markPaid = useMarkSupplierPaymentPaid(po.id);
  const cancel = useCancelSupplierPayment(po.id);
  const [paying, setPaying] = useState<OutgoingPayment | null>(null);
  const [rejecting, setRejecting] = useState<OutgoingPayment | null>(null);
  if (hidden) {
    return (
      <Section title={t("advances.title")}>
        <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("guards.costsHidden")}</p>
      </Section>
    );
  }
  const total = advancesTotal(payments, po.currency);
  const tone = (s: OutgoingPayment["status"]) => (s === "paid" || s === "recorded" ? "ok" : s === "awaiting_approval" ? "warn" : s === "approved" ? "info" : s === "rejected" ? "block" : "neutral");
  return (
    <Section
      title={t("advances.title")}
      description={t("advances.summary", { paid: total, total: po.total_amount ?? "—", currency: po.currency })}
      actions={
        canRecord ? (
          <Button size="sm" variant="primary" onClick={onRecord}>
            {t("advances.add")}
          </Button>
        ) : undefined
      }
    >
      {loading ? (
        <div className="m-4 h-16 rounded-control skeleton" />
      ) : payments.length === 0 ? (
        <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("advances.none")}</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-line-soft p-0">
          {payments.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-5">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="mono text-[13px] text-ink-2">{p.ref}</span>
                  <Amount amount={p.amount} currency={p.currency} strong />
                  <StatusText tone={tone(p.status)}>{lt(`payment.${p.status}`)}</StatusText>
                </span>
                <span className="text-[12.5px] text-ink-4">
                  {p.paid_on ? <DateText value={p.paid_on} /> : <DateText value={p.created_at} mode="relative" />}
                  {p.reference ? ` · ${p.reference}` : ""}
                  {p.reason ? ` · ${p.reason}` : ""}
                  {p.approval_id && p.status === "awaiting_approval" && (
                    <>
                      {" · "}
                      <Link href={`/approvals?id=${p.approval_id}`} className="text-action hover:underline">
                        {t("advances.inApprovals")}
                      </Link>
                    </>
                  )}
                </span>
              </span>
              <span className="flex flex-wrap gap-1.5">
                {p.status === "awaiting_approval" && perms.has("approvals:decide") && (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => setRejecting(p)}>
                      {t("advances.reject")}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => decide.mutateAsync({ id: p.id, decision: "approve" }).then(() => toast(t("advances.approved"), { tone: "ok" })).catch((e) => toast(errorText(e), { tone: "block" }))}>
                      {t("advances.approve")}
                    </Button>
                  </>
                )}
                {p.status === "approved" && perms.has("finance:write") && (
                  <Button size="sm" variant="secondary" onClick={() => setPaying(p)}>
                    {t("advances.markPaid")}
                  </Button>
                )}
                {(p.status === "awaiting_approval" || p.status === "approved") && canRecord && (
                  <Button size="sm" variant="ghost" onClick={() => cancel.mutateAsync({ id: p.id, reason: t("advances.cancelReason"), version: p.version }).catch((e) => toast(errorText(e), { tone: "block" }))}>
                    {t("advances.cancel")}
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {paying && <MarkPaidDialog payment={paying} onClose={() => setPaying(null)} onSave={(paid_on, reference) => markPaid.mutateAsync({ id: paying.id, paid_on, reference, version: paying.version })} />}
      {rejecting && (
        <ArchiveDialog
          open
          mode="cancel"
          reasonRequired
          onClose={() => setRejecting(null)}
          label={rejecting.ref}
          noun={t("advances.noun")}
          onConfirm={(reason) => decide.mutateAsync({ id: rejecting.id, decision: "reject", reason })}
        />
      )}
    </Section>
  );
}

function MarkPaidDialog({ payment, onClose, onSave }: { payment: OutgoingPayment; onClose: () => void; onSave: (paidOn: string, reference: string) => Promise<unknown> }) {
  const t = useT("purchasing");
  const today = useToday();
  const errorText = useApiErrorText("purchasing");
  const [on, setOn] = useState(today);
  const [ref, setRef] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("advances.markPaidTitle", { ref: payment.ref })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!ref.trim() || !on || on > today}
            onClick={async () => {
              try {
                await onSave(on, ref.trim());
                onClose();
              } catch (err) {
                setError(errorText(err));
              }
            }}
          >
            {t("advances.markPaid")}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 px-5 py-4 sm:grid-cols-2">
        <DateInput label={t("advance.paidOn")} required value={on} onChange={(v) => setOn(v ?? today)} />
        <TextInput label={t("advance.reference")} required mono value={ref} onChange={setRef} />
        {error && (
          <p role="alert" className="col-span-full m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
