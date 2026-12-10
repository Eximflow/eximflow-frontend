/** Purchasing settings (SET-01 › Purchasing): interface, typed calls and mock; hooks in `./hooks`, form logic in `./logic`. */
import { purchasingSettingsHttp } from "./http";
import { purchasingSettingsMock } from "./mock";

export type * from "./api";
export * from "./logic";
export { purchasingSettingsHttp, purchasingSettingsMock };
/** One adapter: the typed calls dispatch to the registered mock handlers in mock mode. */
export const purchasingSettingsApi = purchasingSettingsHttp;
