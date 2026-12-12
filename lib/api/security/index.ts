/** Security (SET-15): workspace sign-in policy (real API) and my sessions (mock only; Clerk-owned, E03). */
import { byMode } from "@/lib/api/setup/adapter";
import { securityHttp } from "./http";
import { securityMock, setMockSessionTwoFactor } from "./mock";

export type * from "./api";
export * from "./logic";
export { securityHttp, securityMock, setMockSessionTwoFactor };
export const securityApi = byMode({ mock: securityMock, http: securityHttp });
