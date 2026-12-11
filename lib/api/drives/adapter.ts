import { byMode } from "@/lib/api/setup/adapter";
import { drivesHttp } from "./http";
import { drivesMock } from "./mock";

/** http or mock per call (`getApiMode()`). */
export const drivesApi = byMode({ mock: drivesMock, http: drivesHttp });
