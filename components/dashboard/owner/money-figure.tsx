"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { formatMoneyParts } from "@/lib/format";
import { HiddenForRole } from "@/components/patterns";
import type { MoneyFigure } from "@/lib/api/owner-dashboard/types";
import { useOwnerT } from "./use-owner-t";

/** "EUR 8,000.00": the code first so a column of different currencies reads without symbols to decode. */
export function formatFigureAmount(amount: string, currency: string): string {
  const p = formatMoneyParts({ amount, currency });
  return `${p.negative ? "−" : ""}${p.currency} ${p.amount}`;
}

/**
 * A money figure the way the server gives it: one line per currency, then "≈ {base} at listed rates" when the
 * server converted it, or "Not converted: no rate for {currencies}" in warn tone when it could not. Amounts are
 * never added here: the base total is the server's. A null amount (no `finance:read`) shows "Hidden for your
 * role"; no amounts at all shows `empty` (the block's own quiet line), never "0.00".
 */
export function MoneyFigureText({
  figure,
  baseCurrency,
  empty,
  size = "md",
  className,
}: {
  figure: MoneyFigure;
  baseCurrency: string;
  empty?: ReactNode;
  size?: "md" | "lg";
  className?: string;
}) {
  const t = useOwnerT();
  const lines = figure.amounts;
  if (lines.length === 0) return empty ? <span className={cn("text-[13px] text-ink-4", className)}>{empty}</span> : null;
  if (lines.every((l) => l.amount === null)) return <HiddenForRole className={className} permission="finance:read" />;

  const converted = lines.some((l) => l.currency !== baseCurrency);
  const missing = figure.missing_rates ?? [];
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", className)} data-money-figure="">
      {lines.map((l) => (
        <div key={l.currency} data-currency={l.currency} className={cn("mono tabular break-words text-ink", size === "lg" ? "text-[20px] font-semibold leading-7 tracking-[-0.01em]" : "text-[14px] leading-6")}>
          {l.amount === null ? <HiddenForRole permission="finance:read" /> : formatFigureAmount(l.amount, l.currency)}
        </div>
      ))}
      {converted && figure.base !== null && (
        <div data-base="" className="mono tabular text-[12.5px] text-ink-3">
          {t("figure.converted", { amount: formatFigureAmount(figure.base, baseCurrency) })}
        </div>
      )}
      {converted && figure.base === null && (
        <div data-not-converted="" className="text-[12.5px] text-warn-ink">
          {t("figure.notConverted", { currencies: (missing.length ? missing : lines.map((l) => l.currency).filter((c) => c !== baseCurrency)).join(", ") })}
        </div>
      )}
    </div>
  );
}
