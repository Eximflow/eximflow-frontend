"use client";

// AGE-01 Receivables ageing — who owes what and how late, in invoice currency and base currency; secured vs not.
import Link from "next/link";
import { Fragment } from "react";
import { ErrorPanel } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { useT } from "@/lib/i18n";
import { Banner, Button, CurrencyPicker, EmptyState, MoneyText, Segmented, Select, Skeleton } from "@/components/ui";
import { ageingRows, BUCKET_ORDER, useAgeing, type AgeingAmount, type AgeingBase, type AgeingCurrency, type AgeingReport, type FxRateSource } from "@/lib/api/payments";
import * as D from "@/lib/api/payments/decimal";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import { Amount, MoneyTabs, useMainWidth, useMoneyT, useSetParams, useUrlFlag } from "../shared";

/** Which column sets the table shows: both when there is room, else the one the person picked. */
type Cols = { buckets: boolean; security: boolean };
/** Main-panel width from which buckets and the secured split fit side by side. */
const BOTH_FIT = 1500;

const SOURCES: FxRateSource[] = ["reference", "bank", "manual"];

export function AgeingScreen() {
  const t = useMoneyT();
  const common = useT("common");
  const [group] = useUrlFlag("group");
  const [onlyCurrency] = useUrlFlag("currency");
  const [source] = useUrlFlag("source");
  const [colsParam] = useUrlFlag("cols");
  const setParams = useSetParams();
  const roomy = useMainWidth() >= BOTH_FIT;
  const cols: Cols = roomy ? { buckets: true, security: true } : colsParam === "security" ? { buckets: false, security: true } : { buckets: true, security: false };
  const groupBy = group === "currency" ? null : "buyer";
  const report = useAgeing({ group_by: groupBy, currency: onlyCurrency ?? undefined, rate_source: (source as FxRateSource | null) ?? undefined, limit: 200 });
  const r = report.data;
  const rows = r ? ageingRows(r) : [];
  useBreadcrumb(t("ageing.title"));

  return (
    <div data-screen="AGE-01" className="flex min-w-0 flex-col">
      <PageHeader title={t("ageing.title")} meta={r ? <span className="max-md:hidden">{t("ageing.asOf", { date: formatDate(r.as_of, { day: "numeric", month: "short", year: "numeric" }) })}</span> : null} />
      <div className="border-b border-line-soft px-4 py-1.5 md:px-6">
        <MoneyTabs />
      </div>
      <PageBody>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink-2">{t("ageing.groupBy")}</span>
            <Segmented
              label={t("ageing.groupBy")}
              value={groupBy ?? "currency"}
              onChange={(v) => setParams({ group: v === "buyer" ? null : "currency" })}
              items={[
                { key: "buyer", label: t("ageing.buyer") },
                { key: "currency", label: t("ageing.none") },
              ]}
            />
          </div>
          {!roomy && (
            <div className="flex flex-col gap-1.5 max-lg:hidden">
              <span className="text-[13px] font-medium text-ink-2">{t("ageing.columns")}</span>
              <Segmented
                label={t("ageing.columns")}
                value={cols.security ? "security" : "buckets"}
                onChange={(v) => setParams({ cols: v === "security" ? "security" : null })}
                items={[
                  { key: "buckets", label: t("ageing.byAge") },
                  { key: "security", label: t("ageing.bySecurity") },
                ]}
              />
            </div>
          )}
          <div className="w-44">
            <CurrencyPicker label={t("ageing.onlyIn")} placeholder={t("ageing.allCurrencies")} value={onlyCurrency ?? ""} onChange={(v) => setParams({ currency: v || null })} />
          </div>
          <div className="w-44">
            <Select
              label={t("ageing.rateSource")}
              value={source ?? ""}
              onChange={(v) => setParams({ source: v || null })}
              options={[{ value: "", label: t("ageing.anySource") }, ...SOURCES.map((s) => ({ value: s, label: t(`ageing.source.${s}`) }))]}
            />
          </div>
        </div>

        {r && r.missing_rates.length > 0 && (
          <Banner tone="warn" className="mb-4" action={<Link href="/settings/fx-rates?new=1" className="text-[13px] font-medium text-ink underline underline-offset-2 hover:text-action">{t("ageing.addRate")}</Link>}>
            {t("ageing.missingRates", { currencies: r.missing_rates.join(", "), base: r.base_currency })}
          </Banner>
        )}

        {report.error && !report.isFetchNextPageError ? (
          <ErrorPanel error={report.error} onRetry={() => report.refetch()} />
        ) : !r ? (
          <Skeleton className="h-80 w-full" />
        ) : rows.length === 0 ? (
          <EmptyState drawing="inbox" title={t("ageing.emptyTitle")}>
            {t("ageing.empty")}
          </EmptyState>
        ) : (
          <>
            <AgeingTable report={r} rows={rows} cols={cols} />
            <AgeingCards report={r} rows={rows} />
            {report.isFetchNextPageError ? (
              <ErrorPanel error={report.error} onRetry={() => void report.fetchNextPage()} />
            ) : report.hasNextPage ? (
              <Button disabled={report.isFetching} onClick={() => void report.fetchNextPage()}>
                {common("actions.loadMore")}
              </Button>
            ) : null}
            <RatesUsed report={r} />
          </>
        )}
      </PageBody>
    </div>
  );
}

type Rows = ReturnType<typeof ageingRows>;

function Cell({ amounts, bucket, currency, visible }: { amounts: AgeingAmount[]; bucket: string; currency: string; visible: boolean }) {
  const a = amounts.find((x) => x.bucket === bucket);
  if (!a || a.count === 0) return <span className="text-ink-6">—</span>;
  return <Amount amount={a.amount} currency={currency} visible={visible} />;
}

function CurrencyCells({ c, visible, cols }: { c: AgeingCurrency; visible: boolean; cols: Cols }) {
  return (
    <>
      {cols.buckets && BUCKET_ORDER.map((b) => {
        const a = c.buckets.find((x) => x.bucket === b);
        return (
          <td key={b} className="px-2 pt-2 text-end">
            {!a || a.count === 0 ? <span className="text-ink-6">—</span> : <Amount amount={a.amount} currency={c.currency} visible={visible} size="sm" className={cn(b === "61_90" || b === "90_plus" ? "text-block-ink" : undefined)} />}
          </td>
        );
      })}
      <td className="px-2 pt-2 text-end">
        <Amount amount={c.total} currency={c.currency} visible={visible} size="sm" className="font-semibold" />
      </td>
      {cols.security && (
        <>
          <td className="px-2 pt-2 text-end">
            {c.secured && !D.isPositive(c.secured) ? <span className="text-ink-6">—</span> : <Amount amount={c.secured} currency={c.currency} visible={visible} size="sm" />}
          </td>
          <td className="px-2 pt-2 text-end">
            {c.unsecured && !D.isPositive(c.unsecured) ? <span className="text-ink-6">—</span> : <Amount amount={c.unsecured} currency={c.currency} visible={visible} size="sm" />}
          </td>
        </>
      )}
    </>
  );
}

function BaseCells({ base, visible, cols }: { base: AgeingBase | null; visible: boolean; cols: Cols }) {
  const t = useMoneyT();
  if (!base) return <td colSpan={(cols.buckets ? BUCKET_ORDER.length : 0) + 1 + (cols.security ? 2 : 0)} className="px-2 pb-2 text-end text-[11.5px] text-ink-4">{t("ageing.baseUnavailable")}</td>;
  return (
    <>
      {cols.buckets && BUCKET_ORDER.map((b) => {
        const a = base.buckets.find((x) => x.bucket === b);
        return (
          <td key={b} className="px-2 pb-2 text-end text-[11.5px] text-ink-4">
            {!a || !a.amount || a.count === 0 ? "" : <MoneyText amount={a.amount} currency={base.currency} size="sm" className="text-[11.5px] text-ink-4" />}
          </td>
        );
      })}
      <td className="px-2 pb-2 text-end text-[11.5px] font-medium text-ink-3">{visible && <MoneyText amount={base.total} currency={base.currency} size="sm" className="text-[11.5px] text-ink-3" />}</td>
      {cols.security && (
        <>
          <td className="px-2 pb-2 text-end text-[11.5px] text-ink-4">{visible && base.secured && D.isPositive(base.secured) && <MoneyText amount={base.secured} currency={base.currency} size="sm" className="text-[11.5px] text-ink-4" />}</td>
          <td className="px-2 pb-2 text-end text-[11.5px] text-ink-4">{visible && base.unsecured && D.isPositive(base.unsecured) && <MoneyText amount={base.unsecured} currency={base.currency} size="sm" className="text-[11.5px] text-ink-4" />}</td>
        </>
      )}
    </>
  );
}

function AgeingTable({ report, rows, cols }: { report: AgeingReport; rows: Rows; cols: Cols }) {
  const t = useMoneyT();
  const visible = report.amounts_visible;
  const grouped = !!report.group_by;
  return (
    <div role="region" tabIndex={0} aria-label={t("ageing.title")} className="overflow-x-auto rounded-card border border-line-soft bg-panel shadow-raise focus-visible:outline-2 focus-visible:outline-action max-lg:hidden">
      <table
        className={cn("w-full border-collapse text-[12.5px] tabular-nums", cols.buckets && cols.security ? "min-w-[1040px]" : cols.buckets ? "min-w-[760px]" : "min-w-[480px]")}
        data-cols={cols.buckets && cols.security ? "all" : cols.buckets ? "buckets" : "security"}
      >
        <caption className="sr-only">{t("ageing.title")}</caption>
        <thead className="sticky top-0 bg-subtle text-[12px] text-ink-4">
          <tr className="border-b border-line-soft">
            <th scope="col" className="sticky start-0 z-[1] bg-subtle px-2.5 py-2.5 text-start font-medium">
              {grouped ? t("ageing.buyer") : t("common.currency")}
            </th>
            {cols.buckets &&
              BUCKET_ORDER.map((b) => (
                <th key={b} scope="col" className="px-2 py-2.5 text-end font-medium">
                  {t(`bucket.${b}`)}
                </th>
              ))}
            <th scope="col" className="px-2 py-2.5 text-end font-medium text-ink-2">
              {t("ageing.total")}
            </th>
            {cols.security && (
              <>
                <th scope="col" className="px-2 py-2.5 text-end font-medium">
                  {t("ageing.secured")}
                </th>
                <th scope="col" className="px-2 py-2.5 text-end font-medium">
                  {t("ageing.unsecured")}
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Fragment key={row.key}>
              {row.currencies.map((c, i) => (
                <tr key={c.currency} className={cn(i === 0 && "border-t border-line-soft", "hover:bg-subtle/60")}>
                  {i === 0 ? (
                    <th scope="row" rowSpan={row.currencies.length + (grouped ? 1 : 0)} className="sticky start-0 z-[1] bg-panel px-3 py-2.5 text-start align-top font-medium shadow-[1px_0_0_var(--color-line-soft)]">
                      {/* 128 px: at 1024 the buckets table must fit beside a classic ~15 px scrollbar and wider Linux (CI) font metrics. */}
                      <span className="block max-w-32 truncate" title={row.label}>{row.label}</span>
                      {row.shares && <ShareBar shares={row.shares} />}
                    </th>
                  ) : null}
                  <CurrencyCells c={c} visible={visible} cols={cols} />
                </tr>
              ))}
              {grouped && (
                <tr>
                  <BaseCells base={row.base} visible={visible} cols={cols} />
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
        {grouped && (
          <tfoot className="border-t-2 border-line bg-subtle/70 font-medium">
            {report.totals.map((c, i) => (
              <tr key={c.currency}>
                {i === 0 && (
                  <th scope="row" rowSpan={report.totals.length + (report.base ? 1 : 0)} className="sticky start-0 z-[1] bg-subtle px-3 py-2.5 text-start align-top">
                    {t("ageing.total")}
                  </th>
                )}
                <CurrencyCells c={c} visible={visible} cols={cols} />
              </tr>
            ))}
            {report.base && (
              <tr>
                <BaseCells base={report.base} visible={visible} cols={cols} />
              </tr>
            )}
          </tfoot>
        )}
      </table>
    </div>
  );
}

function ShareBar({ shares }: { shares: Record<string, string> }) {
  const tone: Record<string, string> = { current: "bg-ink-5", "1_30": "bg-warn", "31_60": "bg-warn", "61_90": "bg-block/80", "90_plus": "bg-block" };
  return (
    <span aria-hidden="true" className="mt-1.5 flex h-1 w-36 overflow-hidden rounded-full bg-line/60">
      {BUCKET_ORDER.map((b) => (Number(shares[b]) > 0 ? <span key={b} className={tone[b]} style={{ width: `${shares[b]}%` }} /> : null))}
    </span>
  );
}

function AgeingCards({ report, rows }: { report: AgeingReport; rows: Rows }) {
  const t = useMoneyT();
  const visible = report.amounts_visible;
  return (
    <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 md:grid-cols-2 lg:hidden">
      {rows.map((row) => (
        <li key={row.key} className="rounded-card border border-line-soft bg-panel p-4 shadow-raise">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[14px] font-semibold">{row.label}</span>
          </div>
          {row.shares && <ShareBar shares={row.shares} />}
          {row.currencies.map((c) => (
            <dl key={c.currency} className="m-0 mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[13px]">
              {BUCKET_ORDER.map((b) => (
                <Fragment key={b}>
                  <dt className="text-ink-4">{t(`bucket.${b}`)}</dt>
                  <dd className="m-0 text-end">
                    <Cell amounts={c.buckets} bucket={b} currency={c.currency} visible={visible} />
                  </dd>
                </Fragment>
              ))}
              <dt className="border-t border-line-soft pt-1.5 font-medium">{t("ageing.total")}</dt>
              <dd className="m-0 border-t border-line-soft pt-1.5 text-end font-semibold">
                <Amount amount={c.total} currency={c.currency} visible={visible} />
              </dd>
              <dt className="text-ink-4">{t("ageing.secured")}</dt>
              <dd className="m-0 text-end">
                <Amount amount={c.secured} currency={c.currency} visible={visible} />
              </dd>
              <dt className="text-ink-4">{t("ageing.unsecured")}</dt>
              <dd className="m-0 text-end">
                <Amount amount={c.unsecured} currency={c.currency} visible={visible} />
              </dd>
            </dl>
          ))}
          {row.base?.total && (
            <p className="m-0 mt-2 text-end text-[12px] text-ink-4">
              {t("ageing.inBase")} <MoneyText amount={row.base.total} currency={row.base.currency} size="sm" />
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

function RatesUsed({ report }: { report: AgeingReport }) {
  const t = useMoneyT();
  if (!report.rates.length) return null;
  return (
    <section aria-labelledby="ageing-rates" className="mt-5">
      <h2 id="ageing-rates" className="eyebrow m-0 mb-2">
        {t("ageing.ratesUsed")}
      </h2>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {report.rates.map((r) => (
          <li key={r.fx_rate_id} className="rounded-chip border border-line-soft bg-panel px-2.5 py-1.5 text-[12.5px]">
            <span className="mono font-medium">
              1 {r.currency} = {r.rate} {report.base_currency}
            </span>
            <span className="ms-2 text-ink-4">
              {formatDate(r.rate_date)} · {t(`ageing.source.${r.source}`)}
              {r.inverse && ` · ${t("ageing.inverse")}`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
