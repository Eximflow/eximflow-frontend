/** AI-off runs: switch every AI feature off for a workspace, and put it back afterwards. */
import { api, E2eApiError, type ApiClientOptions } from "./api";
import type { Workspace } from "./workspaces";

/**
 * `PUT /ai/features/all` off for the workspace (as its owner). Returns the teardown that puts the workspace-wide
 * switch back to its previous mode (`on` or `shadow`):
 *
 *   let restoreAi: () => Promise<void>;
 *   test.beforeAll(async () => { restoreAi = await aiOff("meridian"); });
 *   test.afterAll(async () => { await restoreAi(); });
 *
 * What the restore does and doesn't do (the API can set a switch but not delete it):
 * - Only the workspace-wide switch (`all`) is touched; per-feature switches are never changed, so they need no
 *   restoring.
 * - A workspace that had no stored switch (it inherits `on`) ends with a stored `on`: it behaves the same.
 * - Already off before: nothing to undo, so no second PUT.
 * - The deployment no longer allows the previous mode (409 `ai_feature_unavailable`): AI stays off and the teardown
 *   doesn't fail; the backend would cap the mode at the deployment's anyway.
 */
export async function aiOff(workspace: Workspace, options?: ApiClientOptions): Promise<() => Promise<void>> {
  const owner = api(workspace, "owner", options);
  const before = (await owner.get("/ai/features")).workspace_mode;
  await owner.put("/ai/features/{key}", { path: { key: "all" }, body: { enabled: false } });
  return async () => {
    if (before === "off") return;
    try {
      await owner.put("/ai/features/{key}", { path: { key: "all" }, body: { mode: before } });
    } catch (error) {
      if (error instanceof E2eApiError && error.status === 409 && JSON.stringify(error.body).includes("ai_feature_unavailable")) return;
      throw error;
    }
  };
}
