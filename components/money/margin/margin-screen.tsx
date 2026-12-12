"use client";

// MRG-01 Shipment margin — costed (cost sheet) vs actual (bills, bank charges, FX, incentives) for one shipment.
import { useBreadcrumb } from "@/components/shell/shell-context";
import Link from "next/link";
import { ErrorPanel } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { Banner, Callout, Card, EmptyState, HiddenForRole, MoneyText, Select, Skeleton } from "@/components/ui";
import { marginVariance, useSalesOrderMargin, useShipmentMargin, useShipmentRefs, type MarginLine, type MarginRead } from "@/lib/api/payments";
import * as D from "@/lib/api/payments/decimal";
import { cn } from "@/lib/cn";
import { formatNumber } from "@/lib/format";
import { MoneyTabs, useMoneyAccess, useMoneyT, useSetParams, useUrlFlag } from "../shared";

export function MarginScreen() {
  const t = useMoneyT();
  useBreadcrumb(t("margin.title"));
  const shipments = useShipmentRefs();
  const [shipment] = useUrlFlag("shipment");
  const setParams = useSetParams();
  const selected = shipment ?? shipments.data?.[0]?.id ?? null;
  const ref = shipments.data?.find((s) => s.id === selected);
  return (
    <div data-screen="MRG-01" className="flex min-w-0 flex-col">
      <PageHeader title={t("margin.title")} meta={<span className="max-md:hidden">{t("margin.subtitle")}</span>} />
      <div className="border-b border-line-soft px-4 py-1.5 md:px-6">
        <MoneyTabs />
      </div>
      <PageBody width="narrow">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div className="w-72 max-w-full">
            <Select
              label={t("margin.shipment")}
              value={selected ?? ""}
              onChange={(v) => setParams({ shipment: v })}
              options={(shipments.data ?? []).map((s) => ({ value: s.id, label: s.ref, hint: s.customer_name ?? undefined }))}
              placeholder={shipments.isLoading ? t("common.loading") : t("margin.chooseShipment")}
              disabled={shipments.isLoading}
            />
          </div>
          {ref && (
            <Link href={`/shipments/${ref.id}`} className="hit-y inline-flex h-9 items-center text-[13px] font-medium text-action hover:underline touch:h-11">
              {t("margin.openShipment", { ref: ref.ref })}
            </Link>
          )}
        </div>
        {selected ? <ShipmentMarginPanel shipmentId={selected} /> : shipments.isLoading ? <Skeleton className="h-80 w-full" /> : <EmptyState drawing="ship" title={t("margin.noShipments")} />}
      </PageBody>
    </div>
  );
}

/** The margin panel (also linkable from the shipment's Money tab by URL: /payments/margin?shipment=<id>). */
export function ShipmentMarginPanel({ shipmentId }: { shipmentId: string }) {
  const { canRead } = useMoneyAccess();
  const q = useShipmentMargin(shipmentId, { enabled: canRead });
  return <MarginView q={q} canRead={canRead} />;
}

type MarginQuery = { data: MarginRead | undefined; error: unknown; refetch: () => unknown };

function MarginView({ q, canRead }: { q: MarginQuery; canRead: boolean }) {
  const t = useMoneyT();
  const m = q.data;
  if (!canRead)
    return (
      <Card className="flex items-center justify-center p-10">
        <HiddenForRole />
      </Card>
    );
  if (q.error) return <ErrorPanel error={q.error as Error} onRetry={() => q.refetch()} />;
  if (!m) return <Skeleton className="h-80 w-full" />;
  if (!m.amounts_visible)
    return (
      <Card className="flex items-center justify-center p-10">
        <HiddenForRole />
      </Card>
    );
  return (
    <div className="flex flex-col gap-4">
      <MarginNotes m={m} />
      <div className="grid grid-cols-2 gap-3">
        <MarginTile label={t("margin.costedMargin")} amount={m.costed_margin_pct} money={m.costed_margin} currency={m.currency} />
        <MarginTile label={t("margin.actualMargin")} amount={m.actual_margin_pct} money={m.actual_margin} currency={m.currency} compare={m.costed_margin_pct} />
      </div>
      <MarginTable m={m} />
      <MarginCards m={m} />
    </div>
  );
}

/** The codes the API sends (backend MARGIN_PROVISIONAL_REASONS); older names map onto them. */
const REASON_KEY: Record<string, "money_track_open" | "invoice_unpaid" | "incentive_not_credited" | "actual_missing"> = {
  money_track_open: "money_track_open",
  shipment_open: "money_track_open",
  invoice_unpaid: "invoice_unpaid",
  incentive_not_credited: "incentive_not_credited",
  actual_missing: "actual_missing",
  costs_not_billed: "actual_missing",
};

/** The warn banner (why "actual" is not final) and the note for amounts that have no exchange rate yet. */
function MarginNotes({ m }: { m: MarginRead }) {
  const t = useMoneyT();
  return (
    <>
      {m.provisional && (
        <Banner tone="warn">
          <div data-testid="margin-provisional">
            <p className="m-0">{t("margin.provisional")}</p>
            {m.provisional_reasons.length > 0 && (
              <ul className="m-0 mt-1 list-disc ps-5">
                {[...new Set(m.provisional_reasons.map((r) => REASON_KEY[r] ?? "other"))].map((k) => (
                  <li key={k}>{t(`margin.reasons.${k}`)}</li>
                ))}
              </ul>
            )}
          </div>
        </Banner>
      )}
      {m.unconverted && <Callout tone="warn">{t("margin.unconverted")}</Callout>}
    </>
  );
}

/** One line's name: the exchange line is a gain or a loss by its kind, and neutral until it has an amount. */
function useLineLabel() {
  const t = useMoneyT();
  return (l: Pick<MarginLine, "key" | "kind" | "actual">) => {
    if (l.key !== "fx") return t(`margin.lines.${l.key}`);
    if (l.actual === null || D.isZero(l.actual)) return t("margin.lines.fx");
    return t(l.kind === "income" ? "margin.fxGain" : "margin.fxLoss");
  };
}

/**
 * The margin at a glance for the shipment's Money tab (SHP-03i) and the sales order's Payments tab (SO-02f):
 * costed and actual margin as the API worked them out, why it is provisional, and a link to the full screen.
 * `hideUnconverted`: the host already shows its own no-exchange-rate warning.
 */
export function MarginSummary({ subject, id, enabled = true, bare = false, hideUnconverted = false }: { subject: "shipment" | "sales_order"; id: string; enabled?: boolean; bare?: boolean; hideUnconverted?: boolean }) {
  const t = useMoneyT();
  const { canRead } = useMoneyAccess();
  const shipmentQ = useShipmentMargin(subject === "shipment" ? id : null, { enabled: enabled && canRead });
  const orderQ = useSalesOrderMargin(subject === "sales_order" ? id : null, { enabled: enabled && canRead });
  const q = subject === "shipment" ? shipmentQ : orderQ;
  const m = q.data;
  return (
    <section aria-label={t("margin.summary.title")} data-testid="margin-summary" className="flex flex-col gap-3">
      <div className={cn("flex flex-wrap items-center justify-between gap-2", bare && "justify-end empty:hidden")}>
        {!bare && <h3 className="m-0 text-[14px] font-semibold text-ink">{t("margin.summary.title")}</h3>}
        {subject === "shipment" && canRead && (
          <Link href={`/payments/margin?shipment=${encodeURIComponent(id)}`} className="hit-y inline-flex h-9 items-center text-[13px] font-medium text-action hover:underline touch:h-11">
            {t("margin.summary.openFull")}
          </Link>
        )}
      </div>
      {!canRead ? (
        <HiddenForRole />
      ) : q.error ? (
        <ErrorPanel error={q.error as Error} onRetry={() => q.refetch()} />
      ) : !m ? (
        <Skeleton className="h-24 w-full" />
      ) : !m.amounts_visible ? (
        <HiddenForRole />
      ) : m.costed_margin === null && m.actual_margin === null ? (
        <p className="m-0 text-[13px] text-ink-4">{t("margin.summary.empty")}</p>
      ) : (
        <>
          <MarginNotes m={hideUnconverted ? { ...m, unconverted: false } : m} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <MarginTile label={t("margin.costedMargin")} amount={m.costed_margin_pct} money={m.costed_margin} currency={m.currency} />
            <MarginTile label={t("margin.actualMargin")} amount={m.actual_margin_pct} money={m.actual_margin} currency={m.currency} compare={m.costed_margin_pct} />
          </div>
        </>
      )}
    </section>
  );
}

function MarginTile({ label, amount, money, currency, compare }: { label: string; amount: string | null; money: string | null; currency: string; compare?: string | null }) {
  const t = useMoneyT();
  const delta = compare && amount ? D.sub(amount, compare) : null;
  return (
    <Card className="flex flex-col gap-1 p-4">
      <span className="text-[12.5px] font-medium text-ink-4">{label}</span>
      <span className={cn("text-[24px] font-semibold tabular-nums tracking-[-0.015em]", amount && D.isNegative(amount) && "text-block-ink")}>{amount ? `${formatNumber(amount, 2)}%` : "—"}</span>
      {money && <MoneyText amount={money} currency={currency} size="sm" className={D.isNegative(money) ? "text-block-ink" : "text-ink-3"} />}
      {delta && !D.isZero(delta) && (
        <span className={cn("text-[12px] font-medium tabular-nums", D.isNegative(delta) ? "text-block-ink" : "text-ok-ink")}>
          {t("margin.vsCosted", { points: `${D.isNegative(delta) ? "" : "+"}${formatNumber(delta, 2)}` })}
        </span>
      )}
    </Card>
  );
}

function MarginTable({ m }: { m: MarginRead }) {
  const t = useMoneyT();
  const label = useLineLabel();
  return (
    <div role="region" tabIndex={0} aria-label={t("margin.title")} className="overflow-x-auto rounded-card border border-line-soft bg-panel shadow-raise focus-visible:outline-2 focus-visible:outline-action max-md:hidden">
      <table className="w-full min-w-[520px] border-collapse text-[13px] tabular-nums">
        <caption className="sr-only">{t("margin.title")}</caption>
        <thead className="bg-subtle text-[12px] text-ink-4">
          <tr className="border-b border-line-soft">
            <th scope="col" className="px-4 py-2.5 text-start font-medium">
              {t("margin.line")}
            </th>
            <th scope="col" className="px-4 py-2.5 text-end font-medium">
              {t("margin.costed")}
            </th>
            <th scope="col" className="px-4 py-2.5 text-end font-medium">
              {t("margin.actual")}
            </th>
            <th scope="col" className="px-4 py-2.5 text-end font-medium">
              {t("margin.variance")}
            </th>
          </tr>
        </thead>
        <tbody>
          {m.lines.map((l) => {
            const v = marginVariance(l);
            return (
              <tr key={l.key} className={cn("border-b border-line-soft last:border-0", l.key === "revenue" && "font-medium")}>
                <th scope="row" className="px-4 py-2.5 text-start font-normal">
                  <span className={cn(l.kind === "income" ? "text-ink" : "text-ink-2")}>{label(l)}</span>
                </th>
                <td className="px-4 py-2.5 text-end">{l.costed === null ? <span className="text-ink-5">—</span> : <MoneyText amount={l.kind === "cost" ? D.neg(l.costed) : l.costed} currency={m.currency} accounting />}</td>
                <td className="px-4 py-2.5 text-end">{l.actual === null ? <span className="text-ink-4">{t("margin.notYet")}</span> : <MoneyText amount={l.kind === "cost" ? D.neg(l.actual) : l.actual} currency={m.currency} accounting />}</td>
                <td className={cn("px-4 py-2.5 text-end", v && D.isNegative(v) ? "text-block-ink" : v && D.isPositive(v) ? "text-ok-ink" : "text-ink-4")}>{v === null ? "—" : <MoneyText amount={v} currency={m.currency} signed />}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-t-2 border-line bg-subtle/70 font-semibold">
          <tr>
            <th scope="row" className="px-4 py-3 text-start">
              {t("margin.margin")}
            </th>
            <td className="px-4 py-3 text-end">{m.costed_margin ? <MoneyText amount={m.costed_margin} currency={m.currency} accounting /> : "—"}</td>
            <td className="px-4 py-3 text-end">{m.actual_margin ? <MoneyText amount={m.actual_margin} currency={m.currency} accounting /> : "—"}</td>
            <td className="px-4 py-3 text-end">{m.costed_margin && m.actual_margin ? <MoneyText amount={D.sub(m.actual_margin, m.costed_margin)} currency={m.currency} signed /> : "—"}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Phones: one card per line, the three figures stacked under its name. */
function MarginCards({ m }: { m: MarginRead }) {
  const t = useMoneyT();
  const label = useLineLabel();
  const rows = [
    ...m.lines.map((l) => ({
      key: l.key,
      label: label(l),
      costed: l.costed === null ? null : l.kind === "cost" ? D.neg(l.costed) : l.costed,
      actual: l.actual === null ? null : l.kind === "cost" ? D.neg(l.actual) : l.actual,
      variance: marginVariance(l),
      strong: l.key === "revenue",
    })),
    {
      key: "margin",
      label: t("margin.margin"),
      costed: m.costed_margin,
      actual: m.actual_margin,
      variance: m.costed_margin && m.actual_margin ? D.sub(m.actual_margin, m.costed_margin) : null,
      strong: true,
    },
  ];
  return (
    <ul aria-label={t("margin.title")} className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft bg-panel p-0 shadow-raise md:hidden">
      {rows.map((r) => (
        <li key={r.key} className={cn("flex flex-col gap-1.5 px-4 py-3", r.key === "margin" && "bg-subtle/70")}>
          <span className={cn("text-[13.5px]", r.strong ? "font-semibold text-ink" : "text-ink-2")}>{r.label}</span>
          <dl className="m-0 grid grid-cols-3 gap-2 text-[12.5px] tabular-nums">
            <div className="flex min-w-0 flex-col">
              <dt className="text-[11.5px] text-ink-4">{t("margin.costed")}</dt>
              <dd className="m-0 truncate">{r.costed === null ? <span className="text-ink-5">—</span> : <MoneyText amount={r.costed} currency={m.currency} accounting size="sm" />}</dd>
            </div>
            <div className="flex min-w-0 flex-col">
              <dt className="text-[11.5px] text-ink-4">{t("margin.actual")}</dt>
              <dd className="m-0 truncate">{r.actual === null ? <span className="text-ink-4">{t("margin.notYet")}</span> : <MoneyText amount={r.actual} currency={m.currency} accounting size="sm" />}</dd>
            </div>
            <div className="flex min-w-0 flex-col items-end text-end">
              <dt className="text-[11.5px] text-ink-4">{t("margin.variance")}</dt>
              <dd className={cn("m-0 truncate", r.variance && D.isNegative(r.variance) ? "text-block-ink" : r.variance && D.isPositive(r.variance) ? "text-ok-ink" : "text-ink-4")}>
                {r.variance === null ? "—" : <MoneyText amount={r.variance} currency={m.currency} signed size="sm" />}
              </dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  );
}
