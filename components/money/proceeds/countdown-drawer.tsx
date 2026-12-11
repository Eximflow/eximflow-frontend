"use client";

// RLS-01 Countdown drawer — one shipping bill's chain, each step with the records behind it, and the request drafts.
import Link from "next/link";
import { subjectHref } from "@/components/shell/subject-links";
import { DateText, ErrorPanel, NotStated } from "@/components/patterns";
import { Button, Callout, Pill, Skeleton } from "@/components/ui";
import type { ChainStep, ExportProceedsRow, RequestDraft } from "@/lib/api/proceeds/api";
import { useExportProceedsDetail } from "@/lib/api/proceeds/hooks";
import { bandKey, bandTone, dueBasisKey, hasLiveRequest, nextActionKey, stepTone } from "@/lib/api/proceeds/logic";
import { cn } from "@/lib/cn";
import { Drawer, TableMoney, useProceedsT } from "../shared";

const linkCls = "text-action hover:underline";

/** Days left as the person reads it: "12 days left" / "276 days overdue"; none when the bill has no due date. */
export function DaysText({ days }: { days: number | null }) {
  const t = useProceedsT();
  if (days === null) return <NotStated />;
  return <span className={cn("text-[11.5px] font-medium", days < 0 ? "text-block-ink" : days <= 30 ? "text-warn-ink" : "text-ink-4")}>{days < 0 ? t("countdown.daysOverdue", { count: -days }) : t("countdown.daysLeft", { count: days })}</span>;
}


function StepMark({ status }: { status: ChainStep["status"] }) {
  const t = useProceedsT();
  const tone = stepTone(status);
  return <Pill tone={tone}>{t(`countdown.step.${status}`)}</Pill>;
}

function Records({ children, empty }: { children: React.ReactNode[]; empty: string }) {
  if (!children.length) return <span className="text-[12px] text-ink-4">{empty}</span>;
  return <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[12.5px]">{children}</ul>;
}

export function CountdownDrawer({
  declarationId,
  row,
  stepLabels,
  declarationTerm,
  adviceTerm,
  canWrite,
  onClose,
  onDraft,
}: {
  declarationId: string | null;
  row: ExportProceedsRow | null;
  stepLabels: Record<string, string>;
  declarationTerm: string;
  adviceTerm: string;
  canWrite: boolean;
  onClose: () => void;
  onDraft: (body: RequestDraft["body"]) => void;
}) {
  const t = useProceedsT();
  const detail = useExportProceedsDetail(declarationId);
  const d = detail.data ?? null;
  const r = d ?? row;
  const none = t("countdown.none");

  const body = !r ? (
    detail.error ? (
      <ErrorPanel error={detail.error} onRetry={() => detail.refetch()} compact />
    ) : (
      <Skeleton className="h-64 w-full" />
    )
  ) : (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone={bandTone(r.band)}>{t(`countdown.${bandKey(r.band)}`)}</Pill>
        <DaysText days={r.days_left} />
      </div>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
        <dt className="text-ink-4">{t("countdown.customer")}</dt>
        <dd className="m-0">{r.customer_name ?? <NotStated />}</dd>
        <dt className="text-ink-4">{t("countdown.due")}</dt>
        <dd className="m-0">
          {r.due_date ? <DateText value={r.due_date} /> : <NotStated />}
          {r.due_date_basis && <span className="block text-[12px] text-ink-4">{t(`countdown.${dueBasisKey(r.due_date_basis)}`)}</span>}
        </dd>
        {r.amounts.map((a) => (
          <div key={a.currency} className="col-span-2 grid grid-cols-subgrid">
            <dt className="text-ink-4">{a.currency}</dt>
            <dd className="m-0 flex flex-wrap gap-x-3 gap-y-0.5 text-[12.5px]">
              <span>{t("countdown.invoiced")} <TableMoney amount={a.invoiced} currency={a.currency} /></span>
              <span>{t("countdown.received")} <TableMoney amount={a.received} currency={a.currency} /></span>
              <span>{t("countdown.outstanding")} <TableMoney amount={a.outstanding} currency={a.currency} /></span>
              {a.awaiting_proof !== "0.00" && <span>{t("countdown.awaitingProof")} <TableMoney amount={a.awaiting_proof} currency={a.currency} /></span>}
            </dd>
          </div>
        ))}
      </dl>

      {r.next_action === "get_bank_advice" && (
        <Callout tone="info">
          <Link href="/payments/realisation/irm?new=1" className={linkCls}>
            {t("countdown.mapAdvice", { advice: adviceTerm, term: declarationTerm })}
          </Link>
        </Callout>
      )}

      <section aria-label={t("countdown.chain")} className="flex flex-col gap-2">
        <h3 className="m-0 text-[13px] font-semibold">{t("countdown.chain")}</h3>
        <ol className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft p-0">
          {r.steps.map((s) => (
            <li key={s.step} data-step={s.step} data-missing={s.step === r.missing_step || undefined} className={cn("flex flex-col gap-1.5 px-3 py-2.5", s.step === r.missing_step && "bg-block-soft")}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium">{s.label || stepLabels[s.step] || s.step}</span>
                <StepMark status={s.status} />
              </div>
              {d && <StepRecords step={s.step} d={d} none={none} declarationTerm={declarationTerm} />}
            </li>
          ))}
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

  const key = r ? nextActionKey(r.next_action) : null;
  return (
    <Drawer
      open={!!declarationId}
      onClose={onClose}
      size="md"
      title={r ? t("countdown.drawerTitle", { term: declarationTerm, number: r.shipping_bill_number }) : t("countdown.title")}
      description={key ? t(`countdown.${key}`) : undefined}
      actions={
        r ? (
          <Link href={subjectHref("customs_declaration", r.declaration_id) ?? "/customs"} className={cn(linkCls, "text-[13px]")}>
            {t("countdown.openShippingBill", { term: declarationTerm })}
          </Link>
        ) : undefined
      }
      footer={
        r && r.request_drafts.length ? (
          <div className="flex w-full flex-wrap justify-end gap-2 max-md:flex-col">
            {r.request_drafts.map((draft) => {
              const live = r.open_requests.find((q) => q.kind === draft.kind);
              if (hasLiveRequest(r, draft.kind) && live) {
                return (
                  <Link key={draft.kind} href={`/payments/realisation/requests?id=${live.id}`} className="inline-flex min-h-9 items-center justify-center rounded-control border border-line px-3 text-[13px] font-medium hover:bg-hover max-md:min-h-11">
                    {t("countdown.openRequest", { ref: live.ref })}
                  </Link>
                );
              }
              return canWrite ? (
                <Button key={draft.kind} variant={draft.kind === "extension" ? "primary" : "secondary"} onClick={() => onDraft(draft.body)}>
                  {t(`countdown.draft.${draft.kind}`)}
                </Button>
              ) : null;
            })}
          </div>
        ) : undefined
      }
    >
      {body}
    </Drawer>
  );
}

/** The records behind one step: invoices, realisation records, inward remittances. Other steps show nothing extra. */
function StepRecords({ step, d, none, declarationTerm }: { step: string; d: NonNullable<ReturnType<typeof useExportProceedsDetail>["data"]>; none: string; declarationTerm: string }) {
  const t = useProceedsT();
  void declarationTerm;
  if (step === "invoice") {
    return (
      <Records empty={none}>
        {d.invoices.map((i) => (
          <li key={i.id}>
            <Link href={subjectHref("invoice", i.id) ?? "/payments/invoices"} className={cn(linkCls, "mono")}>
              {i.ref ?? i.id}
            </Link>{" "}
            <span className="text-ink-4">
              <TableMoney amount={i.total_amount} currency={i.currency} />
            </span>
          </li>
        ))}
      </Records>
    );
  }
  if (step === "payment_received" || step === "ebrc_filed" || step === "ebrc_issued") {
    const recs = d.realisations.filter((x) => (step === "payment_received" ? true : x.current_stage === step || x.certificate_id !== null));
    return (
      <Records empty={none}>
        {recs.map((x) => (
          <li key={x.id}>
            <Link href={`/payments/realisation?invoice_id=${x.invoice_id}`} className={linkCls}>
              {t("countdown.realisationRecord")}
            </Link>{" "}
            <span className="text-ink-4">
              <TableMoney amount={x.amount} currency={x.currency} />
            </span>
          </li>
        ))}
      </Records>
    );
  }
  if (step === "bank_advice") {
    return (
      <Records empty={none}>
        {d.remittance_allocations.map((a) => (
          <li key={`${a.remittance_id}-${a.invoice_id ?? ""}`}>
            <Link href={subjectHref("inward_remittance", a.remittance_id) ?? "/payments/realisation/irm"} className={cn(linkCls, "mono")}>
              {a.reference}
            </Link>{" "}
            <span className="text-ink-4">
              <TableMoney amount={a.amount} currency={a.currency} />
            </span>
          </li>
        ))}
      </Records>
    );
  }
  return null;
}
