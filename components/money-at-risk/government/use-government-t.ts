"use client";

import { useT } from "@/lib/i18n";

type HomeKey = Parameters<ReturnType<typeof useT<"home">>>[0];
/** Every key under `home.owedByGovernment.*`, without the prefix: a typo fails to compile. */
export type GovernmentKey = HomeKey extends infer K ? (K extends `owedByGovernment.${infer R}` ? R : never) : never;

/** Owed by the government's copy: `home.owedByGovernment.*`. */
export function useGovernmentT() {
  const t = useT("home");
  return (key: GovernmentKey, values?: Record<string, string | number>) => t(`owedByGovernment.${key}` as never, values as never) as string;
}
export type GovernmentT = ReturnType<typeof useGovernmentT>;
