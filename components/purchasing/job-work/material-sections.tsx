"use client";

// JW-02 sections: material balance, issues, receipts
import Link from "next/link";
import { DateText } from "@/components/patterns";
import { Callout, unitLabel } from "@/components/ui";
import { Qty } from "@/components/stock/common";
import { Section, useLooseT } from "@/components/products/shared";
import { useT } from "@/lib/i18n";
import { dayText } from "./common";
import { pctText } from "@/lib/api/job-work/logic";
import type { JobWorkOrder } from "@/lib/api/job-work/types";
import { qtyText } from "@/components/stock/common";

export function BalanceSection({ order }: { order: JobWorkOrder }) {
  const t = useT("purchasing");
  const b = order.balance;
  const warn = b.result === "warn";
  return (
    <Section title={t("jobWork.balance.title")} description={t("jobWork.balance.hint")} id="jw-balance">
      <div className="flex flex-col gap-3 px-4 py-4 md:px-5" data-testid="jw-balance" data-result={b.result}>
        {b.materials.length === 0 ? (
          <p className="m-0 text-[13px] text-ink-4">{t("jobWork.balance.empty")}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-[13px] text-ink-3">
              <span>
                {t("jobWork.balance.outputReceived")}:{" "}
                <span className="mono tabular text-ink">{t("jobWork.balance.outputOf", { received: qtyText(b.received_output), expected: `${qtyText(b.expected_output)} ${unitLabel(b.output_unit)}` })}</span>
              </span>
              {b.unit && b.loss !== null && (
                <span className={warn ? "font-medium text-warn-ink" : ""}>{t("jobWork.balance.lossLine", { loss: `${qtyText(b.loss)} ${unitLabel(b.unit)}`, pct: pctText(b.loss_pct), allowed: pctText(b.allowed_loss_pct) })}</span>
              )}
            </div>
            {warn ? (
              <Callout tone="warn">{t("jobWork.balance.warn", { pct: pctText(b.loss_pct ?? b.materials.find((m) => m.result === "warn")?.loss_pct), allowed: pctText(b.allowed_loss_pct) })}</Callout>
            ) : (
              <p className="m-0 text-[12.5px] text-ink-4">{t("jobWork.balance.ok")}</p>
            )}
            <div className="overflow-x-auto">
              <table className="table-stack w-full min-w-[640px] border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-line-soft text-[12px] text-ink-4">
                    <th className="py-2 pe-2 text-start font-medium">{t("jobWork.balance.material")}</th>
                    {(["sent", "output", "scrap", "returned", "loss", "open", "lossPct"] as const).map((k) => (
                      <th key={k} className="px-2 py-2 text-end font-medium">
                        {t(`jobWork.balance.${k}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.materials.map((m) => (
                    <tr key={`${m.product_id}-${m.unit}`} className="border-b border-line-soft last:border-0">
                      <td data-stack="title" className="py-2 pe-2 text-ink">
                        {m.product_name ?? ""}
                      </td>
                      <td data-label={t("jobWork.balance.sent")} className="px-2 py-2 text-end">
                        <Qty value={m.sent} unit={m.unit} strong />
                      </td>
                      <td data-label={t("jobWork.balance.output")} className="px-2 py-2 text-end">
                        <Qty value={m.consumed} unit={m.unit} />
                      </td>
                      <td data-label={t("jobWork.balance.scrap")} className="px-2 py-2 text-end">
                        <Qty value={m.scrap} unit={m.unit} />
                      </td>
                      <td data-label={t("jobWork.balance.returned")} className="px-2 py-2 text-end">
                        <Qty value={m.returned} unit={m.unit} />
                      </td>
                      <td data-label={t("jobWork.balance.loss")} className="px-2 py-2 text-end">
                        <Qty value={m.loss} unit={m.unit} />
                      </td>
                      <td data-label={t("jobWork.balance.open")} className="px-2 py-2 text-end">
                        <Qty value={m.open} unit={m.unit} />
                      </td>
                      <td data-label={t("jobWork.balance.lossPct")} className={`mono tabular px-2 py-2 text-end ${m.result === "warn" ? "font-medium text-warn-ink" : "text-ink-2"}`}>
                        {pctText(m.loss_pct)}%{m.result === "warn" && <span className="ms-1 text-[11.5px]">{t("jobWork.balance.warnTag")}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Section>
  );
}

export function IssuesSection({ order, actions }: { order: JobWorkOrder; actions?: React.ReactNode }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  return (
    <Section title={t("jobWork.issues.title")} actions={actions} id="jw-issues">
      {order.issues.length === 0 ? (
        <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("jobWork.issues.empty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="table-stack w-full min-w-[720px] border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-line-soft text-[12px] text-ink-4">
                {(["product", "lot", "quantity", "open", "issuedOn", "dispatchRef", "dueBack"] as const).map((k) => (
                  <th key={k} className={`px-2 py-2 font-medium first:ps-4 md:first:ps-5 ${k === "quantity" || k === "open" ? "text-end" : "text-start"}`}>
                    {t(`jobWork.issues.${k}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {order.issues.map((i) => (
                <tr key={i.id} className="border-b border-line-soft last:border-0" data-testid="jw-issue-row">
                  <td data-stack="title" className="px-2 py-2 ps-4 text-ink md:ps-5">
                    {i.product_name}
                    <span className="ms-2 text-[11.5px] text-ink-4">{lt(`jobWork.goodsClass.${i.goods_class}`)}</span>
                  </td>
                  <td data-label={t("jobWork.issues.lot")} className="px-2 py-2">
                    {i.lot_id ? (
                      <Link href={`/stock/lots/${i.lot_id}`} className="mono text-action hover:underline">
                        {i.lot_ref ?? i.lot_id}
                      </Link>
                    ) : (
                      <span className="text-ink-4">{t("jobWork.issues.notFromStock")}</span>
                    )}
                  </td>
                  <td data-label={t("jobWork.issues.quantity")} className="px-2 py-2 text-end">
                    <Qty value={i.quantity} unit={i.unit} strong />
                  </td>
                  <td data-label={t("jobWork.issues.open")} className="px-2 py-2 text-end">
                    <Qty value={i.open_quantity} unit={i.unit} />
                  </td>
                  <td data-label={t("jobWork.issues.issuedOn")} className="px-2 py-2">
                    <DateText value={i.issued_on} />
                  </td>
                  <td data-label={t("jobWork.issues.dispatchRef")} className="mono px-2 py-2">
                    {i.dispatch_ref ?? "—"}
                  </td>
                  <td data-label={t("jobWork.issues.dueBack")} className="px-2 py-2">
                    {i.due_back_on ? <DateText value={i.due_back_on} /> : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

export function ReceiptsSection({ order, actions }: { order: JobWorkOrder; actions?: React.ReactNode }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  return (
    <Section title={t("jobWork.receipts.title")} actions={actions} id="jw-receipts">
      {order.receipts.length === 0 ? (
        <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("jobWork.receipts.empty")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0">
          {order.receipts.map((rc) => (
            <li key={rc.id} id={`receipt-${rc.id}`} className="scroll-mt-24 px-4 py-3 md:px-5" data-testid="jw-receipt">
              <p className="m-0 mb-2 flex flex-wrap items-center gap-x-3 text-[12.5px] text-ink-3">
                <span className="font-medium text-ink">{t("jobWork.receipts.receivedOn", { date: dayText(rc.received_on) })}</span>
                {rc.return_ref && <span className="mono">{t("jobWork.receipts.returnRef", { ref: rc.return_ref })}</span>}
                <span>{t("jobWork.receipts.lines", { count: rc.lines.length })}</span>
              </p>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {rc.lines.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13px]">
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="rounded-chip border border-hairline bg-subtle px-1.5 py-0.5 text-[11.5px] text-ink-2">{lt(`jobWork.kinds.${l.kind}`)}</span>
                      <span className="text-ink">{l.product_name}</span>
                      {l.lot_id ? (
                        <Link href={`/stock/lots/${l.lot_id}`} className="mono text-[12px] text-action hover:underline">
                          {l.lot_ref ?? l.lot_id}
                        </Link>
                      ) : (
                        <span className="text-[12px] text-ink-4">{t("jobWork.receipts.noLot")}</span>
                      )}
                    </span>
                    <span className="flex items-center gap-3">
                      <Qty value={l.quantity} unit={l.unit} strong />
                      {l.consumptions.map((c) => (
                        <span key={c.id} className="text-[12px] text-ink-4">
                          {t("jobWork.receipts.settlesText", { used: `${qtyText(c.issue_quantity)} ${unitLabel(order.issues.find((i) => i.id === c.issue_id)?.unit ?? c.unit)}`, loss: qtyText(c.issue_loss) })}
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
