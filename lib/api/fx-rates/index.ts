/** Exchange rates (FX-01): interface, http + mock adapters; hooks in `./hooks`, conversions in `./logic`. */
import { byMode } from "@/lib/api/setup/adapter";
import { fxRatesHttp } from "./http";
import { fxRatesMock } from "./mock";

export type * from "./api";
export * from "./logic";
export { fxRatesHttp, fxRatesMock };
export const fxRatesApi = byMode({ mock: fxRatesMock, http: fxRatesHttp });

// --- #169 realised fx
export * from "./realised";
// --- end #169
