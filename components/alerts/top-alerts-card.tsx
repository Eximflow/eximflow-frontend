"use client";

import Link from "next/link";
import { TOP_ALERTS, NO_FILTERS, type AlertItem } from "@/lib/api/alerts";
import { useAlerts } from "@/lib/api/alerts/hooks";
import { usePermission, usePermissions } from "@/lib/permissions";
import { Tile } from "@/components/operations/shared";
import { ErrorPanel, ListEmpty } from "@/components/patterns";
import { AlertAmount, dueText, SeverityLabel } from "./alert-parts";
import { useAlertsT } from "./use-alerts-t";

/**
 * The owner dashboard's "Top alerts": the five most urgent, in the server's order (its own query, so a failing
 * card shows its own error and never breaks the dashboard). Absent without `trade:read`.
 */
export function TopAlertsCard({ className }: { className?: string }) {
  const t = useAlertsT();
  const { ready } = usePermissions();
  const canRead = usePermission("trade:read");
  const list = useAlerts(NO_FILTERS, { limit: TOP_ALERTS, enabled: ready && canRead });
  if (ready && !canRead) return null;
  const total = list.first?.counts.total;
  const items: AlertItem[] = list.items.slice(0, TOP_ALERTS);
  return (
    <Tile title={t("card.title")} href={total === undefined ? null : "/alerts"} hrefLabel={total === undefined ? undefined : t("card.viewAll", { total })} className={className} data-block="top-alerts">
      {list.query.isError ? (
        <ErrorPanel error={list.query.error} onRetry={() => void list.query.refetch()} compact />
      ) : !ready || list.query.isLoading ? (
        <div role="status" aria-busy="true" aria-label={t("card.loading")} className="flex flex-col gap-2" data-top-loading="">
          {Array.from({ length: TOP_ALERTS }, (_, i) => (
            <span key={i} className="skeleton h-9 w-full" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <ListEmpty title={t("empty.title")} className="py-6" />
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
          {items.map((a) => {
            const due = dueText(t, a);
            return (
              <li key={a.key} data-top-alert={a.key} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <SeverityLabel item={a} />
                  {a.subject.href ? <Link href={a.subject.href} dir="auto" className="hit inline-flex min-w-0 text-[13.5px] font-medium leading-5 touch:min-h-11 touch:items-center">
                    <span className="break-words">{a.title}</span>
                  </Link> : <span className="break-words">{a.title}</span>}
                </div>
                <div className="flex min-w-0 flex-col items-end gap-0.5 max-md:items-start">
                  <AlertAmount item={a} />
                  {due && <span className={`text-[12.5px] ${(a.days_left ?? 0) < 0 ? "font-medium text-block-ink" : "text-ink-3"}`}>{due}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Tile>
  );
}
