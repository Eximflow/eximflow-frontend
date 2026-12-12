"use client";

import { useT } from "@/lib/i18n";

type HomeKey = Parameters<ReturnType<typeof useT<"home">>>[0];
/** Every key under `home.alerts.*`, without the prefix: a typo fails to compile. */
export type AlertsKey = HomeKey extends infer K ? (K extends `alerts.${infer R}` ? R : never) : never;

/** The alerts copy: `home.alerts.*`. */
export function useAlertsT() {
  const t = useT("home");
  return (key: AlertsKey, values?: Record<string, string | number>) => t(`alerts.${key}` as never, values as never) as string;
}
export type AlertsT = ReturnType<typeof useAlertsT>;
