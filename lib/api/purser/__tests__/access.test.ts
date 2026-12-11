import { describe, expect, it } from "vitest";
import { isNotForRoleError, purserAllowed } from "../access";
import { mockError } from "@/lib/api/core/mock";

const C1 = "0193d2a4-5b1e-7c00-8000-00000000c0de";
const C2 = "0193d2a4-5b1e-7c00-8000-00000000c0df";

describe("purserAllowed (backend purser_allowed)", () => {
  const rows: { name: string; settings: Parameters<typeof purserAllowed>[0]; me: Parameters<typeof purserAllowed>[1]; allowed: boolean }[] = [
    { name: "no settings loaded: not blocked", settings: undefined, me: { role: "viewer" }, allowed: true },
    { name: "purser_roles null: every member", settings: { purser_roles: null, purser_custom_role_ids: [] }, me: { role: "viewer" }, allowed: true },
    { name: "owner always, even when not listed", settings: { purser_roles: ["sales"], purser_custom_role_ids: [] }, me: { role: "owner" }, allowed: true },
    { name: "owner always, with a custom role not listed", settings: { purser_roles: [], purser_custom_role_ids: [] }, me: { role: "owner", custom_role: { id: C1 } }, allowed: true },
    { name: "fixed role listed", settings: { purser_roles: ["owner", "sales"], purser_custom_role_ids: [] }, me: { role: "sales" }, allowed: true },
    { name: "fixed role not listed", settings: { purser_roles: ["owner", "sales"], purser_custom_role_ids: [] }, me: { role: "purchasing" }, allowed: false },
    { name: "custom role listed", settings: { purser_roles: ["owner"], purser_custom_role_ids: [C1] }, me: { role: "viewer", custom_role: { id: C1 } }, allowed: true },
    { name: "custom role not listed", settings: { purser_roles: ["owner"], purser_custom_role_ids: [C2] }, me: { role: "viewer", custom_role: { id: C1 } }, allowed: false },
    { name: "custom role not listed, fixed role listed: the fixed role is ignored", settings: { purser_roles: ["owner", "sales"], purser_custom_role_ids: [] }, me: { role: "sales", custom_role: { id: C1 } }, allowed: false },
    { name: "custom role listed, fixed role not listed: the custom role decides", settings: { purser_roles: ["owner"], purser_custom_role_ids: [C1] }, me: { role: "sales", custom_role: { id: C1 } }, allowed: true },
  ];
  it.each(rows)("rule_table: $name", ({ settings, me, allowed }) => {
    expect(purserAllowed(settings, me)).toBe(allowed);
  });

  it("recognises the server's refusal", () => {
    expect(isNotForRoleError(mockError(403, "x", { code: "purser_not_enabled_for_role" }))).toBe(true);
    expect(isNotForRoleError(mockError(403, "x", { code: "forbidden" }))).toBe(false);
    expect(isNotForRoleError(new Error("x"))).toBe(false);
  });
});
