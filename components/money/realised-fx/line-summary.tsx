"use client";

// INV-02 and the receipt drawer: one line, "Realised gain/loss on this invoice/payment", read from the report's own
// lines for that record (no maths here: one line shows its gain, several show the server's group net).
import Link from "next/link";
import { useRealisedFx, type RealisedFxLine } from "@/lib/api/fx-rates";
import { formatDate } from "@/lib/format";
import { useMoneyAccess, useWorkspaceDay } from "../shared";
import { FX_RATES_HREF, GainText, useRealisedT } from "./shared";

/** The report filters by value date. A receipt can be booked days after its bank value date. */
export function earliestAllocation(inv: {
  realised_fx?: { lines: readonly { realised_on: string }[] } | null;
  allocations?: readonly { created_at: string }[] | null;
  reversed_allocations?: readonly { created_at: string }[] | null;
}): string | null {
  const dates = inv.realised_fx?.lines.map((line) => line.realised_on) ?? [];
  const recorded = [...(inv.allocations ?? []), ...(inv.reversed_allocations ?? [])];
  return [...dates, ...recorded.map((a) => a.created_at.slice(0, 10))].sort()[0] ?? null;
}

export interface RealisedFxSummaryProps {
  by: "invoice" | "payment";
  id: string;
  /** The record's own currency: nothing to realise when it is the workspace's base currency. */
  currency: string;
  customerId?: string | null;
  /** Range to look in. Receipt: its value date both ends. Invoice: the earliest allocation date, else a bounded wide range. */
  from?: string | null;
  to?: string | null;
}

export function RealisedFxSummary(props: RealisedFxSummaryProps) {
  const { canRead } = useMoneyAccess();
  if (!canRead) return null;
  return <SummaryBody {...props} />;
}

/** Two years back: wide enough for advances received before the invoice, bounded so the backend accepts it. */
const wideFrom = (today: string) => `${Number(today.slice(0, 4)) - 2}${today.slice(4)}`;

function SummaryBody({ by, id, currency, customerId, from, to }: RealisedFxSummaryProps) {
  const t = useRealisedT();
  const { today, ready, baseCurrency } = useWorkspaceDay();
  const enabled = ready && currency !== baseCurrency;
  const q = useRealisedFx(
    { date_from: from ?? wideFrom(today), date_to: to ?? today, group_by: by, lines: true, ...(customerId ? { customer_id: customerId } : {}) },
    { enabled },
  );
  if (!enabled) return null;
  if (q.error) {
    return (
      <p role="alert" className="m-0 flex flex-wrap items-center gap-x-2 text-[13px] text-ink-3" data-testid={`realised-fx-${by}-error`}>
        <span>{t("summary.error")}</span>
        <button type="button" onClick={() => void q.refetch()} className="hit-y font-medium text-action hover:underline">
          {t("summary.retry")}
        </button>
      </p>
    );
  }
  const r = q.data;
  const mine: RealisedFxLine[] = (r?.lines ?? []).filter((l) => (by === "invoice" ? l.invoice_id : l.payment_id) === id);
  if (!r || mine.length === 0) return null;
  const group = r.groups.find((g) => g.key === id);
  const missing = mine.find((l) => l.missing)?.missing;
  const valued = mine.filter((l) => l.gain != null);
  return (
    <p className="m-0 flex flex-wrap items-center gap-x-2 text-[13px] text-ink-3" data-testid={`realised-fx-${by}`}>
      <span>{t(`summary.${by}`)}</span>
      {mine.length === 1 && valued[0]?.gain != null ? (
        <GainText amount={valued[0].gain} currency={valued[0].base_currency} className="font-medium" />
      ) : group && valued.length > 0 ? (
        <GainText amount={group.totals.net} currency={group.totals.base_currency} className="font-medium" />
      ) : null}
      {missing && (
        <span className="text-warn-ink">
          {t("summary.missing", { currency: missing.currency, date: formatDate(missing.on, { day: "numeric", month: "short" }) })}{" "}
          <Link href={FX_RATES_HREF} className="hit-y font-medium text-action hover:underline">
            {t("summary.addRate")}
          </Link>
        </span>
      )}
    </p>
  );
}
