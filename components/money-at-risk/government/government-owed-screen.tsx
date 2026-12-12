"use client";

// HOM-04 Owed by the government: what the government owes the business, by programme, oldest first (read-only; a view over money at risk).
import { useCallback, useMemo, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { isApiError } from "@/lib/api/core/errors";
import { useGovernmentOwed } from "@/lib/api/government-owed/hooks";
import { groupsFromParams, paramsWithGroups, toggleGroup } from "@/lib/api/government-owed/logic";
import { formatRelative } from "@/lib/format";
import { usePermission, usePermissions } from "@/lib/permissions";
import { dayText, Fact } from "@/components/dashboard/owner/shared";
import { MoneyFigureText } from "@/components/dashboard/owner/money-figure";
import { TileSkeleton } from "@/components/operations/shared";
import { ErrorPanel, ListEmpty, NoAccess } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { RatesFooter } from "../rates-footer";
import { GovernmentOwedRow } from "./government-owed-row";
import { GroupTabs } from "./group-tabs";
import { useGovernmentT } from "./use-government-t";

function Skeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="flex flex-col gap-3.5">
      <TileSkeleton lines={1} className="h-[110px]" />
      <TileSkeleton lines={1} className="h-[72px]" />
      <TileSkeleton className="h-[130px]" lines={2} />
      <TileSkeleton className="h-[130px]" lines={2} />
    </div>
  );
}

export function GovernmentOwedScreen() {
  const t = useGovernmentT();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { ready } = usePermissions();
  const canRead = usePermission("finance:read");
  const groups = useMemo(() => groupsFromParams(params), [params]);
  const q = useGovernmentOwed(groups, { enabled: ready && canRead });
  const data = q.data;

  const setGroups = useCallback(
    (next: string[]) => {
      const qs = paramsWithGroups(params, next);
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  const header = (
    <PageHeader
      title={t("title")}
      meta={data ? <span data-as-of="">{t("asOf", { date: dayText(data.as_of) })}</span> : undefined}
    />
  );

  let body: ReactNode;
  if ((ready && !canRead) || (q.isError && isApiError(q.error, "forbidden"))) body = <NoAccess permission="finance:read" />;
  else if (q.isError) body = <ErrorPanel error={q.error} onRetry={() => void q.refetch()} />;
  else if (!data) body = <Skeleton label={t("loading")} />;
  else {
    const filtered = groups.length > 0;
    body = (
      <>
        <section aria-label={t("total")} data-block="totals" className="grid grid-cols-1 gap-4 rounded-card border border-hairline bg-panel p-4 shadow-raise md:grid-cols-2 md:px-[18px]">
          <Fact label={t(filtered ? "totalSelected" : "total")}>
            <MoneyFigureText figure={data.total} baseCurrency={data.base_currency} size="lg" empty={filtered ? "—" : t("nothingTitle")} />
          </Fact>
          <Fact label={t("listLabel")}>
            <span data-count="" className="text-[13px] text-ink-3">{t("items", { count: data.count })}</span>
          </Fact>
        </section>
        <GroupTabs groups={data.groups} baseCurrency={data.base_currency} selected={groups} onToggle={(g) => setGroups(toggleGroup(groups, g))} onClear={() => setGroups([])} />
        {data.items.length === 0 ? (
          filtered ? (
            <ListEmpty title={t("nothingGroupTitle")} filtered={false} primary={{ label: t("nothingGroupClear"), onClick: () => setGroups([]) }} />
          ) : (
            <ListEmpty title={t("nothingTitle")} body={t("nothingBody", { when: formatRelative(data.generated_at) })} />
          )
        ) : (
          <ul aria-label={t("listLabel")} aria-busy={q.isPlaceholderData} className="m-0 flex list-none flex-col gap-3 p-0">
            {data.items.map((line) => (
              <GovernmentOwedRow key={line.key} line={line} baseCurrency={data.base_currency} />
            ))}
          </ul>
        )}
        {data.truncated && <p data-truncated="" className="m-0 text-center text-[12.5px] text-ink-4">{t("truncated", { shown: data.items.length })}</p>}
        <RatesFooter rates={data.rates} missing_rates={data.missing_rates} base_currency={data.base_currency} />
      </>
    );
  }

  return (
    <div data-screen="HOM-04-government" className="flex min-w-0 flex-col">
      {header}
      <PageBody className="gap-4 md:gap-5">{body}</PageBody>
    </div>
  );
}
