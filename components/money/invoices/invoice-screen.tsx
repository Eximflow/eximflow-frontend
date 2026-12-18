"use client";

// INV-02 Invoice record — what was billed, what changed (notes), what was received, what is left.
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { DateText, FieldList, FilesPanel, HistoryList, InlineField, RecordPage, useRecordWrite } from "@/components/patterns";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { useShortcut } from "@/components/shell/shortcuts";
import { subjectHref } from "@/components/shell/subject-links";
import { Banner, Button, Callout, ConfirmDialog, DateInput, RefChip, useToast } from "@/components/ui";
import { callOp } from "@/lib/api/core/ops";
import {
  balanceOf,
  draftProblem,
  invoiceActions,
  finalizeProblems,
  invoiceKeys,
  invoiceTone,
  invoicesApi,
  useCancelInvoice,
  useDraftReminder,
  useFinalizeInvoice,
  useInvoice,
  useInvoiceNotes,
  type FinalizeProblem,
  type InvoiceDetail,
  type InvoiceNote,
} from "@/lib/api/invoices";
import { useAiFeature } from "@/lib/api/me";
import { dueTone, useSalesOrdersToInvoice, useShipmentRefs } from "@/lib/api/payments";
import * as D from "@/lib/api/payments/decimal";
import { useReceipt, type PaymentDetail } from "@/lib/api/receipts";
import { cn } from "@/lib/cn";
import { useErrorText } from "@/lib/i18n/errors";
import { formatDate } from "@/lib/format";
import { AllocateDialog } from "../receipts/allocate-dialog";
import { RecordReceiptDrawer } from "../receipts/record-receipt";
import { moneyLabel, Amount, StatusPill, useHomePack, useMoneyAccess, useMoneyT, useRuleText, useSetParams, useUrlFlag, useWorkspaceDay } from "../shared";
import { earliestAllocation, RealisedFxSummary } from "../realised-fx/line-summary"; // #169
import { CancelNoteDialog, NoteDialog } from "./note-dialog";
import { FinalizeProblems } from "./finalize-problems";
import { TaxTreatmentField } from "./tax-treatment-field";
import { NextStepsPanel } from "@/components/ai-ops/next-steps";
// BM-180 government files (#162)
import { GovFilesPanel } from "@/components/gov-files";

export function InvoiceScreen({ id }: { id: string }) {
  const t = useMoneyT();
  const q = useInvoice(id);
  const inv = q.data;
  const notes = useInvoiceNotes(id);
  const { canWrite } = useMoneyAccess();
  const { today } = useWorkspaceDay();
  const pack = useHomePack();
  const orders = useSalesOrdersToInvoice();
  const shipments = useShipmentRefs();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const ruleText = useRuleText();
  const finalize = useFinalizeInvoice();
  const cancel = useCancelInvoice();
  const remind = useDraftReminder();
  const collections = useAiFeature("collections");
  const [paying] = useUrlFlag("pay");
  const setParams = useSetParams();
  const [noteKind, setNoteKind] = useState<"credit" | "debit" | null>(null);
  const [editingNote, setEditingNote] = useState<InvoiceNote | null>(null);
  const [cancellingNote, setCancellingNote] = useState<InvoiceNote | null>(null);
  const [finalizing, setFinalizing] = useState(false);
  const [taxProblems, setTaxProblems] = useState<FinalizeProblem[] | null>(null);
  const [eInvoiceOpen, setEInvoiceOpen] = useState(false);
  const [issueDate, setIssueDate] = useState<string | null>(null);
  const [matchPaymentId, setMatchPaymentId] = useState<string | null>(null);
  const matchPayment = useReceipt(matchPaymentId);

  useBreadcrumb(inv ? `${inv.ref ?? t("invoice.draft")} · ${inv.customer_name ?? ""}` : null);

  const write = useRecordWrite<InvoiceDetail>({
    record: inv,
    noun: t("invoice.noun"),
    fields: [
      { key: "issue_date", label: t("invoice.issueDate") },
      { key: "due_date", label: t("invoice.dueDate") },
      { key: "payment_terms_days", label: t("invoice.termsLabel") },
      { key: "buyer_reference", label: t("invoice.buyerReference") },
      { key: "total_amount", label: t("invoice.total") },
    ],
    save: (patch, ifMatch) => {
      const body = {
        ...(patch.issue_date !== undefined ? { issue_date: patch.issue_date } : {}),
        ...(patch.due_date !== undefined ? { due_date: patch.due_date } : {}),
        ...(patch.payment_terms_days !== undefined ? { payment_terms_days: patch.payment_terms_days } : {}),
        ...(patch.buyer_reference !== undefined ? { buyer_reference: patch.buyer_reference } : {}),
        ...(patch.total_amount !== undefined ? { amount: patch.total_amount } : {}),
      };
      const p = inv ? draftProblem(inv, body) : null;
      if (p) return Promise.reject(new Error(ruleText(p) ?? ""));
      return callOp("update_invoice", { path: { invoice_id: id }, body, ifMatch }) as Promise<InvoiceDetail>;
    },
    reload: () => invoicesApi.get(id),
    onSaved: (r) => {
      qc.setQueryData(invoiceKeys.detail(id), r);
      void qc.invalidateQueries({ queryKey: ["invoices"] });
      void qc.invalidateQueries({ queryKey: ["payments"] });
    },
  });

  const liveNotes = (notes.data?.items ?? []).filter((n) => n.status !== "cancelled");
  const actions = useMemo(() => (inv ? invoiceActions(inv, { allocations: inv.allocations.length, notes: liveNotes.length, remittances: 0 }) : null), [inv, liveNotes.length]);
  const why = (a: keyof NonNullable<typeof actions>) => (actions && !actions[a].allowed ? ruleText(actions[a].reason) : null);
  const pendingReminder = inv?.reminders.some((r) => r.approval_status === "pending");

  useShortcut(inv && canWrite && actions?.record_payment.allowed ? { id: "invoice-record-payment", keys: "p", group: "records", label: t("invoice.recordPayment"), run: () => setParams({ pay: "1" }) } : null);

  async function doFinalize() {
    if (!inv) return;
    try {
      await finalize.mutateAsync({ id, version: inv.version, body: issueDate ? { issue_date: issueDate } : null });
      toast(t("invoice.finalized"), { tone: "ok" });
      setTaxProblems(null);
      setFinalizing(false);
    } catch (e) {
      const found = finalizeProblems(e);
      if (found) {
        setTaxProblems(found);
        setFinalizing(false);
        return;
      }
      toast(errorText(e), { tone: "block" });
    }
  }

  async function doRemind() {
    if (!inv) return;
    try {
      const out = await remind.mutateAsync({ invoiceId: id });
      toast(t("invoice.reminderDrafted", { tone: out.reminder.tone_label }), { tone: "ok", description: t("reminder.approvalNote") });
    } catch (e) {
      toast(errorText(e), { tone: "block" });
    }
  }

  const status = inv ? <StatusPill tone={invoiceTone(inv)}>{t(`status.${inv.status}`)}</StatusPill> : null;
  const balance = inv ? balanceOf(inv) : null;
  const visible = inv?.amounts_visible ?? true;
  const printKind = inv?.kind === "proforma" ? "proforma-invoice" : "commercial-invoice";

  return (
    <>
      <RecordPage
        screen="INV-02"
        noun={t("invoice.noun")}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        back={{ label: t("invoice.title"), href: "/payments/invoices" }}
        banners={
          taxProblems && inv?.status === "draft" ? (
            <div className="px-4 py-2 md:px-6">
              <FinalizeProblems problems={taxProblems} customerId={inv.customer_id} onAddEInvoice={() => setEInvoiceOpen(true)} onPickTreatment={() => document.getElementById("tax-treatment")?.focus()} />
            </div>
          ) : inv?.status === "draft" ? (
            <Banner tone="info">{t("invoice.draftBanner")}</Banner>
          ) : inv?.status === "cancelled" ? (
            <Banner tone="warn">{t("invoice.cancelledBanner", { reason: inv.cancel_reason ?? t("common.notStated") })}</Banner>
          ) : pendingReminder ? (
            <Banner tone="info" action={<Link href="/approvals" className="hit-y text-[13px] font-medium text-ink underline underline-offset-2 hover:text-action">{t("invoice.openApprovals")}</Link>}>
              {t("invoice.reminderWaiting")}
            </Banner>
          ) : null
        }
        header={{
          ref: inv?.ref ?? t("invoice.draft"),
          title: inv ? t(`invoice.kind.${inv.kind}`) : "",
          party: inv ? { name: inv.customer_name ?? "", role: t("invoice.customerRole"), href: subjectHref("party", inv.customer_id) ?? undefined } : null,
          status,
          printHref: inv && inv.status !== "draft" ? `/print/${printKind}/${id}?source=invoice` : undefined,
          facts: inv
            ? [
                { label: t("invoice.adjustedTotal"), value: <Amount amount={inv.adjusted_total ?? inv.total_amount} currency={inv.currency} visible={visible} /> },
                { label: t("invoice.settled"), value: <Amount amount={inv.settled_amount} currency={inv.currency} visible={visible} /> },
                { label: t("invoice.outstanding"), value: <Amount amount={inv.outstanding_amount} currency={inv.currency} visible={visible} className="font-semibold" /> },
                {
                  label: t("invoice.dueDate"),
                  value: (
                    <span className={cn("tabular-nums", (inv.status === "open" || inv.status === "partially_paid") && dueTone(inv.due_date, today) === "block" && "text-block-ink", dueTone(inv.due_date, today) === "warn" && "text-warn-ink")}>
                      {formatDate(inv.due_date, { day: "numeric", month: "short", year: "numeric" })}
                      {inv.days_overdue > 0 && (inv.status === "open" || inv.status === "partially_paid") && <span className="block text-[12px] font-medium">{t("reminder.daysLate", { count: inv.days_overdue })}</span>}
                    </span>
                  ),
                },
              ]
            : [],
          primary:
            inv && canWrite
              ? inv.status === "draft"
                ? { label: t("invoice.finalize"), onClick: () => setFinalizing(true), shortcut: "F" }
                : actions?.record_payment.allowed
                  ? { label: t("invoice.recordPayment"), onClick: () => setParams({ pay: "1" }), shortcut: "P" }
                  : null
              : null,
          secondary: inv
            ? [
                { label: t("invoice.creditNote"), onClick: () => setNoteKind("credit"), hidden: !canWrite || inv.status === "draft" || inv.status === "cancelled", disabledReason: why("credit_note") },
                { label: t("invoice.debitNote"), onClick: () => setNoteKind("debit"), hidden: !canWrite || inv.status === "draft" || inv.status === "cancelled", disabledReason: why("debit_note") },
                {
                  label: pendingReminder ? t("invoice.waitingApproval") : t("invoice.draftReminder"),
                  onClick: doRemind,
                  hidden: !canWrite || !actions?.draft_reminder.allowed,
                  disabledReason: pendingReminder ? t("invoice.reminderAlreadyWaiting") : null,
                },
              ]
            : [],
        }}
        archive={
          inv && canWrite && inv.status !== "cancelled"
            ? {
                mode: "cancel",
                noun: t("invoice.noun"),
                reasonRequired: true,
                reasons: [t("invoice.cancelReasons.duplicate"), t("invoice.cancelReasons.wrongCustomer"), t("invoice.cancelReasons.orderCancelled")],
                onConfirm: async (reason) => {
                  const block = why("cancel");
                  if (block) throw new Error(block);
                  await cancel.mutateAsync({ id, version: inv.version, reason });
                },
              }
            : undefined
        }
        tabs={
          inv
            ? [
                { id: "overview", label: t("invoice.tabs.overview"), content: <Overview inv={inv} write={write} canWrite={canWrite} eInvoiceOpen={eInvoiceOpen} setEInvoiceOpen={setEInvoiceOpen} /> },
                { id: "payments", label: t("invoice.tabs.payments"), count: inv.allocations.length, content: <PaymentsTab inv={inv} /> },
                {
                  id: "notes",
                  label: t("invoice.tabs.notes"),
                  count: liveNotes.length,
                  content: <NotesTab inv={inv} notes={notes.data?.items ?? []} loading={notes.isLoading} canWrite={canWrite} onNew={setNoteKind} onEdit={setEditingNote} onCancel={setCancellingNote} />,
                },
                { id: "reminders", label: t("invoice.tabs.reminders"), count: inv.reminders.length, content: <RemindersTab inv={inv} canDraft={canWrite && !!actions?.draft_reminder.allowed && !pendingReminder} onDraft={doRemind} busy={remind.isPending} aiOn={collections.enabled} /> },
                { id: "files", label: t("invoice.tabs.files"), content: <FilesPanel subject={{ type: "invoice", id }} readOnly={!canWrite || inv.status === "cancelled"} /> },
                { id: "history", label: t("invoice.tabs.history"), content: <HistoryList subject={{ type: "invoice", id }} /> },
              ]
            : []
        }
        rail={
          inv
            ? {
                deadlines: inv.status === "open" || inv.status === "partially_paid" ? [{ id: "due", label: t("invoice.paymentDue"), at: inv.due_date }] : [],
                related: [
                  ...(inv.sales_order_id ? [{ id: inv.sales_order_id, ref: orders.data?.find((o) => o.id === inv.sales_order_id)?.ref ?? t("invoice.salesOrderShort"), label: t("invoice.salesOrder"), href: subjectHref("sales_order", inv.sales_order_id) ?? undefined, type: "sales_order" }] : []),
                  ...(inv.shipment_id ? [{ id: inv.shipment_id, ref: shipments.data?.find((x) => x.id === inv.shipment_id)?.ref ?? t("invoice.shipmentShort"), label: t("invoice.shipment"), href: `/shipments/${inv.shipment_id}`, type: "shipment" }] : []),
                ],
                extra: (
                  <>
                    <NextStepsPanel subjectType="invoice" subjectId={inv.id} className="border-b border-line-soft px-4 py-4" />
                    {/* BM-180 government files (#162) */}
                    <GovFilesPanel recordType="invoice" records={[{ id: inv.id }]} canWrite={canWrite} />
                    <section className="flex flex-col gap-1.5 border-b border-line-soft px-4 py-4">
                      <h2 className="m-0 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("invoice.pattern")}</h2>
                      <p className="m-0 text-[13px] text-ink-2">{inv.payment_pattern.sample_size > 0 ? inv.payment_pattern.label : t("invoice.patternUnknown")}</p>
                      {inv.expected_payment_date && <p className="m-0 text-[12px] text-ink-4">{t("invoice.expectedOn", { date: formatDate(inv.expected_payment_date) })}</p>}
                    </section>
                    {pack.realises && inv.status !== "draft" && inv.kind === "commercial" && (
                      <section className="flex flex-col gap-1.5 px-4 py-4">
                        <h2 className="m-0 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{pack.pack?.realisation?.name}</h2>
                        <Link href={`/payments/realisation?invoice=${inv.id}`} className="hit-y text-[13px] font-medium text-action hover:underline">
                          {t("invoice.openRealisation")}
                        </Link>
                      </section>
                    )}
                  </>
                ),
              }
            : undefined
        }
      />
      {write.dialog}
      {inv && (
        <>
          <NoteDialog invoice={inv} kind={noteKind ?? "credit"} open={!!noteKind} onClose={() => setNoteKind(null)} />
          {editingNote && <NoteDialog invoice={inv} kind={editingNote.kind} note={editingNote} open onClose={() => setEditingNote(null)} />}
          {cancellingNote && <CancelNoteDialog invoice={inv} note={cancellingNote} open onClose={() => setCancellingNote(null)} />}
          <RecordReceiptDrawer
            open={!!paying && canWrite && !!actions?.record_payment.allowed}
            onClose={() => setParams({ pay: null })}
            defaults={{ payer_party_id: inv.customer_id, currency: inv.currency, amount: inv.outstanding_amount ?? "" }}
            onRecorded={(p: PaymentDetail) => (D.isPositive(p.unallocated_amount) ? setMatchPaymentId(p.id) : undefined)}
          />
          {matchPayment.data && <AllocateDialog payment={matchPayment.data} open={!!matchPaymentId} onClose={() => setMatchPaymentId(null)} />}
          <ConfirmDialog
            open={finalizing}
            onClose={() => setFinalizing(false)}
            onConfirm={doFinalize}
            busy={finalize.isPending}
            title={t("invoice.finalizeTitle")}
            confirmLabel={t("invoice.finalizeConfirm")}
          >
            <p className="m-0">{t("invoice.finalizeBody")}</p>
            <DateInput label={t("invoice.issueDate")} value={issueDate ?? inv.issue_date} onChange={setIssueDate} />
            {balance && <p className="m-0 text-[12.5px] text-ink-4">{t("invoice.finalizeAmount", { amount: moneyLabel(inv.total_amount, inv.currency) })}</p>}
          </ConfirmDialog>
        </>
      )}
    </>
  );
}

function Overview({ inv, write, canWrite, eInvoiceOpen, setEInvoiceOpen }: { inv: InvoiceDetail; write: ReturnType<typeof useRecordWrite<InvoiceDetail>>; canWrite: boolean; eInvoiceOpen: boolean; setEInvoiceOpen: (v: boolean) => void }) {
  const t = useMoneyT();
  const draft = inv.status === "draft";
  const ro = !canWrite || !draft;
  const b = balanceOf(inv);
  const visible = inv.amounts_visible;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-2">
      <section aria-labelledby="inv-balance" className="rounded-card border border-line-soft bg-panel p-4">
        <h3 id="inv-balance" className="eyebrow m-0 mb-3">
          {t("invoice.balance")}
        </h3>
        {b && visible ? (
          <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-[13.5px]">
            <dt className="text-ink-3">{t("invoice.total")}</dt>
            <dd className="m-0 text-end">
              <Amount amount={b.total} currency={inv.currency} />
            </dd>
            {!D.isZero(b.debited) && (
              <>
                <dt className="text-ink-3">{t("invoice.plusDebit")}</dt>
                <dd className="m-0 text-end">
                  <Amount amount={b.debited} currency={inv.currency} signed />
                </dd>
              </>
            )}
            {!D.isZero(b.credited) && (
              <>
                <dt className="text-ink-3">{t("invoice.lessCredit")}</dt>
                <dd className="m-0 text-end">
                  <Amount amount={D.neg(b.credited)} currency={inv.currency} signed />
                </dd>
              </>
            )}
            <dt className="border-t border-line-soft pt-2 font-medium">{t("invoice.adjustedTotal")}</dt>
            <dd className="m-0 border-t border-line-soft pt-2 text-end font-medium">
              <Amount amount={inv.adjusted_total ?? b.total} currency={inv.currency} />
            </dd>
            <dt className="text-ink-3">{t("invoice.lessReceived")}</dt>
            <dd className="m-0 text-end">
              <Amount amount={D.neg(b.settled)} currency={inv.currency} signed />
            </dd>
            <dt className="border-t border-line pt-2 text-[14.5px] font-semibold">{t("invoice.outstanding")}</dt>
            <dd className="m-0 border-t border-line pt-2 text-end text-[14.5px] font-semibold">
              <Amount amount={inv.outstanding_amount} currency={inv.currency} />
            </dd>
          </dl>
        ) : (
          <Amount amount={null} currency={inv.currency} visible={visible} />
        )}
        {!draft && inv.status !== "cancelled" && <p className="m-0 mt-3 text-[12px] text-ink-4">{t("invoice.lockedNote")}</p>}
        {/* --- #169 realised fx */}
        {!draft && inv.status !== "cancelled" && (
          <div className="mt-3">
            <RealisedFxSummary by="invoice" id={inv.id} currency={inv.currency} customerId={inv.customer_id} from={earliestAllocation(inv)} />
          </div>
        )}
        {/* --- end #169 */}
      </section>
      <section aria-labelledby="inv-facts" className="rounded-card border border-line-soft bg-panel p-4">
        <h3 id="inv-facts" className="eyebrow m-0 mb-2">
          {t("invoice.details")}
        </h3>
        <FieldList>
          <InlineField
            label={t("invoice.total")}
            value={inv.total_amount ?? ""}
            display={<Amount amount={inv.total_amount} currency={inv.currency} visible={visible} />}
            field={{ type: "decimal", scale: 3, required: true }}
            readOnly={ro}
            hidden={!visible}
            onSave={(v) => write.save({ total_amount: v })}
          />
          <InlineField label={t("invoice.issueDate")} value={inv.issue_date} display={<DateText value={inv.issue_date} />} field={{ type: "date", required: true }} readOnly={ro} onSave={(v) => write.save({ issue_date: v })} />
          <InlineField label={t("invoice.dueDate")} value={inv.due_date} display={<DateText value={inv.due_date} />} field={{ type: "date", required: true }} readOnly={ro} onSave={(v) => write.save({ due_date: v })} />
          <InlineField
            label={t("invoice.termsLabel")}
            value={inv.payment_terms_days === null ? "" : String(inv.payment_terms_days)}
            display={inv.payment_terms_days === null ? t("common.notStated") : t("invoice.terms", { days: inv.payment_terms_days })}
            field={{ type: "number", min: "0", max: "365" }}
            readOnly={ro}
            onSave={(v) => write.save({ payment_terms_days: v === "" ? null : Number(v) })}
          />
          <InlineField label={t("invoice.buyerReference")} value={inv.buyer_reference ?? ""} display={inv.buyer_reference ?? t("common.notStated")} readOnly={ro} onSave={(v) => write.save({ buyer_reference: v || null })} />
          <InlineField label={t("invoice.kindLabel")} value={inv.kind} display={t(`invoice.kind.${inv.kind}`)} readOnly />
          {inv.pi_number && <InlineField label={t("invoice.piNumber")} value={inv.pi_number} display={<span className="mono">{inv.pi_number}</span>} readOnly />}
          {inv.finalized_at && <InlineField label={t("invoice.finalizedAt")} value={inv.finalized_at} display={<DateText value={inv.finalized_at} />} readOnly />}
        </FieldList>
      </section>
      {inv.status !== "cancelled" && (
        <div className="lg:col-span-2">
          <TaxTreatmentField invoice={inv} canWrite={canWrite} eInvoiceOpen={eInvoiceOpen} onEditEInvoice={() => setEInvoiceOpen(true)} onEInvoiceClose={() => setEInvoiceOpen(false)} />
        </div>
      )}
    </div>
  );
}

function PaymentsTab({ inv }: { inv: InvoiceDetail }) {
  const t = useMoneyT();
  const reversed = inv.reversed_allocations ?? [];
  if (!inv.allocations.length && !reversed.length) return <p className="m-0 py-8 text-center text-[13px] text-ink-4">{t("invoice.noPayments")}</p>;
  return (
    <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft bg-panel p-0">
      {inv.allocations.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <span className="flex min-w-0 flex-col gap-0.5">
            <Link href={`/payments/receipts?id=${a.payment_id}`} className="text-[13.5px] font-medium text-ink hover:text-action">
              {t("invoice.receivedOn", { date: formatDate(a.created_at) })}
            </Link>
            <span className="text-[12px] text-ink-4">
              {a.method === "auto" ? t("receipt.matchedForYou") : t("invoice.matchedByPerson")}
              {a.fx_rate && ` · ${t("receipt.atRate", { rate: a.fx_rate })}`}
              {!D.isZero(a.bank_charges) && (
                <>
                  {" · "}
                  {t("receipt.chargesShort")} <Amount amount={a.bank_charges} currency={a.invoice_currency ?? inv.currency} className="text-[12px]" />
                </>
              )}
            </span>
          </span>
          <span className="flex flex-col items-end">
            <Amount amount={a.invoice_amount} currency={a.invoice_currency ?? inv.currency} visible={inv.amounts_visible} className="font-medium" />
            {a.currency !== (a.invoice_currency ?? inv.currency) && <Amount amount={a.amount} currency={a.currency} className="text-[12px] text-ink-4" />}
          </span>
        </li>
      ))}
      {reversed.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-ink-4">
          <span className="flex flex-col gap-0.5">
            <span className="text-[13px] line-through">{t("invoice.receivedOn", { date: formatDate(a.created_at) })}</span>
            <span className="text-[12px]">{t("receipt.undone", { reason: a.reversal_reason ?? t("common.notStated") })}</span>
          </span>
          <span className="line-through">
            <Amount amount={a.invoice_amount} currency={a.invoice_currency ?? inv.currency} className="text-ink-4" />
          </span>
        </li>
      ))}
    </ul>
  );
}

function NotesTab({
  inv,
  notes,
  loading,
  canWrite,
  onNew,
  onEdit,
  onCancel,
}: {
  inv: InvoiceDetail;
  notes: InvoiceNote[];
  loading: boolean;
  canWrite: boolean;
  onNew: (k: "credit" | "debit") => void;
  onEdit: (n: InvoiceNote) => void;
  onCancel: (n: InvoiceNote) => void;
}) {
  const t = useMoneyT();
  const allowed = inv.status !== "draft" && inv.status !== "cancelled";
  return (
    <div className="flex flex-col gap-3">
      {canWrite && allowed && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => onNew("credit")}>
            {t("invoice.creditNote")}
          </Button>
          <Button variant="secondary" onClick={() => onNew("debit")}>
            {t("invoice.debitNote")}
          </Button>
        </div>
      )}
      {inv.status === "draft" && <Callout tone="info">{t("rules.invoice_is_draft")}</Callout>}
      {loading ? null : notes.length === 0 ? (
        <p className="m-0 py-8 text-center text-[13px] text-ink-4">{t("invoice.noNotes")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft bg-panel p-0">
          {notes.map((n) => {
            const off = n.status === "cancelled";
            return (
              <li key={n.id} className={cn("flex flex-wrap items-center justify-between gap-3 px-4 py-3", off && "text-ink-4")}>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex items-center gap-2">
                    <RefChip value={n.ref} />
                    <span className="text-[13px] font-medium">{n.kind_label}</span>
                    {off && <StatusPill tone="muted">{n.status_label}</StatusPill>}
                  </span>
                  <span className={cn("text-[12.5px] text-ink-3", off && "line-through")}>{n.reason}</span>
                  <span className="text-[12px] text-ink-4">
                    {formatDate(n.note_date)}
                    {off && n.cancel_reason && ` · ${t("invoice.noteCancelledBecause", { reason: n.cancel_reason })}`}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span className={cn(off && "line-through")}>
                    <Amount amount={n.kind === "credit" ? D.neg(n.amount) : n.amount} currency={n.currency} signed className="font-medium" />
                  </span>
                  {canWrite && !off && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => onEdit(n)}>
                        {t("common.edit")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => onCancel(n)}>
                        {t("note.cancel")}
                      </Button>
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function RemindersTab({ inv, canDraft, onDraft, busy, aiOn }: { inv: InvoiceDetail; canDraft: boolean; onDraft: () => void; busy: boolean; aiOn: boolean }) {
  const t = useMoneyT();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-[13px] text-ink-4">{aiOn ? t("reminder.approvalNoteAi") : t("reminder.approvalNote")}</p>
        {canDraft && (
          <Button variant="secondary" onClick={onDraft} loading={busy}>
            {t("invoice.draftReminder")}
          </Button>
        )}
      </div>
      {inv.reminders.length === 0 ? (
        <p className="m-0 py-8 text-center text-[13px] text-ink-4">{t("invoice.noReminders")}</p>
      ) : (
        <ol className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft bg-panel p-0">
          {[...inv.reminders]
            .sort((a, b) => b.drafted_on.localeCompare(a.drafted_on))
            .map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <span className="flex flex-col gap-0.5">
                  <span className="text-[13.5px] font-medium">{t(`reminder.tone.${r.tone}`)}</span>
                  <span className="text-[12px] text-ink-4">
                    {formatDate(r.drafted_on)} · {r.days_overdue > 0 ? t("reminder.daysLate", { count: r.days_overdue }) : t("reminder.beforeDue")}
                  </span>
                </span>
                {r.approval_id ? (
                  <Link href={subjectHref("approval", r.approval_id) ?? "/approvals"} className="text-[12.5px]">
                    <StatusPill tone={r.approval_status === "approved" ? "ok" : r.approval_status === "rejected" ? "block" : "warn"}>{t(`reminder.approval.${(r.approval_status ?? "pending") as "pending"}`)}</StatusPill>
                  </Link>
                ) : null}
              </li>
            ))}
        </ol>
      )}
    </div>
  );
}

