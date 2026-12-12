"use client";

// HOM-04 Alerts: everything that needs attention, one row per record. Alerts are the server's; here a person
// filters them, snoozes one (it comes back by itself) or hands it to a member.
import { useCallback, useMemo, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { filtersFromParams, hasFilters, NO_FILTERS, paramsWithFilters, type AlertCounts, type AlertFilters, type AlertItem } from "@/lib/api/alerts";
import { useAlerts } from "@/lib/api/alerts/hooks";
import { usePermission, usePermissions } from "@/lib/permissions";
import { TileSkeleton } from "@/components/operations/shared";
import { ErrorPanel, ListEmpty, NoAccess } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { Button, Pill } from "@/components/ui";
import { AlertFilterBar } from "./alert-filters";
import { AlertRow } from "./alert-row";
import { useAlertsT, type AlertsT } from "./use-alerts-t";

function Skeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="flex flex-col gap-3.5">
      <TileSkeleton lines={1} className="h-[88px]" />
      <TileSkeleton lines={1} className="h-[88px]" />
      <TileSkeleton lines={1} className="h-[88px]" />
    </div>
  );
}

/** Critical / warning / info / assigned to you / snoozed, from the list's own `counts` (they follow the filters). */
function CountChips({ counts, t }: { counts: AlertCounts; t: AlertsT }) {
  const chips = [
    { id: "critical", tone: "block", text: t("counts.critical", { count: counts.critical }) },
    { id: "warning", tone: "warn", text: t("counts.warning", { count: counts.warning }) },
    { id: "info", tone: "neutral", text: t("counts.info", { count: counts.info }) },
    { id: "assigned", tone: "info", text: t("counts.assignedToYou", { count: counts.assigned_to_me }) },
    { id: "snoozed", tone: "neutral", text: t("counts.snoozed", { count: counts.snoozed }) },
  ] as const;
  return (
    <ul aria-label={t("counts.label")} data-counts="" className="m-0 flex list-none flex-wrap gap-2 p-0">
      {chips.map((c) => (
        <li key={c.id} data-count={c.id}>
          <Pill tone={c.tone}>{c.text}</Pill>
        </li>
      ))}
    </ul>
  );
}

export function AlertsScreen() {
  const t = useAlertsT();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { ready } = usePermissions();
  const canRead = usePermission("trade:read");
  const filters = useMemo(() => filtersFromParams(params), [params]);
  const list = useAlerts(filters, { enabled: ready && canRead });
  const counts = list.first?.counts;

  const setFilters = useCallback(
    (next: AlertFilters) => {
      const qs = paramsWithFilters(params, next);
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  // Pages never overlap, but a refetch between two "Show more" clicks can: keep the first of each key.
  const items = useMemo(() => [...new Map(list.items.map((a) => [a.key, a] as const)).values()] as AlertItem[], [list.items]);

  // The count chips and the filter bar stay mounted while the list reloads (a remount would drop focus and close the
  // phone filter sheet on every change); only the list region swaps for the skeleton.
  const loading = !ready || list.query.isLoading;
  const failed = list.query.isError && items.length === 0;
  const settledEmpty = !loading && !failed && items.length === 0;

  let region: ReactNode;
  if (failed) region = <ErrorPanel error={list.query.error} onRetry={() => void list.query.refetch()} />;
  else if (loading) region = <Skeleton label={t("loading")} />;
  else if (items.length === 0) {
    region = hasFilters(filters) ? (
      <div data-empty="filtered" className="flex flex-col items-center gap-3 rounded-card border border-hairline bg-panel px-6 py-14 text-center">
        <p className="m-0 text-[15px] font-semibold">{t("empty.filtered")}</p>
        <Button variant="secondary" className="max-md:min-h-11" onClick={() => setFilters(NO_FILTERS)}>
          {t("filters.clear")}
        </Button>
      </div>
    ) : (
      <div data-empty="none" className="rounded-card border border-hairline bg-panel">
        <ListEmpty title={t("empty.title")} />
      </div>
    );
  } else {
    region = (
      <>
        <ul aria-label={t("listLabel")} className="m-0 flex list-none flex-col gap-3 p-0">
          {items.map((a) => (
            <AlertRow key={a.key} item={a} />
          ))}
        </ul>
        {list.hasMore && (
          <div className="flex justify-center">
            <Button variant="secondary" className="max-md:min-h-11" loading={list.isLoadingMore} onClick={() => void list.loadMore()}>
              {t("more")}
            </Button>
          </div>
        )}
      </>
    );
  }

  const body: ReactNode =
    ready && !canRead ? (
      <NoAccess permission="trade:read" />
    ) : (
      <>
        {counts && <CountChips counts={counts} t={t} />}
        <AlertFilterBar filters={filters} onChange={setFilters} t={t} clearable={!settledEmpty} />
        {region}
      </>
    );

  return (
    <div data-screen="HOM-04-alerts" className="flex min-w-0 flex-col">
      <PageHeader title={t("title")} />
      <PageBody className="gap-4 md:gap-5">{body}</PageBody>
    </div>
  );
}
