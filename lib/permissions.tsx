"use client";

/**
 * Feature gates by permission (plan §2 "Feature gates", §5.8). Permissions come from `GET /me` (in mock mode,
 * from the signed-in demo role via lib/permissions-map.ts). Hide what a role can't do; where data is withheld,
 * show "Hidden for your role" (`<HiddenForRole />` in components/ui) rather than a blank.
 *
 *   const canEdit = usePermission("master:write");
 *   <Can permission="trade:write" fallback={<ReadOnlyNote />}>…</Can>
 *   can(me.permissions, "finance:read")
 *
 * The UI never relies on hiding alone: the backend enforces every permission.
 */
import type { ReactNode } from "react";
import { useMe } from "@/lib/api/me";
import { ROLE_PERMISSIONS, type Permission, type Role } from "./permissions-map";

export { PERMISSIONS, ROLE_PERMISSIONS, ROLE_ORDER, type Permission, type Role } from "./permissions-map";

type PermissionList = readonly Permission[] | readonly string[] | null | undefined;

/** Whether a permission list includes `permission`. */
export function can(permissions: PermissionList, permission: Permission): boolean {
  return !!permissions && (permissions as readonly string[]).includes(permission);
}

export function canAll(permissions: PermissionList, needed: readonly Permission[]): boolean {
  return needed.every((p) => can(permissions, p));
}

export function canAny(permissions: PermissionList, needed: readonly Permission[]): boolean {
  return needed.some((p) => can(permissions, p));
}

/** Supplier costs, margins and PO amounts (backend can_see_costs, ADR 0025). */
export function canSeeCosts(permissions: PermissionList): boolean {
  return can(permissions, "finance:read") || can(permissions, "trade:write");
}

/** Full bank account numbers (backend can_reveal_bank_details, ADR 0079). */
export function canRevealBank(permissions: PermissionList): boolean {
  return can(permissions, "bank:reveal");
}

export function permissionsForRole(role: Role): readonly Permission[] {
  return ROLE_PERMISSIONS[role] ?? [];
}

/** The signed-in person's permissions; empty while /me loads (so gated actions stay hidden, not flashing). */
export function usePermissions(): { permissions: readonly Permission[]; role: Role | null; ready: boolean } {
  const me = useMe();
  return { permissions: (me.data?.permissions ?? []) as readonly Permission[], role: (me.data?.role as Role | undefined) ?? null, ready: me.isSuccess };
}

/**
 * Whether this person may ask for archived records (`?include_archived=true`): owners and admins (`records:archived`).
 * The backend answers 403 to anyone else, so never send the flag without it (FE #432).
 */
export function useCanSeeArchived(): boolean {
  return usePermission("records:archived");
}

/** Whether the signed-in person holds a permission (all of them, for an array). */
export function usePermission(permission: Permission | readonly Permission[]): boolean {
  const { permissions } = usePermissions();
  return Array.isArray(permission) ? canAll(permissions, permission as readonly Permission[]) : can(permissions, permission as Permission);
}

/**
 * Renders children only when the person holds the permission(s). `any` switches to any-of. `fallback` shows
 * instead (e.g. a disabled button with a "Your role can't…" tooltip, or `<HiddenForRole />`).
 */
export function Can({ permission, any, fallback = null, children }: { permission: Permission | readonly Permission[]; any?: boolean; fallback?: ReactNode; children: ReactNode }) {
  const { permissions, ready } = usePermissions();
  const list = (Array.isArray(permission) ? permission : [permission]) as readonly Permission[];
  const ok = any ? canAny(permissions, list) : canAll(permissions, list);
  if (!ready) return null;
  return <>{ok ? children : fallback}</>;
}
