"use client";

// A forward's gain or loss in the quote currency: positive is a green "Gain", negative a "Loss" (meaning tokens only).
import * as D from "@/lib/api/payments/decimal";
import { cn } from "@/lib/cn";
import { Amount, useMoneyT } from "../shared";

export function GainLoss({ amount, currency, visible = true, className }: { amount: string; currency: string; visible?: boolean; className?: string }) {
  const t = useMoneyT();
  if (!visible) return <Amount amount={amount} currency={currency} visible={false} className={className} />;
  if (D.isZero(amount)) return <Amount amount={amount} currency={currency} className={className} />;
  const gain = D.isPositive(amount);
  return (
    <span className={cn("inline-flex items-baseline gap-1", gain ? "text-ok-ink" : "text-block-ink", className)}>
      <span className="font-medium">{gain ? t("forward.gain") : t("forward.loss")}</span>
      <Amount amount={D.abs(amount)} currency={currency} className="text-inherit" />
    </span>
  );
}
