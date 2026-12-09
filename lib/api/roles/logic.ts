/**
 * The fixed C0 roles and what each may do, mirrored from the backend (`app/core/permissions.py`,
 * `copy.ROLE_LABELS/ROLE_DESCRIPTIONS/PERMISSION_LABELS`). The server is the authority (`GET /roles`,
 * `GET /me` permissions); this copy drives the mock adapter and lets screens explain a hidden action
 * before the roles list has loaded.
 */
import type { Schema } from "@/lib/api/core/typed";
import type { CustomRole, FieldClass, HiddenField, RoleInfo, SensitiveResource } from "./api";

export type Role = Schema<"Role">;
export type Permission = Schema<"Permission">;

export const ALL_PERMISSIONS: readonly Permission[] = [
  "tenant:read",
  "tenant:manage",
  "members:manage",
  "audit:read",
  "master:read",
  "master:write",
  "trade:read",
  "trade:write",
  "documents:write",
  "approvals:decide",
  "automations:manage",
  "finance:read",
  "finance:write",
  "integrations:manage",
  "settings:manage",
  "workspace:data",
  "bank:reveal",
  "bank:write",
  "bank:verify",
  "records:archived",
  "documents:finalize",
];

const TRADE: Permission[] = ["tenant:read", "master:read", "master:write", "trade:read", "trade:write", "documents:write", "documents:finalize", "approvals:decide"];
const FINANCE: Permission[] = ["tenant:read", "master:read", "trade:read", "approvals:decide", "documents:finalize", "finance:read", "finance:write", "bank:reveal", "bank:write", "bank:verify"];
const ADMIN_EXCLUDED: Permission[] = ["finance:write", "workspace:data", "bank:reveal", "bank:verify"];

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  owner: new Set(ALL_PERMISSIONS),
  admin: new Set(ALL_PERMISSIONS.filter((p) => !ADMIN_EXCLUDED.includes(p))),
  sales: new Set(TRADE),
  operations: new Set(TRADE),
  purchasing: new Set([...TRADE, "bank:write"]),
  finance: new Set(FINANCE),
  viewer: new Set(["tenant:read", "master:read", "trade:read"]),
};

/** Display order on SET-07 and in role pickers. */
export const ROLE_ORDER: readonly Role[] = ["owner", "admin", "sales", "operations", "purchasing", "finance", "viewer"];

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  sales: "Sales",
  operations: "Operations",
  purchasing: "Purchasing",
  finance: "Finance",
  viewer: "Viewer",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  owner: "Everything, including billing, workspace export and deletion.",
  admin: "Runs the workspace: settings, users, automations. Doesn't move money or see full bank numbers.",
  sales: "Enquiries, quotations, sales orders and the documents that go with them.",
  operations: "Shipments, bookings, documents and customs.",
  purchasing: "Suppliers, purchase orders and supplier bank details (verified by finance).",
  finance: "Invoices, payments, bank accounts, approvals of money and bank-detail checks.",
  viewer: "Reads everything they're shown; changes nothing.",
};

export const PERMISSION_LABELS: Record<Permission, string> = {
  "tenant:read": "See the workspace",
  "tenant:manage": "Manage the workspace",
  "members:manage": "Invite and manage users",
  "audit:read": "Read the audit log",
  "master:read": "See parties and products",
  "master:write": "Change parties and products",
  "trade:read": "See orders and shipments",
  "trade:write": "Change orders and shipments",
  "documents:write": "Create and change documents",
  "approvals:decide": "Approve or reject actions",
  "automations:manage": "Configure automations",
  "finance:read": "See invoices, payments and costs",
  "finance:write": "Record payments and change money settings",
  "integrations:manage": "Connect email, WhatsApp and other services",
  "settings:manage": "Change company settings",
  "workspace:data": "Export or delete the workspace",
  "bank:reveal": "See full bank account numbers",
  "bank:write": "Add and change party bank accounts",
  "bank:verify": "Verify party bank accounts",
  "records:archived": "See and restore archived records",
  "documents:finalize": "Finalise documents",
  "screening:decide": "Clear or confirm sanctions screening matches",
  "screening:authorise": "Authorise a trade with a confirmed sanctions match",
};

/** Permission groups for the SET-07 matrix (rows grouped under a heading). */
export const PERMISSION_GROUPS: readonly { key: string; label: string; permissions: readonly Permission[] }[] = [
  { key: "workspace", label: "Workspace", permissions: ["tenant:read", "tenant:manage", "settings:manage", "members:manage", "integrations:manage", "audit:read", "workspace:data"] },
  { key: "records", label: "Records", permissions: ["master:read", "master:write", "trade:read", "trade:write", "records:archived"] },
  { key: "documents", label: "Documents", permissions: ["documents:write", "documents:finalize"] },
  { key: "money", label: "Money and banks", permissions: ["finance:read", "finance:write", "bank:reveal", "bank:write", "bank:verify"] },
  { key: "ai", label: "Approvals and automations", permissions: ["approvals:decide", "automations:manage"] },
];

export function permissionsFor(role: Role): ReadonlySet<Permission> {
  return ROLE_PERMISSIONS[role] ?? ROLE_PERMISSIONS.viewer;
}

export function roleCan(role: Role, permission: Permission): boolean {
  return permissionsFor(role).has(permission);
}

/** Supplier costs and margins (ADR 0025): finance or trade writers. */
export function canSeeCosts(perms: ReadonlySet<Permission> | readonly Permission[]): boolean {
  const s = perms instanceof Set ? perms : new Set(perms as readonly Permission[]);
  return s.has("finance:read") || s.has("trade:write");
}

/** Plain words for a 403 that names the missing permission (plan §5.8). */
export function missingPermissionText(permission: Permission): string {
  return `You need the “${PERMISSION_LABELS[permission]}” permission. Ask an owner or admin.`;
}

/** Roles that hold a permission, for "Ask a Finance user or the Owner" hints. */
export function rolesWith(permission: Permission): Role[] {
  return ROLE_ORDER.filter((r) => roleCan(r, permission));
}

/**
 * Who may assign which role (backend `tenant_service`, `access_service`): only an owner makes or
 * changes an owner; everyone with `members:manage` assigns the rest.
 */
export function assignableRoles(actor: Role): Role[] {
  if (!roleCan(actor, "members:manage")) return [];
  return actor === "owner" ? [...ROLE_ORDER] : ROLE_ORDER.filter((r) => r !== "owner");
}

/** Permission diff between two roles (role change preview: "gains … / loses …"). */
export function roleChangeDiff(from: Role, to: Role): { gains: Permission[]; loses: Permission[] } {
  return permissionDiff(permissionsFor(from), permissionsFor(to));
}

/** Permission diff between two permission sets (fixed or custom roles), in catalogue order. */
export function permissionDiff(from: Iterable<Permission>, to: Iterable<Permission>): { gains: Permission[]; loses: Permission[] } {
  const a = new Set(from);
  const b = new Set(to);
  const all = [...new Set([...ALL_PERMISSIONS, ...a, ...b])];
  return { gains: all.filter((p) => !a.has(p) && b.has(p)), loses: all.filter((p) => a.has(p) && !b.has(p)) };
}

/* ---------------------------------------------------------------- custom roles (ADR 0145) */

/** Granted to every custom role by the server; the editor shows it ticked and fixed. */
export const ALWAYS_GRANTED: Permission = "tenant:read";

export function isCustomRole(r: RoleInfo): r is CustomRole {
  return r.kind === "custom" && !!r.id;
}

/** One `list_roles` response split for SET-07: fixed roles in display order, live custom roles by name. */
export function splitRoles(list: readonly RoleInfo[]): { fixed: RoleInfo[]; custom: CustomRole[] } {
  const fixed = list.filter((r) => !isCustomRole(r) && r.role).sort((a, b) => ROLE_ORDER.indexOf(a.role!) - ROLE_ORDER.indexOf(b.role!));
  const custom = list.filter(isCustomRole).filter((r) => !r.archived_at).sort((a, b) => a.label.localeCompare(b.label));
  return { fixed, custom };
}

export function permissionKeys(r: Pick<RoleInfo, "permissions">): Permission[] {
  return r.permissions.map((p) => p.key);
}

/** Everything `role` grants is held by `caller` (backend `is_within`, permissions part). */
export function permissionsWithin(role: Iterable<Permission>, caller: Iterable<Permission>): boolean {
  const mine = new Set(caller);
  return [...role].every((p) => mine.has(p));
}

/** A hidden-field rule's identity: `cost:*` (everywhere) or `cost:quotation`. */
export function hiddenKey(h: HiddenField): string {
  return `${h.field_class}:${h.resource ?? "*"}`;
}

/** Rules hidden by `rules`: true when the class is hidden everywhere or on that resource. */
export function hides(rules: readonly HiddenField[], fieldClass: FieldClass, resource: SensitiveResource | null = null): boolean {
  return rules.some((r) => r.field_class === fieldClass && (r.resource == null || r.resource === resource));
}

/** Sorted, without duplicates, and without resource rules a class-wide rule already covers. */
export function normaliseHidden(rules: readonly HiddenField[]): HiddenField[] {
  const everywhere = new Set(rules.filter((r) => r.resource == null).map((r) => r.field_class));
  const out = new Map<string, HiddenField>();
  for (const r of rules) {
    if (r.resource != null && everywhere.has(r.field_class)) continue;
    const h: HiddenField = { field_class: r.field_class, resource: r.resource ?? null };
    out.set(hiddenKey(h), h);
  }
  return [...out.values()].sort((a, b) => hiddenKey(a).localeCompare(hiddenKey(b)));
}

/**
 * The caller's own hidden rules stay hidden on any role they make (backend `is_within`: nobody gives a
 * field they can't see). Returns `rules` plus whatever of `callerHidden` is missing.
 */
export function withCallerHidden(rules: readonly HiddenField[], callerHidden: readonly HiddenField[]): HiddenField[] {
  return normaliseHidden([...rules, ...callerHidden]);
}

/**
 * Permissions the role editor may offer the caller: assignable in the catalogue (never owner-only ones)
 * and held by the caller. Anything else is shown but can't be ticked.
 */
export function grantablePermissions(catalogue: readonly { key: Permission; assignable: boolean }[], caller: Iterable<Permission>): Set<Permission> {
  const mine = new Set(caller);
  return new Set(catalogue.filter((p) => p.assignable && mine.has(p.key) && p.key !== ALWAYS_GRANTED).map((p) => p.key));
}

/** Backend `RESOURCE_CLASSES` (app/core/access_policy.py): the field classes each resource carries. */
export const RESOURCE_CLASSES: Readonly<Record<SensitiveResource, readonly FieldClass[]>> = {
  quotation: ["cost", "margin", "supplier"],
  sales_order: ["cost", "margin", "supplier"],
  purchase_order: ["cost", "supplier"],
  cost_sheet: ["cost", "margin"],
  freight: ["cost"],
  customs_job: ["cost"],
  document: ["cost", "supplier", "bank"],
  approval: ["cost"],
  bank_account: ["bank"],
  vendor_bill: ["cost", "supplier"],
  outgoing_payment: ["cost", "supplier"],
  stock: ["cost", "supplier"],
  sample: ["cost"],
  product_supplier: ["cost", "supplier"],
};

/**
 * Backend `base_hidden(permissions)` (ADR 0145 §2): cost, margin and supplier without `finance:read` or
 * `trade:write`; full bank numbers on bank accounts without `bank:reveal`; bank fields on documents without
 * `finance:read`.
 */
export function baseHidden(perms: Iterable<Permission>): HiddenField[] {
  const s = new Set(perms);
  const out: HiddenField[] = [];
  if (!s.has("finance:read") && !s.has("trade:write")) out.push(...(["cost", "margin", "supplier"] as const).map((c) => ({ field_class: c, resource: null })));
  if (!s.has("bank:reveal")) out.push({ field_class: "bank", resource: "bank_account" });
  if (!s.has("finance:read")) out.push({ field_class: "bank", resource: "document" });
  return normaliseHidden(out);
}

/** Everything `rules` hides: a class-wide rule, or every resource carrying the class. */
function coversRule(rules: readonly HiddenField[], h: HiddenField): boolean {
  if (h.resource != null) return hides(rules, h.field_class, h.resource);
  if (hides(rules, h.field_class)) return true;
  return (Object.keys(RESOURCE_CLASSES) as SensitiveResource[]).filter((r) => RESOURCE_CLASSES[r].includes(h.field_class)).every((r) => hides(rules, h.field_class, r));
}

/**
 * Backend `is_within`: the role grants no permission the caller lacks and hides at least what the caller
 * can't see (`callerHidden`: the caller's explicit rules plus `baseHidden` of their permissions).
 */
export function roleWithin(role: Pick<RoleInfo, "permissions" | "hidden_fields">, callerPermissions: Iterable<Permission>, callerHidden: readonly HiddenField[]): boolean {
  const perms = permissionKeys(role);
  if (!permissionsWithin(perms, callerPermissions)) return false;
  const effective = normaliseHidden([...(role.hidden_fields ?? []), ...baseHidden(perms)]);
  return callerHidden.every((h) => coversRule(effective, h));
}

/** What the caller can't see: their explicit rules (`/me` `hidden_fields`) plus what their permissions hide. */
export function callerHiddenFields(meHidden: readonly HiddenField[] | null | undefined, callerPermissions: Iterable<Permission>): HiddenField[] {
  return normaliseHidden([...(meHidden ?? []), ...baseHidden(callerPermissions)]);
}

export const ROLE_NAME_MAX = 80;
export const ROLE_DESCRIPTION_MAX = 500;

/** The members count a 409 `has_dependents` on archive names, if any (`dependents.members` or a list of `{count}`). */
export function dependentMembers(details: Record<string, unknown> | null | undefined): number | null {
  const d = details?.dependents;
  if (Array.isArray(d)) {
    const n = d.filter((x) => (x as { subject_type?: string }).subject_type === "membership").reduce((s, x) => s + (Number((x as { count?: number }).count) || 0), 0);
    return n || null;
  }
  if (d && typeof d === "object" && typeof (d as { members?: unknown }).members === "number") return (d as { members: number }).members || null;
  return null;
}
