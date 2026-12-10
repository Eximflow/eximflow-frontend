import type { QueryOf, Schema } from "@/lib/api/core/typed";

/**
 * A role from `GET /roles` (`list_roles`): a fixed role (`kind` fixed, `role` set) or a custom role (`kind`
 * custom, `id` and `version` set; ADR 0145). `label` is the name to show for either.
 */
export type RoleInfo = Schema<"RoleRead">;

/** A custom role: editable, versioned (If-Match), archived instead of deleted. */
export type CustomRole = RoleInfo & { kind: "custom"; id: string; version: number };

/** A hidden-field rule: a field class everywhere (`resource` null) or on one resource. */
export type HiddenField = Schema<"HiddenFieldRead">;
export type FieldClass = Schema<"FieldClass">;
export type SensitiveResource = Schema<"SensitiveResource">;

export type CustomRoleCreate = Schema<"CustomRoleCreate">;
export type CustomRoleUpdate = Schema<"CustomRoleUpdate">;

/** What the role editor may offer (`GET /permissions`): permissions (owner-only ones not assignable), field classes and resources. */
export type AccessCatalogue = Schema<"AccessCatalogueRead">;

export type RoleListQuery = QueryOf<"/roles">;

export interface RolesApi {
  /** Fixed and custom roles with permissions and member counts (`list_roles`). */
  list(query?: RoleListQuery): Promise<RoleInfo[]>;
  get(id: string): Promise<RoleInfo>;
  catalogue(): Promise<AccessCatalogue>;
  createCustomRole(body: CustomRoleCreate): Promise<RoleInfo>;
  updateCustomRole(id: string, body: CustomRoleUpdate, ifMatch: string): Promise<RoleInfo>;
  /** 409 `has_dependents` while members (or webhook subscriptions) still hold the role. */
  archiveCustomRole(id: string): Promise<RoleInfo>;
}
