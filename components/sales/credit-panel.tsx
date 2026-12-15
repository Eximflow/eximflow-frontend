"use client";

// SO-08 Credit check — the buyer's exposure against their limit when confirming (QUO-09, SO-02). Never blocks by
// itself; the person decides.
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format";
import { Callout, Skeleton } from "@/components/ui";
import { NotStated } from "@/components/patterns";
import { creditCheck, useCreditExposure } from "@/lib/api/sales-orders";
import { Amount, useSalesT } from "./shared";

/** `held`: confirming just came back as a credit hold or refusal, so say why and show the buyer's live exposure. */
export function CreditPanel({ partyId, order, held, className }: { partyId: string; order: { id: string; version?: number; status?: string; total_amount: string | null; currency: string; credit_hold?: { reason: string; status?: string; amounts_visible?: boolean; currency?: string; order_amount?: string | null; exposure_amount?: string | null; limit_amount?: string | null; over_by?: string | null } | null }; held?: boolean; className?: string }) {
  const t = useSalesT();
  const exposure = useCreditExposure(partyId);
  const draft = order.status === "draft" || order.status === "pi_issued";
  const project = !!order.id && draft && !held && order.credit_hold?.status !== "pending" &&
    exposure.data?.party_id === partyId && exposure.data.base_currency !== order.currency;
  const preview = useCreditExposure(project ? partyId : null, project ? order.id : undefined, order.version);
  if (exposure.isLoading || (project && preview.isLoading)) return <Skeleton className={cn("h-24 w-full", className)} />;
  if (!exposure.data) return null;
  const x = exposure.data;
  const result = preview.data;
  // Older APIs ignore the optional query. Only accept an explicit match and a complete conversion.
  const projected = project && !preview.isError && result?.order_id === order.id && result.party_id === partyId &&
    result.base_currency === x.base_currency && result.status !== "unknown" && result.order_amount != null &&
    !result.unconverted?.length ? result : null;
  const c = creditCheck(projected ?? x, order);
  const unavailable = order.currency !== x.base_currency && !projected;
  const hold = order.status !== "confirmed" && order.credit_hold?.status === "pending" ? order.credit_hold : null;
  // This snapshot includes the order already. Never add the live exposure to it.
  const snapshot = hold?.reason === "over_limit" && hold.amounts_visible && hold.currency ? hold : null;
  const pct = unavailable || c.utilisation === null ? null : Math.min(100, Math.round(c.utilisation * 100));
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {(held || hold) && (
        <Callout tone="block" title={t("credit.heldTitle")}>
          {order.credit_hold?.reason === "fx_rate_missing" ? t("credit.heldFx") : t("credit.heldBody")}
        </Callout>
      )}
    <section aria-labelledby="credit-check" className={cn("flex flex-col gap-3 rounded-control border p-3", c.tone === "block" ? "border-block-line bg-block-tint/60" : c.tone === "warn" ? "border-warn-line bg-warn-tint/60" : "border-hairline bg-subtle")} data-testid="credit-panel">
      <div className="flex items-center justify-between gap-2">
        <h3 id="credit-check" className="m-0 text-[13px] font-semibold">
          {t("credit.title")}
        </h3>
        {c.overLimit ? <span className="text-[12px] font-medium text-block-ink">{t("credit.overLimit")}</span> : !c.limit ? <span className="text-[12px] text-ink-4">{t("credit.noLimit")}</span> : null}
      </div>
      {pct !== null && (
        <div className="h-1.5 overflow-hidden rounded-full bg-line" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t("credit.used", { pct })}>
          <div className={cn("h-full rounded-full", c.tone === "block" ? "bg-block" : c.tone === "warn" ? "bg-warn" : "bg-ok")} style={{ width: `${pct}%` }} />
        </div>
      )}
      <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12.5px] sm:grid-cols-4">
        <div>
          <dt className="text-ink-4">{t("credit.limit")}</dt>
          <dd className="m-0">{c.limit ? <Amount amount={c.limit.amount} currency={c.limit.currency} size="sm" /> : <NotStated />}</dd>
        </div>
        <div>
          <dt className="text-ink-4">{t("credit.exposure")}</dt>
          <dd className="m-0">
            <Amount amount={x.total} currency={x.base_currency} size="sm" />
          </dd>
        </div>
        <div>
          <dt className="text-ink-4">{t("credit.thisOrder")}</dt>
          <dd className="m-0">
            <Amount amount={order.total_amount} currency={order.currency} size="sm" />
          </dd>
        </div>
        {!snapshot && <div>
          <dt className="text-ink-4">{t("credit.after")}</dt>
          <dd className={cn("m-0", c.overLimit && "font-medium text-block-ink")}>
            {unavailable ? <NotStated /> : <Amount amount={c.after.amount} currency={c.after.currency} size="sm" />}
          </dd>
        </div>}
      </dl>
      {snapshot && (
        <dl aria-label={t("credit.heldTitle")} data-testid="credit-hold-amounts" className="m-0 grid grid-cols-2 gap-2 border-t border-line pt-2 text-[12.5px]">
          <dt>{t("credit.thisOrder")}</dt>
          <dd className="m-0"><Amount amount={snapshot.order_amount} currency={snapshot.currency} size="sm" /></dd>
          <dt>{t("credit.after")}</dt>
          <dd className="m-0"><Amount amount={snapshot.exposure_amount} currency={snapshot.currency} size="sm" /></dd>
          <dt>{t("credit.limit")}</dt>
          <dd className="m-0"><Amount amount={snapshot.limit_amount} currency={snapshot.currency} size="sm" /></dd>
          <dt>{t("credit.overLimit")}</dt>
          <dd className="m-0"><Amount amount={snapshot.over_by} currency={snapshot.currency} size="sm" /></dd>
        </dl>
      )}
      {c.limit && c.limit.currency !== x.base_currency && (
        <p className="m-0 text-[12.5px] text-warn-ink">{t("credit.unconverted", { amounts: formatMoney(c.limit) })}</p>
      )}
      {!!x.unconverted?.length && <p className="m-0 text-[12.5px] text-warn-ink">{t("credit.unconverted", { amounts: x.unconverted.map((u) => formatMoney({ amount: u.amount, currency: u.currency })).join(", ") })}</p>}
      {unavailable && !snapshot && <p className="m-0 text-[12px] text-ink-4">{t("credit.otherCurrency", { currency: x.base_currency })}</p>}
      {c.overLimit && !snapshot && <p className="m-0 text-[12px] text-ink-3">{t("credit.decide")}</p>}
    </section>
    </div>
  );
}
