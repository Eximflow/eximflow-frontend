"use client";

import { useT } from "@/lib/i18n";

/** Money at risk's copy: `home.moneyAtRisk.*`. */
export function useMoneyT() {
  const t = useT("home");
  return (key: string, values?: Record<string, string | number>) => t(`moneyAtRisk.${key}` as never, values as never) as string;
}
export type MoneyT = ReturnType<typeof useMoneyT>;
