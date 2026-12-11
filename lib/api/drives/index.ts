/** Cloud drives (SET-13, SHP-03, DOC-01): interface, http + mock adapters, hooks, rules. */
import { drivesHttp } from "./http";
import { drivesMock } from "./mock";

export type * from "./api";
export type * from "./types";
export { DRIVE_PROVIDERS } from "./types";
export * from "./logic";
export { driveKeys } from "./keys";
export { drivesHttp, drivesMock };
export { resetDrivesMock, approveMockDriveSync, addMockFinalDocument, setMockFinalDocuments, setMockConsentDelay, setMockDriveAutoApprove, setMockDriveProviders } from "./mock";
export { drivesApi } from "./adapter";
export * from "./hooks";
