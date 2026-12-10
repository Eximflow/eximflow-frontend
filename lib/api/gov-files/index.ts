/**
 * Government files (BM-180, backend #339/#340): the file a country's portal expects, and the portal's response read
 * back. EximFlow prepares and reads files only; the person files on the portal.
 *   import { useGovFileKinds, useGenerateGovFile, useImportGovFile } from "@/lib/api/gov-files";
 */
import "./mock";

export * from "./types";
export * from "./logic";
export * from "./hooks";
export { govFileKeys } from "./keys";
export { govFilesApi } from "./http";
export { resetGovFilesMock, setMockGovFileKinds } from "./mock";
