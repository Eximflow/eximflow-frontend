"use client";

// Why an invoice can't be issued yet: every unmet tax requirement in plain words, each with the place to fix it.
import Link from "next/link";
import { Callout } from "@/components/ui";
import type { FinalizeProblem } from "@/lib/api/invoices";
import { formatDate } from "@/lib/format";
import { useMoneyT } from "../shared";

export function FinalizeProblems({ problems, customerId, onAddEInvoice, onPickTreatment, className }: { problems: FinalizeProblem[]; customerId: string; onAddEInvoice: () => void; onPickTreatment?: () => void; className?: string }) {
  const t = useMoneyT();
  const link = "hit-y text-[13px] font-medium text-ink underline underline-offset-2 hover:text-action";
  return (
    <Callout tone="block" title={t("taxTreatment.problems.title")} className={className}>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {problems.map((p, i) => {
          const reg = p.registration ?? "";
          const buyer = p.buyer_id ?? "";
          const scheme = p.label ?? p.scheme ?? "";
          const text =
            p.kind === "treatment_missing"
              ? t("taxTreatment.problems.treatment_missing")
              : p.kind === "registration_missing"
                ? t("taxTreatment.problems.registration_missing", { registration: reg })
                : p.kind === "registration_expired"
                  ? t("taxTreatment.problems.registration_expired", { registration: reg, date: p.valid_to ? formatDate(p.valid_to, { day: "numeric", month: "short", year: "numeric" }, "UTC") : "" })
                  : p.kind === "buyer_id_missing"
                    ? t("taxTreatment.problems.buyer_id_missing", { id: buyer })
                    : p.kind === "buyer_id_invalid"
                      ? t("taxTreatment.problems.buyer_id_invalid", { id: buyer, value: p.value ?? "" })
                      : t("taxTreatment.problems.e_invoice_reference_missing", { scheme });
          const fix =
            p.kind === "treatment_missing" ? (
              onPickTreatment ? (
                <button type="button" onClick={onPickTreatment} className={link}>
                  {t("taxTreatment.problems.fixTreatment")}
                </button>
              ) : null
            ) : p.kind === "registration_missing" || p.kind === "registration_expired" ? (
              <Link href="/settings/registrations" className={link}>
                {t("taxTreatment.problems.fixRegistration")}
              </Link>
            ) : p.kind === "e_invoice_reference_missing" ? (
              <button type="button" onClick={onAddEInvoice} className={link}>
                {t("taxTreatment.problems.fixEInvoice")}
              </button>
            ) : (
              <Link href={`/parties/${customerId}/overview`} className={link}>
                {t("taxTreatment.problems.fixBuyer")}
              </Link>
            );
          return (
            <li key={`${p.kind}-${i}`} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-ink-2">{text}</span>
              {fix}
              {p.fact_status === "to_verify" && <span className="text-[12px] text-ink-4">{t("taxTreatment.toVerify")}</span>}
            </li>
          );
        })}
      </ul>
    </Callout>
  );
}
