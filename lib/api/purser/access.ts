"use client";

/**
 * Who may use Purser (backend `purser_allowed`, #655). There is no read route for it, so it is worked out from the
 * workspace AI settings and the signed-in person. If the settings can't be read, Purser isn't blocked here: the
 * server's 403 `purser_not_enabled_for_role` is the backstop.
 */
import { useAiSettings } from "@/lib/api/autonomy";
import type { AiWorkspaceSettings } from "@/lib/api/autonomy";
import { useMe } from "@/lib/api/me";
import type { Schema } from "@/lib/api/core/typed";
import { isApiError } from "@/lib/api/core/errors";

type Role = Schema<"Role">;

export interface PurserAccessSettings {
  purser_roles?: readonly Role[] | null;
  purser_custom_role_ids?: readonly string[] | null;
}

export interface PurserAccessPerson {
  role: Role | string;
  custom_role?: { id: string } | null;
}

/** The rule: no settings or `purser_roles` null → yes; owner → yes; a custom role → only if listed; else the fixed role must be listed. */
export function purserAllowed(settings: PurserAccessSettings | null | undefined, me: PurserAccessPerson | null | undefined): boolean {
  if (!settings || settings.purser_roles == null) return true;
  if (!me) return true;
  if (me.role === "owner") return true;
  if (me.custom_role) return (settings.purser_custom_role_ids ?? []).includes(me.custom_role.id);
  return (settings.purser_roles as readonly string[]).includes(me.role);
}

/** The server refused a Purser question for this role (403 `purser_not_enabled_for_role`). */
export function isNotForRoleError(err: unknown): boolean {
  return isApiError(err) && err.code === "purser_not_enabled_for_role";
}

/** `allowed` is true while loading or when the settings can't be read; `known` is true once the answer is firm. */
export function usePurserAllowed(): { allowed: boolean; known: boolean } {
  const settings = useAiSettings();
  const me = useMe();
  const data: AiWorkspaceSettings | undefined = settings.data;
  if (!data || !me.data) return { allowed: true, known: false };
  return { allowed: purserAllowed(data, me.data), known: true };
}
