/** Company bank accounts (SET-04, ONB-02): interface, http + mock adapters, hooks in `./hooks`, logic in `./logic`. */
import { byMode } from "@/lib/api/setup/adapter";
import { bankAccountsHttp } from "./http";
import { bankAccountsMock } from "./mock";

export type * from "./api";
export * from "./logic";
export * from "./refund"; // #366
export { bankAccountsHttp, bankAccountsMock };
export const bankAccountsApi = byMode({ mock: bankAccountsMock, http: bankAccountsHttp });
// --- #364 agreed bank charges
export * from "./tariffs";
// --- end #364
