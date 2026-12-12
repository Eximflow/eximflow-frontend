/**
 * AI admin: skills and evals (admins), AI switches, usage meter.
 *
 *   const { data: skills } = useSkills();
 *   const activate = useActivateVersion(skillId);   activate.mutate(2);   // refused unless v2 passed its evals
 *   const usage = useAiUsage();                     usage.meters, usage.attention, usage.paused
 */
export type * from "./types";
export * from "./logic";
export { aiAdminApi, downloadUsageCsv, httpAiAdmin, mockAiAdmin, type AiAdminApi } from "./api";
export * from "./hooks";
export { resetAiAdminMock, usageMock } from "./mock";
export { setMockExtendedFeature, resetMockExtendedFeatures, EXTENDED_FEATURES, type ExtendedAiFeature, type AnyAiFeature } from "./mock-gates";
