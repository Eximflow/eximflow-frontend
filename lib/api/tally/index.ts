/** Tally (TLY-01, at /integrations/tally): the 11 web-facing operations on the typed client, mocked per operation. */
import { byMode } from "@/lib/api/setup/adapter";
import { tallyHttp } from "./http";
import { tallyMock } from "./mock";

export type * from "./api";
export * from "./logic";
export { tallyHttp, tallyMock };
export const tallyApi = byMode({ mock: tallyMock, http: tallyHttp });
