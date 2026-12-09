import type { PurchasingSettings, PurchasingSettingsUpdate } from "./logic";

/** Purchasing settings (SET-01 › Purchasing). Reads need `trade:read`; writes need `settings:manage`. */
export interface PurchasingSettingsApi {
  get(): Promise<PurchasingSettings>;
  /** Replace all six settings; `ifMatch` = `etagOf(settings)`. */
  set(body: PurchasingSettingsUpdate, ifMatch: string): Promise<PurchasingSettings>;
}
