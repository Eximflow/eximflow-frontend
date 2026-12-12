"use client";

// HOM-04 Money at risk: the deterministic list of money about to be lost or left unclaimed (the manual twin of #248).
import { useCallback, useMemo, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { isApiError } from "@/lib/api/core/errors";
import { grandTotalCount, kindsFromParams, paramsWithKinds, toggleKind, type MoneyAtRisk, type MoneyAtRiskKind } from "@/lib/api/money-at-risk";
import { useMoneyAtRisk, useRefreshMoneyAtRisk } from "@/lib/api/money-at-risk/hooks";
import { useAiFeature } from "@/lib/api/me/ai-features"; // #248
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
import { DraftNextStep } from "./draft-dialog"; // #248
import { KindTabs } from "./kind-tabs";
import { AiSentence, OrderToggle, orderFromParams, paramsWithOrder } from "./order-toggle"; // #248
import { RatesFooter } from "./rates-footer";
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
  const enabled = ready && canRead;
  // #248: the AI's order is the person's choice (`?order=ai`), offered only when the collections feature is on.
  const aiGate = useAiFeature("collections");
  const order = orderFromParams(params) === "ai" && (aiGate.loading || aiGate.enabled) ? "ai" : "default";
  const q = useMoneyAtRisk({ kinds, order }, { enabled });
  // The chip row always shows every kind's own count and total: those come from the unfiltered list (the server
  // counts the filtered items only), which is the same query as the owner dashboard card's.
  const everything = useMoneyAtRisk({}, { enabled });
  const refresh = useRefreshMoneyAtRisk();
  const ownerT = useOwnerT();
  const data = q.data;

  const setKinds = useCallback(
    (next: MoneyAtRiskKind[]) => {
      const qs = paramsWithKinds(params, next);
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  // #248
  const setOrder = (next: "default" | "ai") => {
    const qs = paramsWithOrder(params, next);
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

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
      meta={
        data ? (
          <span>
            <span data-as-of="">{t("asOf", { date: dayText(data.as_of) })}</span>
            {" · "}
            <span data-last-checked="">{t("lastChecked", { when: formatRelative(data.generated_at) })}</span>
          </span>
        ) : undefined
      }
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
    const shown = data.items.length;
    // The server counts every line in its totals, even when the list is cut short.
    const listed = data.kinds.reduce((n, k) => n + k.count, 0); // every line, caution lines too (the truncation sentence)
    // Only kinds the grand total leaves out are picked: the total area says so instead of "nothing at risk" and "0 items".
    const onlyCounted = filtered && data.kinds.filter((k) => kinds.includes(k.kind)).every((k) => !k.in_grand_total);
    const count = onlyCounted ? listed : grandTotalCount(data.kinds);
    const chips = (everything.data ?? data).kinds;
    body = (
      <>
        {refresh.isError && isApiError(refresh.error, "forbidden") && <ErrorPanel error={refresh.error} compact />}
        <section aria-label={t("total")} data-block="totals" className="grid grid-cols-1 gap-4 rounded-card border border-hairline bg-panel p-4 shadow-raise md:grid-cols-3 md:px-[18px]">
          <Fact label={t(filtered ? "totalSelected" : "total")}>
            {onlyCounted ? (
              <span data-counted-above="" className="text-[15px] font-medium text-ink-2">{t("alreadyCounted")}</span>
            ) : (
              <MoneyFigureText figure={data.total} baseCurrency={data.base_currency} size="lg" empty={t("nothingTitle")} />
            )}
          </Fact>
          {data.recovered && (
            <Fact label={t(filtered ? "recoveredSelected" : "recovered", { date: dayText(data.recovered_since) })}>
              <div data-recovered="">
                <MoneyFigureText figure={data.recovered} baseCurrency={data.base_currency} empty={ownerT("figure.none")} />
              </div>
            </Fact>
          )}
          <Fact label={t("listLabel")}>
            <span data-count="" className="text-[13px] text-ink-3">{t("items", { count })}</span>
          </Fact>
        </section>
        <KindTabs kinds={chips} baseCurrency={data.base_currency} selected={kinds} onToggle={(k) => setKinds(toggleKind(kinds, k))} onClear={() => setKinds([])} />
        {/* #248 */}
        {data.ai && aiGate.enabled && <OrderToggle order={order} ai={data.ai} onChange={setOrder} />}
        {data.items.length === 0 ? (
          filtered ? (
            <ListEmpty title={t("nothingKindTitle")} filtered={false} primary={{ label: t("nothingKindClear"), onClick: () => setKinds([]) }} />
          ) : (
            <ListEmpty title={t("nothingTitle")} body={t("nothingBody", { when: formatRelative(data.generated_at) })} />
          )
        ) : (
          <ul aria-label={t("listLabel")} aria-busy={q.isPlaceholderData} className="m-0 flex list-none flex-col gap-3 p-0">
            {data.items.map((line) => (
              <RiskRow
                key={line.key}
                line={line}
                baseCurrency={data.base_currency}
                actions={renderActions?.(line) ?? (canWrite ? <DraftNextStep line={line} /> : undefined)}
                aside={data.ai && aiGate.enabled ? <AiSentence line={line} /> : undefined}
              />
            ))}
          </ul>
        )}
        {data.truncated && <p data-truncated="" className="m-0 text-center text-[12.5px] text-ink-4">{t("truncated", { shown, count: listed })}</p>}
        <RatesFooter rates={data.rates} missing_rates={data.missing_rates} base_currency={data.base_currency} />
      </>
    );
  }

  return (
    <div data-screen="HOM-04-risk" className="flex min-w-0 flex-col">
      {header}
      <PageBody className="gap-4 md:gap-5">{body}</PageBody>
    </div>
  );
}
