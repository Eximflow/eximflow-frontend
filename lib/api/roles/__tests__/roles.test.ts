import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { etagOf, setApiMode } from "@/lib/api/core";
import { membersMock, membersTable } from "@/lib/api/members/mock";
import { resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import {
  ALL_PERMISSIONS,
  baseHidden,
  callerHiddenFields,
  roleWithin,
  PERMISSION_GROUPS,
  canSeeCosts,
  dependentMembers,
  grantablePermissions,
  isCustomRole,
  missingPermissionText,
  normaliseHidden,
  permissionDiff,
  roleCan,
  rolesHttp,
  rolesMock as m,
  rolesWith,
  splitRoles,
  withCallerHidden,
  type CustomRole,
} from "@/lib/api/roles";

beforeEach(() => resetSetupMocks());

describe("role matrix", () => {
  it("matches the backend's grants", () => {
    expect(roleCan("admin", "settings:manage")).toBe(true);
    expect(roleCan("admin", "bank:reveal")).toBe(false);
    expect(roleCan("purchasing", "bank:write")).toBe(true);
    expect(roleCan("viewer", "trade:write")).toBe(false);
    expect(rolesWith("workspace:data")).toEqual(["owner"]);
    expect(canSeeCosts(["trade:read"])).toBe(false);
    expect(missingPermissionText("audit:read")).toMatch(/Read the audit log/);
  });
  it("groups every permission exactly once", () => {
    const grouped = PERMISSION_GROUPS.flatMap((g) => g.permissions);
    expect(new Set(grouped).size).toBe(grouped.length);
    expect([...grouped].sort()).toEqual([...ALL_PERMISSIONS].sort());
  });
});

describe("custom role logic", () => {
  it("AC1: splits one list into fixed roles in order and live custom roles by name", async () => {
    const { fixed, custom } = splitRoles(await m.list());
    expect(fixed.map((r) => r.role)).toEqual(["owner", "admin", "sales", "operations", "purchasing", "finance", "viewer"]);
    expect(fixed.every((r) => r.kind === "fixed")).toBe(true);
    expect(custom.map((r) => r.label)).toEqual(["Documentation desk"]);
    expect(custom.every(isCustomRole)).toBe(true);
  });
  it("offers only assignable permissions the caller holds", () => {
    const catalogue = [
      { key: "tenant:read" as const, assignable: true },
      { key: "trade:read" as const, assignable: true },
      { key: "bank:reveal" as const, assignable: true },
      { key: "workspace:data" as const, assignable: false },
    ];
    expect([...grantablePermissions(catalogue, ["tenant:read", "trade:read", "workspace:data"])]).toEqual(["trade:read"]);
  });
  it("keeps the caller's hidden fields and folds resource rules into a class-wide one", () => {
    expect(normaliseHidden([{ field_class: "cost", resource: "quotation" }, { field_class: "cost", resource: null }, { field_class: "margin", resource: "quotation" }, { field_class: "margin", resource: "quotation" }])).toEqual([
      { field_class: "cost", resource: null },
      { field_class: "margin", resource: "quotation" },
    ]);
    expect(withCallerHidden([], [{ field_class: "supplier", resource: null }])).toEqual([{ field_class: "supplier", resource: null }]);
  });
  it("diffs permission sets and reads the members count of a 409", () => {
    expect(permissionDiff(["tenant:read", "trade:read"], ["tenant:read", "finance:read"])).toEqual({ gains: ["finance:read"], loses: ["trade:read"] });
    expect(dependentMembers({ dependents: { members: 3, webhook_subscriptions: 0 } })).toBe(3);
    expect(dependentMembers({ dependents: [{ subject_type: "membership", count: 2 }] })).toBe(2);
    expect(dependentMembers({ code: "has_dependents" })).toBeNull();
  });
});

describe("is_within (permissions and hidden fields)", () => {
  const role = (permissions: string[], hidden_fields: { field_class: "cost" | "margin" | "supplier" | "bank"; resource: null | "bank_account" | "quotation" }[] = []) =>
    ({ permissions: permissions.map((key) => ({ key, label: key })), hidden_fields }) as Parameters<typeof roleWithin>[0];
  it("hides at least what the caller can't see", () => {
    expect(baseHidden(["tenant:read", "finance:read"])).toEqual([{ field_class: "bank", resource: "bank_account" }]);
    const admin = callerHiddenFields([], ["tenant:read", "finance:read", "trade:write"]);
    // Without bank:reveal the role hides bank accounts by itself.
    expect(roleWithin(role(["tenant:read", "trade:read"]), ["tenant:read", "finance:read", "trade:read"], admin)).toBe(true);
    const sales = callerHiddenFields([{ field_class: "cost", resource: null }], ["tenant:read", "trade:write", "finance:read"]);
    expect(roleWithin(role(["tenant:read", "trade:write"]), ["tenant:read", "trade:write"], sales)).toBe(false);
    expect(roleWithin(role(["tenant:read", "trade:write"], [{ field_class: "cost", resource: null }]), ["tenant:read", "trade:write"], sales)).toBe(true);
    expect(roleWithin(role(["tenant:read", "trade:write"], [{ field_class: "cost", resource: "quotation" }]), ["tenant:read", "trade:write"], sales)).toBe(false);
    expect(roleWithin(role(["tenant:read", "bank:reveal"]), ["tenant:read"], [])).toBe(false);
  });
});

describe("roles mock adapter", () => {
  it("lists fixed roles with member counts and custom roles with `kind`", async () => {
    const roles = await m.list();
    expect(roles.find((r) => r.role === "finance")).toMatchObject({ kind: "fixed", member_count: 2, sees_full_bank_details: true });
    expect(roles.find((r) => r.kind === "custom")).toMatchObject({ role: null, label: "Documentation desk", version: 1, hidden_fields: expect.arrayContaining([{ field_class: "cost", resource: null }]) });
  });
  it("AC2: creates and edits custom roles with names, versions, hidden fields and owner-only data rights", async () => {
    const r = (await m.createCustomRole({ name: "Customs desk", description: "Filing", permissions: ["trade:read"], hidden_fields: [{ field_class: "cost", resource: null }] })) as CustomRole;
    expect(r).toMatchObject({ kind: "custom", label: "Customs desk", version: 1 });
    expect(r.permissions.map((p) => p.key)).toEqual(["tenant:read", "trade:read"]);
    expect((await fails(m.createCustomRole({ name: "customs DESK", permissions: [] }))).code).toBe("role_name_taken");
    expect((await fails(m.createCustomRole({ name: "Admin", permissions: [] }))).code).toBe("role_name_taken");
    expect((await fails(m.createCustomRole({ name: "X", permissions: ["workspace:data"] }))).status).toBe(422);
    expect((await fails(m.createCustomRole({ name: "X", hidden_fields: [{ field_class: "bank", resource: "quotation" }] }))).status).toBe(422);
    const u = (await m.updateCustomRole(r.id, { hidden_fields: [{ field_class: "cost", resource: null }, { field_class: "margin", resource: "quotation" }] }, etagOf(r))) as CustomRole;
    expect(u.version).toBe(2);
    expect(u.hidden_fields).toHaveLength(2);
    expect((await fails(m.updateCustomRole(r.id, { name: "Y" }, etagOf(r)))).status).toBe(412);
    await m.archiveCustomRole(u.id);
    expect(splitRoles(await m.list()).custom.map((x) => x.label)).toEqual(["Documentation desk"]);
    expect((await fails(m.updateCustomRole(u.id, { name: "Z" }, etagOf({ version: 3 })))).code).toBe("role_archived");
  });
  it("refuses a role wider than the caller and callers without members:manage", async () => {
    setMockActor({ role: "admin" });
    expect((await fails(m.createCustomRole({ name: "Banker", permissions: ["bank:reveal"] }))).status).toBe(403);
    setMockActor({ role: "finance" });
    expect((await fails(m.createCustomRole({ name: "Z", permissions: [] }))).status).toBe(403);
  });
  it("AC3: archiving a role members still hold is a 409 naming how many", async () => {
    const [r] = splitRoles(await m.list()).custom;
    const member = membersTable.all().find((x) => x.role === "operations")!;
    membersTable.put({ ...member, custom_role: { id: r.id, name: r.label } });
    const err = await fails(m.archiveCustomRole(r.id));
    expect(err.status).toBe(409);
    expect(err.code).toBe("has_dependents");
    expect(dependentMembers(err.problem.details as Record<string, unknown>)).toBe(1);
  });
  it("counts custom-role holders under their fixed role too (count_by_role)", async () => {
    const before = (await m.list()).find((r) => r.role === "operations")!.member_count;
    const [r] = splitRoles(await m.list()).custom;
    const member = membersTable.all().find((x) => x.role === "operations")!;
    await membersMock.update(member.membership_id, { custom_role_id: r.id });
    const after = await m.list();
    expect(after.find((x) => x.role === "operations")!.member_count).toBe(before);
    expect(after.find((x) => x.id === r.id)!.member_count).toBe(1);
    expect(membersTable.find(member.membership_id).custom_role).toEqual({ id: r.id, name: r.label });
    await membersMock.update(member.membership_id, { custom_role_id: null });
    expect(membersTable.find(member.membership_id).custom_role).toBeNull();
    const owner = membersTable.all().find((x) => x.role === "owner")!;
    expect((await fails(membersMock.update(owner.membership_id, { custom_role_id: r.id }))).code).toBe("owner_fixed_role");
  });
  it("serves the access catalogue with owner-only permissions not assignable", async () => {
    const c = await m.catalogue();
    expect(c.permissions.find((p) => p.key === "workspace:data")).toMatchObject({ assignable: false });
    expect(c.field_classes.map((f) => f.key)).toEqual(["cost", "margin", "supplier", "bank"]);
    expect(c.resources.find((r) => r.key === "bank_account")?.field_classes).toEqual(["bank"]);
  });
});

describe("roles http adapter", () => {
  beforeEach(() => setApiMode("http"));
  afterEach(() => {
    vi.unstubAllGlobals();
    setApiMode(null);
  });

  it("AC2/AC3: calls list_roles, create/update (If-Match)/archive_custom_role and the catalogue", async () => {
    const calls: { url: URL; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url: new URL(url), init });
        return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    await rolesHttp.list({ include_archived: true });
    expect(calls[0].url.pathname).toBe("/api/v1/roles");
    expect(calls[0].url.search).toBe("?include_archived=true");
    await rolesHttp.createCustomRole({ name: "Desk", permissions: ["trade:read"], hidden_fields: [{ field_class: "cost", resource: null }] });
    expect(calls[1].init.method).toBe("POST");
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ name: "Desk", permissions: ["trade:read"], hidden_fields: [{ field_class: "cost", resource: null }] });
    await rolesHttp.updateCustomRole("r1", { name: "Desk 2" }, etagOf({ version: 4 }));
    expect(calls[2].init.method).toBe("PATCH");
    expect(calls[2].url.pathname).toBe("/api/v1/roles/r1");
    expect((calls[2].init.headers as Record<string, string>)["If-Match"]).toBe('W/"4"');
    await rolesHttp.archiveCustomRole("r1");
    expect(calls[3].init.method).toBe("DELETE");
    expect(calls[3].url.pathname).toBe("/api/v1/roles/r1");
    await rolesHttp.catalogue();
    expect(calls[4].url.pathname).toBe("/api/v1/permissions");
  });
});

describe("AC5: no planned routes left", () => {
  it("has no call to the planned custom-roles path and no MOCK marker in lib/api/roles", () => {
    const dir = join(process.cwd(), "lib/api/roles");
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
      const src = readFileSync(join(dir, f), "utf8");
      expect(src, f).not.toMatch(new RegExp(["roles", "custom"].join("/")));
      expect(src, f).not.toMatch(/\/\/ MOCK:/);
    }
  });
});
