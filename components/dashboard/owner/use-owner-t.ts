"use client";

import { useT } from "@/lib/i18n";

/** The owner dashboard's copy: `home.owner.*`. */
export function useOwnerT() {
  const t = useT("home");
  return (key: string, values?: Record<string, string | number>) => t(`owner.${key}` as never, values as never) as string;
}
export type OwnerT = ReturnType<typeof useOwnerT>;
