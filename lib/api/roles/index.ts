/** Roles and permissions (SET-07): fixed and custom roles from `GET /roles`, the editor catalogue from `GET /permissions`. Hooks in `./hooks`. */
import { byMode } from "@/lib/api/setup/adapter";
import { rolesHttp } from "./http";
import { rolesMock } from "./mock";

export type * from "./api";
export * from "./logic";
export { rolesHttp, rolesMock };
export const rolesApi = byMode({ mock: rolesMock, http: rolesHttp });
