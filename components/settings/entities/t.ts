"use client";

import { useT } from "@/lib/i18n";
import type { Tx } from "../kit";

/** The `entities` translator, plus `tx` for keys built at run time (measure and reset labels). */
export function useEntitiesT() {
  const t = useT("entities");
  return { t, tx: t as unknown as Tx };
}
