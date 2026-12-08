import { request } from "@/lib/api/core/http";
import { api } from "@/lib/api/core/typed";
import type { SecurityApi, SessionInfo } from "./api";

export const securityHttp: SecurityApi = {
  policy: () => api.get("/workspace/security"),
  savePolicy: (body) => api.put("/workspace/security", { body }),
  // MOCK: GET /me/sessions not in openapi.json — Clerk-owned (E03, backend #4)
  sessions: () => request<SessionInfo[]>("/me/sessions"),
  // MOCK: DELETE /me/sessions/{id} not in openapi.json — Clerk-owned (E03, backend #4)
  revokeSession: async (id) => {
    await request<void>(`/me/sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
};
