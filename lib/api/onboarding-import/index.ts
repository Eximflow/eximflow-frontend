/** Onboarding import (IMX-05): batches of old documents, upload, reading progress. Mock operations register on import. */
export * from "./types";
export * from "./api";
export * from "./hooks";
export { onboardingImportMock, registerOnboardingImportMockOps, resetOnboardingImportMock } from "./mock";
export { fetchOnboardingFileContent } from "./http";
// --- review (FE #250): proposals of a batch; its mock registers on import ---
export * from "./proposals";
export { proposalsMock, registerProposalsMockOps, resetProposalsMock } from "./proposals-mock";
// --- end review ---
// --- suggested templates (FE #251): the mock registers on import ---
export * from "./templates";
// --- end suggested templates ---
