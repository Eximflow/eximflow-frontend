/** Accounting books (QuickBooks Online, Xero, Zoho Books): interface, http + mock adapters; hooks in `./hooks`. */
import { byMode } from "@/lib/api/setup/adapter";
import { accountingHttp } from "./http";
import { accountingMock } from "./mock";

export type * from "./api";
export * from "./logic";
export { accountingHttp, accountingMock };
export const accountingApi = byMode({ mock: accountingMock, http: accountingHttp });
