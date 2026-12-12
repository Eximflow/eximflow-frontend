import { api } from "@/lib/api/core/typed";
import type { SecurityApi } from "./api";

export const securityHttp: SecurityApi = {
  policy: () => api.get("/workspace/security"),
  savePolicy: (body) => api.put("/workspace/security", { body }),
  // Sessions are Clerk-owned (E03, backend #4) and there is no backend route: in Clerk mode Security reads them
  // through components/settings/security/clerk-sessions.tsx (Clerk's client SDK). Nothing here calls the backend.
  sessions: async () => [],
  revokeSession: async () => {
    throw new Error("Sessions are managed by the sign-in provider.");
  },
};
