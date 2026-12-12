import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { groupSections, searchSections, SETTINGS_SECTIONS, visibleSections } from "@/components/settings/sections";
import { NAV } from "@/components/shell/nav";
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
  /** Routes without a card of their own, each with the true reason. Anything else under a settings route needs a card. */
  const EXEMPT: Record<string, string> = {
    "/settings": "the index itself",
    "/settings/profile": "personal preferences, reached from the user menu rather than the workspace index",
    "/settings/ai": "represented on the index itself by the AI features panel (settings-home.tsx); its usage and skills pages hang below it",
  };
  /** Every page file under `<route group>/settings/**` in every top-level route group of app/. Groups, `_private` and `@slot` folders never reach the URL. */
  const PAGE = /^page\.(tsx|ts|jsx|js|mdx)$/;
  const walk = (dir: string, url: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      if (e.isDirectory()) {
        if (e.name.startsWith("_") || e.name.startsWith("@")) return [];
        const seg = /^\(.+\)$/.test(e.name) ? "" : `/${e.name}`;
        return walk(join(dir, e.name), `${url}${seg}`);
      }
      return PAGE.test(e.name) ? [url || "/"] : [];
    });
  const appDir = join(process.cwd(), "app");
  const groups = readdirSync(appDir, { withFileTypes: true }).filter((e) => e.isDirectory() && /^\(.+\)$/.test(e.name));
  const all = [
    ...new Set(
      groups.flatMap((g) => {
        const root = join(appDir, g.name, "settings");
        return existsSync(root) ? walk(root, "/settings") : [];
      }),
    ),
  ].sort();
  const cardFor = (r: string) => SETTINGS_SECTIONS.some((s) => r === s.href || r.startsWith(`${s.href}/`));
  const exemptFor = (r: string) => Object.keys(EXEMPT).some((e) => r === e || (e !== "/settings" && r.startsWith(`${e}/`)));

  it("finds the routes in every route group", () => {
    expect(all.length).toBeGreaterThan(20);
    expect(all).toContain("/settings/company");
    expect(all).toContain("/settings/data/import"); // lives in app/(focus)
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
  it("each new card uses the gate of its nav entry", () => {
    const navItems = NAV.flatMap((g) => g.items);
    for (const k of ["lead-sources", "external-systems", "insurance", "bank-facilities", "outside-people", "playbooks"]) {
      const card = SETTINGS_SECTIONS.find((s) => s.key === k);
      const nav = navItems.find((n) => n.href === card?.href);
      expect(card, k).toBeDefined();
      expect(nav?.permission, k).toBeDefined();
      expect(card?.anyOf, k).toEqual([nav?.permission]);
    }
  });
  it("shows the new cards to the right roles only", () => {
    const keys = ["lead-sources", "external-systems", "insurance", "bank-facilities", "outside-people", "playbooks"];
    const sees = (role: Parameters<typeof permissionsFor>[0]) => visibleSections(permissionsFor(role)).map((s) => s.key);
    for (const k of keys) {
      expect(sees("sales"), k).not.toContain(k);
      expect(sees("owner"), k).toContain(k);
    }
    expect(sees("finance")).toContain("insurance");
    expect(sees("finance")).toContain("bank-facilities");
    expect(sees("finance")).not.toContain("lead-sources");
  });
});
