"use client";

import { useT } from "@/lib/i18n";

type HomeKey = Parameters<ReturnType<typeof useT<"home">>>[0];
/** Every key under `home.moneyAtRisk.*`, without the prefix: a typo fails to compile. */
export type MoneyKey = HomeKey extends infer K ? (K extends `moneyAtRisk.${infer R}` ? R : never) : never;

/** Money at risk's copy: `home.moneyAtRisk.*`. */
export function useMoneyT() {
  const t = useT("home");
  return (key: MoneyKey, values?: Record<string, string | number>) => t(`moneyAtRisk.${key}` as never, values as never) as string;
}
export type MoneyT = ReturnType<typeof useMoneyT>;
