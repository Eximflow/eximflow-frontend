"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { workspacesApi, type WorkspaceCreate } from "./index";

/** The query key of an invitation preview. Never carries the Clerk ticket. */
export const invitationPreviewKey = (id: string) => ["invitations", "preview", id] as const;

/** ACC-03: who invited whom to which workspace. `data === null` when the link doesn't exist. */
export function useInvitationPreview(id: string) {
  return useQuery({ queryKey: invitationPreviewKey(id), queryFn: () => workspacesApi.previewInvitation(id) });
}

/** ACC-02 / ACC-05: create a workspace. Pass the form's `useIdempotencyKey()` key. */
export function useCreateWorkspace() {
  return useMutation({
    mutationFn: ({ body, idempotencyKey }: { body: WorkspaceCreate; idempotencyKey: string }) => workspacesApi.createWorkspace(body, idempotencyKey),
  });
}
