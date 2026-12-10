"use client";

// PAY-01: this month's realised exchange gain/loss, from the report (server figures, formatted only).
import Link from "next/link";
import { ErrorPanel } from "@/components/patterns";
import { Card, IconArrowRight, Skeleton } from "@/components/ui";
import { useRealisedFx } from "@/lib/api/fx-rates";
import { useMoneyAccess, useWorkspaceDay } from "../shared";
import { GainText, LossText, REALISED_TAB_HREF, useRealisedT } from "./shared";

export function RealisedFxCard() {
  const { canRead } = useMoneyAccess();
  if (!canRead) return null;
  return <CardBody />;
}

function CardBody() {
  const t = useRealisedT();
  const { today, ready } = useWorkspaceDay();
  const q = useRealisedFx({ date_from: `${today.slice(0, 8)}01`, date_to: today, group_by: "month" }, { enabled: ready });
  const r = q.data;
  return (
    <Card className="p-4 md:p-5" data-testid="realised-fx-card">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="m-0 text-[15px] font-semibold">{t("card.title")}</h2>
        <Link href={REALISED_TAB_HREF} className="hit-y inline-flex items-center gap-1 text-[13px] font-medium text-action hover:underline touch:min-h-11">
          {t("card.open")}
          <IconArrowRight size={14} className="rtl:-scale-x-100" />
        </Link>
      </div>
      {q.error ? (
        <ErrorPanel error={q.error} onRetry={() => void q.refetch()} compact />
      ) : !r ? (
        <Skeleton className="h-16 w-full" />
      ) : r.totals.count === 0 ? (
        <p className="m-0 text-[13px] text-ink-4">{t("card.empty")}</p>
      ) : (
        <>
          <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-0.5">
              <dt className="text-[12px] text-ink-4">{t("card.net")}</dt>
              <dd className="m-0 text-[17px] font-semibold">
                <GainText amount={r.totals.net} currency={r.base_currency} />
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-[12px] text-ink-4">{t("card.gains")}</dt>
              <dd className="m-0 text-[14px]">
                <GainText amount={r.totals.gains} currency={r.base_currency} />
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-[12px] text-ink-4">{t("card.losses")}</dt>
              <dd className="m-0 text-[14px]">
                <LossText amount={r.totals.losses} currency={r.base_currency} />
              </dd>
            </div>
          </dl>
          {r.totals.missing > 0 && <p className="m-0 mt-3 text-[12px] font-medium text-warn-ink">{t("card.missing", { count: r.totals.missing })}</p>}
        </>
      )}
    </Card>
  );
}
