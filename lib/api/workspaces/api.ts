import type { Schema } from "@/lib/api/core";

export type WorkspaceCreate = Schema<"WorkspaceCreate">;
export type WorkspaceCreated = Schema<"WorkspaceCreated">;
export type InvitationPreview = Schema<"InvitationPreview">;
export type TradeRole = Schema<"TradeRole">;

/**
 * Creating a workspace from the app (ACC-02, ACC-05; backend ADR 0457) and the public invitation preview (ACC-03).
 * Screens use the hooks in ./hooks.ts.
 */
export interface WorkspacesApi {
  /** `POST /workspaces` (create_workspace). The server requires the `Idempotency-Key`. */
  createWorkspace(body: WorkspaceCreate, idempotencyKey: string): Promise<WorkspaceCreated>;
  /** `GET /invitations/{id}/preview` (preview_invitation). `null` = 404 `invitation_not_found`; other errors throw. */
  previewInvitation(id: string): Promise<InvitationPreview | null>;
}
