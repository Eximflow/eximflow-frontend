/**
 * Onboarding (ONB-01…08): wizard progress (the backend onboarding operations), step logic and lanes → facts. Each step's
 * data goes through its own domain (workspace, registrations, bank-accounts, members, imports, integrations,
 * country-packs, rule-packs). 
 */
import { byMode } from "@/lib/api/setup/adapter";
import { onboardingHttp } from "./http";
import { onboardingMock } from "./mock";

export type * from "./api";
export * from "./logic";
export { onboardingHttp, onboardingMock };
export const onboardingApi = byMode({ mock: onboardingMock, http: onboardingHttp });
