"use client";

// HOM-04 Money at risk: the deterministic list of money about to be lost or left unclaimed (the manual twin of #248).
import { useCallback, useMemo, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { isApiError } from "@/lib/api/core/errors";
import { kindsFromParams, MAX_ITEMS, paramsWithKinds, toggleKind, type MoneyAtRisk, type MoneyAtRiskKind } from "@/lib/api/money-at-risk";
import { useMoneyAtRisk, useRefreshMoneyAtRisk } from "@/lib/api/money-at-risk/hooks";
import { formatRelative } from "@/lib/format";
import { usePermission, usePermissions } from "@/lib/permissions";
import { dayText, Fact } from "@/components/dashboard/owner/shared";
import { MoneyFigureText } from "@/components/dashboard/owner/money-figure";
import { useOwnerT } from "@/components/dashboard/owner/use-owner-t";
import { TileSkeleton } from "@/components/operations/shared";
import { ErrorPanel, ListEmpty, NoAccess } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { Button, useToast } from "@/components/ui";
import { IconRefresh } from "@/components/ui/icons";
import { KindTabs } from "./kind-tabs";
import { RiskRow } from "./risk-row";
import { useMoneyT } from "./use-money-t";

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

/** The owner dashboard's "rates used" lines, for the rates this list used. */
function RatesFooter({ d }: { d: MoneyAtRisk }) {
  const t = useOwnerT();
  return (
    <footer data-block="rates" className="flex flex-col gap-1.5 rounded-card border border-hairline bg-panel px-4 py-3 text-[12.5px] text-ink-3 md:px-[18px]">
      <h2 className="m-0 text-[13px] font-medium text-ink-3">{t("rates.title")}</h2>
      {d.rates.length === 0 ? (
        <p className="m-0">{t("rates.none", { base: d.base_currency })}</p>
      ) : (
        <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0">
          {d.rates.map((r) => (
            <li key={`${r.currency}-${r.rate_date}-${r.basis}`} className="mono tabular">
              {t("rates.line", { currency: r.currency, rate: r.rate, date: dayText(r.rate_date), basis: r.basis_label })}
            </li>
          ))}
        </ul>
      )}
      {d.missing_rates.length > 0 && (
        <p role="note" className="m-0 text-warn-ink">
          {t("rates.missing", { currencies: d.missing_rates.join(", ") })}
        </p>
      )}
    </footer>
  );
}

export function MoneyAtRiskScreen({ renderActions }: { renderActions?: (line: MoneyAtRisk["items"][number]) => ReactNode } = {}) {
  const t = useMoneyT();
  const toast = useToast();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { ready } = usePermissions();
  const canRead = usePermission("finance:read");
  const canWrite = usePermission("finance:write");
  const kinds = useMemo(() => kindsFromParams(params), [params]);
  const q = useMoneyAtRisk(kinds, { enabled: ready && canRead });
  const refresh = useRefreshMoneyAtRisk(kinds);
  const data = q.data;

  const setKinds = useCallback(
    (next: MoneyAtRiskKind[]) => {
      const qs = paramsWithKinds(params, next);
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  const checkAgain = () => {
    refresh.mutate(
      { query: kinds.length ? { kind: [...kinds] } : {}, idempotencyKey: false },
      {
        onSuccess: () => toast(t("checked"), { tone: "ok" }),
        onError: (e) => {
          if (!isApiError(e, "forbidden")) toast(e.message, { tone: "block" });
        },
      },
    );
  };

  const header = (
    <PageHeader
      title={t("title")}
      meta={data ? <span data-last-checked="">{t("lastChecked", { when: formatRelative(data.generated_at) })}</span> : undefined}
      actions={
        canWrite && data ? (
          <Button variant="secondary" icon={<IconRefresh size={14} />} loading={refresh.isPending} onClick={checkAgain}>
            {refresh.isPending ? t("checking") : t("checkAgain")}
          </Button>
        ) : undefined
      }
    />
  );

  let body: ReactNode;
  if (ready && !canRead) body = <NoAccess permission="finance:read" />;
  else if (q.isError) body = <ErrorPanel error={q.error} onRetry={() => void q.refetch()} />;
  else if (!data) body = <Skeleton label={t("loading")} />;
  else {
    const filtered = kinds.length > 0;
    body = (
      <>
        {refresh.isError && isApiError(refresh.error, "forbidden") && <ErrorPanel error={refresh.error} compact />}
        <section aria-label={t("total")} data-block="totals" className="grid grid-cols-1 gap-4 rounded-card border border-hairline bg-panel p-4 shadow-raise md:grid-cols-3 md:px-[18px]">
          <Fact label={t("total")}>
            <MoneyFigureText figure={data.total} baseCurrency={data.base_currency} size="lg" empty={t("nothingTitle")} />
          </Fact>
          {data.recovered && (
            <Fact label={t("recovered", { date: dayText(data.recovered_since) })}>
              <div data-recovered="">
                <MoneyFigureText figure={data.recovered} baseCurrency={data.base_currency} />
              </div>
            </Fact>
          )}
          <Fact label={t("asOf", { date: dayText(data.as_of) })}>
            <span className="text-[13px] text-ink-3">{t("items", { count: data.items.length })}</span>
          </Fact>
        </section>
        <KindTabs kinds={data.kinds} baseCurrency={data.base_currency} selected={kinds} onToggle={(k) => setKinds(toggleKind(kinds, k))} onClear={() => setKinds([])} />
        {data.items.length === 0 ? (
          filtered ? (
            <ListEmpty title={t("nothingKindTitle")} filtered={false} primary={{ label: t("nothingKindClear"), onClick: () => setKinds([]) }} />
          ) : (
            <ListEmpty title={t("nothingTitle")} body={t("nothingBody", { when: formatRelative(data.generated_at) })} />
          )
        ) : (
          <ul aria-label={t("listLabel")} className="m-0 flex list-none flex-col gap-3 p-0">
            {data.items.map((line) => (
              <RiskRow key={line.key} line={line} baseCurrency={data.base_currency} actions={renderActions?.(line)} />
            ))}
          </ul>
        )}
        {data.truncated && <p data-truncated="" className="m-0 text-center text-[12.5px] text-ink-4">{t("truncated")}</p>}
        <RatesFooter d={data} />
      </>
    );
  }

  return (
    <div data-screen="HOM-04-risk" data-max-items={MAX_ITEMS} className="flex min-w-0 flex-col">
      {header}
      <PageBody className="gap-4 md:gap-5">{body}</PageBody>
    </div>
  );
}
