/** Master lists (SET-10, P1): the workspace's own units, package types and places, on the typed client. */
import { byMode } from "@/lib/api/setup/adapter";
import { masterListsHttp } from "./http";
import { masterListsMock } from "./mock";

export type * from "./api";
export * from "./logic";
export { masterListsHttp, masterListsMock };
export const masterListsApi = byMode({ mock: masterListsMock, http: masterListsHttp });
