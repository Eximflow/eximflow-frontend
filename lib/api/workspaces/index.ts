/**
 * Workspace creation (ACC-02, ACC-05) and the public invitation preview (ACC-03): one interface, http + mock
 * adapters chosen per call by the API mode. Screens use the hooks (`@/lib/api/workspaces/hooks`).
 */
import { defineMockOp, hasMockOp, mockError } from "@/lib/api/core";
import { byMode } from "@/lib/api/operations/mock-kit";
import type { WorkspacesApi } from "./api";
import { workspacesHttp } from "./http";
import { workspacesMock } from "./mock";

export type * from "./api";
export { workspacesHttp };
export { workspacesMock, resetWorkspacesMock, demoInvitation } from "./mock";

export const workspacesApi: WorkspacesApi = byMode({ mock: workspacesMock, http: workspacesHttp });

/** Mock handlers for the typed `callOp` path, for this domain's operations. */
function registerMockOps(): void {
  const m = workspacesMock;
  const def: typeof defineMockOp = (id, handler) => (hasMockOp(id) ? () => undefined : defineMockOp(id, handler));
  def("create_workspace", (i) => m.createWorkspace(i.body!, i.idempotencyKey || crypto.randomUUID()));
  def("preview_invitation", async (i) => {
    const preview = await m.previewInvitation(i.path!.invitation_id);
    if (!preview) throw mockError(404, "Invitation not found.", { code: "invitation_not_found" }, "Not found");
    return preview;
  });
}

registerMockOps();
