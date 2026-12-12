import { api } from "@/lib/api/core/typed";
import type { RegistrationsApi } from "./api";

export const registrationsHttp: RegistrationsApi = {
  types: (country) => api.get("/registration-types", { query: { country: country ?? undefined } }),
  list: (query) => api.get("/registrations", { query }),
  get: (id) => api.get("/registrations/{registration_id}", { path: { registration_id: id } }),
  create: (body, opts) => api.post("/registrations", { body: { is_primary: false, ...body }, idempotencyKey: opts?.idempotencyKey }),
  update: (id, body, ifMatch) => api.patch("/registrations/{registration_id}", { path: { registration_id: id }, body, ifMatch }),
  archive: async (id, ifMatch) => {
    await api.delete("/registrations/{registration_id}", { path: { registration_id: id }, ifMatch });
  },
};
