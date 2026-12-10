"use client";

import { useQuery } from "@tanstack/react-query";
import { etagOf } from "@/lib/api/core/etag";
import { opKey } from "@/lib/api/core/ops";
import { useSetupMutation } from "@/lib/api/setup/query";
import type { CustomRole, CustomRoleCreate, CustomRoleUpdate } from "./api";
import { rolesApi } from "./index";

export const roleKeys = {
  all: ["roles"] as const,
  list: () => opKey("list_roles"),
  catalogue: () => opKey("get_access_catalogue"),
};

/** Fixed and custom roles in one list (`list_roles`); split them with `splitRoles`. */
export function useRoles() {
  return useQuery({ queryKey: roleKeys.list(), queryFn: () => rolesApi().list(), staleTime: 5 * 60_000 });
}

/** What the role editor may offer (`get_access_catalogue`); fetched when the editor opens. */
export function useAccessCatalogue(options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: roleKeys.catalogue(), queryFn: () => rolesApi().catalogue(), staleTime: 60 * 60_000, enabled: options.enabled ?? true });
}

export function useCreateCustomRole() {
  return useSetupMutation({ mutationFn: (body: CustomRoleCreate) => rolesApi().createCustomRole(body), invalidate: () => [roleKeys.all] });
}

export function useUpdateCustomRole() {
  return useSetupMutation({ mutationFn: ({ role, patch }: { role: CustomRole; patch: CustomRoleUpdate }) => rolesApi().updateCustomRole(role.id, patch, etagOf(role)), invalidate: () => [roleKeys.all] });
}

export function useArchiveCustomRole() {
  return useSetupMutation({ mutationFn: (role: CustomRole) => rolesApi().archiveCustomRole(role.id), invalidate: () => [roleKeys.all] });
}
