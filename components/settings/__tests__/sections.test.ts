import { describe, expect, it } from "vitest";
import { groupSections, searchSections, SETTINGS_SECTIONS, visibleSections } from "@/components/settings/sections";
import { permissionsFor } from "@/lib/api/roles/logic";

describe("settings sections", () => {
  it("covers every Settings entry from SCOPE §6", () => {
    const labels = SETTINGS_SECTIONS.map((s) => s.key);
    for (const k of ["company", "registrations", "bank-accounts", "users", "roles", "approval-limits", "numbering", "templates", "message-templates", "fx-rates", "country-packs", "rule-packs", "integrations", "data", "audit", "security", "billing"]) expect(labels).toContain(k);
    expect(new Set(SETTINGS_SECTIONS.map((s) => s.href)).size).toBe(SETTINGS_SECTIONS.length);
  });
  it("hides what a role can't use", () => {
    const sales = visibleSections(permissionsFor("sales")).map((s) => s.key);
    expect(sales).not.toContain("billing");
    expect(sales).not.toContain("audit");
    expect(sales).not.toContain("fx-rates");
    expect(visibleSections(permissionsFor("owner"))).toHaveLength(SETTINGS_SECTIONS.length);
  });
  it("shows bank accounts to finance:read (view); only finance:write adds", () => {
    const bank = SETTINGS_SECTIONS.find((s) => s.key === "bank-accounts");
    expect(bank?.anyOf).toEqual(["finance:read"]);
    expect(visibleSections(permissionsFor("finance")).map((s) => s.key)).toContain("bank-accounts");
    expect(visibleSections(permissionsFor("sales")).map((s) => s.key)).not.toContain("bank-accounts");
    expect(visibleSections(permissionsFor("admin")).map((s) => s.key)).toContain("bank-accounts");
  });
  it("searches and groups", () => {
    expect(searchSections(SETTINGS_SECTIONS, "gstin").map((s) => s.key)).toEqual(["registrations", "locations"]);
    expect(searchSections(SETTINGS_SECTIONS, "tally connect").map((s) => s.key)).toEqual(["integrations"]);
    expect(groupSections(SETTINGS_SECTIONS)[0].label).toBe("Company");
  });
});
