"use client";

// SHP-03j Realisation and incentives — the post-shipment obligations of the country pack (for example, realising
// export proceeds within the pack's period and the certificate that proves it, and export incentive claims). Stage
// names, certificate names and programmes come from the pack's records, nothing hard-coded to one country. Only for
// exports; the shipment can't close until these settle (Change status lists them).
import Link from "next/link";
import { cn } from "@/lib/cn";
import { Countdown, EmptyState, IconCheck, MoneyText, Pill } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { packTerm } from "@/lib/packs";
import { complianceTab, relatedHref, useShipmentIncentives, useShipmentRealisations } from "@/lib/api/shipments";
import { DestinationRequirements } from "../compliance/destination-requirements";
import { useShipT } from "../i18n";
import { useShipmentRecord } from "../record/context";
import { Section, SectionState, TabTitle } from "./section";

export function ComplianceTab() {
  const t = useShipT();
  const ctx = useShipmentRecord();
  const d = ctx.detail;
  const isImport = d.trade_direction === "import";
  const real = useShipmentRealisations(ctx.id, { enabled: !isImport });
  const inc = useShipmentIncentives(ctx.id, { enabled: !isImport });
  const reals = real.data?.items ?? [];
  const incs = inc.data?.items ?? [];
  const vm = complianceTab(reals, incs);
  const country = d.origin_country ?? d.pol?.slice(0, 2) ?? null;
  const certificate = packTerm(country, "proceedsCertificate");

  if (isImport)
    return (
      <div data-screen="SHP-03j">
        <TabTitle screen="SHP-03j">{t("record.tabs.compliance")}</TabTitle>
        <EmptyState drawing="doc" title={t("compliance.importTitle")}>{t("compliance.importBody")}</EmptyState>
      </div>
    );

  return (
    <div className="grid gap-4 lg:grid-cols-2" data-screen="SHP-03j">
      <TabTitle screen="SHP-03j">{t("record.tabs.compliance")}</TabTitle>
      {/* BM-117 */}
      <DestinationRequirements />
      <Section
        title={t("compliance.realisation")}
        description={vm.realisation.nextDeadline ? undefined : reals.length ? t("compliance.realisationDone", { done: vm.realisation.complete, total: reals.length }) : undefined}
        actions={vm.realisation.nextDeadline ? <span className={cn("text-[12.5px]", vm.realisation.deadlinePassed ? "font-semibold text-block-ink" : "text-ink-3")}>{t("compliance.due")} <Countdown to={vm.realisation.nextDeadline} /></span> : undefined}
      >
        <SectionState loading={real.isLoading} error={real.error} onRetry={() => real.refetch()} />
        {!real.isLoading && reals.length === 0 && <p className="m-0 text-[13px] text-ink-4">{t("compliance.noRealisation")}</p>}
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {reals.map((r) => (
            <li key={r.id} className="rounded-control border border-hairline p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={relatedHref.realisation(r.id)} className="text-[13.5px] font-medium text-ink hover:text-action">
                  {r.invoice_ref ?? t("compliance.payment")}
                  {r.filing_name && <span className="font-normal text-ink-4"> · {r.filing_name}</span>}
                </Link>
                <span className={cn("text-[12.5px] font-medium", r.status === "complete" ? "text-ok-ink" : r.deadline_passed ? "text-block-ink" : "text-ink-3")}>{r.current_stage_label || r.status_label}</span>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 text-[12px] text-ink-4">
                {r.amount && <MoneyText amount={r.amount} currency={r.currency} size="sm" hidden={!r.amounts_visible || !ctx.canFinance} />}
                <span suppressHydrationWarning>{t("compliance.realisedOn", { date: formatDate(r.realised_on) })}</span>
                {r.deadline && <span suppressHydrationWarning className={cn(r.deadline_passed && "font-medium text-block-ink")}>{t("compliance.deadline", { date: formatDate(r.deadline) })}</span>}
              </div>
              {r.stages.length > 0 && (
                <ol className="m-0 mt-2.5 flex list-none flex-wrap items-center gap-1.5 p-0">
                  {r.stages.map((s, i) => (
                    <li key={s.code} className="flex items-center gap-1.5">
                      <span className={cn("inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11.5px]", s.done ? "border-ok-line bg-ok-tint text-ok-ink" : s.code === r.current_stage ? "border-ink-5 bg-panel font-medium text-ink" : "border-line bg-subtle text-ink-4")} title={s.reference ? `${s.reference_label ?? ""} ${s.reference}`.trim() : undefined}>
                        {s.done && <IconCheck size={11} />}
                        {s.name}
                      </span>
                      {i < r.stages.length - 1 && <span aria-hidden="true" className="h-px w-3 bg-line" />}
                    </li>
                  ))}
                </ol>
              )}
            </li>
          ))}
        </ul>
        {reals.length > 0 && <p className="m-0 mt-3 text-[12px] text-ink-4">{t("compliance.certificate", { name: certificate })}</p>}
      </Section>

      <Section title={t("compliance.incentives")} count={incs.length || undefined}>
        <SectionState loading={inc.isLoading} error={inc.error} onRetry={() => inc.refetch()} />
        {!inc.isLoading && incs.length === 0 && <p className="m-0 text-[13px] text-ink-4">{t("compliance.noIncentives")}</p>}
        {incs.length > 0 && ctx.canFinance && (
          <dl className="m-0 mb-3 grid grid-cols-2 gap-4">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("compliance.expected")}</dt>
              <dd className="m-0">{vm.incentives.expected.length ? vm.incentives.expected.map((m) => <MoneyText key={m.currency} amount={m.amount} currency={m.currency} size="lg" />) : "—"}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("compliance.receivedTotal")}</dt>
              <dd className="m-0">{vm.incentives.received.length ? vm.incentives.received.map((m) => <MoneyText key={m.currency} amount={m.amount} currency={m.currency} size="lg" className="text-ok-ink" />) : "—"}</dd>
            </div>
          </dl>
        )}
        <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
          {incs.map((i) => (
            <li key={i.id} className="py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={relatedHref.incentive(i.id)} className="text-[13.5px] font-medium text-ink hover:text-action">
                  {i.programme_name}
                </Link>
                <Pill tone={i.status === "blocked" ? "block" : i.status === "received" ? "ok" : "neutral"}>{i.status_label}</Pill>
              </div>
              <div className="mt-0.5 flex flex-wrap gap-x-3 text-[12px] text-ink-4">
                {i.expected_amount && i.currency && <span>{t("compliance.expected")} <MoneyText amount={i.expected_amount} currency={i.currency} size="sm" hidden={!i.amounts_visible || !ctx.canFinance} /></span>}
                {i.claim_deadline && <span suppressHydrationWarning>{t("compliance.claimBy", { date: formatDate(i.claim_deadline) })}</span>}
                {i.scrip_ref && <span className="mono">{i.scrip_ref}</span>}
              </div>
              {i.blockers.length > 0 && (
                <ul className="m-0 mt-1.5 flex list-none flex-col gap-1 p-0">
                  {i.blockers.map((b) => (
                    <li key={b.code} className="flex items-start gap-1.5 text-[12.5px] text-block-ink">
                      <span aria-hidden="true" className="mt-[7px] size-1.5 shrink-0 rounded-full bg-block" />
                      {b.message}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
