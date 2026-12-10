import { api } from "@/lib/api/core/typed";
import type { RolesApi } from "./api";

const P = (id: string) => ({ role_id: id });

export const rolesHttp: RolesApi = {
  list: (query) => api.get("/roles", { query }),
  get: (id) => api.get("/roles/{role_id}", { path: P(id) }),
  catalogue: () => api.get("/permissions"),
  createCustomRole: (body) => api.post("/roles", { body }),
  updateCustomRole: (id, body, ifMatch) => api.patch("/roles/{role_id}", { path: P(id), body, ifMatch }),
  archiveCustomRole: (id) => api.delete("/roles/{role_id}", { path: P(id) }),
};
