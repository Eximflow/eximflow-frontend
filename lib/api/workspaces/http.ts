/** Workspaces over the real API: typed client, real paths from openapi.json. */
import { callOp, isApiError } from "@/lib/api/core";
import type { WorkspacesApi } from "./api";

export const workspacesHttp: WorkspacesApi = {
  createWorkspace: (body, idempotencyKey) => callOp("create_workspace", { body, idempotencyKey }),
  previewInvitation: async (id) => {
    try {
      return await callOp("preview_invitation", { path: { invitation_id: id } });
    } catch (err) {
      // 404 invitation_not_found: unknown, malformed or deleted-workspace id. The screen shows "this link doesn't work".
      if (isApiError(err, "not_found")) return null;
      throw err;
    }
  },
};
