"use client";

import { etagOf } from "@/lib/api/core/etag";
import { useOp, useOpMutation } from "@/lib/api/core/hooks";
import { opKey } from "@/lib/api/core/ops";
import type { PurchasingSettings, PurchasingSettingsUpdate } from "./logic";

export const purchasingSettingsKey = opKey("get_purchasing_settings");

export function usePurchasingSettings() {
  return useOp("get_purchasing_settings");
}

/** Save all six settings with `If-Match` = the version read (412 when someone saved first). */
export function useSavePurchasingSettings() {
  const m = useOpMutation("set_purchasing_settings", { invalidate: [purchasingSettingsKey] });
  return { ...m, save: (current: PurchasingSettings, body: PurchasingSettingsUpdate) => m.mutateAsync({ body, ifMatch: etagOf(current) }) };
}
