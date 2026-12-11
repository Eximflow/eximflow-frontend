/**
 * The portal's workspace choice (#95, backend ADR 0410 §5). An outside person invited by several companies picks
 * one when `GET /portal/me` answers `409 portal_workspace_required`; the choice lives in the `ef_portal_ws` cookie
 * (per browser, readable only under /portal) and goes as `X-Portal-Workspace` on `/portal/*` calls only.
 *
 * Tenancy rules this file enforces for the request layer (`lib/api/core/http.ts` calls `applyPortalWorkspace`):
 * - member API calls never carry `X-Portal-Workspace` (only paths `/portal` and `/portal/...`; `/portal-uploads`
 *   is a member endpoint and is not a portal path);
 * - portal calls never carry the member workspace (`X-Tenant-Id`), whatever the member app chose.
 * The value is checked to be a UUID before it is stored or sent, so a tampered cookie can't inject a header.
 * No imports: the request layer depends on this file.
 */

export const PORTAL_WORKSPACE_COOKIE = "ef_portal_ws";
export const PORTAL_WORKSPACE_HEADER = "X-Portal-Workspace";
const MEMBER_WORKSPACE_HEADER = "X-Tenant-Id";
const COOKIE_PATH = "/portal";
const ONE_YEAR = 60 * 60 * 24 * 365;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isWorkspaceId(v: unknown): v is string {
  return typeof v === "string" && UUID.test(v);
}

/** `/portal/...` API paths (as passed to `send()`, without `/api/v1`). Not `/portal-uploads` (member review). */
export function isPortalApiPath(path: string): boolean {
  const p = path.split("?")[0]!;
  return p === "/portal" || p.startsWith("/portal/");
}

/** The chosen workspace (a tenant id), or null when none was chosen or the cookie isn't a valid id. */
export function readPortalWorkspace(): string | null {
  if (typeof document === "undefined") return null;
  const m = new RegExp(`(?:^|;\\s*)${PORTAL_WORKSPACE_COOKIE}=([^;]*)`).exec(document.cookie);
  if (!m) return null;
  let v: string;
  try {
    v = decodeURIComponent(m[1]!);
  } catch {
    return null; // malformed percent-encoding: no choice
  }
  return isWorkspaceId(v) ? v : null;
}

/** Remember the choice for this browser (`null` forgets it: sign-out, a choice the server no longer accepts). */
export function setPortalWorkspace(id: string | null): void {
  if (typeof document === "undefined") return;
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; secure" : "";
  if (id === null || !isWorkspaceId(id)) {
    document.cookie = `${PORTAL_WORKSPACE_COOKIE}=; path=${COOKIE_PATH}; max-age=0; samesite=lax${secure}`;
    return;
  }
  document.cookie = `${PORTAL_WORKSPACE_COOKIE}=${id}; path=${COOKIE_PATH}; max-age=${ONE_YEAR}; samesite=lax${secure}`;
}

/** The request layer's hook: adds the portal workspace to `/portal/*` calls and keeps member headers off them. */
export function applyPortalWorkspace(path: string, headers: Record<string, string>): void {
  if (!isPortalApiPath(path)) return;
  delete headers[MEMBER_WORKSPACE_HEADER];
  const ws = readPortalWorkspace();
  if (ws) headers[PORTAL_WORKSPACE_HEADER] = ws;
}

/** One workspace offered by `409 portal_workspace_required` (`details.workspaces`). */
export interface PortalWorkspaceOption {
  id: string;
  name: string;
}

/** The workspaces in a `portal_workspace_required` problem's details; malformed entries are dropped. */
export function workspacesFrom(details: Record<string, unknown> | null | undefined): PortalWorkspaceOption[] {
  const list = details?.workspaces;
  if (!Array.isArray(list)) return [];
  return list.flatMap((w: unknown) => {
    if (!w || typeof w !== "object") return [];
    const { id, name } = w as { id?: unknown; name?: unknown };
    return isWorkspaceId(id) && typeof name === "string" && name.trim() ? [{ id, name: name.trim() }] : [];
  });
}
