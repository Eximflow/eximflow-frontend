/** Sales agents (AGT-01): commission agreements and the order's agent. Interface and types here, hooks in `./hooks`. */
import { byMode } from "@/lib/api/setup/adapter";
import { commissionsHttp } from "./http";
import { commissionsMock } from "./mock";

export * from "./types";
export * from "./logic";
export { commissionKeys } from "./keys";
export { commissionsHttp, commissionsMock };
export const commissionsApi = byMode({ mock: commissionsMock, http: commissionsHttp });
