import { readdirSync } from "node:fs";
import { join } from "node:path";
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

describe("settings routes have a card (#435)", () => {
  /** Routes without a card of their own, each with the true reason. Anything else under app/(app)/settings needs a card. */
  const EXEMPT: Record<string, string> = {
    "/settings": "the index itself",
    "/settings/profile": "personal preferences, reached from the user menu rather than the workspace index",
    "/settings/ai": "AI switches, with its usage and skills pages below it; nav entries only, a card is outside the four pages #435 lists",
    "/settings/outside-people": "portal accounts; nav entry only, a card is outside the four pages #435 lists",
    "/settings/playbooks": "task playbooks; nav entry only, a card is outside the four pages #435 lists",
  };
  const routes = (dir: string, base = ""): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      if (e.isDirectory()) return routes(join(dir, e.name), `${base}/${e.name}`);
      return e.name === "page.tsx" ? [`/settings${base}`] : [];
    });
  const all = routes(join(process.cwd(), "app/(app)/settings"));
  const cardFor = (r: string) => SETTINGS_SECTIONS.some((s) => r === s.href || r.startsWith(`${s.href}/`));
  const exemptFor = (r: string) => Object.keys(EXEMPT).some((e) => r === e || (e !== "/settings" && r.startsWith(`${e}/`)));

  it("finds the routes", () => {
    expect(all.length).toBeGreaterThan(20);
  });
  it("every route has a card or an explicit exemption", () => {
    expect(all.filter((r) => !cardFor(r) && !exemptFor(r))).toEqual([]);
  });
  it("exemptions are real routes with a reason, and none has a card", () => {
    for (const [r, why] of Object.entries(EXEMPT)) {
      expect(all, r).toContain(r);
      expect(why.length, r).toBeGreaterThan(10);
      expect(SETTINGS_SECTIONS.some((s) => s.href === r), r).toBe(false);
    }
  });
  it("the four pages use the gate of their own screen", () => {
    const gate = (k: string) => SETTINGS_SECTIONS.find((s) => s.key === k)?.anyOf;
    expect(gate("lead-sources")).toEqual(["settings:manage"]);
    expect(gate("external-systems")).toEqual(["integrations:manage"]);
    expect(gate("insurance")).toEqual(["finance:read"]);
    expect(gate("bank-facilities")).toEqual(["finance:read"]);
    const sales = visibleSections(permissionsFor("sales")).map((s) => s.key);
    for (const k of ["lead-sources", "external-systems", "insurance", "bank-facilities"]) expect(sales).not.toContain(k);
    const finance = visibleSections(permissionsFor("finance")).map((s) => s.key);
    expect(finance).toContain("insurance");
    expect(finance).toContain("bank-facilities");
  });
});
