import { byMode } from "@/lib/api/setup/adapter";
import { legalisationsHttp } from "./http";
import { legalisationsMock } from "./mock";

/** http or mock per call (`getApiMode()`). */
export const legalisationsApi = byMode({ mock: legalisationsMock, http: legalisationsHttp });
