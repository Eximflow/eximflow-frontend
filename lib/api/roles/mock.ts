import { defineMockOp } from "@/lib/api/core/ops";
import { membersTable } from "@/lib/api/members/mock";
import { act, audit, checkIfMatch, checkIncludeArchived, fixtureId, invalidField, mockActor, mockTable, mockUuid, nowIso, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import type { AccessCatalogue, CustomRoleCreate, CustomRoleUpdate, FieldClass, HiddenField, RoleInfo, RolesApi, SensitiveResource } from "./api";
import { ALL_PERMISSIONS, ALWAYS_GRANTED, PERMISSION_LABELS, ROLE_DESCRIPTIONS, ROLE_LABELS, ROLE_ORDER, hides, normaliseHidden, permissionsFor, type Permission } from "./logic";

/** A stored custom role (backend `custom_roles`); reads go through `toRead`. */
interface CustomRoleRow {
  id: string;
  name: string;
  description: string;
  permissions: Permission[];
  hidden_fields: HiddenField[];
  archived_at: string | null;
  version: number;
}

const OWNER_ONLY: readonly Permission[] = ["workspace:data"];
/** Every permission the server knows, catalogue order (keys of the copy table). */
const CATALOGUE_PERMISSIONS = Object.keys(PERMISSION_LABELS).sort() as Permission[];

const FIELD_CLASS_LABELS: Record<FieldClass, string> = { cost: "Costs (what we pay suppliers)", margin: "Margins", supplier: "Supplier names", bank: "Full bank details" };

/** Backend `RESOURCE_CLASSES` (app/core/access_policy.py). */
const RESOURCES: readonly [SensitiveResource, string, FieldClass[]][] = [
  ["quotation", "Quotations", ["cost", "margin", "supplier"]],
  ["sales_order", "Sales orders", ["cost", "margin", "supplier"]],
  ["purchase_order", "Purchase orders", ["cost", "supplier"]],
  ["cost_sheet", "Cost sheets", ["cost", "margin"]],
  ["freight", "Freight quotes and landed cost", ["cost"]],
  ["customs_job", "Customs broker jobs", ["cost"]],
  ["document", "Documents", ["cost", "supplier", "bank"]],
  ["approval", "Approvals", ["cost"]],
  ["bank_account", "Bank accounts", ["bank"]],
  ["vendor_bill", "Supplier bills", ["cost", "supplier"]],
  ["outgoing_payment", "Payments to suppliers", ["cost", "supplier"]],
  ["stock", "Lots and goods receipts", ["cost", "supplier"]],
  ["sample", "Sample requests", ["cost"]],
  ["product_supplier", "Approved suppliers of products", ["cost", "supplier"]],
];

function customFixtures(): CustomRoleRow[] {
  return [
    {
      id: fixtureId(6, 1),
      name: "Documentation desk",
      description: "Prepares and finalises shipping documents; never sees supplier costs or margins.",
      permissions: ["tenant:read", "master:read", "trade:read", "documents:write", "documents:finalize"],
      hidden_fields: [
        { field_class: "cost", resource: null },
        { field_class: "margin", resource: null },
        { field_class: "supplier", resource: null },
      ],
      archived_at: null,
      version: 1,
    },
  ];
}

export const customRolesTable = mockTable(customFixtures, "Role");

const liveMembers = () => membersTable.all().filter((m) => m.status !== "disabled");

function toRead(row: CustomRoleRow): RoleInfo {
  const perms = new Set(row.permissions);
  return {
    kind: "custom",
    id: row.id,
    role: null,
    label: row.name,
    description: row.description,
    permissions: [...perms].sort().map((key) => ({ key, label: PERMISSION_LABELS[key] })),
    hidden_fields: row.hidden_fields,
    sees_full_bank_details: perms.has("bank:reveal") && !hides(row.hidden_fields, "bank", "bank_account"),
    member_count: liveMembers().filter((m) => m.custom_role?.id === row.id).length,
    version: row.version,
    archived_at: row.archived_at,
  };
}

function fixedRoles(): RoleInfo[] {
  const members = liveMembers();
  return ROLE_ORDER.map((role) => {
    const perms = permissionsFor(role);
    return {
      role,
      kind: "fixed",
      label: ROLE_LABELS[role],
      description: ROLE_DESCRIPTIONS[role],
      member_count: members.filter((m) => m.role === role && !m.custom_role).length,
      permissions: ALL_PERMISSIONS.filter((p) => perms.has(p)).map((key) => ({ key, label: PERMISSION_LABELS[key] })),
      sees_full_bank_details: perms.has("bank:reveal"),
    };
  });
}

/** Name rules, owner-only permissions and `is_within`: nobody makes a role that does more than they can. */
function checkInput(body: CustomRoleCreate | CustomRoleUpdate, self?: CustomRoleRow) {
  const name = body.name?.trim();
  if (body.name !== undefined && body.name !== null && !name) throw invalidField("name", "Give the role a name.");
  if (name) {
    const lower = name.toLowerCase();
    const fixed = ROLE_ORDER.some((r) => r === lower || ROLE_LABELS[r].toLowerCase() === lower);
    const custom = customRolesTable.all().some((r) => r.id !== self?.id && r.name.toLowerCase() === lower);
    if (fixed || custom) throw problem(409, `A role called ${name} already exists.`, { code: "role_name_taken" });
  }
  const owner = body.permissions?.find((p) => OWNER_ONLY.includes(p));
  if (owner) throw problem(422, `${PERMISSION_LABELS[owner]} belongs to owners and can't be part of a role.`, { code: "owner_only_permission", details: { field: "permissions" } });
  const mine = permissionsFor(mockActor().role);
  if (body.permissions?.some((p) => p !== ALWAYS_GRANTED && !mine.has(p))) throw problem(403, "You can't create or give a role that can do or see more than you.", { code: "role_wider_than_you" });
  for (const h of body.hidden_fields ?? []) {
    const res = h.resource ? RESOURCES.find(([k]) => k === h.resource) : null;
    if (res && !res[2].includes(h.field_class)) throw invalidField("hidden_fields", `${FIELD_CLASS_LABELS[h.field_class]} can't be hidden on ${res[1]}.`);
  }
}

const withGranted = (perms: readonly Permission[]) => [...new Set<Permission>([ALWAYS_GRANTED, ...perms])];

export const rolesMock: RolesApi = {
  list: (query) =>
    act(() => {
      checkIncludeArchived(query?.include_archived);
      const custom = customRolesTable.all().filter((r) => query?.include_archived || !r.archived_at);
      return [...fixedRoles(), ...custom.map(toRead)];
    }),
  get: (id) => act(() => toRead(customRolesTable.find(id))),
  catalogue: () =>
    respond<AccessCatalogue>({
      permissions: CATALOGUE_PERMISSIONS.map((key) => ({ key, label: PERMISSION_LABELS[key], assignable: !OWNER_ONLY.includes(key) })),
      field_classes: (Object.keys(FIELD_CLASS_LABELS) as FieldClass[]).map((key) => ({ key, label: FIELD_CLASS_LABELS[key] })),
      resources: RESOURCES.map(([key, label, field_classes]) => ({ key, label, field_classes })),
    }),
  createCustomRole: (body) =>
    act(() => {
      requirePermission("members:manage");
      checkInput(body);
      const row: CustomRoleRow = { id: mockUuid(), name: body.name.trim(), description: body.description ?? "", permissions: withGranted(body.permissions ?? []), hidden_fields: normaliseHidden(body.hidden_fields ?? []), archived_at: null, version: 1 };
      customRolesTable.insert(row);
      audit({ subject_type: "custom_role", subject_id: row.id, action: "create", summary: `Created role ${row.name}` });
      return toRead(row);
    }),
  updateCustomRole: (id, body, ifMatch) =>
    act(() => {
      requirePermission("members:manage");
      const row = customRolesTable.find(id);
      checkIfMatch(row.version, ifMatch);
      if (row.archived_at) throw problem(409, "This role is archived.", { code: "role_archived" });
      checkInput(body, row);
      const next: CustomRoleRow = {
        ...row,
        name: body.name?.trim() || row.name,
        description: body.description ?? row.description,
        permissions: body.permissions ? withGranted(body.permissions) : row.permissions,
        hidden_fields: body.hidden_fields ? normaliseHidden(body.hidden_fields) : row.hidden_fields,
        version: row.version + 1,
      };
      customRolesTable.put(next);
      audit({ subject_type: "custom_role", subject_id: id, action: "update", summary: `Updated role ${next.name}` });
      return toRead(next);
    }),
  archiveCustomRole: (id) =>
    act(() => {
      requirePermission("members:manage");
      const row = customRolesTable.find(id);
      if (row.archived_at) return toRead(row);
      const members = toRead(row).member_count;
      if (members > 0) {
        throw problem(409, `${members} member(s) and 0 webhook subscription(s) use this role. Move them to another role first.`, { code: "has_dependents", details: { dependents: { members, webhook_subscriptions: 0 } } });
      }
      const next = { ...row, archived_at: nowIso(), version: row.version + 1 };
      customRolesTable.put(next);
      audit({ subject_type: "custom_role", subject_id: id, action: "delete", summary: `Archived role ${row.name}` });
      return toRead(next);
    }),
};

export function registerRolesMockOps(): void {
  defineMockOp("list_roles", ({ query }) => rolesMock.list(query));
  defineMockOp("get_custom_role", ({ path }) => rolesMock.get(path!.role_id));
  defineMockOp("get_access_catalogue", () => rolesMock.catalogue());
  defineMockOp("create_custom_role", ({ body }) => rolesMock.createCustomRole(body!));
  defineMockOp("update_custom_role", ({ path, body, ifMatch }) => rolesMock.updateCustomRole(path!.role_id, body!, String(ifMatch ?? "")));
  defineMockOp("archive_custom_role", ({ path }) => rolesMock.archiveCustomRole(path!.role_id));
}
registerRolesMockOps();
