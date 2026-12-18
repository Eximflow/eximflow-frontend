"use client";

import { TermsPanel } from "./terms-panel";
import { getApiMode } from "@/lib/api/core/config";
import dynamic from "next/dynamic";

// SO-02 Sales order record — one order and every action on it. Tabs: SO-02a Overview and terms · SO-02b Lines and
// schedule · SO-02c Documents required · SO-02d Purchasing · SO-02e Shipments · SO-02f Payments · SO-02g History.
// Hosts SO-03 Attach buyer PO, SO-04 Amend, SO-05 Cancel/short-close, SO-06 Shipment, SO-07 POs, SO-08 Credit check.
import Link from "next/link";
import { notFound, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/cn";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { Banner, CommentsPanel, DateText, FieldList, FilesPanel, HistoryList, InlineField, NotStated, RecordPage, useRecordWrite } from "@/components/patterns";
import { Button, Dialog, DialogBody, EmptyState, IconPlus, Segmented, Skeleton, useToast } from "@/components/ui";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { INCOTERM_CODES, SALES_ROUTES, nextStep, salesChain, type Fulfilment, type SalesOrder, type TransportMode } from "@/lib/api/sales";
import { useEnquiry } from "@/lib/api/enquiries";
import { useQuotation } from "@/lib/api/quotations";
import {
  fulfilmentRow,
  fulfilmentSummary,
  salesOrderActions,
  salesOrdersApi,
  useArchiveSalesOrder,
  useFulfilment,
  useIssueProforma,
  useRequiredDocuments,
  useRestoreSalesOrder,
  useSalesOrder,
  useSalesOrderVersions,
  useTransitionSalesOrder,
  creditHeld,
  salesOrderKeys,
  useUpdateSalesOrder,
  taxRateText,
} from "@/lib/api/sales-orders";
import { supplierName } from "@/lib/api/sales/directory";
import { orderExportControlKey, unresolvedProblems, type UnresolvedProblem } from "@/lib/api/export-controls";
import { ExportControlPanel } from "./export-control-panel";
import { AgentField } from "./agent-field"; // #143
import { AttachPoDialog, CancelLinesDialog, PurchaseOrdersDialog } from "./order-dialogs";
import { ShippedBar } from "./orders-screen";
import { CreditDecision } from "./credit-decision";
import { CreditPanel } from "../credit-panel";
import { ReasonDialog } from "../reason-dialog";
import { Amount, ChainStrip, Qty, SalesStatus, Section, qty, salesDependentHref, useSalesAccess, useSalesT, useSalesTx, ScrollX } from "../shared";

const AmendDialog = dynamic(() => import("./amend-dialog").then((m) => m.AmendDialog));
const ShipmentDialog = dynamic(() => import("./shipment-dialog").then((m) => m.ShipmentDialog));
const PaymentsTab = dynamic(() => import("./payments-tab").then((m) => m.PaymentsTab));
const ProcurementPanel = dynamic(() => import("./procurement-panel").then((m) => m.ProcurementPanel));

type DialogKind = null | "po" | "amend" | "cancelLines" | "shipment" | "pos" | "cancel" | "confirm";

export function SalesOrderScreen({ id }: { id: string }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const router = useRouter();
  const toast = useToast();
  const errorText = useErrorText();
  const qc = useQueryClient();
  const access = useSalesAccess();
  const order = useSalesOrder(id);
  const so = order.data;
  const fulfilment = useFulfilment(so && so.status !== "draft" ? id : null);
  const quotation = useQuotation(so?.quotation_id ?? null);
  const enquiry = useEnquiry(so?.requirement_id ?? null);
  const update = useUpdateSalesOrder(id);
  const transition = useTransitionSalesOrder();
  const issue = useIssueProforma(id);
  const archive = useArchiveSalesOrder();
  const restore = useRestoreSalesOrder();
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [cancelLine, setCancelLine] = useState<string | undefined>(undefined);
  useBreadcrumb(so ? `${so.ref}${so.customer_name ? ` · ${so.customer_name}` : ""}` : null);

  const write = useRecordWrite<SalesOrder>({
    record: so,
    noun: t("nouns.order"),
    fields: [
      { key: "incoterm", label: t("fields.incoterm") },
      { key: "incoterm_place", label: t("fields.namedPlace") },
      { key: "payment_terms", label: t("fields.paymentTerms") },
      { key: "latest_ship_date", label: t("fields.latestShipDate") },
      { key: "notes", label: t("fields.notes") },
    ],
    save: (patch, ifMatch) => update.mutateAsync({ body: patch as never, version: Number(/\d+/.exec(ifMatch)?.[0] ?? so?.version ?? 0) }),
    reload: () => salesOrdersApi.get(id),
    onSaved: () => void qc.invalidateQueries({ queryKey: ["orders"] }),
  });

  if (isApiError(order.error, "not_found")) notFound();

  const actions = so ? salesOrderActions(so, { canWrite: access.canWrite, canRestore: access.canRestore, aiEnabled: access.aiDrafting.enabled }) : null;
  const step = so ? nextStep({ kind: "sales_order", so }) : null;
  const f = fulfilment.data;
  const canCancelLines = !!actions?.cancelLines.allowed && !!f?.lines.some((line) => Number(line.unallocated) > 0);
  const summary = so && f ? fulfilmentSummary(f, so) : null;
  const shipments = useMemo(() => {
    const m = new Map<string, { id: string; ref: string; status: string; ops_state: string; lines: { line_no: number; quantity: string; unit: string }[]; shipped: boolean }>();
    for (const l of f?.lines ?? [])
      for (const s of l.shipments) {
        const cur = m.get(s.shipment_id) ?? { id: s.shipment_id, ref: s.ref, status: s.status, ops_state: s.ops_state, lines: [], shipped: s.shipped };
        cur.lines.push({ line_no: l.line_no, quantity: s.quantity, unit: s.unit });
        m.set(s.shipment_id, cur);
      }
    return [...m.values()];
  }, [f]);

  const runTransition = (to: SalesOrder["status"], reason?: string) =>
    transition.mutateAsync({ id, body: { to, reason: reason ?? null }, version: so?.version }).then(() => toast(t("pipeline.moved", { ref: so?.ref ?? "", status: tx(`status.${to}`) }), { tone: "ok" }));

  // Confirming over the buyer's limit comes back as a credit hold (202 with a pending hold): keep the
  // dialog open and show the backend's live exposure for this buyer.
  const [ecProblems, setEcProblems] = useState<UnresolvedProblem[] | null>(null);
  const [ecAttention, setEcAttention] = useState(0);
  const showHold = () => {
    void qc.invalidateQueries({ queryKey: salesOrderKeys.credit(so?.customer_id ?? "") });
  };
  const clearExportControl = () => {
    setEcProblems(null);
    setEcAttention(0);
  };
  const confirmOrder = () =>
    transition
      .mutateAsync({ id, body: { to: "confirmed", reason: null }, version: so?.version })
      .then((res) => {
        if (creditHeld(res)) return showHold();
        toast(t("pipeline.moved", { ref: so?.ref ?? "", status: tx("status.confirmed") }), { tone: "ok" });
        clearExportControl();
        setDialog(null);
      })
      .catch((err) => {
        // Export control refused it (409 export_control_unresolved): show the panel with the lines the server listed.
        const unresolved = unresolvedProblems(err);
        if (!unresolved) return toast(errorText(err), { tone: "block" });
        setEcProblems(unresolved);
        setEcAttention((n) => n + 1);
        setDialog(null);
        void qc.invalidateQueries({ queryKey: orderExportControlKey(id) });
      });

  const issuePi = () =>
    issue.mutate(
      { body: null, version: so?.version },
      {
        onSuccess: (s) => toast(t("order.piIssued", { pi: s.pi_number ?? "" }), { tone: "ok", action: { label: t("common.open"), onClick: () => router.push(SALES_ROUTES.proforma(id)) } }),
        onError: (err) => toast(errorText(err), { tone: "block" }),
      },
    );

  const primary = (() => {
    if (!so || !actions || !step) return null;
    switch (step.kind) {
      case "issue_pi":
        return { label: t("actions.issueProforma"), hidden: !access.canWrite, onClick: issuePi, disabledReason: issue.isPending ? t("common.loading") : actions.issuePi.allowed ? null : actions.issuePi.reason };
      case "confirm":
        return { label: t("actions.confirmOrder"), hidden: !access.canWrite, onClick: () => {
            setDialog("confirm");
          }, disabledReason: actions.confirm.allowed ? null : actions.confirm.reason };
      case "create_purchase_orders":
        return { label: t("actions.createPurchaseOrders"), hidden: !access.canWrite || !access.canSeeCosts, onClick: () => setDialog("pos"), disabledReason: actions.createPurchaseOrders.allowed ? null : actions.createPurchaseOrders.reason };
      case "create_shipment":
        return { label: t("actions.createShipment"), hidden: !access.canWrite, onClick: () => setDialog("shipment"), disabledReason: actions.createShipment.allowed ? null : actions.createShipment.reason };
      case "close":
        return { label: t("actions.closeOrder"), hidden: !access.canWrite, onClick: () => void runTransition("closed").catch((err) => toast(errorText(err), { tone: "block" })), disabledReason: actions.close.allowed ? null : actions.close.reason };
      default:
        return null;
    }
  })();

  const subject = { type: "sales_order" as const, id };
  const draftEditable = !!so && so.status === "draft" && !!actions?.edit.allowed;
  const chain = so
    ? salesChain({
        requirement: enquiry.data ? { id: enquiry.data.id, ref: enquiry.data.ref, status: enquiry.data.status } : null,
        quotation: quotation.data ?? null,
        salesOrder: so,
        shipments: shipments.map((s) => ({ id: s.id, ref: s.ref, status: s.status })),
        current: "sales_order",
      })
    : [];

  return (
    <>
      <RecordPage
        screen="SO-02"
        noun={t("nouns.order")}
        loading={order.isLoading}
        error={order.error}
        onRetry={() => order.refetch()}
        back={{ label: t("titles.orders"), href: SALES_ROUTES.orders }}
        header={
          so && actions
            ? {
                ref: so.ref,
                title: so.lines.length ? so.lines.map((l) => l.description).slice(0, 2).join(" · ") + (so.lines.length > 2 ? ` +${so.lines.length - 2}` : "") : t("order.noLines"),
                party: so.customer_name ? { name: so.customer_name, role: t("fields.buyer") } : null,
                status: (
                  <span className="inline-flex items-center gap-2">
                    <SalesStatus status={so.status} />
                    {so.amendment_no > 0 && <span className="text-[12px] text-ink-4">{t("order.amendmentN", { n: so.amendment_no })}</span>}
                  </span>
                ),
                facts: [
                  { label: t("fields.total"), value: <Amount amount={so.total_amount} currency={so.currency} /> },
                  { label: t("fields.piNumber"), value: so.pi_number ? <Link href={SALES_ROUTES.proforma(id)} className="mono text-action hover:underline">{so.pi_number}</Link> : <NotStated /> },
                  { label: t("fields.advance"), value: so.advance_amount ? <Amount amount={so.advance_amount} currency={so.currency} /> : <NotStated /> },
                  { label: t("fields.latestShipDate"), value: so.latest_ship_date ? <DateText value={so.latest_ship_date} /> : <NotStated /> },
                  { label: t("fields.paymentMethod"), value: so.payment_method ? tx(`paymentMethod.${so.payment_method}`) : <NotStated /> },
                  { label: t("rep.label"), value: <AgentField so={so} /> }, // #143
                  ...(summary?.shippedShare !== undefined && summary?.shippedShare !== null ? [{ label: t("cols.shipped"), value: <ShippedBar share={summary.shippedShare} shipped={summary.shippedValue} balance={summary.balanceValue} className="w-36" /> }] : []),
                ],
                primary,
                secondary: [
                  { label: t("titles.proforma"), href: SALES_ROUTES.proforma(id) },
                  { label: t("actions.amend"), hidden: !access.canWrite || !actions.amend.allowed || so.status === "draft", onClick: () => setDialog("amend") },
                  { label: t("actions.attachPo"), hidden: !access.canWrite || !actions.attachPo.allowed || !!so.customer_po_number, onClick: () => setDialog("po") },
                ],
                more: [
                  ...(actions.attachPo.allowed && so.customer_po_number ? [{ id: "po", label: t("actions.attachPo"), onSelect: () => setDialog("po") }] : []),
                  ...(actions.createShipment.allowed && step?.kind !== "create_shipment" ? [{ id: "ship", label: t("actions.createShipment"), onSelect: () => setDialog("shipment") }] : []),
                  ...(actions.createPurchaseOrders.allowed && access.canSeeCosts && step?.kind !== "create_purchase_orders" ? [{ id: "pos", label: t("actions.createPurchaseOrders"), onSelect: () => setDialog("pos") }] : []),
                  ...(canCancelLines ? [{ id: "cancel-lines", label: t("order.cancelOrShortClose"), onSelect: () => setDialog("cancelLines") }] : []),
                  ...(actions.cancelOrder.allowed ? [{ id: "cancel", label: t("actions.cancelOrder"), tone: "danger" as const, onSelect: () => setDialog("cancel") }] : []),
                ],
              }
            : { ref: "", title: "" }
        }
        archive={so && actions?.archive.allowed ? { noun: t("nouns.order"), reasons: [t("archiveReasons.duplicate"), t("archiveReasons.test")], onConfirm: () => archive.mutateAsync({ id, version: so.version }), dependentHref: salesDependentHref, onDone: () => router.push(SALES_ROUTES.orders) } : undefined}
        archived={so?.archived_at ? { at: so.archived_at, canRestore: access.canRestore, onRestore: () => restore.mutateAsync(id) } : null}
        banners={
          so ? (
            <div className="flex flex-col gap-2">
              <ChainStrip links={chain} />
              <ExportControlPanel so={so} problems={ecProblems} attention={ecAttention} onClear={clearExportControl} />
              {(so.status === "closed" || so.status === "cancelled") && <Banner tone="neutral">{so.status_reason ? t("order.closedWithReason", { status: tx(`status.${so.status}`), reason: so.status_reason }) : t("order.closedBanner", { status: tx(`status.${so.status}`) })}</Banner>}
              {so.status !== "draft" && actions?.amend.allowed && <Banner tone="neutral">{t("order.amendHint")}</Banner>}
            </div>
          ) : undefined
        }
        tabs={
          so && actions
            ? [
                {
                  id: "overview",
                  label: t("tabs.overview"),
                  content: (
                    <div className="flex flex-col gap-5">
                      <Section title={t("order.terms")}>
                        <FieldList>
                          <InlineField label={t("fields.buyerPo")} value={so.customer_po_number ?? ""} display={so.customer_po_number ? <span className="mono">{so.customer_po_number}{so.customer_po_date ? <span className="ms-2 font-sans text-ink-4">· <DateText value={so.customer_po_date} /></span> : null}</span> : <NotStated />} readOnly />
                          <InlineField label={t("fields.incoterm")} value={so.incoterm ?? ""} display={so.incoterm ?? <NotStated />} readOnly={!draftEditable} field={{ type: "select", options: INCOTERM_CODES.map((c) => ({ value: c, label: c })) }} onSave={(v) => write.save({ incoterm: (v || null) as SalesOrder["incoterm"] })} />
                          <InlineField label={t("fields.namedPlace")} value={so.incoterm_place ?? ""} display={so.incoterm_place ?? <NotStated />} readOnly={!draftEditable} onSave={(v) => write.save({ incoterm_place: v || null })} />
                          <InlineField label={t("fields.paymentTerms")} value={so.payment_terms ?? ""} display={so.payment_terms ?? <NotStated />} readOnly={!draftEditable} onSave={(v) => write.save({ payment_terms: v || null })} />
                          <InlineField label={t("fields.paymentMethod")} value={so.payment_method ?? ""} display={so.payment_method ? tx(`paymentMethod.${so.payment_method}`) : <NotStated />} readOnly />
                          <InlineField label={t("fields.advance")} value={so.advance_pct ?? ""} display={so.advance_pct ? `${so.advance_pct}%` : so.advance_amount ? <Amount amount={so.advance_amount} currency={so.currency} /> : <NotStated />} readOnly />
                          <InlineField label={t("fields.latestShipDate")} value={so.latest_ship_date ?? ""} display={so.latest_ship_date ? <DateText value={so.latest_ship_date} /> : <NotStated />} readOnly={!draftEditable} field={{ type: "date" }} onSave={(v) => write.save({ latest_ship_date: v || null })} />
                          <InlineField label={t("fields.partialShipments")} value="" display={so.partial_shipment_allowed === null ? <NotStated /> : so.partial_shipment_allowed ? t("common.allowed") : t("common.notAllowed")} readOnly />
                          <InlineField label={t("fields.transhipment")} value="" display={so.transhipment_allowed === null ? <NotStated /> : so.transhipment_allowed ? t("common.allowed") : t("common.notAllowed")} readOnly />
                          <InlineField label={t("fields.notes")} value={so.notes ?? ""} display={so.notes ? <span className="whitespace-pre-line">{so.notes}</span> : <NotStated />} readOnly={!draftEditable} field={{ type: "textarea", maxLength: 2000 }} onSave={(v) => write.save({ notes: v || null })} />
                        </FieldList>
                        <p className="m-0 mt-3 text-[12px] text-ink-4">{t("order.toleranceNote")}</p>
                      </Section>
                      <Section title={t("fields.lines")}>
                        <OrderLinesTable so={so} costs={access.canSeeCosts} />
                      </Section>
                      {(so.status === "draft" || so.status === "pi_issued") && <CreditPanel partyId={so.customer_id} order={so} />}
                      {creditHeld(so) && access.canDecide && <CreditDecision key={`${so.credit_hold?.id}-${so.version}`} order={so} />}
                    </div>
                  ),
                },
                {
                  id: "lines",
                  label: t("tabs.lines"),
                  count: so.lines.length,
                  content: (
                    <Section
                      title={t("tabs.lines")}
                      actions={
                        <span className="flex flex-wrap gap-2">
                          {canCancelLines && (
                            <Button size="sm" variant="ghost" onClick={() => setDialog("cancelLines")}>
                              {t("order.cancelOrShortClose")}
                            </Button>
                          )}
                          {actions.createShipment.allowed && (
                            <Button size="sm" icon={<IconPlus size={14} />} onClick={() => setDialog("shipment")}>
                              {t("actions.createShipment")}
                            </Button>
                          )}
                        </span>
                      }
                    >
                      {so.status === "draft" ? <OrderLinesTable so={so} costs={access.canSeeCosts} /> : fulfilment.isLoading ? <Skeleton className="h-40 w-full" /> : <FulfilmentTable f={f} onCancel={(lineId) => { setCancelLine(lineId); setDialog("cancelLines"); }} canCancel={canCancelLines} />}
                    </Section>
                  ),
                },
                { id: "documents", label: t("tabs.documents"), content: <>
                  {getApiMode() === "http" && (so.payment_method === "lc_sight" || so.payment_method === "lc_usance") && (
                    <TermsPanel key={id} id={id} write={access.canWrite} />
                  )}
                  <RequiredDocuments id={id} />
                </> },
                {
                  id: "purchasing",
                  label: t("tabs.purchasing"),
                  count: so.purchase_orders.length || null,
                  hidden: !access.canSeeCosts,
                  content: (
                    <Section
                      title={t("tabs.purchasing")}
                      actions={
                        actions.createPurchaseOrders.allowed ? (
                          <Button size="sm" icon={<IconPlus size={14} />} onClick={() => setDialog("pos")}>
                            {t("actions.createPurchaseOrders")}
                          </Button>
                        ) : undefined
                      }
                    >
                      <ProcurementPanel soId={so.id} />
                      {so.purchase_orders.length ? (
                        <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
                          {so.purchase_orders.map((po) => (
                            <li key={po.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-[13px]">
                              <Link href={`/purchasing/orders/${po.id}`} className="mono font-medium text-ink hover:text-action relative max-md:after:absolute max-md:after:-inset-x-1 max-md:after:top-1/2 max-md:after:h-11 max-md:after:-translate-y-1/2 max-md:after:content-[''] pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:top-1/2 pointer-coarse:after:h-11 pointer-coarse:after:-translate-y-1/2 pointer-coarse:after:content-['']">
                                {po.ref}
                              </Link>
                              <span className="text-ink-3">{supplierName(po.supplier_id) ?? t("fields.supplier")}</span>
                              <span className="text-[12.5px] text-ink-3">{tx(`poStatus.${po.status}`)}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="m-0 text-[13px] text-ink-4">{actions.createPurchaseOrders.allowed ? t("order.noPos") : actions.createPurchaseOrders.reason}</p>
                      )}
                    </Section>
                  ),
                },
                {
                  id: "shipments",
                  label: t("tabs.shipments"),
                  count: shipments.length || null,
                  content: (
                    <Section
                      title={t("tabs.shipments")}
                      actions={
                        actions.createShipment.allowed ? (
                          <Button size="sm" icon={<IconPlus size={14} />} onClick={() => setDialog("shipment")}>
                            {t("actions.createShipment")}
                          </Button>
                        ) : undefined
                      }
                    >
                      {shipments.length ? (
                        <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
                          {shipments.map((s) => (
                            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-[13px]">
                              <Link href={`/shipments/${s.id}`} className="mono font-medium text-ink hover:text-action relative max-md:after:absolute max-md:after:-inset-x-1 max-md:after:top-1/2 max-md:after:h-11 max-md:after:-translate-y-1/2 max-md:after:content-[''] pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:top-1/2 pointer-coarse:after:h-11 pointer-coarse:after:-translate-y-1/2 pointer-coarse:after:content-['']">
                                {s.ref}
                              </Link>
                              <span className="text-ink-3">{s.lines.map((l) => `${t("costing.lineN", { n: l.line_no })}: ${l.quantity} ${l.unit}`).join(" · ")}</span>
                              <span className={cn("text-[12.5px]", s.shipped ? "text-ok-ink" : "text-ink-3")}>{s.shipped ? t("order.sailed") : s.ops_state.replace(/_/g, " ")}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="m-0 text-[13px] text-ink-4">{actions.createShipment.allowed ? t("order.noShipments") : actions.createShipment.reason}</p>
                      )}
                    </Section>
                  ),
                },
                {
                  id: "payments",
                  label: t("tabs.payments"),
                  content: (
                    <PaymentsTab so={so} />
                  ),
                },
                { id: "files", label: t("tabs.files"), content: <FilesPanel subject={subject} readOnly={!access.canWrite || !!so.archived_at} /> },
                { id: "history", label: t("tabs.history"), content: <OrderHistory so={so} /> },
              ]
            : []
        }
        rail={
          so
            ? {
                deadlines: so.latest_ship_date && ["confirmed", "partially_shipped", "pi_issued"].includes(so.status) ? [{ id: "ship", label: t("fields.latestShipDate"), at: so.latest_ship_date }] : undefined,
                related: [
                  ...(quotation.data ? [{ id: quotation.data.id, ref: quotation.data.revision > 1 ? `${quotation.data.ref} r${quotation.data.revision}` : quotation.data.ref, label: t("chain.quotation"), href: SALES_ROUTES.quotation(quotation.data.id), type: "quotation", status: <SalesStatus status={quotation.data.status} /> }] : []),
                  ...(enquiry.data ? [{ id: enquiry.data.id, ref: enquiry.data.ref, label: t("chain.requirement"), href: SALES_ROUTES.enquiry(enquiry.data.id), type: "requirement" }] : []),
                  ...(so.pi_number ? [{ id: `${id}-pi`, ref: so.pi_number, label: t("titles.proforma"), href: SALES_ROUTES.proforma(id), type: "document" }] : []),
                ],
                comments: <CommentsPanel subject={subject} compact readOnly={!access.canWrite} />,
              }
            : undefined
        }
      />
      {write.dialog}
      {so && (
        <>
          {dialog === "po" && <AttachPoDialog open onClose={() => setDialog(null)} so={so} />}
          {dialog === "amend" && <AmendDialog open onClose={() => setDialog(null)} so={so} fulfilment={f} />}
          {dialog === "cancelLines" && <CancelLinesDialog open onClose={() => { setDialog(null); setCancelLine(undefined); }} so={so} fulfilment={f} lineId={cancelLine} />}
          {dialog === "shipment" && <ShipmentDialog key={so.id} open onClose={() => setDialog(null)} so={so} fulfilment={f} loadError={fulfilment.error} retry={() => void fulfilment.refetch()} />}
          {dialog === "pos" && <PurchaseOrdersDialog open onClose={() => setDialog(null)} so={so} />}
          <ReasonDialog open={dialog === "cancel"} onClose={() => setDialog(null)} request={{ title: t("cancelOrder.title", { ref: so.ref }), confirmLabel: t("actions.cancelOrder"), tone: "danger" }} onConfirm={(reason) => runTransition("cancelled", reason)} />
          <Dialog
            open={dialog === "confirm"}
            onClose={() => setDialog(null)}
            size="md"
            title={t("order.confirmTitle", { ref: so.ref })}
            description={t("order.confirmDescription")}
            footer={
              <>
                <Button variant="ghost" onClick={() => setDialog(null)}>
                  {t("common.cancel")}
                </Button>
                <Button
                  variant="primary"
                  loading={transition.isPending}
                  onClick={() => void confirmOrder()}
                >
                  {t("actions.confirmOrder")}
                </Button>
              </>
            }
          >
            <DialogBody>
              <CreditPanel partyId={so.customer_id} order={so} held={creditHeld(so)} />
            </DialogBody>
          </Dialog>
        </>
      )}
    </>
  );
}

function TaxRate({ value }: { value: string | null | undefined }) {
  const t = useSalesT();
  const text = taxRateText(value);
  return text ? <span className="tabular-nums">{text}</span> : <span className="text-ink-4">{t("fields.taxRateNotStated")}</span>;
}

function OrderLinesTable({ so, costs }: { so: SalesOrder; costs: boolean }) {
  const t = useSalesT();
  return (
    <ScrollX label={t("fields.lines")} className="-mx-4 md:-mx-5">
      <table className="table-stack w-full min-w-[600px] border-collapse text-[13px]">
        <thead>
          <tr className="text-[12px] text-ink-4">
            <th className="w-10 px-4 py-2 text-start font-medium md:ps-5">#</th>
            <th className="px-2 py-2 text-start font-medium">{t("fields.description")}</th>
            <th className="px-2 py-2 text-end font-medium">{t("fields.quantity")}</th>
            <th className="px-2 py-2 text-end font-medium">{t("fields.unitPrice")}</th>
            {costs && <th className="px-2 py-2 text-end font-medium">{t("fields.unitCost")}</th>}
            <th className="px-2 py-2 text-end font-medium">{t("fields.taxRate")}</th>
            <th className="px-4 py-2 text-end font-medium md:pe-5">{t("fields.lineTotal")}</th>
          </tr>
        </thead>
        <tbody>
          {so.lines.map((l) => (
            <tr key={l.id} className="border-t border-line-soft">
              <td data-stack="hide" className="px-4 py-2.5 tabular-nums text-ink-4 md:ps-5">{l.line_no}</td>
              <td data-stack="title" className="px-2 py-2.5">
                {l.description}
                {l.packing && <span className="block text-[12px] text-ink-4">{l.packing}</span>}
              </td>
              <td data-label={t("fields.quantity")} className="px-2 py-2.5 text-end">
                <Qty value={l.quantity} unit={l.unit} />
              </td>
              <td data-label={t("fields.unitPrice")} className="mono px-2 py-2.5 text-end">{l.unit_price ?? "—"}</td>
              {costs && <td data-label={t("fields.unitCost")} className="mono px-2 py-2.5 text-end text-ink-3">{l.unit_cost ?? "—"}</td>}
              <td data-label={t("fields.taxRate")} className="px-2 py-2.5 text-end">
                <TaxRate value={l.tax_rate_pct} />
              </td>
              <td data-label={t("fields.lineTotal")} className="px-4 py-2.5 text-end md:pe-5">
                <Amount amount={l.line_total} currency={so.currency} size="sm" />
              </td>
            </tr>
          ))}
          <tr className="border-t border-line">
            <td data-stack="hide" colSpan={costs ? 6 : 5} className="px-4 py-2.5 text-end font-medium md:ps-5">
              {t("quotation.totalTerm", { incoterm: so.incoterm ?? "" })}
            </td>
            <td data-label={t("quotation.totalTerm", { incoterm: so.incoterm ?? "" })} className="px-4 py-2.5 text-end font-semibold md:pe-5">
              <Amount amount={so.total_amount} currency={so.currency} size="sm" />
            </td>
          </tr>
        </tbody>
      </table>
    </ScrollX>
  );
}

function FulfilmentTable({ f, onCancel, canCancel }: { f: Fulfilment | undefined; onCancel: (lineId: string) => void; canCancel: boolean }) {
  const t = useSalesT();
  if (!f) return <p className="m-0 text-[13px] text-ink-4">{t("common.loading")}</p>;
  return (
    <ScrollX label={t("fields.lines")} className="-mx-4 md:-mx-5">
      <table className="table-stack w-full min-w-[820px] border-collapse text-[13px]" data-testid="fulfilment">
        <thead>
          <tr className="text-[12px] text-ink-4">
            <th className="w-10 px-4 py-2 text-start font-medium md:ps-5">#</th>
            <th className="px-2 py-2 text-start font-medium">{t("fields.description")}</th>
            <th className="px-2 py-2 text-end font-medium">{t("fields.ordered")}</th>
            <th className="px-2 py-2 text-end font-medium">{t("fields.cancelled")}</th>
            <th className="px-2 py-2 text-end font-medium">{t("fields.allocated")}</th>
            <th className="px-2 py-2 text-end font-medium">{t("fields.shipped")}</th>
            <th className="px-2 py-2 text-end font-medium">{t("fields.openBalance")}</th>
            <th className="w-40 px-2 py-2 text-start font-medium">{t("cols.progress")}</th>
            <th className="px-4 py-2 md:pe-5" />
          </tr>
        </thead>
        <tbody>
          {f.lines.map((l) => {
            const r = fulfilmentRow(l);
            return (
              <tr key={l.line_id} className="border-t border-line-soft align-top">
                <td data-stack="hide" className="px-4 py-2.5 tabular-nums text-ink-4 md:ps-5">{l.line_no}</td>
                <td data-stack="title" className="px-2 py-2.5">
                  {l.description}
                  {l.shipments.length > 0 && <span className="block text-[12px] text-ink-4">{l.shipments.map((s) => `${s.ref} · ${qty(s.quantity)} ${s.unit}`).join(" · ")}</span>}
                  {l.cancellations.map((c) => (
                    <span key={c.id} className="block text-[12px] text-warn-ink">
                      {t(c.kind === "short_close" ? "order.shortClosedLine" : "order.cancelledLine", { qty: c.quantity, unit: c.unit, reason: c.reason })}
                    </span>
                  ))}
                  {l.unconverted_units.length > 0 && <span className="block text-[12px] text-warn-ink">{t("order.unconverted", { units: l.unconverted_units.join(", ") })}</span>}
                </td>
                <td data-label={t("fields.ordered")} className="mono px-2 py-2.5 text-end">{qty(r.ordered.toString())}</td>
                <td data-label={t("fields.cancelled")} className="mono px-2 py-2.5 text-end text-ink-3">{qty(r.cancelled.toString())}</td>
                <td data-label={t("fields.allocated")} className="mono px-2 py-2.5 text-end">{qty(r.allocated.toString())}</td>
                <td data-label={t("fields.shipped")} className="mono px-2 py-2.5 text-end">{qty(r.shipped.toString())}</td>
                <td data-label={t("fields.openBalance")} className="px-2 py-2.5 text-end font-medium">
                  <Qty value={r.balance.toString()} unit={l.unit} />
                </td>
                <td data-label={t("cols.progress")} className="px-2 py-2.5">
                  <ShippedBar share={r.shippedShare} className="max-md:w-40" />
                </td>
                <td data-stack={canCancel && Number(l.unallocated) > 0 ? undefined : "hide"} className="px-4 py-2.5 text-end md:pe-5">
                  {canCancel && Number(l.unallocated) > 0 && (
                    <button type="button" className="whitespace-nowrap text-[12.5px] text-action hover:underline max-md:min-h-11" onClick={() => onCancel(l.line_id)}>
                      {t("actions.cancelLine")}
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="m-0 mt-3 px-4 text-[12px] text-ink-4 md:px-5">{t("order.purchasedNote", { lines: f.lines.filter((l) => Number(l.purchased) > 0).length })}</p>
    </ScrollX>
  );
}

function RequiredDocuments({ id }: { id: string }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const [mode, setMode] = useState<TransportMode>("sea");
  const docs = useRequiredDocuments(id, mode);
  return (
    <Section
      title={t("tabs.documents")}
      description={docs.data ? t("order.packsUsed", { packs: docs.data.packs.map((p) => `${p.code} v${p.version_no}`).join(", ") || "—" }) : undefined}
      actions={<Segmented size="sm" label={t("order.mode")} value={mode} onChange={setMode} items={(["sea", "air", "road"] as const).map((m) => ({ key: m, label: tx(`order.modes.${m}`) }))} />}
    >
      {docs.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : !docs.data?.documents.length ? (
        <EmptyState compact drawing="doc" title={t("order.noDocuments")} />
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
          {docs.data.documents.map((d) => (
            <li key={d.document_type_code} className="flex flex-col gap-1 py-2.5 text-[13px] sm:flex-row sm:items-start sm:justify-between sm:gap-4">
              <span className="flex min-w-0 flex-col">
                <span className="font-medium">
                  {d.name}
                  {d.level === "conditional" && <span className="ms-2 text-[12px] font-normal text-ink-4">{t("order.conditional")}</span>}
                </span>
                <span className="text-[12px] text-ink-4">{d.reasons.map((r) => `${r.rule_name} (${r.pack_code})`).join(" · ")}</span>
              </span>
              <span className="flex shrink-0 flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink-3">
                <span>{tx(`order.providers.${d.provider}`)}</span>
                <span>{t("order.neededBy", { stage: tx(`order.stages.${d.needed_by_stage}`) })}</span>
                {d.lead_time_days !== null && <span>{t("order.leadTime", { days: d.lead_time_days })}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function OrderHistory({ so }: { so: SalesOrder }) {
  const t = useSalesT();
  const versions = useSalesOrderVersions(so.id);
  const list = [...(versions.data?.versions ?? [])].sort((a, b) => b.version_no - a.version_no);
  return (
    <div className="flex flex-col gap-5">
      {list.length > 0 && (
        <Section title={t("order.amendments")}>
          <ol className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
            {list.map((v) => (
              <li key={v.version_no} className="flex flex-col gap-1 py-2.5 text-[13px]">
                <span className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">{v.version_no === 0 ? t("order.original") : t("order.amendmentN", { n: v.version_no })}</span>
                  <DateText value={v.created_at} />
                </span>
                {v.reason && <span className="text-ink-3">{v.reason}</span>}
                {Object.keys(v.changes ?? {}).length > 0 && (
                  <span className="text-[12px] text-ink-4">
                    {Object.entries(v.changes as Record<string, { from?: unknown; to?: unknown }>)
                      .map(([k, c]) => (c && typeof c === "object" && "to" in c ? `${k}: ${String(c.from ?? "—")} → ${String(c.to ?? "—")}` : k))
                      .join(" · ")}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </Section>
      )}
      <HistoryList subject={{ type: "sales_order", id: so.id }} />
    </div>
  );
}
