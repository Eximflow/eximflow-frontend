"use client";

// RLS-01 Countdown drawer — one shipping bill's chain, each step with the records behind it, and the request actions.
import Link from "next/link";
import type { ReactNode } from "react";
import { DateText, ErrorPanel, NotStated } from "@/components/patterns";
import { subjectHref } from "@/components/shell/subject-links";
import { Button, Callout, Pill, Skeleton } from "@/components/ui";
import * as D from "@/lib/api/payments/decimal";
import type { ChainStep, ExportProceedsDetail, ExportProceedsRow, ProceedsBand, RequestDraft } from "@/lib/api/proceeds/api";
import { useExportProceedsDetail } from "@/lib/api/proceeds/hooks";
import { bandKey, bandTone, dueBasisKey, nextActionKey, stepTone } from "@/lib/api/proceeds/logic";
import { cn } from "@/lib/cn";
import { Drawer, TableMoney, useProceedsT } from "../shared";
// --- bank view (#488) (imports)
import { ApiError } from "@/lib/api/core/errors";
import { BankViewSection } from "./bank-view";
// --- end bank view

/** Inline links: 44 px tall on phones. */
export const linkCls = "inline-flex items-center text-action hover:underline max-md:min-h-11";

type T = ReturnType<typeof useProceedsT>;

/** Days left as the person reads it: "12 days left" / "276 days overdue"; none when the bill has no due date. */
export function DaysText({ days, band }: { days: number | null; band: ProceedsBand }) {
  const t = useProceedsT();
  if (days === null) return <NotStated />;
  return <span className={cn("text-[11.5px] font-medium", band === "overdue" || band === "caution" ? "text-block-ink" : band === "due_soon" ? "text-warn-ink" : "text-ink-4")}>{days < 0 ? t("countdown.daysOverdue", { count: -days }) : t("countdown.daysLeft", { count: days })}</span>;
}

/** What to do next on a row; a stage to complete is named. */
export function nextText(t: T, row: Pick<ExportProceedsRow, "next_action" | "next_stage">, labels: Record<string, string>): string | null {
  if (row.next_action === "complete_stage" && row.next_stage) return t("countdown.completeStage", { stage: labels[row.next_stage] ?? row.next_stage });
  const key = nextActionKey(row.next_action);
  return key ? t(`countdown.${key}`) : null;
}

/** "Draft extension", with the currency when the bill has one draft of this kind per currency. */
export function draftLabel(t: T, row: Pick<ExportProceedsRow, "request_drafts">, d: RequestDraft): string {
  const base = t(`countdown.draft.${d.kind}`);
  return row.request_drafts.filter((x) => x.kind === d.kind).length > 1 ? `${base} (${d.currency})` : base;
}

function StepMark({ status }: { status: ChainStep["status"] }) {
  const t = useProceedsT();
  return <Pill tone={stepTone(status)}>{t(`countdown.step.${status}`)}</Pill>;
}

function Records({ children, empty }: { children: ReactNode[]; empty: string }) {
  if (!children.length) return <span className="text-[12px] text-ink-4">{empty}</span>;
  return <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-[12.5px]">{children}</ul>;
}

export function CountdownDrawer({
  declarationId,
  row,
  stepLabels,
  declarationTerm,
  adviceTerm,
  hasRemittance,
  canWrite,
  onClose,
  onDraft,
  onRecord, // bank view
}: {
  declarationId: string | null;
  row: ExportProceedsRow | null;
  stepLabels: Record<string, string>;
  declarationTerm: string;
  adviceTerm: string;
  /** The home pack has an inward remittance scheme (a bank-advice step with remittances behind it). */
  hasRemittance: boolean;
  canWrite: boolean;
  onClose: () => void;
  onDraft: (draft: RequestDraft) => void;
  /** Open the "Record the bank's view" dialog for this bill. */
  onRecord: (row: ExportProceedsRow) => void; // bank view
}) {
  const t = useProceedsT();
  const detail = useExportProceedsDetail(declarationId);
  const d = detail.data ?? null;
  const r = d ?? row;
  const none = t("countdown.none");
  const term = declarationTerm.toLowerCase();
  // --- #367 the invoice whose payment came in and waits for its bank advice (the stage before it); else the first one without an IRM allocation
  const chaseInvoice = d
    ? (d.realisations.find((x) => x.current_stage === "payment_received")?.invoice_id ?? d.invoices.find((i) => !d.remittance_allocations.some((a) => a.invoice_id === i.id))?.id ?? d.invoices[0]?.id)
    : undefined;
  // --- end #367

  const body = !r ? (
    detail.error instanceof ApiError && detail.error.status === 404 ? (
      <Callout tone="warn">{t("countdown.unavailable")}</Callout> // bank view (#488): a bill that is gone (alert link)
    ) : detail.error ? (
      <ErrorPanel error={detail.error} onRetry={() => detail.refetch()} compact />
    ) : (
      <Skeleton className="h-64 w-full" />
    )
  ) : (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone={bandTone(r.band)}>{t(`countdown.${bandKey(r.band)}`)}</Pill>
        <DaysText days={r.days_left} band={r.band} />
      </div>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
        <div className="col-span-2 grid grid-cols-subgrid">
          <dt className="text-ink-4">{t("countdown.customer")}</dt>
          <dd className="m-0">{r.customer_name ?? <NotStated />}</dd>
        </div>
        <div className="col-span-2 grid grid-cols-subgrid">
          <dt className="text-ink-4">{t("countdown.due")}</dt>
          <dd className="m-0">
            {r.due_date ? <DateText value={r.due_date} /> : <NotStated />}
            {r.due_date_basis && <span className="block text-[12px] text-ink-4">{t(`countdown.${dueBasisKey(r.due_date_basis)}`)}</span>}
          </dd>
        </div>
        {r.amounts.map((a) => (
          <div key={a.currency} className="col-span-2 grid grid-cols-subgrid">
            <dt className="text-ink-4">{a.currency}</dt>
            <dd className="m-0 flex flex-wrap gap-x-3 gap-y-0.5 text-[12.5px]">
              <span>{t("countdown.invoiced")} <TableMoney amount={a.invoiced} currency={a.currency} /></span>
              <span>{t("countdown.received")} <TableMoney amount={a.received} currency={a.currency} /></span>
              <span>{t("countdown.outstanding")} <TableMoney amount={a.outstanding} currency={a.currency} /></span>
              {!D.isZero(a.awaiting_proof) && <span>{t("countdown.awaitingProof")} <TableMoney amount={a.awaiting_proof} currency={a.currency} /></span>}
            </dd>
          </div>
        ))}
      </dl>

      {/* --- bank view (#488) */}
      <BankViewSection row={r} canWrite={canWrite} onRecord={() => onRecord(r)} />
      {/* --- end bank view */}

      {r.next_action === "get_bank_advice" && (
        <Callout tone="info">
          <div className="flex flex-wrap items-center gap-x-4"> {/* #367 */}
          <Link href="/payments/realisation/irm?new=1" className={linkCls}>
            {t("countdown.mapAdvice", { advice: adviceTerm, term })}
          </Link>
          {/* --- #367 see the bank chase */}
          {chaseInvoice && (
            <Link href={`${subjectHref("invoice", chaseInvoice) ?? `/payments/invoices/${chaseInvoice}`}#next-steps`} className={linkCls} data-bank-chase>
              {t("countdown.seeBankChase")}
            </Link>
          )}
          {/* --- end #367 */}
          </div>
        </Callout>
      )}

      <section aria-label={t("countdown.chain")} className="flex flex-col gap-2">
        <h3 className="m-0 text-[13px] font-semibold">{t("countdown.chain")}</h3>
        <ol className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft p-0">
          {r.steps.map((s, i) => {
            const missing = s.step === r.missing_step;
            return (
              <li key={s.step} data-step={s.step} data-missing={missing || undefined} aria-current={missing ? "step" : undefined} className={cn("flex flex-col gap-1.5 px-3 py-2.5", missing && "bg-block-soft")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-medium">
                    {s.label || stepLabels[s.step] || s.step}
                    {missing && <span className="sr-only"> ({t("countdown.missingStepSr")})</span>}
                  </span>
                  <StepMark status={s.status} />
                </div>
                {d && <StepRecords index={i} steps={r.steps} d={d} none={none} hasRemittance={hasRemittance} />}
              </li>
            );
          })}
        </ol>
      </section>

      {d && (
        <section className="flex flex-col gap-1.5">
          <h3 className="m-0 text-[13px] font-semibold">{t("countdown.requests")}</h3>
          <Records empty={none}>
            {d.requests.map((q) => (
              <li key={q.id}>
                <Link href={`/payments/realisation/requests?id=${q.id}`} className={cn(linkCls, "mono")}>
                  {q.ref}
                </Link>{" "}
                <span className="text-ink-4">{t(`countdown.requestKind.${q.kind}`)}</span>
              </li>
            ))}
          </Records>
        </section>
      )}
      {detail.error && !d && <ErrorPanel error={detail.error} onRetry={() => detail.refetch()} compact />}
    </div>
  );

  const hasActions = !!r && (r.open_requests.length > 0 || (canWrite && r.request_drafts.length > 0));
  return (
    <Drawer
      open={!!declarationId}
      onClose={onClose}
      size="md"
      title={r ? t("countdown.drawerTitle", { term: declarationTerm, number: r.shipping_bill_number }) : t("countdown.title")}
      description={r ? (nextText(t, r, stepLabels) ?? undefined) : undefined}
      actions={
        r ? (
          <Link href={subjectHref("customs_declaration", r.declaration_id) ?? "/customs"} className={cn(linkCls, "text-[13px]")}>
            {t("countdown.openShippingBill", { term: declarationTerm })}
          </Link>
        ) : undefined
      }
      footer={
        r && hasActions ? (
          <div className="flex w-full flex-wrap justify-end gap-2 max-md:flex-col">
            {r.open_requests.map((q) => (
              <Link key={q.id} href={`/payments/realisation/requests?id=${q.id}`} className="inline-flex min-h-9 items-center justify-center rounded-control border border-line px-3 text-[13px] font-medium hover:bg-hover max-md:min-h-11">
                {t("countdown.openRequest", { ref: q.ref })}
              </Link>
            ))}
            {canWrite &&
              r.request_drafts.map((draft, i) => (
                <Button key={`${draft.kind}-${draft.currency}-${i}`} variant={draft.kind === "extension" ? "primary" : "secondary"} onClick={() => onDraft(draft)}>
                  {draftLabel(t, r, draft)}
                </Button>
              ))}
          </div>
        ) : undefined
      }
    >
      {body}
    </Drawer>
  );
}

/**
 * The records behind one step, by its place in the chain (the pack names the stages, so no stage code is assumed):
 * after the invoice come the payment stage (realisation records), then the bank advice when the pack has a remittance
 * scheme (inward remittances), then the later stages, each showing the records that have reached it.
 */
function StepRecords({ index, steps, d, none, hasRemittance }: { index: number; steps: readonly ChainStep[]; d: ExportProceedsDetail; none: string; hasRemittance: boolean }) {
  const t = useProceedsT();
  const step = steps[index];
  const invoiceAt = steps.findIndex((s) => s.step === "invoice");
  if (invoiceAt < 0 || index < invoiceAt) return null;
  const money = (amount: string, currency: string) => (
    <span className="text-ink-4">
      <TableMoney amount={amount} currency={currency} />
    </span>
  );
  if (index === invoiceAt) {
    return (
      <Records empty={none}>
        {d.invoices.map((i) => (
          <li key={i.id}>
            <Link href={subjectHref("invoice", i.id) ?? "/payments/invoices"} className={cn(linkCls, "mono")}>
              {i.ref ?? i.id}
            </Link>{" "}
            {money(i.total_amount, i.currency)}
          </li>
        ))}
      </Records>
    );
  }
  const paymentAt = invoiceAt + 1;
  const adviceAt = hasRemittance ? paymentAt + 1 : -1;
  if (index === adviceAt) {
    return (
      <Records empty={none}>
        {d.remittance_allocations.map((a) => (
          <li key={`${a.remittance_id}-${a.invoice_id ?? ""}`}>
            <Link href={subjectHref("inward_remittance", a.remittance_id) ?? "/payments/realisation/irm"} className={cn(linkCls, "mono")}>
              {a.reference}
            </Link>{" "}
            {money(a.amount, a.currency)}
          </li>
        ))}
      </Records>
    );
  }
  // The payment stage lists every record; a later stage lists the records that have reached it.
  const stageIndex = (code: string) => steps.findIndex((s) => s.step === code);
  const recs = index === paymentAt ? d.realisations : d.realisations.filter((x) => stageIndex(x.current_stage) >= index);
  return (
    <Records empty={none}>
      {recs.map((x) => (
        <li key={`${step.step}-${x.id}`}>
          <Link href={`/payments/realisation?invoice=${x.invoice_id}`} className={linkCls}>
            {t("countdown.realisationRecord")}
          </Link>{" "}
          {money(x.amount, x.currency)}
        </li>
      ))}
    </Records>
  );
}
