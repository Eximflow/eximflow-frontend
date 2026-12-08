/**
 * Workspaces in mock mode. Demo invitation tokens (ACC-03): `missing` or shorter than 3 characters → not found,
 * `expired`, `used` → accepted, `revoked`, anything else → pending (Meridian Exports, Operations). A created
 * workspace is built from the body; the same Idempotency-Key returns the same workspace.
 */
import { mockResponse } from "@/lib/api/core";
import type { InvitationPreview, WorkspaceCreated, WorkspacesApi } from "./api";

const DAY = 86_400_000;
let created = new Map<string, WorkspaceCreated>();

function slugOf(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "workspace"
  );
}

/** The demo invitation for a token, or null (404). */
export function demoInvitation(token: string): InvitationPreview | null {
  if (token === "missing" || token.length < 3) return null;
  const base: InvitationPreview = {
    workspace_name: "Meridian Exports",
    workspace_initial: "M",
    workspace_country: "IN",
    role: "operations",
    role_label: "Operations",
    invited_by: "Asha",
    email_masked: "n***@m***.example",
    status: "pending",
    expires_at: new Date(Date.now() + 6 * DAY).toISOString(),
  };
  if (token === "expired") return { ...base, status: "expired", expires_at: new Date(Date.now() - 2 * DAY).toISOString() };
  if (token === "used") return { ...base, status: "accepted" };
  if (token === "revoked") return { ...base, status: "revoked" };
  return base;
}

export const workspacesMock: WorkspacesApi = {
  createWorkspace: (body, idempotencyKey) => {
    const seen = created.get(idempotencyKey);
    if (seen) return mockResponse(seen);
    const slug = slugOf(body.name);
    const ws: WorkspaceCreated = {
      tenant_id: crypto.randomUUID(),
      external_org_id: `org_demo_${slug}`,
      name: body.name.trim(),
      slug,
      country: body.country,
      base_currency: body.base_currency,
      trade_roles: [...body.trade_roles],
      fiscal_year_start_month: 1,
      data_region: "eu",
      screening: "clear",
    };
    created.set(idempotencyKey, ws);
    return mockResponse(ws);
  },
  previewInvitation: (id) => mockResponse(demoInvitation(id)),
};

/** Tests: forget created workspaces. */
export function resetWorkspacesMock(): void {
  created = new Map();
}
