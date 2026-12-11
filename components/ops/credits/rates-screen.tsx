"use client";

// OPS-03 How credits are counted (platform console): the rate card, read-only in V1.
import Link from "next/link";
import { useCreditRates } from "@/lib/api/ops/credits";
import type { Meter, OpsCreditRate } from "@/lib/api/ops/types";
import { useT } from "@/lib/i18n";
import { Card, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { ShellIcon } from "@/components/shell/nav-icons";
import { formatCredits, formatOpsDate } from "../insights/shared";

/** The nine meters in ADR 0210 §9 order, so the card doesn't depend on the API's row order. */
const METER_ORDER: readonly Meter[] = ["document_pages_read", "messages_analysed", "ai_drafts", "autonomous_actions", "assistant_questions", "voice_minutes", "ai_managed_records", "external_agent_calls", "tracked_containers"];
const byMeter = (a: OpsCreditRate, b: OpsCreditRate) => METER_ORDER.indexOf(a.meter) - METER_ORDER.indexOf(b.meter);

export function RatesScreen() {
  const t = useT("ops");
  const q = useCreditRates();
  return (
    <div data-screen="OPS-03-rates" className="flex flex-col gap-5">
      <Link href="/ops/credits" className="inline-flex h-11 w-fit items-center gap-1 text-[13px] text-action-hover hover:underline shell:h-auto">
        <ShellIcon name="arrowLeft" size={14} aria-hidden="true" />
        {t("credits.rates.back")}
      </Link>
      <div className="min-w-0">
        <h1 className="m-0 text-[22px] font-semibold tracking-[-0.015em] text-ink">{t("credits.rates.title")}</h1>
        <p className="m-0 mt-1 text-[13.5px] text-ink-3">{t("credits.rates.intro")}</p>
      </div>
      {q.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" data-testid="ops-credits-loading">
          <Skeleton className="h-[48px]" rounded="card" />
          <Skeleton className="h-[48px]" rounded="card" />
          <Skeleton className="h-[48px]" rounded="card" />
        </div>
      ) : q.isError && !q.data ? (
        <Card>
          <ErrorState title={t("credits.rates.error")} error={q.error} onRetry={() => q.refetch()} />
        </Card>
      ) : q.data.current.length === 0 ? (
        <Card>
          <EmptyState title={t("credits.rates.empty")} drawing="chart" compact />
        </Card>
      ) : (
        <RateCard rates={[...q.data.current].sort(byMeter)} />
      )}
    </div>
  );
}

function RateCard({ rates }: { rates: OpsCreditRate[] }) {
  const t = useT("ops");
  return (
    <div>
      <Card className="overflow-x-auto max-shell:hidden">
        <table className="w-full border-collapse text-[13px]" aria-label={t("credits.rates.label")}>
          <thead>
            <tr className="border-b border-hairline bg-subtle text-start">
              {(["meter", "perUnit", "effective"] as const).map((h) => (
                <th key={h} scope="col" className="whitespace-nowrap px-3 py-2 text-start font-medium text-ink-3">
                  {t(`credits.rates.${h}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rates.map((r) => (
              <tr key={r.meter} data-meter={r.meter} className="border-b border-hairline last:border-b-0">
                <td className="px-3 py-2.5 font-medium text-ink">{t(`workspace.meterName.${r.meter}`)}</td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink-2">{formatCredits(r.credits_per_unit)}</td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink-2">{formatOpsDate(r.effective_from)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <ul className="m-0 flex list-none flex-col gap-3 p-0 shell:hidden" aria-label={t("credits.rates.label")}>
        {rates.map((r) => (
          <li key={r.meter} data-meter={r.meter} className="rounded-card border border-hairline bg-panel p-4 shadow-raise">
            <div className="font-medium text-ink">{t(`workspace.meterName.${r.meter}`)}</div>
            <div className="mt-2 grid grid-cols-1 gap-y-1 text-[12.5px] text-ink-2">
              <div className="tabular-nums">
                {t("credits.rates.perUnit")}: {formatCredits(r.credits_per_unit)}
              </div>
              <div className="tabular-nums text-ink-3">
                {t("credits.rates.effective")}: {formatOpsDate(r.effective_from)}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
