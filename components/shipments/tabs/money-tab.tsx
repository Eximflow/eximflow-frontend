"use client";

// SHP-03i Money — what was invoiced and received for this shipment, and what it cost. Totals per currency (never
// summed across currencies), overdue invoices first, the invoice list (links to Invoices), costs costed vs actual
// and the margin in the base currency (needs a rate for every foreign amount). The whole tab reads "Hidden for your
// role" without finance access. Imports: payables are recorded by hand until purchasing payables land (ADR 0071).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getApiMode } from "@/lib/api/core/config";
import { callOp } from "@/lib/api/core/ops";
import { isApiError } from "@/lib/api/core/errors";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { Callout, EmptyState, HiddenForRole, IconLock, MoneyText } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { moneyTab, relatedHref, useShipmentCosts, useShipmentInvoices } from "@/lib/api/shipments";
import { dec } from "@/lib/api/shipments/logic";
import { looseT, useShipLabels, useShipT } from "../i18n";
import { useShipmentRecord } from "../record/context";
import { useMoneyT as useMarginT } from "@/components/money/shared";
import { MarginSummary } from "@/components/money/margin/margin-screen";
import { Section, SectionState, TabTitle } from "./section";

type M = { amount: string; currency: string };

function Totals({ items, empty, tone }: { items: M[]; empty: string; tone?: "warn" | "ok" }) {
  if (!items.length) return <span className="text-[20px] font-semibold text-ink-4">{empty}</span>;
  return (
    <span className="flex flex-col gap-0.5">
      {items.map((m) => (
        <MoneyText key={m.currency} amount={m.amount} currency={m.currency} size="xl" className={cn(tone === "warn" && "text-warn-ink", tone === "ok" && !/^-?0*(\.0*)?$/.test(m.amount) && "text-ok-ink")} />
      ))}
    </span>
  );
}

export function MoneyTab() {
  const t = useShipT();
  const tm = useMarginT();
  const L = useShipLabels();
  const l = looseT(t);
  const ctx = useShipmentRecord();
  const d = ctx.detail;
  const invoices = useShipmentInvoices(ctx.id, { enabled: ctx.canFinance });
  const costs = useShipmentCosts(ctx.id, { enabled: ctx.canFinance });
  const isImport = d.trade_direction === "import";

  if (!ctx.canFinance)
    return (
      <div data-screen="SHP-03i">
        <TabTitle screen="SHP-03i">{t("record.tabs.money")}</TabTitle>
        <div className="flex flex-col items-center gap-3 rounded-card border border-hairline bg-panel px-6 py-14 text-center shadow-raise">
          <span className="flex size-10 items-center justify-center rounded-full bg-subtle text-ink-4">
            <IconLock size={18} />
          </span>
          <HiddenForRole />
          <p className="m-0 max-w-sm text-[13px] text-ink-4">{t("money.hiddenBody")}</p>
        </div>
      </div>
    );

  const list = invoices.data?.items ?? [];
  const items = costs.data?.items ?? [];
  const vm = moneyTab(list, items);

  return (
    <div className="flex flex-col gap-4" data-screen="SHP-03i">
      <TabTitle screen="SHP-03i">{t("record.tabs.money")}</TabTitle>
      {isImport && <Callout tone="info">{t("money.importNote", { state: L.state("money", d.tracks.money.state, d.tracks.money.label) })}</Callout>}
      <section aria-label={t("money.summary")} className="grid grid-cols-1 gap-px overflow-hidden rounded-card border border-hairline bg-hairline shadow-raise sm:grid-cols-3">
        {[
          { k: "invoiced", label: t("money.invoiced"), node: <Totals items={vm.invoiced} empty="—" /> },
          { k: "received", label: t("money.received"), node: <Totals items={vm.settled} empty="—" tone="ok" /> },
          { k: "outstanding", label: t("money.outstanding"), node: <Totals items={vm.outstanding} empty="—" tone={vm.overdue.length ? "warn" : undefined} /> },
        ].map((x) => (
          <div key={x.k} className="flex flex-col gap-1.5 bg-panel px-5 py-4">
            <span className="text-[12px] font-medium text-ink-4">{x.label}</span>
            {invoices.isLoading ? <span className="h-8 w-32 animate-pulse rounded-md bg-line/80" /> : x.node}
          </div>
        ))}
      </section>
      {vm.overdue.length > 0 && (
        <Callout tone="warn" title={t("money.overdueTitle", { count: vm.overdue.length })}>
          {vm.overdue.map((i) => (
            <Link key={i.id} href={relatedHref.invoice(i.id)} className="me-3 text-action hover:underline">
              {t("money.overdueItem", { ref: i.ref ?? i.id.slice(0, 6), days: i.days_overdue })}
            </Link>
          ))}
        </Callout>
      )}

      <Section title={t("money.invoices")} count={list.length} bodyClassName="p-0 md:p-0">
        <div className="px-4 pt-3 md:px-5">
          <SectionState loading={invoices.isLoading} error={invoices.error} onRetry={() => invoices.refetch()} />
        </div>
        {!invoices.isLoading && list.length === 0 && <EmptyState compact drawing="doc" title={t("money.noInvoices")}>{t("money.noInvoicesBody")}</EmptyState>}
        {list.length > 0 && (
          <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label={t("money.scroll")}>
            <table className="w-full min-w-[560px] border-collapse text-[13px]">
              <caption className="sr-only">{t("money.invoices")}</caption>
              <thead>
                <tr className="border-b border-hairline bg-subtle/60 text-[11.5px] uppercase tracking-[0.05em] text-ink-4">
                  <th scope="col" className="py-2 pe-3 ps-4 text-start font-semibold md:ps-5">{t("money.col.ref")}</th>
                  <th scope="col" className="py-2 pe-3 text-start font-semibold">{t("money.col.due")}</th>
                  <th scope="col" className="py-2 pe-3 text-end font-semibold">{t("money.col.total")}</th>
                  <th scope="col" className="py-2 pe-3 text-end font-semibold max-sm:hidden">{t("money.col.settled")}</th>
                  <th scope="col" className="py-2 pe-3 text-end font-semibold">{t("money.col.outstanding")}</th>
                  <th scope="col" className="py-2 pe-4 text-end font-semibold md:pe-5">{t("money.col.status")}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((i) => (
                  <tr key={i.id} className="border-b border-hairline last:border-0">
                    <td className="py-2.5 pe-3 ps-4 md:ps-5">
                      <Link href={relatedHref.invoice(i.id)} className="hit-y mono text-action hover:underline">
                        {i.ref ?? i.pi_number ?? i.id.slice(0, 8)}
                      </Link>
                      <div className="text-[11.5px] text-ink-4">{l(`money.kind.${i.kind}`, i.kind)}</div>
                    </td>
                    <td suppressHydrationWarning className={cn("py-2.5 pe-3 tabular-nums", i.days_overdue > 0 && i.status !== "paid" ? "font-medium text-block-ink" : "text-ink-3")}>
                      {formatDate(i.due_date)}
                    </td>
                    <td className="py-2.5 pe-3 text-end">{i.total_amount ? <MoneyText amount={i.total_amount} currency={i.currency} size="sm" hidden={!i.amounts_visible} /> : "—"}</td>
                    <td className="py-2.5 pe-3 text-end max-sm:hidden">{i.settled_amount ? <MoneyText amount={i.settled_amount} currency={i.currency} size="sm" hidden={!i.amounts_visible} /> : "—"}</td>
                    <td className="py-2.5 pe-3 text-end">{i.outstanding_amount ? <MoneyText amount={i.outstanding_amount} currency={i.currency} size="sm" hidden={!i.amounts_visible} /> : "—"}</td>
                    <td className="py-2.5 pe-4 text-end text-[12.5px] text-ink-3 md:pe-5">{i.status_label}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {isImport && getApiMode() === "http" && <ImportTotals key={ctx.id} id={ctx.id} />}
      <Section title={isImport && getApiMode() === "mock" ? t("money.landedTitle") : t("money.costs")} count={items.length || undefined} description={t("money.costsDescription")} bodyClassName="p-0 md:p-0">
        <div className="px-4 pt-3 md:px-5">
          <SectionState loading={costs.isLoading} error={costs.error} onRetry={() => costs.refetch()} />
        </div>
        {costs.data && !costs.data.visible && (
          <div className="px-4 py-4 md:px-5">
            <HiddenForRole />
          </div>
        )}
        {costs.data?.visible && items.length === 0 && <p className="m-0 px-4 py-4 text-[13px] text-ink-4 md:px-5">{t("money.noCosts")}</p>}
        {costs.data?.visible && items.length > 0 && (
          <>
            <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label={t("money.scroll")}>
              <table className="w-full min-w-[560px] border-collapse text-[13px]">
                <caption className="sr-only">{t("money.costs")}</caption>
                <thead>
                  <tr className="border-b border-hairline bg-subtle/60 text-[11.5px] uppercase tracking-[0.05em] text-ink-4">
                    <th scope="col" className="py-2 pe-3 ps-4 text-start font-semibold md:ps-5">{t("money.col.cost")}</th>
                    <th scope="col" className="py-2 pe-3 text-start font-semibold max-sm:hidden">{t("money.col.party")}</th>
                    <th scope="col" className="py-2 pe-3 text-end font-semibold">{t("money.col.costed")}</th>
                    <th scope="col" className="py-2 pe-3 text-end font-semibold">{t("money.col.actual")}</th>
                    <th scope="col" className="py-2 pe-4 text-end font-semibold md:pe-5">{t("money.col.difference")}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((c) => {
                    const same = c.costed && c.actual && c.costed.currency === c.actual.currency;
                    const diff = same ? (dec.cmp(c.actual!.amount, c.costed!.amount) > 0 ? "over" : dec.cmp(c.actual!.amount, c.costed!.amount) < 0 ? "under" : "same") : null;
                    return (
                      <tr key={c.id} className="border-b border-hairline last:border-0">
                        <td className="py-2.5 pe-3 ps-4 md:ps-5">
                          <div className="text-ink">{c.description}</div>
                          <div className="text-[11.5px] text-ink-4">
                            {l(`money.category.${c.category}`, c.category_label ?? c.category)}
                            {c.source_ref && (
                              <>
                                {" · "}
                                {c.vendor_bill_id ? (
                                  <Link href={`/payments/costs?id=${encodeURIComponent(c.vendor_bill_id)}`} className="mono text-action hover:underline">
                                    {c.source_ref}
                                  </Link>
                                ) : (
                                  <span className="mono">{c.source_ref}</span>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 pe-3 text-ink-3 max-sm:hidden">{c.party_name ?? "—"}</td>
                        <td className="py-2.5 pe-3 text-end">{c.costed ? <MoneyText amount={c.costed.amount} currency={c.costed.currency} size="sm" /> : <span className="text-ink-4">{t("money.notCosted")}</span>}</td>
                        <td className="py-2.5 pe-3 text-end">{c.actual ? <MoneyText amount={c.actual.amount} currency={c.actual.currency} size="sm" /> : <span className="text-ink-4">{t("money.notBilled")}</span>}</td>
                        <td className={cn("py-2.5 pe-4 text-end text-[12.5px] md:pe-5", diff === "over" ? "text-block-ink" : diff === "under" ? "text-ok-ink" : "text-ink-4")}>{diff ? t(`money.${diff}`) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
                {costs.data.totals && (
                  <tfoot>
                    <tr className="border-t border-line bg-subtle/50 font-medium" data-testid="cost-totals">
                      <th scope="row" className="py-2.5 pe-3 ps-4 text-start font-semibold md:ps-5">
                        {t("money.totalsBase", { currency: costs.data.base_currency })}
                      </th>
                      <td className="max-sm:hidden" />
                      <td className="py-2.5 pe-3 text-end">{costs.data.totals.costed_base ? <MoneyText amount={costs.data.totals.costed_base} currency={costs.data.base_currency} size="sm" /> : "—"}</td>
                      <td className="py-2.5 pe-3 text-end">{costs.data.totals.actual_base ? <MoneyText amount={costs.data.totals.actual_base} currency={costs.data.base_currency} size="sm" /> : "—"}</td>
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            {costs.data.unconverted && (
              <div className="px-4 py-3 md:px-5">
                <Callout tone="warn">{t("money.unconverted")}</Callout>
              </div>
            )}
          </>
        )}
      </Section>

      {!isImport && (
        <Section title={tm("margin.summary.title")}>
          <MarginSummary subject="shipment" id={ctx.id} bare hideUnconverted />
        </Section>
      )}
    </div>
  );
}

function ImportTotals({ id }: { id: string }) {
  const t = useShipT();
  const [basis, setBasis] = useState<"value" | "weight" | "quantity">("value");
  const q = useQuery({
    queryKey: ["shipments", id, "landed-cost", basis],
    queryFn: ({ signal }) => callOp("get_shipment_landed_cost", { path: { shipment_id: id }, query: { basis }, signal }),
  });
  const d = q.data;
  return (
    <Section title={t("money.landedTitle")} id="import-landed">
      <div className="flex flex-wrap gap-2">
        {(["value", "weight", "quantity"] as const).map(k =>
          <button type="button" key={k} aria-pressed={basis === k} className="rounded-control border border-line px-3 py-2 aria-pressed:bg-action-tint" onClick={() => setBasis(k)}>
            {k === "value" ? "Value" : k === "weight" ? "Weight" : "Quantity"}
          </button>
        )}
      </div>
      {isApiError(q.error, "validation") ? <p role="alert">{t("costReview.amounts")}</p> :
        <SectionState loading={q.isLoading} error={q.error} onRetry={() => q.refetch()} />}
      {d && <div className="mt-3 flex flex-col gap-3">
        <div data-testid="landed-total"><MoneyText amount={d.totals.landed_total} currency={d.currency} size="xl" /></div>
        <p>{t("costReview.tax")} <MoneyText amount={d.recoverable_tax} currency={d.currency} /></p>
        {!!d.missing?.length && <p>{t("costReview.missing")} {d.missing.map(k => k.replaceAll("_", " ")).join(", ")}</p>}
        {!!d.flags?.length && <p>{t("costReview.unknown")}</p>}
        {d.warnings?.map(k => <p key={k}>{t("costReview.check")} {k.replaceAll("_", " ")}</p>)}
        {d.unconverted?.map(x => <p key={x.id}>{t("costReview.rate")} {x.component} {x.currency} {x.amount}</p>)}
        {d.lines.map(l => <div className="flex flex-wrap justify-between gap-2 border-t border-line pt-2" data-line-id={l.line_id} key={l.line_id}>
          <span>{l.description}</span><MoneyText amount={l.landed_total} currency={d.currency} />
        </div>)}
      </div>}
    </Section>
  );
}
