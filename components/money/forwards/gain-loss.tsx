"use client";

// A forward's gain or loss in the quote currency: positive is a green "Gain", negative a "Loss" (meaning tokens only).
import * as D from "@/lib/api/payments/decimal";
import { cn } from "@/lib/cn";
import { Amount, useMoneyT } from "../shared";

export function GainLoss({ amount, currency, visible = true, className }: { amount: string; currency?: string | null; visible?: boolean; className?: string }) {
  const t = useMoneyT();
  if (!visible) return <Amount amount={amount} currency={currency} visible={false} className={className} />;
  // The currency is not known yet (it comes from the contract): the plain amount, never a guessed currency.
  const money = (a: string) => (currency ? <Amount amount={a} currency={currency} className="text-inherit" /> : <span className="tabular-nums">{a}</span>);
  if (D.isZero(amount)) return money(amount);
  const gain = D.isPositive(amount);
  return (
    <span className={cn("inline-flex items-baseline gap-1", gain ? "text-ok-ink" : "text-block-ink", className)}>
      <span className="font-medium">{gain ? t("forward.gain") : t("forward.loss")}</span>
      {money(currency ? D.abs(amount) : amount.replace(/^-/, ""))}
    </span>
  );
}
