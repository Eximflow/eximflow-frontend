"use client";

import Link from "next/link";
import { cn } from "@/lib/cn";
import { formatDate, formatMoney } from "@/lib/format";
import { useT } from "@/lib/i18n";
import * as D from "@/lib/api/payments/decimal";
import type { MissingRate } from "@/lib/api/fx-rates";
import { toneInk } from "@/lib/tone";

export const useRealisedT = () => useT("realised-fx");

export const FX_RATES_HREF = "/settings/fx-rates";
export const REALISED_TAB_HREF = "/settings/fx-rates?tab=realised";

/** A gain or loss the server computed: formatted only, "+" for gains, status colour (ok / block) for the sign. */
export function GainText({ amount, currency, className }: { amount: string; currency: string; className?: string }) {
  const tone = D.isPositive(amount) ? "ok" : D.isNegative(amount) ? "block" : "neutral";
  return (
    <span className={cn("mono tabular whitespace-nowrap", toneInk[tone], className)} data-tone={tone}>
      {tone === "ok" ? "+" : ""}
      {formatMoney({ amount, currency })}
    </span>
  );
}

/** The losses total as the ticket shows it ("Losses ₹3,200"): the server's figure without its minus, in the block tone. */
export function LossText({ amount, currency, className }: { amount: string; currency: string; className?: string }) {
  const zero = D.isZero(amount);
  return (
    <span className={cn("mono tabular whitespace-nowrap", toneInk[zero ? "neutral" : "block"], className)} data-tone={zero ? "neutral" : "block"}>
      {formatMoney({ amount: D.abs(amount), currency })}
    </span>
  );
}

/** "Rate missing for EUR on 14 Nov" with a link to add it (FX-01's add-rate flow). */
export function MissingRateLine({ rate, className }: { rate: MissingRate; className?: string }) {
  const t = useRealisedT();
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-x-2", className)}>
      <span>{t("missing.line", { currency: rate.currency, date: formatDate(rate.on, { day: "numeric", month: "short" }) })}</span>
      <Link href={FX_RATES_HREF} className="hit-y font-medium text-action hover:underline">
        {t("missing.add")}
      </Link>
    </span>
  );
}
